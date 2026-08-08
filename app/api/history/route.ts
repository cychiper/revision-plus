import { NextRequest, NextResponse } from 'next/server';
import { listSessions, deleteSessionRecord } from '@/lib/db';
import { deleteSession } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/history[?limit=50] → { sessions: HistoryEntry[] } */
export async function GET(req: NextRequest) {
  const limitParam = req.nextUrl.searchParams.get('limit');
  let limit = 50;
  if (limitParam !== null) {
    const parsed = Number(limitParam);
    if (Number.isFinite(parsed) && parsed > 0) {
      limit = Math.min(Math.floor(parsed), 200); // cap at 200
    }
  }
  // listSessions never throws (returns [] on error).
  const sessions = listSessions(limit);
  return NextResponse.json({ sessions });
}

/**
 * DELETE /api/history[?id=...]  (or body { id })
 * Removes the session from BOTH SQLite history and the in-memory store.
 * The caller (client) is responsible for clearing localStorage via
 * clearTierProgress(id). Returns 200 always for idempotency.
 */
export async function DELETE(req: NextRequest) {
  // Prefer query param; fall back to JSON body.
  let id = req.nextUrl.searchParams.get('id');
  if (!id) {
    try {
      const body = (await req.json()) as { id?: string };
      if (typeof body.id === 'string') id = body.id;
    } catch {
      // no body or invalid JSON — id stays null
    }
  }
  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }
  // Clean both stores. Both are best-effort / no-op-if-absent.
  deleteSessionRecord(id);
  deleteSession(id);
  return NextResponse.json({ ok: true });
}