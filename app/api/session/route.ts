import { NextRequest, NextResponse } from 'next/server';
import { getSession, deleteSession } from '@/lib/store';
import { getSessionRecord, deleteSessionRecord } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }
  // Fast path: in-memory store (active sessions, 2h TTL).
  // The in-memory store doesn't track per-question user answers (those are
  // written to SQLite via POST /api/history/tier on tier completion). So even
  // when the session is still in memory, fetch any persisted answers from
  // SQLite so the review-answers study mode shows what the child picked for
  // tiers they've already completed. Best-effort: {} if SQLite has no record
  // yet (fresh session before any tier is finished) or on any error.
  const session = getSession(id);
  if (session) {
    let answers: Record<string, string> = {};
    try {
      const record = getSessionRecord(id);
      if (record?.answers) answers = record.answers;
    } catch {
      // best-effort — answers are non-critical
    }
    return NextResponse.json({ session, answers });
  }
  // Fallback: SQLite history (permanent; powers re-opening past quizzes).
  // This makes the in-memory TTL irrelevant for history — a session generated
  // months ago can still be re-opened from /session?id=... The record also
  // carries the per-question user answers (answers_json blob) so the
  // review-answers study mode can show what the child picked. Old (pre-feature)
  // sessions return answers: {} (the blob was NULL).
  const record = getSessionRecord(id);
  if (record) {
    return NextResponse.json({ session: record.session, answers: record.answers });
  }
  return NextResponse.json(
    { error: 'Session not found or expired' },
    { status: 404 },
  );
}

/** Delete a session by id (e.g. when the parent dismisses the review screen).
 *  Cleans BOTH the in-memory store and the SQLite history record so deleting
 *  from either endpoint removes it everywhere. Best-effort: returns 200 even
 *  if the id was already gone. The client caller is responsible for clearing
 *  localStorage (clearTierProgress) — that's browser-only. */
export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }
  deleteSession(id);
  deleteSessionRecord(id);
  return NextResponse.json({ ok: true });
}