import { NextRequest, NextResponse } from 'next/server';
import { getSession, deleteSession } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }
  const session = getSession(id);
  if (!session) {
    return NextResponse.json(
      { error: 'Session not found or expired' },
      { status: 404 },
    );
  }
  return NextResponse.json({ session });
}

/** Delete a session by id (e.g. when the parent dismisses the review screen).
 *  Best-effort: returns 200 even if the id was already gone. */
export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }
  deleteSession(id);
  return NextResponse.json({ ok: true });
}