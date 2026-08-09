'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  GraduationCap,
  AlertTriangle,
  X,
  Star,
  Trash2,
  RotateCcw,
  BookOpen,
  History as HistoryIcon,
  RefreshCw,
} from 'lucide-react';
import UploadZone from '@/components/UploadZone';
import Pip from '@/components/Pip';
import { clearTierProgress } from '@/lib/storage';
import { getSessionAdvice, TIER_ICONS, TIER_LABELS } from '@/lib/advice';
import type { HistoryEntry, Subject, TierOutcome } from '@/types';

const SUBJECTS: Subject[] = ['Mathematics', 'General Studies', 'English', 'Chinese', 'Science'];

const STAGED_TEXT = [
  'Looking at your worksheet… 🔍',
  'Finding the important bits…',
  'Turning it into a quiz… ✨',
];

/** Tier color utility classes for the history-card TierMini rows. The
 *  *-foreground tokens are AA on cream; fill colors used for the small
 *  label only (color never the sole signal — icon + label accompany). */
const TIER_TEXT: Record<1 | 2 | 3, string> = {
  1: 'text-tier1',
  2: 'text-tier2-foreground',
  3: 'text-tier3-foreground',
};

/** Small relative-time formatter — no date library.
 *  "just now" | "5 min ago" | "3 days ago" | "on Aug 8" */
function formatRelativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} ${day === 1 ? 'day' : 'days'} ago`;
  // Beyond a week: "on Aug 8" (short month + day, no leading zero on day)
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `on ${months[d.getMonth()]} ${d.getDate()}`;
}

/** Three small stars, filled/outline based on `stars`; dimmed if not
 *  completed. Each star pops in on mount, staggered (spring); reduced
 *  motion: fade in. */
function StarRow({ stars, completed }: { stars: number | null; completed: boolean }) {
  const reduceMotion = useReducedMotion();
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden>
      {[1, 2, 3].map((n) => {
        const filled = stars !== null && stars >= n;
        return (
          <motion.span
            key={n}
            initial={reduceMotion ? { opacity: 0 } : { scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.2 }
                : { delay: n * 0.08, type: 'spring', stiffness: 320, damping: 14 }
            }
            style={{ display: 'inline-flex' }}
          >
            <Star
              className={[
                'h-3.5 w-3.5',
                filled ? 'text-warning' : 'text-muted-foreground/40',
                completed ? '' : 'opacity-40',
              ].join(' ')}
              fill={filled ? 'currentColor' : 'none'}
              strokeWidth={2}
            />
          </motion.span>
        );
      })}
    </span>
  );
}

/** Per-tier compact row: icon + label + stars + (completed? score or "—").
 *  Label is tier-colored and prefixed with the journey icon (color never
 *  the sole signal — icon + text accompany). */
function TierMini({ tier, outcome }: { tier: 1 | 2 | 3; outcome: TierOutcome }) {
  const completed = outcome.completedAt !== null;
  return (
    <div className="flex items-center gap-2">
      <span className={`w-16 shrink-0 text-xs font-semibold ${TIER_TEXT[tier]}`}>
        {TIER_ICONS[tier]} {TIER_LABELS[tier]}
      </span>
      <StarRow stars={outcome.stars} completed={completed} />
      <span className="text-xs text-muted-foreground">
        {completed ? `${outcome.score}/${outcome.total}` : '—'}
      </span>
    </div>
  );
}

/** One history card. */
function HistoryCard({
  entry,
  onDelete,
  onReopen,
  onReview,
}: {
  entry: HistoryEntry;
  onDelete: (id: string) => void;
  onReopen: (id: string) => void;
  onReview: (id: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  const advice = getSessionAdvice(entry);
  const [revealed, setRevealed] = useState(false);

  return (
    <motion.li
      layout
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, transition: { duration: 0.18 } }}
      whileHover={reduceMotion ? undefined : { y: -2 }}
      className="flex flex-col gap-3 rounded-3xl bg-surface p-4 shadow-soft ring-1 ring-border hover:shadow-soft-lg"
    >
      {/* Header: title + delete */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold text-foreground" title={entry.topicTitle}>
            {entry.topicTitle}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
              {entry.subject}
            </span>
            <span>{formatRelativeTime(entry.createdAt)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDelete(entry.id)}
          aria-label="Delete this session"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted-foreground ring-1 ring-border transition-colors hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* Tier outcomes — tier-colored labels + journey icons */}
      <div className="flex flex-col gap-1.5">
        <TierMini tier={1} outcome={entry.tier1} />
        <TierMini tier={2} outcome={entry.tier2} />
        <TierMini tier={3} outcome={entry.tier3} />
      </div>

      {/* Advice overall snippet */}
      <p className="text-sm text-muted-foreground">{advice.overall}</p>

      {/* Two actions: Review answers (study mode, primary) + Try again (secondary) */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => onReview(entry.id)}
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <BookOpen className="h-4 w-4" aria-hidden />
          Review answers
        </button>
        <button
          type="button"
          onClick={() => onReopen(entry.id)}
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary/10 px-4 text-base font-semibold text-primary ring-1 ring-primary/30 transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <RotateCcw className="h-4 w-4" aria-hidden />
          Try again 🔄
        </button>
      </div>

      {/* Details: native <details>, accessible, no JS for toggle */}
      <details className="text-sm" onToggle={(e) => setRevealed((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
          {revealed ? 'Hide details' : 'View learning advice'}
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          {advice.strengths.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Strengths</p>
              <ul className="mt-0.5 flex flex-col gap-0.5 text-foreground">
                {advice.strengths.map((s, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-success" aria-hidden>•</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {advice.focusAreas.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Focus next</p>
              <ul className="mt-0.5 flex flex-col gap-0.5 text-foreground">
                {advice.focusAreas.map((s, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-warning" aria-hidden>•</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Next steps</p>
            <ul className="mt-0.5 flex flex-col gap-0.5 text-foreground">
              {advice.nextSteps.map((s, i) => (
                <li key={i} className="flex gap-1.5">
                  <span className="text-primary" aria-hidden>•</span>
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </motion.li>
  );
}

/** Skeleton placeholder cards while history loads. */
function HistorySkeleton() {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex flex-col gap-3 rounded-3xl bg-surface p-4 shadow-soft ring-1 ring-border">
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
          <div className="mt-1 h-3 w-full animate-pulse rounded bg-muted" />
          <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
          <div className="mt-2 h-10 w-full animate-pulse rounded-2xl bg-muted" />
        </li>
      ))}
    </ul>
  );
}

export default function HomePage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [subject, setSubject] = useState<Subject>('Mathematics');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState(0);
  const [prevGenerating, setPrevGenerating] = useState(false);

  // History state
  const [history, setHistory] = useState<HistoryEntry[] | null>(null); // null = loading
  const [historyError, setHistoryError] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fetchedRef = useRef(false);

  // Reset staged text when generating flips on (render-time adjustment)
  if (generating !== prevGenerating) {
    setPrevGenerating(generating);
    if (generating) setStage(0);
  }

  // Cycle staged status text while generating
  useEffect(() => {
    if (!generating) return;
    const t = setInterval(() => {
      setStage((s) => (s + 1) % STAGED_TEXT.length);
    }, 2500);
    return () => clearInterval(t);
  }, [generating]);

  /** Fetch the history list from the server. */
  const refreshHistory = useCallback(async () => {
    setHistoryError(false);
    try {
      const res = await fetch('/api/history', { cache: 'no-store' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = (await res.json()) as { sessions?: HistoryEntry[] };
      setHistory(Array.isArray(data.sessions) ? data.sessions : []);
    } catch {
      setHistoryError(true);
      setHistory([]);
    }
  }, []);

  // Fetch history on mount (once). Also refetch when the tab regains focus
  // (covers returning from /review or /session).
  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    const onFocus = () => void refreshHistory();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshHistory]);

  const handleGenerated = useCallback(
    (id: string) => {
      setGenerating(false);
      router.push(`/review?id=${encodeURIComponent(id)}`);
    },
    [router],
  );

  const handleError = useCallback((msg: string) => {
    setGenerating(false);
    setError(msg);
  }, []);

  /** Re-open a past quiz — the session page hydrates via /api/session?id=
   *  which falls back to SQLite when the in-memory copy has expired. */
  const handleReopen = useCallback(
    (id: string) => {
      router.push(`/session?id=${encodeURIComponent(id)}`);
    },
    [router],
  );

  /** Review all answers (study mode) — shows every question across all 3
   *  tiers with correct answers + explanations on one scrollable page. */
  const handleReview = useCallback(
    (id: string) => {
      router.push(`/review-answers?id=${encodeURIComponent(id)}`);
    },
    [router],
  );

  /** Delete a history entry: confirm → DELETE both stores → clear
   *  localStorage → animate the card out. Restores the card if the server
   *  write fails (so the user can retry). */
  const handleDelete = useCallback(
    async (id: string) => {
      if (deletingId) return; // a delete is already in flight
      if (typeof window !== 'undefined') {
        const ok = window.confirm('Delete this session? This can\u2019t be undone.');
        if (!ok) return;
      }
      setDeletingId(id);
      // Snapshot for restore-on-failure.
      const snapshot = history;
      // Optimistically remove the card + clear localStorage on this device.
      clearTierProgress(id);
      setHistory((prev) => (prev ? prev.filter((e) => e.id !== id) : prev));
      try {
        const res = await fetch(`/api/history?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok) throw new Error(`status ${res.status}`);
      } catch {
        // Restore the card so the user can retry; best-effort history.
        setHistory(snapshot);
      } finally {
        setDeletingId(null);
      }
    },
    [deletingId, history],
  );

  const hasHistory = (history?.length ?? 0) > 0;

  return (
    <main className="container-app flex min-h-dvh flex-col gap-6 py-6 sm:py-10">
      {/* Header */}
      <header className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <GraduationCap className="h-7 w-7" aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Revision+
          </h1>
          <p className="text-sm text-muted-foreground">
            HK primary exam revision from your worksheets
          </p>
        </div>
      </header>

      {/* Subject selector */}
      <section aria-label="Choose a subject">
        <p className="mb-2 text-sm font-semibold text-muted-foreground">Subject</p>
        <div role="radiogroup" aria-label="Subject" className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {SUBJECTS.map((s) => {
            const active = subject === s;
            return (
              <motion.button
                key={s}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSubject(s)}
                whileHover={reduceMotion ? undefined : { scale: 1.03, rotate: -1 }}
                whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 18 }}
                className={[
                  'min-h-12 rounded-2xl text-base font-semibold transition-colors md:text-lg',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                  active
                    ? 'bg-primary text-primary-foreground ring-2 ring-primary'
                    : 'bg-muted text-foreground ring-1 ring-border hover:bg-muted/70',
                ].join(' ')}
              >
                {s}
              </motion.button>
            );
          })}
        </div>
        {subject === 'Science' && (
          <p className="mt-2 text-xs text-muted-foreground">
            小學科學科 — Hong Kong Primary Science (P1–P6)
          </p>
        )}
      </section>

      {/* Hero (empty state) — Pip the Fox idle, md */}
      <section className="mb-1">
        <div className="flex items-start gap-3">
          <Pip state="idle" size="md" className="mt-1 shrink-0" />
          <div>
            <h2 className="text-xl font-bold text-foreground sm:text-2xl">
              Turn a worksheet into a quiz — in 2 minutes! 📸
            </h2>
            <p className="mt-1 text-base text-muted-foreground">
              Snap a photo of your worksheet. We&apos;ll read it and build 3 levels of practice for you.
            </p>
          </div>
        </div>
      </section>

      {/* Upload zone */}
      <section aria-label="Upload worksheets">
        <UploadZone
          subject={subject}
          onGenerated={handleGenerated}
          onError={handleError}
        />
      </section>

      {/* Error card */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            role="alert"
            className="flex flex-col gap-3 rounded-3xl bg-danger/10 p-5 shadow-soft ring-1 ring-danger/30"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
              <div className="min-w-0">
                <p className="font-semibold text-danger">Couldn&apos;t build the quiz</p>
                {/* The real, actionable message from the API route
                    (e.g. "The AI model needs credits…" — NOT a generic
                    "clearer photo" nudge, which is misleading when the
                    real issue is billing/auth/model availability). */}
                <p className="text-sm text-danger">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-background text-base font-semibold text-danger ring-1 ring-danger/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <X className="h-5 w-5" aria-hidden />
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Recent sessions — only when there's at least one entry (or loading). */}
      {(history === null || hasHistory) && !historyError && (
        <section aria-label="Recent sessions" className="mt-2">
          <div className="mb-3 flex items-center gap-2">
            <HistoryIcon className="h-5 w-5 text-muted-foreground" aria-hidden />
            <h2 className="text-lg font-bold text-foreground">Recent sessions</h2>
            {history !== null && hasHistory && (
              <button
                type="button"
                onClick={() => void refreshHistory()}
                aria-label="Refresh history"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground ring-1 ring-border transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
          {history === null ? (
            <HistorySkeleton />
          ) : (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              <AnimatePresence mode="popLayout">
                {history.map((entry) => (
                  <HistoryCard
                    key={entry.id}
                    entry={entry}
                    onDelete={handleDelete}
                    onReopen={handleReopen}
                    onReview={handleReview}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </section>
      )}

      {/* History load error (non-blocking) */}
      {historyError && (
        <section aria-label="Recent sessions" className="mt-2">
          <div className="mb-3 flex items-center gap-2">
            <HistoryIcon className="h-5 w-5 text-muted-foreground" aria-hidden />
            <h2 className="text-lg font-bold text-foreground">Recent sessions</h2>
          </div>
          <div className="flex flex-col gap-3 rounded-3xl bg-surface p-5 text-center shadow-soft ring-1 ring-border sm:flex-row sm:items-center sm:justify-between sm:text-left">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load history.</p>
            <button
              type="button"
              onClick={() => void refreshHistory()}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-background px-5 text-base font-semibold text-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              Retry
            </button>
          </div>
        </section>
      )}

      {/* Loading overlay with Pip + staged text */}
      <AnimatePresence>
        {generating && (
          <motion.div
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-background/90 backdrop-blur"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="status"
            aria-live="polite"
          >
            <Pip state="think" size="lg" />
            <p className="text-lg font-semibold text-foreground">{STAGED_TEXT[stage]}</p>
            <p className="text-sm text-muted-foreground">This can take up to a minute.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}