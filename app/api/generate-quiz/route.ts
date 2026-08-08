import { NextRequest, NextResponse } from 'next/server';
import { callOllama, extractJson, validateSession, OllamaApiError } from '@/lib/ollama';
import { setSession } from '@/lib/store';
import { saveSessionRecord } from '@/lib/db';
import type { Subject } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const SUBJECTS: Subject[] = ['Mathematics', 'General Studies', 'English', 'Chinese', 'Science'];
const MAX_IMAGES = 6;
const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25MB

const DATA_URI_RE = /^data:image\/[a-zA-Z]+;base64,/;

/** Strip any Bearer token / authorization value from an error message and cap
 *  length, so a proxy that echoes the auth header can never leak the API key.
 *  Codepoint-aware truncation so it never splits a UTF-16 surrogate pair. */
function sanitizeErrorDetail(msg: string): string {
  const stripped = msg
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/authorization\s*[:=]\s*"?[^\s,"]+/gi, 'authorization=[redacted]');
  if (stripped.length <= 500) return stripped;
  // Array.from iterates by codepoint, keeping surrogate pairs intact.
  return `${Array.from(stripped).slice(0, 499).join('')}…`;
}

/** Read the request body as a byte stream, enforcing a hard byte cap.
 *  Returns the parsed JSON, or throws a typed error for 413/400 handling. */
async function readBodyWithCap(req: NextRequest): Promise<{ images?: unknown; subject?: unknown }> {
  // Fast path: if Content-Length is present and exceeds the cap, reject immediately.
  const contentLength = req.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw new Error('TOO_LARGE');
  }

  const reader = req.body?.getReader();
  if (!reader) {
    // No streaming body — read the full text first, enforce the byte cap,
    // then parse. (req.json() would re-read the stream and bypass the cap.)
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) {
      throw new Error('TOO_LARGE');
    }
    try {
      return JSON.parse(text) as { images?: unknown; subject?: unknown };
    } catch {
      throw new Error('BAD_JSON');
    }
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors
        }
        throw new Error('TOO_LARGE');
      }
      chunks.push(value);
    }
  }

  const buf = Buffer.concat(chunks);
  try {
    return JSON.parse(buf.toString('utf-8')) as { images?: unknown; subject?: unknown };
  } catch {
    throw new Error('BAD_JSON');
  }
}

export async function POST(req: NextRequest) {
  let body: { images?: unknown; subject?: unknown };
  try {
    body = await readBodyWithCap(req);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'TOO_LARGE') {
      return NextResponse.json(
        { error: 'Request too large. Please use fewer or smaller photos.' },
        { status: 413 },
      );
    }
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { images, subject } = body;

  // Validate images
  if (!Array.isArray(images) || images.length === 0) {
    return NextResponse.json(
      { error: 'Please add at least one worksheet photo.' },
      { status: 400 },
    );
  }
  if (images.length > MAX_IMAGES) {
    return NextResponse.json(
      { error: `Please use at most ${MAX_IMAGES} photos.` },
      { status: 400 },
    );
  }
  if (!images.every((x) => typeof x === 'string')) {
    return NextResponse.json({ error: 'Invalid image data.' }, { status: 400 });
  }

  // Validate subject
  if (typeof subject !== 'string' || !SUBJECTS.includes(subject as Subject)) {
    return NextResponse.json(
      { error: 'Please pick a valid subject.' },
      { status: 400 },
    );
  }

  // Strip data-URI prefix → raw base64
  const rawImages = (images as string[]).map((d) =>
    DATA_URI_RE.test(d) ? d.replace(DATA_URI_RE, '') : d,
  );

  const userText = `Subject: ${subject}. Analyze the attached worksheet/textbook page(s) and generate the exercise session JSON exactly per the schema.`;

  try {
    const content = await callOllama({
      userText,
      images: rawImages,
      temperature: 0.4,
    });

    const obj = extractJson(content);
    const session = validateSession(obj);
    const id = setSession(session);
    // Persist to SQLite history (best-effort; never blocks the response).
    // The in-memory store remains the fast path for the active quiz; SQLite
    // is the durable cross-device history layer.
    saveSessionRecord(id, session);
    return NextResponse.json({ id, session });
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const details = sanitizeErrorDetail(raw);

    // Distinguish AI-model issues (billing, auth, model missing, rate limit,
    // network) from genuine vision/parse failures. The default "use a clearer
    // photo" message is misleading and frustrating when the real problem is
    // that the model has no credits or isn't running.
    if (e instanceof OllamaApiError) {
      let error: string;
      switch (e.kind) {
        case 'billing':
          error = 'The AI model needs credits to run. Add extra usage at ollama.com/settings, or ask a parent to help.';
          break;
        case 'auth':
          error = 'The AI model rejected the request (auth). Check the OLLAMA_API_KEY in .env.local.';
          break;
        case 'not_found':
          error = `The AI model "${process.env.OLLAMA_MODEL ?? 'kimi'}" is not installed. Run: ollama pull <model> (or pick an installed model in .env.local).`;
          break;
        case 'rate_limit':
          error = 'The AI model is busy right now. Please wait a moment and try again.';
          break;
        case 'network':
          error = 'Could not reach the AI model. Is Ollama running? (open the Ollama app, or check http://localhost:11434).';
          break;
        default:
          error = 'The AI model had a problem. Please try again in a moment.';
      }
      return NextResponse.json({ error, details }, { status: 502 });
    }

    // extractJson / validateSession failures, or anything else: the model ran
    // but the output was unusable — "clearer photo" is appropriate here.
    return NextResponse.json(
      {
        error: 'Could not generate the quiz. Please try again with a clearer photo.',
        details,
      },
      { status: 502 },
    );
  }
}