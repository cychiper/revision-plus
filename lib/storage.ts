// browser-only — call from client components (no 'use client' directive)

import type { TierKey } from '@/types';

const KEY = 'revisionplus:progress';

export interface TierProgress {
  stars: number;
  score: number;
  total: number;
  reviewed: number;
  completedAt: number;
}

export type SessionProgress = Partial<Record<TierKey, TierProgress>>;

type ProgressMap = Record<string, SessionProgress>;

/** Read the whole progress map. Returns {} on any error (private mode etc). */
function readAll(): ProgressMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ProgressMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Write the whole progress map. Swallows errors (Safari private mode throws). */
function writeAll(map: ProgressMap): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // storage unavailable or full — progress is best-effort, not critical
  }
}

/** Persist a tier's completion for a session. Best-effort; never throws. */
export function saveTierProgress(
  sessionId: string,
  tier: TierKey,
  data: TierProgress,
): void {
  if (typeof window === 'undefined') return;
  const map = readAll();
  const existing = map[sessionId] ?? {};
  map[sessionId] = { ...existing, [tier]: data };
  writeAll(map);
}

/** Get all tier progress for a session ({} if none / unavailable). */
export function getTierProgress(sessionId: string): SessionProgress {
  if (typeof window === 'undefined') return {};
  return readAll()[sessionId] ?? {};
}

/** Clear all stored tier progress for a session (best-effort; never throws). */
export function clearTierProgress(sessionId: string): void {
  if (typeof window === 'undefined') return;
  const map = readAll();
  if (!(sessionId in map)) return;
  delete map[sessionId];
  writeAll(map);
}