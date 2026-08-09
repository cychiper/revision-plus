'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, FlaskConical, Lightbulb, XCircle } from 'lucide-react';
import type { AnswerMap, ExerciseSession, Question, ScienceFormatting, TierKey } from '@/types';
import { useHtmlLang } from '@/lib/useHtmlLang';
import { TIER_NAMES, TIER_ICONS, TIER_LABELS } from '@/lib/advice';
import Pip from '@/components/Pip';

interface ReviewAnswersProps {
  id: string;
}

/** Tier keys + ordinal for rendering all 3 tiers in order (T1, T2, T3). */
const TIERS: { key: TierKey; num: 1 | 2 | 3 }[] = [
  { key: 'tier1_fundamentals', num: 1 },
  { key: 'tier2_extension', num: 2 },
  { key: 'tier3_advanced', num: 3 },
];

/** Tier text-color utilities (the *-foreground tokens are AA on cream). */
const TIER_TEXT: Record<1 | 2 | 3, string> = {
  1: 'text-tier1',
  2: 'text-tier2-foreground',
  3: 'text-tier3-foreground',
};

const TYPE_LABELS: Record<Question['type'], string> = {
  multiple_choice: 'Multiple choice',
  fill_blank: 'Fill in the blank',
  true_false: 'True / False',
  short_answer: 'Short answer',
};

/** Normalize an answer string for correctness comparison — MUST match the
 *  QuizPlayer's `normalize` (trim + lowercase + collapse whitespace) so the
 *  review-page judgement agrees with the in-quiz auto-grade. */
function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

type LoadState = 'loading' | 'ready' | 'error-network' | 'error-expired';

export default function ReviewAnswers({ id }: ReviewAnswersProps) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [session, setSession] = useState<ExerciseSession | null>(null);
  // Per-question user answers (questionId → answer) merged across all tiers.
  // {} for fresh/old (pre-feature) sessions → ReviewCard shows "Not answered".
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [retryTick, setRetryTick] = useState(0);

  // M6 — set <html lang> based on subject/content; restore on unmount.
  useHtmlLang(session);

  // Fetch the session on mount / retry. Same pattern as QuizPlayer/SessionReview:
  // AbortController, distinguish error-network (Retry) vs error-expired (home).
  // The route also returns `answers` (Record<questionId, string>) for the
  // SQLite-backed sessions so the review can show what the child picked.
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/session?id=${encodeURIComponent(id)}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'expired' : 'error');
        const data = (await res.json()) as { session: ExerciseSession; answers?: AnswerMap };
        setSession(data.session);
        setAnswers(data.answers ?? {});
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

  const goHome = useCallback(() => router.push('/'), [router]);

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
          <p className="text-base text-muted-foreground">Loading your answers…</p>
        </div>
      </div>
    );
  }

  // M4 — Distinguish network error from expired session.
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

  return (
    <main className="container-app min-h-dvh max-w-4xl py-6">
      {/* Back to dashboard — 48px touch target */}
      <div className="mb-4">
        <button
          type="button"
          onClick={goHome}
          className="flex min-h-12 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to dashboard
        </button>
      </div>

      {/* Header — simple fade-in on mount (reduced-motion safe) */}
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
        className="mb-6"
      >
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          {session.topicTitle}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
            {session.subject}
          </span>
          <span>{totalQuestions} questions · study mode</span>
        </div>
      </motion.header>

      {/* All 3 tiers, in order. Read-only review — no answering/grading. */}
      <div className="flex flex-col gap-8">
        {TIERS.map((tier) => {
          const questions = session[tier.key];
          return (
            <section key={tier.key} aria-label={`Level ${tier.num} ${TIER_NAMES[tier.num]}`}>
              <h2 className="mb-3 text-lg font-bold text-foreground">
                <span className={TIER_TEXT[tier.num]}>
                  {TIER_ICONS[tier.num]} {TIER_LABELS[tier.num]} · {TIER_NAMES[tier.num]}
                </span>
              </h2>
              {questions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No questions in this tier.</p>
              ) : (
                <ol className="flex flex-col gap-4">
                  {questions.map((q, i) => (
                    <li key={q.id}>
                      <ReviewCard
                        question={q}
                        number={i + 1}
                        subject={session.subject}
                        userAnswer={answers[q.id]}
                      />
                    </li>
                  ))}
                </ol>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// ReviewCard — one read-only question review (user answer + correct answer +
// explanation). No answering, no grading, no submit. Only interactive element
// is the hint <details>. 48px touch target on the <summary>.
//
// The user's answer (if any) is shown beside the correct answer so the parent
// can compare at a glance. `short_answer` is manual review — shown neutrally,
// never auto-judged. Old (pre-feature) sessions pass `userAnswer` undefined →
// "Not answered" fills the gap so the layout isn't confusing.
// ---------------------------------------------------------------------------

function ReviewCard({
  question,
  number,
  subject,
  userAnswer,
}: {
  question: Question;
  number: number;
  subject: string;
  userAnswer?: string;
}) {
  const sf = question.scienceFormatting;
  const isMC = question.type === 'multiple_choice';
  const isTF = question.type === 'true_false';
  const isShort = question.type === 'short_answer';

  // For true/false, render a synthetic options list so the correct one is
  // highlighted the same way as multiple_choice.
  const options: string[] | undefined = isMC
    ? question.options
    : isTF
      ? ['true', 'false']
      : undefined;

  // Show the Science investigation context box only when there's enough
  // info to render (mirrors HKScienceQuestion's FairTestSingle context box).
  const showScienceContext =
    subject === 'Science' &&
    !!sf &&
    !!(
      sf.investigationGoal ||
      sf.independentVariable ||
      sf.dependentVariable ||
      (sf.controlledVariables && sf.controlledVariables.length > 0)
    );

  // Did the child answer this question at all? (a non-empty string counts.)
  // `userAnswer` is undefined when the question wasn't answered OR when the
  // session predates per-question persistence (NULL answers_json → {}).
  const hasUserAnswer = !!(userAnswer && userAnswer.trim());

  // Correctness for the auto-graded types. short_answer is manual review —
  // never auto-judged. Uses the same `normalize` as QuizPlayer's auto-grade so
  // the review agrees with the in-quiz result.
  const isCorrect: boolean =
    hasUserAnswer && !isShort
      ? normalize(userAnswer!) === normalize(question.correctAnswer)
      : false;

  // Label for the "Your answer" box depends on type + correctness.
  let yourLabel: string;
  let yourTone: 'none' | 'correct' | 'wrong' | 'review';
  if (!hasUserAnswer) {
    yourLabel = 'Not answered';
    yourTone = 'none';
  } else if (isShort) {
    yourLabel = 'Your answer (for review)';
    yourTone = 'review';
  } else if (isCorrect) {
    yourLabel = 'Your answer (correct)';
    yourTone = 'correct';
  } else {
    yourLabel = 'Your answer';
    yourTone = 'wrong';
  }

  return (
    <article className="flex flex-col gap-3 rounded-2xl bg-surface p-4 shadow-soft ring-1 ring-border">
      <h3 className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span className="font-bold text-foreground">Q{number}</span>
        <span aria-hidden>·</span>
        <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border">
          {TYPE_LABELS[question.type]}
        </span>
      </h3>

      {/* Science investigation context (Fair Test) — above the answer */}
      {showScienceContext && sf && <ScienceContextBox sf={sf} />}

      {/* Prompt — whitespace-pre-line preserves HK Math 3-step + Science multi-line */}
      <p className="whitespace-pre-line text-base leading-relaxed text-foreground md:text-lg">
        {question.prompt}
      </p>

      {/* Options (multiple_choice / true_false) — correct one highlighted green;
          if the child picked a DIFFERENT option, mark THAT one amber so "they
          picked B, but C was correct" is visible at a glance. Keep the correct
          option's green highlight either way. */}
      {options && options.length > 0 && (
        <ol className="flex flex-col gap-1.5">
          {options.map((opt) => {
            const isCorrectOpt = opt === question.correctAnswer;
            const isUserPick = hasUserAnswer && normalize(opt) === normalize(userAnswer!);
            // Highlight: green for correct; amber ring for the user's wrong
            // pick; both can apply (user picked wrong option while the correct
            // one is still green).
            const cls = isCorrectOpt
              ? 'bg-success/10 text-success font-semibold ring-1 ring-success/30'
              : isUserPick
                ? 'bg-warning/10 text-warning-foreground ring-1 ring-warning/30'
                : 'text-muted-foreground';
            return (
              <li
                key={opt}
                className={['flex items-start gap-2 rounded-xl px-3 py-2 text-sm md:text-base', cls]
                  .filter(Boolean)
                  .join(' ')}
              >
                {isCorrectOpt && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                {!isCorrectOpt && isUserPick && (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                )}
                <span className={isTF ? 'capitalize' : ''}>{opt}</span>
              </li>
            );
          })}
        </ol>
      )}

      {/* Your answer + Correct answer — side-by-side on desktop, stacked on
          mobile. Each is a labeled box. The "Your answer" box shows the
          child's text (for every type — MC/TF picks are also marked in the
          options list above; fill_blank/short_answer text appears only here).
          When no answer was recorded (unanswered, or a pre-feature session
          with NULL answers_json), the box shows a muted "Not answered" line.
          The "Correct answer" box is always present so the comparison is
          natural and the layout never has an empty gap. */}
      <div className="flex flex-col gap-3 md:grid md:grid-cols-2">
        {/* Your answer */}
        <div
          className={[
            'rounded-xl p-3 ring-1',
            yourTone === 'correct'
              ? 'bg-success/10 text-success ring-success/30'
              : yourTone === 'wrong'
                ? 'bg-warning/10 text-warning-foreground ring-warning/30'
                : yourTone === 'review'
                  ? 'bg-warning/10 text-warning-foreground ring-warning/30'
                  : 'bg-muted/60 text-muted-foreground ring-border',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            {yourTone === 'correct' && (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            )}
            {(yourTone === 'wrong' || yourTone === 'review') && (
              <Lightbulb className="h-4 w-4 shrink-0" aria-hidden />
            )}
            {yourLabel}
          </p>
          {hasUserAnswer ? (
            <p className="mt-1 whitespace-pre-line text-base font-medium text-foreground">
              {userAnswer}
            </p>
          ) : (
            <p className="mt-1 text-sm italic text-muted-foreground">
              No answer recorded for this question.
            </p>
          )}
        </div>

        {/* Correct answer — whitespace-pre-line for multi-line model answers */}
        <div className="rounded-xl bg-muted/60 p-3 shadow-soft ring-1 ring-border">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            Correct answer
          </p>
          <p className="mt-1 whitespace-pre-line text-base font-medium text-foreground">
            {question.correctAnswer || '(no model answer for this one)'}
          </p>
        </div>
      </div>

      {/* Explanation */}
      <div>
        <p className="text-sm font-semibold text-foreground">Explanation</p>
        <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground md:text-base">
          {question.explanation}
        </p>
      </div>

      {/* Hint — collapsed <details>, 48px target on the <summary> */}
      {question.hint && (
        <details className="text-sm">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
            Show hint
          </summary>
          <p className="mt-2 whitespace-pre-line rounded-xl bg-warning/10 p-3 text-muted-foreground ring-1 ring-warning/30">
            {question.hint}
          </p>
        </details>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// ScienceContextBox — investigation variables for Fair-Test questions.
// Reuses the context-box pattern from HKScienceQuestion's FairTestSingle.
// Renders only the fields that are present.
// ---------------------------------------------------------------------------

function ScienceContextBox({ sf }: { sf: ScienceFormatting }) {
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-soft ring-1 ring-border">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
        <FlaskConical className="h-4 w-4 text-primary" aria-hidden />
        Investigation context
      </div>
      <dl className="flex flex-col gap-1.5 text-sm text-foreground">
        {sf.investigationGoal && (
          <div className="flex gap-2">
            <dt className="shrink-0 font-semibold text-muted-foreground">Goal:</dt>
            <dd>{sf.investigationGoal}</dd>
          </div>
        )}
        {sf.independentVariable && (
          <div className="flex gap-2">
            <dt className="shrink-0 font-semibold text-muted-foreground">Independent:</dt>
            <dd>{sf.independentVariable}</dd>
          </div>
        )}
        {sf.controlledVariables && sf.controlledVariables.length > 0 && (
          <div className="flex gap-2">
            <dt className="shrink-0 font-semibold text-muted-foreground">Controlled:</dt>
            <dd>{sf.controlledVariables.join(', ')}</dd>
          </div>
        )}
        {sf.dependentVariable && (
          <div className="flex gap-2">
            <dt className="shrink-0 font-semibold text-muted-foreground">Dependent:</dt>
            <dd>{sf.dependentVariable}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}