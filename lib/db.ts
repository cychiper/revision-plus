// server-only — SQLite persistence layer for session history.
// Do NOT import this from client components (it uses 'better-sqlite3', a native
// Node module). It is only safe to import from Route Handlers / Server
// Components, which run on the Node.js runtime.

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type { ExerciseSession, HistoryEntry, TierOutcome } from '@/types';

const DB_PATH = process.env.REVISION_PLUS_DB ?? '.revision-plus/history.db';

// Module-level singleton — open once, reuse across hot-reloads in dev.
// In Next dev, module-level state can reset on full reloads; that's fine
// (the DB persists on disk; only the connection handle reopens).
let _db: Database.Database | null = null;

function db(): Database.Database {
  if (_db) return _db;
  // ensure the directory exists
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const conn = new Database(DB_PATH);
  conn.pragma('journal_mode = WAL'); // safer concurrent reads
  conn.pragma('foreign_keys = ON');
  initSchema(conn);
  _db = conn;
  return conn;
}

function initSchema(conn: Database.Database): void {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      topic_title TEXT NOT NULL,
      subject TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      session_json TEXT NOT NULL,
      tier1_stars INTEGER,
      tier1_score INTEGER,
      tier1_total INTEGER,
      tier1_reviewed INTEGER,
      tier1_completed_at INTEGER,
      tier2_stars INTEGER,
      tier2_score INTEGER,
      tier2_total INTEGER,
      tier2_reviewed INTEGER,
      tier2_completed_at INTEGER,
      tier3_stars INTEGER,
      tier3_score INTEGER,
      tier3_total INTEGER,
      tier3_reviewed INTEGER,
      tier3_completed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON sessions(created_at DESC);
  `);
  // Additive column for per-question user answers (idempotent — throws
  // "duplicate column name" if already present). SQLite has no IF NOT EXISTS
  // on ALTER TABLE ADD COLUMN, so we catch the duplicate error and ignore it.
  // The column is added to existing tables without a separate migration.
  // answers_json holds a single JSON blob: Record<questionId, string> merged
  // across all tiers for one session. NULL for old (pre-feature) sessions.
  tryAddColumn(conn, 'answers_json', 'TEXT');
}

/** Idempotent ALTER TABLE ADD COLUMN — silently no-ops if the column exists. */
function tryAddColumn(conn: Database.Database, column: string, type: string): void {
  try {
    conn.exec(`ALTER TABLE sessions ADD COLUMN ${column} ${type}`);
  } catch {
    // "duplicate column name" — already added; ignore. (SQLite doesn't support
    // IF NOT EXISTS on ALTER TABLE ADD COLUMN.)
  }
}

/** Row shape as read from SQLite (all tier columns nullable until completed). */
interface SessionRow {
  id: string;
  topic_title: string;
  subject: string;
  created_at: number;
  session_json: string;
  tier1_stars: number | null;
  tier1_score: number | null;
  tier1_total: number | null;
  tier1_reviewed: number | null;
  tier1_completed_at: number | null;
  tier2_stars: number | null;
  tier2_score: number | null;
  tier2_total: number | null;
  tier2_reviewed: number | null;
  tier2_completed_at: number | null;
  tier3_stars: number | null;
  tier3_score: number | null;
  tier3_total: number | null;
  tier3_reviewed: number | null;
  tier3_completed_at: number | null;
}

/** Build a TierOutcome from a row's per-tier columns. */
function toTierOutcome(
  stars: number | null,
  score: number | null,
  total: number | null,
  reviewed: number | null,
  completedAt: number | null,
): TierOutcome {
  // completed iff completedAt is set
  if (completedAt === null) {
    return { stars: null, score: 0, total: 0, reviewed: 0, completedAt: null };
  }
  return {
    stars: stars,
    score: score ?? 0,
    total: total ?? 0,
    reviewed: reviewed ?? 0,
    completedAt,
  };
}

/** Convert a row into the summary shape used by the dashboard list. */
function rowToEntry(row: SessionRow): HistoryEntry {
  const tier1 = toTierOutcome(
    row.tier1_stars,
    row.tier1_score,
    row.tier1_total,
    row.tier1_reviewed,
    row.tier1_completed_at,
  );
  const tier2 = toTierOutcome(
    row.tier2_stars,
    row.tier2_score,
    row.tier2_total,
    row.tier2_reviewed,
    row.tier2_completed_at,
  );
  const tier3 = toTierOutcome(
    row.tier3_stars,
    row.tier3_score,
    row.tier3_total,
    row.tier3_reviewed,
    row.tier3_completed_at,
  );
  const tiers = [tier1, tier2, tier3];
  const completedTiers = tiers.filter((t) => t.completedAt !== null).length;
  const starsList = tiers
    .filter((t) => t.completedAt !== null)
    .map((t) => t.stars ?? 0);
  const bestStars = starsList.length > 0 ? Math.max(...starsList) : null;
  return {
    id: row.id,
    topicTitle: row.topic_title,
    subject: row.subject,
    createdAt: row.created_at,
    completedTiers,
    bestStars,
    tier1,
    tier2,
    tier3,
  };
}

/**
 * INSERT a session row with nulls for all tier scores (filled in as the child
 * completes tiers). Uses `INSERT OR REPLACE` so a re-generate with the same id
 * (shouldn't happen, but safe) doesn't duplicate. Never throws — best-effort.
 */
export function saveSessionRecord(id: string, session: ExerciseSession): void {
  try {
    const conn = db();
    const stmt = conn.prepare(`
      INSERT OR REPLACE INTO sessions (
        id, topic_title, subject, created_at, session_json,
        tier1_stars, tier1_score, tier1_total, tier1_reviewed, tier1_completed_at,
        tier2_stars, tier2_score, tier2_total, tier2_reviewed, tier2_completed_at,
        tier3_stars, tier3_score, tier3_total, tier3_reviewed, tier3_completed_at
      ) VALUES (
        @id, @topic_title, @subject, @created_at, @session_json,
        NULL, NULL, NULL, NULL, NULL,
        NULL, NULL, NULL, NULL, NULL,
        NULL, NULL, NULL, NULL, NULL
      )
    `);
    stmt.run({
      id,
      topic_title: session.topicTitle,
      subject: session.subject,
      created_at: Date.now(),
      session_json: JSON.stringify(session),
    });
  } catch (e) {
    console.error('[db] saveSessionRecord failed:', e);
  }
}

/**
 * UPDATE a tier's columns + `<tier>_completed_at = Date.now()` for the given
 * session id. If the session row doesn't exist (e.g. it was deleted), this is
 * a no-op (doesn't throw). Never throws — best-effort.
 *
 * When `answers` is provided, the per-question answers for the completed tier
 * are MERGED into the session's `answers_json` blob (one blob per session,
 * across all tiers — re-taking a tier overwrites that tier's entries without
 * losing other tiers' answers). `answers` is optional for backward
 * compatibility with old callers.
 */
export function recordTierCompletion(
  id: string,
  tier: 1 | 2 | 3,
  stars: number,
  score: number,
  total: number,
  reviewed: number,
  answers?: Record<string, string>,
): void {
  try {
    const conn = db();
    const t = tier as 1 | 2 | 3;
    const stmt = conn.prepare(`
      UPDATE sessions
      SET
        tier${t}_stars = @stars,
        tier${t}_score = @score,
        tier${t}_total = @total,
        tier${t}_reviewed = @reviewed,
        tier${t}_completed_at = @completed_at
      WHERE id = @id
    `);
    stmt.run({
      id,
      stars,
      score,
      total,
      reviewed,
      completed_at: Date.now(),
    });

    // Merge this tier's answers into the session-wide answers_json blob.
    // Read-modify-write is safe here: better-sqlite3 is synchronous and the
    // app is single-process. Old (pre-feature) rows have NULL answers_json —
    // treated as an empty object on first merge.
    if (answers) {
      try {
        const existing = conn
          .prepare('SELECT answers_json FROM sessions WHERE id = @id')
          .get({ id }) as { answers_json: string | null } | undefined;
        let merged: Record<string, string> = {};
        if (existing?.answers_json) {
          try {
            merged = JSON.parse(existing.answers_json) as Record<string, string>;
          } catch {
            // corrupt blob — start fresh rather than losing the tier's answers
            merged = {};
          }
        }
        merged = { ...merged, ...answers };
        conn
          .prepare('UPDATE sessions SET answers_json = @json WHERE id = @id')
          .run({ id, json: JSON.stringify(merged) });
      } catch (e) {
        console.error('[db] answers_json merge failed:', e);
      }
    }
  } catch (e) {
    console.error('[db] recordTierCompletion failed:', e);
  }
}

/**
 * SELECT the most recent `limit` sessions, ordered by `created_at DESC`,
 * WITHOUT the full `session_json` (to keep the list payload small). Returns
 * the metadata columns + computed `completedTiers` and `bestStars`. Never
 * throws — on error returns [].
 */
export function listSessions(limit = 50): HistoryEntry[] {
  try {
    const conn = db();
    const stmt = conn.prepare(`
      SELECT
        id, topic_title, subject, created_at,
        tier1_stars, tier1_score, tier1_total, tier1_reviewed, tier1_completed_at,
        tier2_stars, tier2_score, tier2_total, tier2_reviewed, tier2_completed_at,
        tier3_stars, tier3_score, tier3_total, tier3_reviewed, tier3_completed_at
      FROM sessions
      ORDER BY created_at DESC
      LIMIT @limit
    `);
    const rows = stmt.all({ limit }) as SessionRow[];
    return rows.map(rowToEntry);
  } catch (e) {
    console.error('[db] listSessions failed:', e);
    return [];
  }
}

/**
 * SELECT the full row including `session_json` and `answers_json`, parse the
 * session back to an ExerciseSession and the answers blob back to a
 * `Record<string, string>`. Returns null if not found (or on parse error for
 * the session). `answers` is `{}` when `answers_json` is NULL or unparseable
 * (old sessions predating per-question answer persistence show no user
 * answers in review). This lets a parent re-open a past quiz from history.
 * Never throws.
 */
export function getSessionRecord(
  id: string,
): { session: ExerciseSession; answers: Record<string, string> } | null {
  try {
    const conn = db();
    const stmt = conn.prepare(`
      SELECT session_json, answers_json FROM sessions WHERE id = @id
    `);
    const row = stmt.get({ id }) as
      | { session_json: string; answers_json: string | null }
      | undefined;
    if (!row) return null;
    const parsed = JSON.parse(row.session_json) as ExerciseSession;
    let answers: Record<string, string> = {};
    if (row.answers_json) {
      try {
        const a = JSON.parse(row.answers_json);
        if (a && typeof a === 'object') answers = a as Record<string, string>;
      } catch {
        // corrupt blob — treat as no answers recorded
        answers = {};
      }
    }
    return { session: parsed, answers };
  } catch (e) {
    console.error('[db] getSessionRecord failed:', e);
    return null;
  }
}

/** DELETE the row. No-op if absent. Never throws — best-effort. */
export function deleteSessionRecord(id: string): void {
  try {
    const conn = db();
    conn.prepare(`DELETE FROM sessions WHERE id = @id`).run({ id });
  } catch (e) {
    console.error('[db] deleteSessionRecord failed:', e);
  }
}