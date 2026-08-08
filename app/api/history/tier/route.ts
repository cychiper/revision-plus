import { NextRequest, NextResponse } from 'next/server';
import { recordTierCompletion } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Record a tier's completion into the SQLite history. Fire-and-forget from the
 * client's perspective — history is best-effort and must never block the quiz.
 * Returns 200 even if the session row is missing (recordTierCompletion no-ops).
 */
export async function POST(req: NextRequest) {
  let body: {
    sessionId?: unknown;
    tier?: unknown;
    stars?: unknown;
    score?: unknown;
    total?: unknown;
    reviewed?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { sessionId, tier, stars, score, total, reviewed } = body;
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

  // recordTierCompletion never throws (best-effort, no-op if row missing).
  recordTierCompletion(sessionId, tier, stars, score, total, reviewed);
  return NextResponse.json({ ok: true });
}