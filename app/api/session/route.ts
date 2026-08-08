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
  const session = getSession(id);
  if (session) {
    return NextResponse.json({ session });
  }
  // Fallback: SQLite history (permanent; powers re-opening past quizzes).
  // This makes the in-memory TTL irrelevant for history — a session generated
  // months ago can still be re-opened from /session?id=...
  const record = getSessionRecord(id);
  if (record) {
    return NextResponse.json({ session: record.session });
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