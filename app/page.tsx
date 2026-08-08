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
import { clearTierProgress } from '@/lib/storage';
import { getSessionAdvice } from '@/lib/advice';
import type { HistoryEntry, Subject, TierOutcome } from '@/types';

const SUBJECTS: Subject[] = ['Mathematics', 'General Studies', 'English', 'Chinese', 'Science'];

const STAGED_TEXT = [
  'Reading your worksheet…',
  'Finding key ideas…',
  'Building your quiz…',
];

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

/** Three small stars, filled/outline based on `stars`; dimmed if not completed. */
function StarRow({ stars, completed }: { stars: number | null; completed: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden>
      {[1, 2, 3].map((n) => {
        const filled = stars !== null && stars >= n;
        return (
          <Star
            key={n}
            className={[
              'h-3.5 w-3.5',
              filled ? 'text-warning' : 'text-muted-foreground/40',
              completed ? '' : 'opacity-40',
            ].join(' ')}
            fill={filled ? 'currentColor' : 'none'}
            strokeWidth={2}
          />
        );
      })}
    </span>
  );
}

/** Per-tier compact row: label + stars + (completed? score or "—"). */
function TierMini({ label, outcome }: { label: string; outcome: TierOutcome }) {
  const completed = outcome.completedAt !== null;
  return (
    <div className="flex items-center gap-2">
      <span className="w-5 text-xs font-semibold text-muted-foreground">{label}</span>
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
      className="flex flex-col gap-3 rounded-3xl bg-background p-4 ring-1 ring-border"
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

      {/* Tier outcomes */}
      <div className="flex flex-col gap-1.5">
        <TierMini label="T1" outcome={entry.tier1} />
        <TierMini label="T2" outcome={entry.tier2} />
        <TierMini label="T3" outcome={entry.tier3} />
      </div>

      {/* Advice overall snippet */}
      <p className="text-sm text-muted-foreground">{advice.overall}</p>

      {/* Two actions: Review answers (study mode, primary) + Re-take quiz (secondary) */}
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
          Re-take quiz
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
        <li key={i} className="flex flex-col gap-3 rounded-3xl bg-muted/60 p-4 ring-1 ring-border">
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
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSubject(s)}
                className={[
                  'min-h-12 rounded-2xl text-base font-semibold transition-colors md:text-lg',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                  active
                    ? 'bg-primary text-primary-foreground ring-2 ring-primary'
                    : 'bg-muted text-foreground ring-1 ring-border hover:bg-muted/70',
                ].join(' ')}
              >
                {s}
              </button>
            );
          })}
        </div>
        {subject === 'Science' && (
          <p className="mt-2 text-xs text-muted-foreground">
            小學科學科 — Hong Kong Primary Science (P1–P6)
          </p>
        )}
      </section>

      {/* Hero (empty state) */}
      <section className="mb-1">
        <h2 className="text-xl font-bold text-foreground sm:text-2xl">
          Turn a worksheet into a quiz in 2 minutes
        </h2>
        <p className="mt-1 text-base text-muted-foreground">
          Snap a photo of a worksheet or textbook page. We&apos;ll read it and
          build a 3-tier practice session.
        </p>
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
            className="flex flex-col gap-3 rounded-3xl bg-danger/10 p-5 ring-1 ring-danger/30"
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
          <div className="flex flex-col gap-3 rounded-3xl bg-muted/60 p-5 text-center ring-1 ring-border sm:flex-row sm:items-center sm:justify-between sm:text-left">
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

      {/* Loading overlay with staged text */}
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
            <motion.div
              className="h-12 w-12 rounded-full border-4 border-muted border-t-primary"
              animate={reduceMotion ? {} : { rotate: 360 }}
              transition={reduceMotion ? { duration: 0 } : { repeat: Infinity, duration: 1, ease: 'linear' }}
            />
            <p className="text-lg font-semibold text-foreground">{STAGED_TEXT[stage]}</p>
            <p className="text-sm text-muted-foreground">This can take up to a minute.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}