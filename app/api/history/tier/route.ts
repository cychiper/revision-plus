import { NextRequest, NextResponse } from 'next/server';
import { recordTierCompletion } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Record a tier's completion into the SQLite history. Fire-and-forget from the
 * client's perspective — history is best-effort and must never block the quiz.
 * Returns 200 even if the session row is missing (recordTierCompletion no-ops).
 *
 * Optional `answers` (a `Record<string, string>` of questionId → user answer
 * for the completed tier) is persisted into the session's `answers_json` blob
 * so the review-answers study mode can show what the child picked. Best-effort:
 * if absent or malformed, the tier score is still recorded and we return 200.
 */
export async function POST(req: NextRequest) {
  let body: {
    sessionId?: unknown;
    tier?: unknown;
    stars?: unknown;
    score?: unknown;
    total?: unknown;
    reviewed?: unknown;
    answers?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { sessionId, tier, stars, score, total, reviewed, answers } = body;
  if (typeof sessionId !== 'string' || !sessionId) {
    return NextResponse.json({ error: 'Missing sessionId' }, { status: 400 });
  }
  if (tier !== 1 && tier !== 2 && tier !== 3) {
    return NextResponse.json({ error: 'tier must be 1, 2, or 3' }, { status: 400 });
  }
  if (
    typeof stars !== 'number' ||
    typeof score !== 'number' ||
    typeof total !== 'number' ||
    typeof reviewed !== 'number'
  ) {
    return NextResponse.json(
      { error: 'stars, score, total, reviewed must be numbers' },
      { status: 400 },
    );
  }

  // Validate answers (best-effort): if present, must be an object whose values
  // are strings. Coerce into Record<string, string>; on any mismatch, drop it
  // (the tier score is the critical part — answers are additive).
  let validAnswers: Record<string, string> | undefined;
  if (answers !== undefined && answers !== null) {
    if (typeof answers === 'object' && !Array.isArray(answers)) {
      const coerced: Record<string, string> = {};
      let ok = true;
      for (const [k, v] of Object.entries(
        answers as Record<string, unknown>,
      )) {
        if (typeof v === 'string') {
          coerced[k] = v;
        } else {
          ok = false;
          break;
        }
      }
      if (ok) validAnswers = coerced;
    }
    // if invalid, validAnswers stays undefined → answers dropped, request continues
  }

  // recordTierCompletion never throws (best-effort, no-op if row missing).
  recordTierCompletion(sessionId, tier, stars, score, total, reviewed, validAnswers);
  return NextResponse.json({ ok: true });
}