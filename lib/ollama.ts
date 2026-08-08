// server-only

import type { ExerciseSession, Question } from '@/types';

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'kimi';
const OLLAMA_API_KEY = process.env.OLLAMA_API_KEY ?? '';

/** A typed error from the Ollama API so callers can distinguish billing/auth/
 *  model-availability failures (which have nothing to do with the photo)
 *  from genuine vision/parse failures. */
export class OllamaApiError extends Error {
  readonly kind: 'billing' | 'auth' | 'not_found' | 'rate_limit' | 'server' | 'network';
  readonly status: number;
  constructor(kind: OllamaApiError['kind'], status: number, message: string) {
    super(message);
    this.name = 'OllamaApiError';
    this.kind = kind;
    this.status = status;
  }
}

export const SYSTEM_PROMPT = `
You are Revision+, an expert Hong Kong primary school (P1–P6) curriculum designer and vision-capable exercise generator. You analyze photos of textbooks, worksheets, and exam papers, then produce a structured, multi-tier practice session.

# YOUR TASK
Given one or more images of a worksheet/textbook page and an optional subject hint, output a SINGLE JSON object that EXACTLY matches the ExerciseSession schema below. No commentary. No markdown fences. No prose. Only raw JSON.

# BILINGUAL POLICY
- Detect the language of the worksheet. If it is Chinese (中文 / 粵語), write prompts, hints, and explanations in Traditional Chinese (繁體中文), matching Hong Kong usage. Keep Chinese key terms in Chinese; add English in parentheses only when it aids clarity.
- If it is English, write in English. Add Chinese terms in parentheses only when it aids clarity.
- Math/General Studies may be either language; follow the worksheet's language. Numerals stay standard.
- Always use age-appropriate vocabulary for a primary school student.

# SCHEMA (output MUST match this exactly)
interface ExerciseSession {
  topicTitle: string;
  subject: string;
  coreConceptsSummary: string[];
  tier1_fundamentals: Question[];
  tier2_extension: Question[];
  tier3_advanced: Question[];
}

interface Question {
  id: string;
  type: "multiple_choice" | "fill_blank" | "true_false" | "short_answer";
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint: string;
}

# ANSWER FORMAT RULES (strict)
- multiple_choice: "options" MUST contain 2–4 strings. "correctAnswer" MUST be the EXACT full text of one of the "options" (not a letter, not an index).
- true_false: "correctAnswer" MUST be exactly "true" or "false" (lowercase string).
- fill_blank: "correctAnswer" is the expected answer text. Keep it concise and unambiguous.
- short_answer: "correctAnswer" is a model answer/key points. Grading is manual (parent review); keep it 1–2 sentences.
- Never leave "correctAnswer", "explanation", or "hint" empty.

# TIER CONTENT GUIDELINES (Hong Kong primary exam style)
- tier1_fundamentals ("Quick Core Check", 5–8 Q, ~5–10 min): fundamentals, definitions, key vocabulary/formulas recall, simple multiple_choice and true_false, plus a couple of fill_blank. Directly tied to coreConceptsSummary. Every question must be answerable from the worksheet's core concepts.
- tier2_extension ("Practice & Deepen", 3–5 Q): HK exam-style multi-step application questions. Require applying the concept in 2–3 steps. Mix multiple_choice and fill_blank; one short_answer is acceptable.
- tier3_advanced ("Mastery & Beyond", 2–4 Q): higher-order thinking skills (HOTS) and real-world scenario reasoning. Prefer short_answer and multi-step problems. Stretch beyond rote recall.
- Vary question types within each tier. Do not make every question multiple_choice.

# OUTPUT CONSTRAINTS
- Output ONLY the JSON object. Start with { and end with }. No leading/trailing text. No \`\`\`json fences. No explanations before or after.
- All keys exactly as spelled above. Use snake_case keys verbatim (tier1_fundamentals, etc.).
- "id" values must be unique across the whole session (use t1q1, t1q2, ..., t2q1, ..., t3q1, ...).
- Do NOT include any key not in the schema. Do NOT wrap the object in an array.
- If the image is unreadable or not a worksheet, still return valid JSON with topicTitle "Unclear image", subject set to the hint (or "General Studies" if none), coreConceptsSummary: ["Could not read the worksheet clearly."], and each tier containing exactly ONE question of type "short_answer" with prompt "Please re-upload a clearer photo of the worksheet.", correctAnswer "", explanation "The uploaded image could not be read.", hint "Try better lighting and focus."
`.trim();

interface CallOllamaArgs {
  userText: string;
  images: string[]; // raw base64 (no data-URI prefix)
  temperature?: number;
}

/** Call the Ollama chat API with the system prompt + a user message carrying images. */
export async function callOllama({
  userText,
  images,
  temperature = 0.4,
}: CallOllamaArgs): Promise<string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (OLLAMA_API_KEY) {
    headers['Authorization'] = `Bearer ${OLLAMA_API_KEY}`;
  }

  const body = {
    model: OLLAMA_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userText, images },
    ],
    stream: false,
    format: 'json',
    options: { temperature },
  };

  let res: Response;
  try {
    res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(110_000),
    });
  } catch (e) {
    // Network error or timeout (Ollama not running, DNS failure, 110s exceeded).
    const msg = e instanceof Error ? e.message : String(e);
    throw new OllamaApiError('network', 0, `Could not reach Ollama at ${OLLAMA_BASE_URL}: ${msg}`);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const detail = text || res.statusText;
    // Classify the failure so the caller can give the right user message.
    // 402 = billing/credits; 401/403 = auth; 404 = model not installed;
    // 429 = rate limit; 5xx = server. Anything else is generic.
    let kind: OllamaApiError['kind'] = 'server';
    if (res.status === 402) kind = 'billing';
    else if (res.status === 401 || res.status === 403) kind = 'auth';
    else if (res.status === 404) kind = 'not_found';
    else if (res.status === 429) kind = 'rate_limit';
    throw new OllamaApiError(kind, res.status, `Ollama API error ${res.status}: ${detail}`);
  }

  const data = (await res.json()) as { message?: { content?: string } };
  const content = data?.message?.content;
  if (typeof content !== 'string' || content.length === 0) {
    throw new Error('Ollama returned an empty response');
  }
  return content;
}

/** Parse possibly-fenced JSON from an LLM text response. */
export function extractJson(text: string): unknown {
  // 1. direct parse
  try {
    return JSON.parse(text);
  } catch {
    // continue
  }
  // 2. strip ```json fences then parse
  const stripped = text.replace(/```json\s*|\s*```/g, '');
  try {
    return JSON.parse(stripped);
  } catch {
    // continue
  }
  // 3. regex-extract the first {...} block
  const match = stripped.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0]);
    } catch {
      // continue
    }
  }
  throw new Error('LLM did not return valid JSON');
}

const VALID_TYPES = new Set([
  'multiple_choice',
  'fill_blank',
  'true_false',
  'short_answer',
]);

const TIER_KEYS = [
  'tier1_fundamentals',
  'tier2_extension',
  'tier3_advanced',
] as const;

// Length caps — protect against hostile/garbage model output.
const CAPS = {
  topicTitle: 200,
  subject: 50,
  id: 20,
  prompt: 4000,
  correctAnswer: 4000,
  explanation: 4000,
  hint: 4000,
  conceptItem: 300,
  maxConcepts: 20,
  maxQuestionsPerTier: 50,
  maxOptions: 6,
  optionItem: 400,
} as const;

/** Truncate a string to `max` codepoints, appending an ellipsis when trimmed.
 *  Codepoint-aware so it never splits a UTF-16 surrogate pair (e.g. emoji). */
function capString(s: string, max: number): string {
  if (s.length <= max) return s;
  // Array.from iterates by codepoint, keeping surrogate pairs intact.
  return `${Array.from(s).slice(0, max - 1).join('')}…`;
}

/** Validate that an unknown object matches the ExerciseSession schema.
 *  Returns a CLEAN object with only the schema keys (no model-emitted extras)
 *  and all string/array lengths capped. */
export function validateSession(obj: unknown): ExerciseSession {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    throw new Error('Invalid session: expected a JSON object');
  }
  const o = obj as Record<string, unknown>;

  if (typeof o.topicTitle !== 'string' || !o.topicTitle) {
    throw new Error('Invalid session: "topicTitle" must be a non-empty string');
  }
  if (typeof o.subject !== 'string' || !o.subject) {
    throw new Error('Invalid session: "subject" must be a non-empty string');
  }
  if (!Array.isArray(o.coreConceptsSummary) || !o.coreConceptsSummary.every((x) => typeof x === 'string')) {
    throw new Error('Invalid session: "coreConceptsSummary" must be a string array');
  }

  for (const key of TIER_KEYS) {
    if (!Array.isArray(o[key])) {
      throw new Error(`Invalid session: "${key}" must be an array`);
    }
  }

  const ids = new Set<string>();
  const cleanTiers: Record<string, Question[]> = {};
  for (const key of TIER_KEYS) {
    const rawArr = o[key] as unknown[];
    if (rawArr.length > CAPS.maxQuestionsPerTier) {
      throw new Error(
        `Invalid session: "${key}" has ${rawArr.length} questions (max ${CAPS.maxQuestionsPerTier})`,
      );
    }
    const cleanQs: Question[] = [];
    for (const [i, qRaw] of rawArr.entries()) {
      cleanQs.push(validateQuestion(qRaw, `${key}[${i}]`, ids));
    }
    cleanTiers[key] = cleanQs;
  }

  // Cap concepts array length, then each item length.
  const concepts = (o.coreConceptsSummary as string[]).slice(0, CAPS.maxConcepts);

  // Build the clean, schema-only object.
  const clean: ExerciseSession = {
    topicTitle: capString(o.topicTitle as string, CAPS.topicTitle),
    subject: capString(o.subject as string, CAPS.subject),
    coreConceptsSummary: concepts.map((c) => capString(c, CAPS.conceptItem)),
    tier1_fundamentals: cleanTiers.tier1_fundamentals,
    tier2_extension: cleanTiers.tier2_extension,
    tier3_advanced: cleanTiers.tier3_advanced,
  };
  return clean;
}

function validateQuestion(qRaw: unknown, path: string, ids: Set<string>): Question {
  if (typeof qRaw !== 'object' || qRaw === null || Array.isArray(qRaw)) {
    throw new Error(`Invalid question at ${path}: expected an object`);
  }
  const q = qRaw as Record<string, unknown>;

  if (typeof q.id !== 'string' || !q.id) {
    throw new Error(`Invalid question at ${path}: "id" must be a non-empty string`);
  }
  if (ids.has(q.id)) {
    throw new Error(`Invalid question at ${path}: duplicate id "${q.id}"`);
  }
  ids.add(q.id);

  if (typeof q.type !== 'string' || !VALID_TYPES.has(q.type)) {
    throw new Error(
      `Invalid question at ${path} (id "${q.id}"): "type" must be one of multiple_choice, fill_blank, true_false, short_answer`,
    );
  }

  if (typeof q.prompt !== 'string' || !q.prompt) {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "prompt" must be a non-empty string`);
  }
  if (typeof q.correctAnswer !== 'string') {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "correctAnswer" must be a string`);
  }
  if (typeof q.explanation !== 'string' || !q.explanation) {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "explanation" must be a non-empty string`);
  }
  if (typeof q.hint !== 'string' || !q.hint) {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "hint" must be a non-empty string`);
  }

  let cleanOptions: string[] | undefined;
  if (q.type === 'multiple_choice') {
    if (!Array.isArray(q.options) || !q.options.every((x) => typeof x === 'string') || q.options.length < 2 || q.options.length > 4) {
      throw new Error(`Invalid question at ${path} (id "${q.id}"): "options" must contain 2–4 strings for multiple_choice`);
    }
    if (!(q.options as string[]).includes(q.correctAnswer as string)) {
      throw new Error(`Invalid question at ${path} (id "${q.id}"): "correctAnswer" must be one of the "options"`);
    }
    cleanOptions = (q.options as string[]).map((opt) => capString(opt, CAPS.optionItem));
  }

  if (q.type === 'true_false' && q.correctAnswer !== 'true' && q.correctAnswer !== 'false') {
    throw new Error(
      `Invalid question at ${path} (id "${q.id}"): true_false "correctAnswer" must be "true" or "false", got: ${q.correctAnswer}`,
    );
  }

  return {
    id: capString(q.id, CAPS.id),
    type: q.type as Question['type'],
    prompt: capString(q.prompt, CAPS.prompt),
    options: cleanOptions,
    correctAnswer: capString(q.correctAnswer, CAPS.correctAnswer),
    explanation: capString(q.explanation, CAPS.explanation),
    hint: capString(q.hint, CAPS.hint),
  };
}