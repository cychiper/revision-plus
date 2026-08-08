// server-only — resets on redeploy/cold start

import type { ExerciseSession } from '@/types';

const TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_ENTRIES = 100;

interface Entry {
  session: ExerciseSession;
  createdAt: number;
}

const store = new Map<string, Entry>();

/** Store a session and return its id. Evicts the oldest when full. */
export function setSession(session: ExerciseSession): string {
  const id = crypto.randomUUID();
  if (store.size >= MAX_ENTRIES) {
    // evict the single oldest entry before inserting
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, entry] of store) {
      if (entry.createdAt < oldestTime) {
        oldestTime = entry.createdAt;
        oldestKey = key;
      }
    }
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(id, { session, createdAt: Date.now() });
  return id;
}

/** Get a session by id, respecting TTL. Returns null if missing/expired. */
export function getSession(id: string): ExerciseSession | null {
  const entry = store.get(id);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > TTL_MS) {
    store.delete(id);
    return null;
  }
  return entry.session;
}

/** Delete a session by id. */
export function deleteSession(id: string): void {
  store.delete(id);
}