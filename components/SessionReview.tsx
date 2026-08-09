'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Sparkles, BookOpen, ListChecks, MessageSquareText } from 'lucide-react';
import type { ExerciseSession, Question, TierKey } from '@/types';
import { useHtmlLang } from '@/lib/useHtmlLang';
import { TIER_NAMES, TIER_ICONS, TIER_LABELS } from '@/lib/advice';
import Pip from '@/components/Pip';

interface SessionReviewProps {
  id: string;
}

/** Tier keys + ordinal for rendering all 3 tiers in order (T1, T2, T3).
 *  Display strings come from lib/advice (single source of truth). */
const TIERS: { key: TierKey; num: 1 | 2 | 3 }[] = [
  { key: 'tier1_fundamentals', num: 1 },
  { key: 'tier2_extension', num: 2 },
  { key: 'tier3_advanced', num: 3 },
];

/** Tier color utility classes keyed by tier number. The *-foreground tokens
 *  are AA on cream; fill colors are used for borders/large chips, not body
 *  text (WCAG 1.4.1 — color never the sole signal). */
const TIER_TEXT: Record<1 | 2 | 3, string> = {
  1: 'text-tier1',
  2: 'text-tier2-foreground',
  3: 'text-tier3-foreground',
};
const TIER_BORDER: Record<1 | 2 | 3, string> = {
  1: 'border-l-tier1',
  2: 'border-l-tier2',
  3: 'border-l-tier3',
};

const TYPE_LABELS: Record<Question['type'], string> = {
  multiple_choice: 'Multiple choice',
  fill_blank: 'Fill in the blank',
  true_false: 'True / False',
  short_answer: 'Short answer',
};

type LoadState = 'loading' | 'ready' | 'error-network' | 'error-expired';

/** Unique question types present in a tier, in a stable order. */
function typesPresent(qs: Question[]): Question['type'][] {
  const seen = new Set<Question['type']>();
  for (const q of qs) seen.add(q.type);
  const order: Question['type'][] = ['multiple_choice', 'true_false', 'fill_blank', 'short_answer'];
  return order.filter((t) => seen.has(t));
}

export default function SessionReview({ id }: SessionReviewProps) {
  const router = useRouter();
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [session, setSession] = useState<ExerciseSession | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const startBtnRef = useRef<HTMLButtonElement>(null);

  // M6 — set <html lang> based on subject/content; restore on unmount.
  useHtmlLang(session);

  // Fetch the session on mount / retry. setStates live in async callbacks.
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/session?id=${encodeURIComponent(id)}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'expired' : 'error');
        const data = (await res.json()) as { session: ExerciseSession };
        setSession(data.session);
        setLoadState('ready');
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        if (e instanceof Error && e.message === 'expired') setLoadState('error-expired');
        else setLoadState('error-network');
      });
    return () => ctrl.abort();
  }, [id, retryTick]);

  /** Re-run the fetch (Retry button). */
  const retry = useCallback(() => {
    setLoadState('loading');
    setRetryTick((t) => t + 1);
  }, []);

  // Focus the primary CTA on load for keyboard users.
  useEffect(() => {
    if (loadState === 'ready') {
      const t = setTimeout(() => startBtnRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [loadState]);

  const goHome = useCallback(() => {
    // Fire-and-forget: release the in-memory session so it doesn't leak
    // until TTL/eviction. Errors are swallowed (best-effort cleanup).
    fetch(`/api/session?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(
      () => {},
    );
    router.push('/');
  }, [router, id]);
  const startQuiz = useCallback(
    () => router.push(`/session?id=${encodeURIComponent(id)}`),
    [router, id],
  );

  // ---------- Render states ----------

  if (loadState === 'loading') {
    return (
      <div
        className="flex min-h-dvh items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center gap-3">
          <Pip state="think" size="md" />
          <p className="text-base text-muted-foreground">Loading your quiz…</p>
        </div>
      </div>
    );
  }

  if (loadState === 'error-network' || loadState === 'error-expired') {
    const expired = loadState === 'error-expired';
    return (
      <main className="container-app flex min-h-dvh flex-col items-center justify-center gap-4 text-center">
        <h1 className="text-2xl font-bold text-foreground">
          {expired ? 'Session expired' : "Couldn't connect"}
        </h1>
        <p className="max-w-md text-base text-muted-foreground">
          {expired
            ? 'This quiz is no longer available — please re-upload the worksheet from the home page.'
            : 'Check your internet connection and try again.'}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          {!expired && (
            <button
              type="button"
              onClick={retry}
              className="min-h-12 rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Retry
            </button>
          )}
          <button
            type="button"
            onClick={goHome}
            className="min-h-12 rounded-2xl px-6 text-base font-semibold ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            Back to home
          </button>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="container-app flex min-h-dvh flex-col items-center justify-center gap-4 text-center">
        <h1 className="text-2xl font-bold text-foreground">Session expired</h1>
        <p className="max-w-md text-base text-muted-foreground">
          This quiz is no longer available — please re-upload the worksheet.
        </p>
        <button
          type="button"
          onClick={goHome}
          className="min-h-12 rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          Back to home
        </button>
      </main>
    );
  }

  const totalQuestions =
    session.tier1_fundamentals.length +
    session.tier2_extension.length +
    session.tier3_advanced.length;

  // F12 — count short-answer questions across all tiers (parent reviews these).
  const shortAnswerCount = [
    session.tier1_fundamentals,
    session.tier2_extension,
    session.tier3_advanced,
  ].reduce(
    (n, qs) => n + qs.filter((q) => q.type === 'short_answer').length,
    0,
  );

  return (
    <main className="container-app flex min-h-dvh max-w-5xl flex-col gap-6 py-6 sm:py-10">
      {/* Back link */}
      <div>
        <button
          type="button"
          onClick={goHome}
          className="flex min-h-12 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back
        </button>
      </div>

      {/* Header — review intro for the parent */}
      <header role="region" aria-label="Quiz summary">
        <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
          <Sparkles className="h-4 w-4" aria-hidden />
          Review before handing over
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          {session.topicTitle}
        </h1>
        <p className="mt-1 text-base text-muted-foreground">
          <span className="font-semibold text-foreground">{session.subject}</span>
          {' · '}
          {totalQuestions} questions across 3 levels
        </p>
      </header>

      {/* Core concepts + tier summary — single column mobile, 2-col ≥md */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Core concepts */}
        <section
          role="region"
          aria-label="Core concepts"
          className="rounded-3xl bg-surface p-5 shadow-soft ring-1 ring-border"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <BookOpen className="h-5 w-5 text-primary" aria-hidden />
            Key concepts
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {session.coreConceptsSummary.map((c, i) => (
              <li key={i} className="flex gap-2 text-sm text-foreground">
                <span className="text-primary" aria-hidden>•</span>
                {c}
              </li>
            ))}
          </ul>
        </section>

        {/* Tier summary */}
        <section
          role="region"
          aria-label="Tier summary"
          className="flex flex-col gap-3"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <ListChecks className="h-5 w-5 text-primary" aria-hidden />
            What&apos;s inside
          </h2>
          {TIERS.map((tier) => {
            const qs = session[tier.key];
            const types = typesPresent(qs);
            return (
              <div
                key={tier.key}
                className={[
                  'rounded-2xl bg-surface p-4 shadow-soft ring-1 ring-border border-l-4',
                  TIER_BORDER[tier.num],
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-base font-semibold text-foreground">
                    <span className={TIER_TEXT[tier.num]}>
                      {TIER_ICONS[tier.num]} {TIER_LABELS[tier.num]} · {TIER_NAMES[tier.num]}
                    </span>
                  </p>
                  <span className="shrink-0 text-sm font-medium text-muted-foreground">
                    {qs.length} Q
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {types.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
                    >
                      {TYPE_LABELS[t]}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}

          {/* F12 — short-answer parent-review callout */}
          {shortAnswerCount > 0 && (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-3 py-1 text-sm font-medium text-danger ring-1 ring-warning/30">
              <MessageSquareText className="h-4 w-4" aria-hidden />
              Includes {shortAnswerCount} short-answer question
              {shortAnswerCount === 1 ? '' : 's'} for you to review after the quiz.
            </p>
          )}
        </section>
      </div>

      {/* CTAs — Pip the Fox idle (sm) sits beside the primary CTA */}
      <div className="mt-2 flex items-center gap-3">
        <Pip state="idle" size="sm" className="shrink-0" />
        <div className="flex flex-1 flex-col gap-3 sm:flex-row">
          <button
            ref={startBtnRef}
            type="button"
            onClick={startQuiz}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
          >
            <Sparkles className="h-5 w-5" aria-hidden />
            Let&apos;s go! 🚀
          </button>
          <button
            type="button"
            onClick={goHome}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-muted px-6 text-base font-semibold text-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
            Back
          </button>
        </div>
      </div>
    </main>
  );
}