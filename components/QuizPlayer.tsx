'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ChevronLeft, ChevronRight, Check, BookOpen, Lightbulb } from 'lucide-react';
import ProgressBar from '@/components/ProgressBar';
import QuestionCard from '@/components/QuestionCard';
import HKScienceQuestion from '@/components/HKScienceQuestion';
import TierCompletionModal from '@/components/TierCompletionModal';
import { saveTierProgress, getTierProgress, clearTierProgress } from '@/lib/storage';
import { useHtmlLang } from '@/lib/useHtmlLang';
import { getFocusable } from '@/lib/focus';
import type { ExerciseSession, AnswerMap, Question, TierKey } from '@/types';

interface QuizPlayerProps {
  id: string;
}

const TIER_ARRAY: Record<1 | 2 | 3, TierKey> = {
  1: 'tier1_fundamentals',
  2: 'tier2_extension',
  3: 'tier3_advanced',
};

type LoadState = 'loading' | 'ready' | 'error-network' | 'error-expired';

function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function computeStars(correct: number, total: number): number {
  if (total === 0) return 1;
  const pct = correct / total;
  if (pct >= 0.9) return 3;
  if (pct >= 0.7) return 2;
  return 1; // always >= 1
}

export default function QuizPlayer({ id }: QuizPlayerProps) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [session, setSession] = useState<ExerciseSession | null>(null);

  const [currentTier, setCurrentTier] = useState<1 | 2 | 3>(1);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [submitted, setSubmitted] = useState(false);
  const [correctness, setCorrectness] = useState<Record<string, boolean | null>>({});
  const [showModal, setShowModal] = useState(false);
  const [tierScore, setTierScore] = useState({ correct: 0, total: 0, reviewed: 0 });
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [lastStars, setLastStars] = useState(1);
  const [navNudge, setNavNudge] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  // Refs for leave-confirm focus trap + restore.
  const leaveDialogRef = useRef<HTMLDivElement>(null);
  const leaveTriggerRef = useRef<HTMLButtonElement>(null);
  const stayBtnRef = useRef<HTMLButtonElement>(null);
  const leaveOpenRef = useRef(false);

  // Fetch the session on mount / retry. Distinguish network vs expired (M4).
  // setStates live in async promise callbacks (not synchronous in the effect body).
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

  /** Re-run the fetch (Retry button). Sets loading first, then bumps the tick. */
  const retry = useCallback(() => {
    setLoadState('loading');
    setRetryTick((t) => t + 1);
  }, []);

  // M6 — set <html lang> based on subject/content; restore on unmount.
  useHtmlLang(session);

  // F6 — Surface prior completed-tier progress so the persistence copy is
  // truthful (resume vs start fresh). Computed during render once the session
  // is ready; localStorage access is safe because this is a client component
  // and getTierProgress guards `typeof window`.
  const resumeInfo = useMemo<{ tier: 1 | 2 | 3 } | null>(() => {
    if (loadState !== 'ready' || !session) return null;
    const progress = getTierProgress(id);
    const doneTiers = [1, 2, 3].filter(
      (t) => progress[TIER_ARRAY[t as 1 | 2 | 3]],
    ) as (1 | 2 | 3)[];
    if (doneTiers.length === 0) return null;
    const highest = doneTiers[doneTiers.length - 1];
    // Next uncompleted tier (cap at 3); if all done, offer the last tier.
    const next: 1 | 2 | 3 = highest < 3 ? ((highest + 1) as 1 | 2 | 3) : 3;
    return { tier: next };
  }, [loadState, session, id]);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const showResume = resumeInfo !== null && !resumeDismissed;

  const tierKey = TIER_ARRAY[currentTier];
  const questions: Question[] = useMemo(
    () => session?.[tierKey] ?? [],
    [session, tierKey],
  );
  const question = questions[currentIndex];
  const qid = question?.id;

  const setAnswer = useCallback(
    (v: string) => {
      if (!qid) return;
      setAnswers((prev) => ({ ...prev, [qid]: v }));
      setNavNudge(false);
    },
    [qid],
  );

  const handleSubmit = useCallback(() => {
    if (!question) return;
    const ans = (answers[qid] ?? '').trim();
    if (!ans) return; // require an answer

    if (question.type === 'short_answer') {
      // not auto-graded — mark completed
      setCorrectness((prev) => ({ ...prev, [qid]: null }));
    } else {
      const isCorrect = normalize(ans) === normalize(question.correctAnswer);
      setCorrectness((prev) => ({ ...prev, [qid]: isCorrect }));
    }
    setSubmitted(true);
    setNavNudge(false);
  }, [question, qid, answers]);

  const computeTierScore = useCallback(() => {
    let correct = 0;
    let total = 0;
    let reviewed = 0;
    for (const q of questions) {
      if (q.type === 'short_answer') {
        if ((answers[q.id] ?? '').trim()) reviewed += 1;
      } else {
        total += 1;
        if (normalize(answers[q.id] ?? '') === normalize(q.correctAnswer)) correct += 1;
      }
    }
    return { correct, total, reviewed };
  }, [questions, answers]);

  // H2 — Gate advance on the current question being submitted.
  const handleNext = useCallback(() => {
    if (!submitted) {
      setNavNudge(true);
      return;
    }
    setNavNudge(false);
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
      setSubmitted(false);
    } else {
      // last question of tier → show completion modal + persist progress (H4)
      const score = computeTierScore();
      setTierScore(score);
      const stars = computeStars(score.correct, score.total);
      setLastStars(stars);
      // H4 — persist to localStorage (best-effort)
      saveTierProgress(id, TIER_ARRAY[currentTier], {
        stars,
        score: score.correct,
        total: score.total,
        reviewed: score.reviewed,
        completedAt: Date.now(),
      });
      // Persist tier completion to SQLite history (fire-and-forget, best-effort).
      // The durable cross-device copy; never blocks or breaks the quiz.
      // Include this tier's per-question answers so the review-answers study
      // mode can show what the child picked (not just the correct answers).
      // Scoped to the current tier's `questions` (the useMemo at the top) so
      // we don't re-send other tiers' answers on each tier completion.
      const tierAnswers: Record<string, string> = {};
      for (const q of questions) {
        const a = answers[q.id];
        if (a !== undefined && a !== '') tierAnswers[q.id] = a;
      }
      void fetch('/api/history/tier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: id,
          tier: currentTier,
          stars,
          score: score.correct,
          total: score.total,
          reviewed: score.reviewed,
          answers: tierAnswers,
        }),
      }).catch((e: unknown) => {
        console.error('history tier record failed', e);
      });
      setShowModal(true);
    }
  }, [submitted, currentIndex, questions, answers, computeTierScore, id, currentTier]);

  const handlePrev = useCallback(() => {
    setNavNudge(false);
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
      setSubmitted(false);
    }
  }, [currentIndex]);

  const startNextTier = useCallback(() => {
    setShowModal(false);
    setCurrentTier((t) => (Math.min(3, t + 1) as 1 | 2 | 3));
    setCurrentIndex(0);
    setSubmitted(false);
    setCorrectness({});
  }, []);

  const retryTier = useCallback(() => {
    setShowModal(false);
    setCurrentIndex(0);
    setSubmitted(false);
    // clear current tier answers + correctness
    setCorrectness({});
    setAnswers((prev) => {
      const next = { ...prev };
      for (const q of questions) delete next[q.id];
      return next;
    });
  }, [questions]);

  const goHome = useCallback(() => {
    setShowModal(false);
    setShowLeaveConfirm(false);
    router.push('/');
  }, [router]);

  // F6 — Resume: jump to the next uncompleted tier; Start fresh: wipe progress.
  const continueProgress = useCallback(() => {
    setResumeDismissed(true);
    if (resumeInfo) {
      setCurrentTier(resumeInfo.tier);
      setCurrentIndex(0);
      setSubmitted(false);
      setCorrectness({});
    }
  }, [resumeInfo]);

  const startFresh = useCallback(() => {
    setResumeDismissed(true);
    clearTierProgress(id);
    setCurrentTier(1);
    setCurrentIndex(0);
    setSubmitted(false);
    setCorrectness({});
  }, [id]);

  // C3 — Leave-confirm: focus trap, Esc → Stay, autofocus Stay, restore focus.
  useEffect(() => {
    const wasOpen = leaveOpenRef.current;
    leaveOpenRef.current = showLeaveConfirm;

    if (showLeaveConfirm && !wasOpen) {
      // Opening: save trigger + autofocus the safe choice (Stay).
      leaveTriggerRef.current = document.activeElement as HTMLButtonElement | null;
      const t = setTimeout(() => stayBtnRef.current?.focus(), 50);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowLeaveConfirm(false);
          leaveTriggerRef.current?.focus?.();
          return;
        }
        if (e.key !== 'Tab') return;
        const focusable = getFocusable(leaveDialogRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (active === first || !leaveDialogRef.current?.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (active === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };
      window.addEventListener('keydown', onKey);
      return () => {
        clearTimeout(t);
        window.removeEventListener('keydown', onKey);
      };
    }
    // Restore focus to the Leave (✕) trigger when the dialog closes.
    if (!showLeaveConfirm && wasOpen) {
      leaveTriggerRef.current?.focus?.();
    }
  }, [showLeaveConfirm]);

  // Keyboard nav (desktop): ←/→ to move, Enter to submit/next.
  // H2 — skip if current question not submitted.
  // Arrows: skip when focused on an INPUT/TEXTAREA/BUTTON (the radio group
  //   and action buttons handle their own arrow semantics; stopPropagation in
  //   QuestionCard also guards the global handler).
  // Enter: skip on INPUT/TEXTAREA (let them insert a newline/commit). On a
  //   BUTTON, let native Enter drive the button's onClick (Submit/Next/Prev)
  //   and no-op here to avoid a double-advance — UNLESS the button is disabled
  //   (native won't fire), in which case the global Enter may advance if ready.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showModal || showLeaveConfirm) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (e.key === 'ArrowRight') {
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        handlePrev();
      } else if (e.key === 'Enter' && submitted) {
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (tag === 'BUTTON') {
          // A focused enabled button handles Enter natively (no double-advance).
          if (!(target as HTMLButtonElement | null)?.disabled) return;
        }
        handleNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleNext, handlePrev, submitted, showModal, showLeaveConfirm]);

  // ---------- Render states ----------

  if (loadState === 'loading') {
    return (
      <div
        className="flex min-h-dvh items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center gap-3">
          <motion.div
            className="h-10 w-10 rounded-full border-4 border-muted border-t-primary"
            animate={reduceMotion ? {} : { rotate: 360 }}
            transition={reduceMotion ? { duration: 0 } : { repeat: Infinity, duration: 1, ease: 'linear' }}
          />
          <p className="text-base text-muted-foreground">Loading your quiz…</p>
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
            ? 'Ask a parent to re-upload the worksheet — quizzes are kept briefly and refresh on each visit.'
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
        <h1 className="text-2xl font-bold text-foreground">No questions here</h1>
        <button
          type="button"
          onClick={goHome}
          className="min-h-12 rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground"
        >
          Back to home
        </button>
      </main>
    );
  }

  const currentCorrect = qid ? correctness[qid] : undefined;
  const hasNextTier = currentTier < 3;
  const isLast = currentIndex === questions.length - 1;
  const hasAnswer = !!(answers[qid] ?? '').trim();

  return (
    <main className="flex min-h-dvh flex-col">
      <ProgressBar
        current={currentIndex + 1}
        total={questions.length}
        tier={currentTier}
      />

      {/* Leave button */}
      <div className="container-app pt-4">
        <button
          ref={leaveTriggerRef}
          type="button"
          onClick={() => setShowLeaveConfirm(true)}
          aria-label="Leave session"
          className="flex min-h-12 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Leave
        </button>
      </div>

      {/* F6 — Resume banner: prior completed-tier progress exists. */}
      <AnimatePresence>
        {showResume && resumeInfo && (
          <motion.div
            className="container-app"
            initial={reduceMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
          >
            <div className="mt-2 flex flex-col gap-3 rounded-2xl bg-muted p-3 text-sm text-muted-foreground ring-1 ring-border sm:flex-row sm:items-center sm:justify-between">
              <p>
                You&apos;ve already completed Tier {Math.max(1, resumeInfo.tier - 1)} — continue
                where you left off or start fresh.
              </p>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={continueProgress}
                  className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  Continue
                </button>
                <button
                  type="button"
                  onClick={startFresh}
                  className="min-h-10 rounded-xl px-4 text-sm font-semibold text-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  Start fresh
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Body — single column <lg, split ≥lg */}
      <div className="container-app flex-1 py-4">
        <div className="lg:grid lg:grid-cols-2 lg:gap-8 lg:max-w-5xl lg:mx-auto">
          {/* LEFT: exercise */}
          <div className="flex flex-col gap-4">
            <AnimatePresence mode="wait">
              <motion.div
                key={qid}
                initial={reduceMotion ? false : { opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -20 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
              >
                {session.subject === 'Science' ? (
                  <HKScienceQuestion
                    question={question}
                    answer={answers[qid]}
                    onAnswerChange={setAnswer}
                    submitted={submitted}
                    correct={currentCorrect ?? undefined}
                  />
                ) : (
                  <QuestionCard
                    question={question}
                    answer={answers[qid]}
                    onAnswerChange={setAnswer}
                    submitted={submitted}
                    correct={currentCorrect ?? undefined}
                  />
                )}
              </motion.div>
            </AnimatePresence>

            {/* H2 — inline nudge when trying to advance without answering */}
            <div aria-live="polite" className="min-h-[1.25rem]">
              {navNudge && !submitted && (
                <p className="text-sm font-medium text-danger">Answer this one first 💡</p>
              )}
            </div>

            {/* Desktop action bar (inline, not sticky) */}
            <div className="hidden gap-3 lg:flex">
              <button
                type="button"
                onClick={handlePrev}
                disabled={currentIndex === 0}
                className="flex min-h-12 items-center gap-1 rounded-2xl px-5 text-base font-semibold ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-40"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden />
                Prev
              </button>
              {!submitted ? (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!hasAnswer}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-40"
                >
                  <Check className="h-5 w-5" aria-hidden />
                  Submit
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleNext}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  {isLast ? 'Finish tier' : 'Next'}
                  <ChevronRight className="h-5 w-5" aria-hidden />
                </button>
              )}
              {!submitted && (
                <button
                  type="button"
                  onClick={handleNext}
                  disabled
                  className="flex min-h-12 items-center gap-1 rounded-2xl px-5 text-base font-semibold ring-1 ring-border opacity-40"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden />
                </button>
              )}
            </div>
          </div>

          {/* RIGHT: concepts/hints sidebar (≥lg) */}
          <aside className="hidden lg:sticky lg:top-20 lg:block lg:self-start">
            <div className="rounded-3xl bg-muted/60 p-5 ring-1 ring-border">
              <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
                <BookOpen className="h-5 w-5 text-primary" aria-hidden />
                Key concepts
              </h2>
              <p className="mb-3 text-sm text-muted-foreground">{session.topicTitle}</p>
              <ul className="flex flex-col gap-2">
                {session.coreConceptsSummary.map((c, i) => (
                  <li key={i} className="flex gap-2 text-sm text-foreground">
                    <span className="text-primary" aria-hidden>•</span>
                    {c}
                  </li>
                ))}
              </ul>

              {/* Current hint + explanation after submit */}
              <div className="mt-4 rounded-2xl bg-background p-4 ring-1 ring-border">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Lightbulb className="h-4 w-4 text-warning" aria-hidden />
                  {submitted ? 'Explanation' : 'Hint'}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {submitted ? question.explanation : question.hint}
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile/tablet sticky bottom action bar */}
      {!showModal && (
        <div className="sticky bottom-0 z-30 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          <div className="container-app flex gap-3 py-3">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentIndex === 0}
              aria-label="Previous question"
              className="flex min-h-14 min-w-14 items-center justify-center rounded-2xl ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-40"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden />
            </button>
            {!submitted ? (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!hasAnswer}
                className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-40"
              >
                <Check className="h-5 w-5" aria-hidden />
                Submit
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNext}
                className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-primary text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                {isLast ? 'Finish tier' : 'Next'}
                <ChevronRight className="h-6 w-6" aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tier completion modal — H1: reviewed prop; C2: onClose */}
      <TierCompletionModal
        open={showModal}
        tier={currentTier}
        score={tierScore.correct}
        total={tierScore.total}
        reviewed={tierScore.reviewed}
        stars={lastStars}
        onNextTier={hasNextTier ? startNextTier : undefined}
        onRetry={retryTier}
        onHome={goHome}
        onClose={() => setShowModal(false)}
        hasNextTier={hasNextTier}
      />

      {/* Leave confirm dialog — C3: focus trap, Esc→Stay, autofocus, restore */}
      <AnimatePresence>
        {showLeaveConfirm && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end bg-black/50 sm:items-center sm:justify-center sm:p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              ref={leaveDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label="Leave session?"
              className="w-full rounded-t-3xl bg-background p-6 shadow-xl sm:max-w-sm sm:rounded-3xl"
              initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
              animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            >
              <h2 className="text-lg font-bold text-foreground">Leave session?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Your progress is saved on this device for this session.
              </p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  ref={stayBtnRef}
                  type="button"
                  onClick={() => {
                    setShowLeaveConfirm(false);
                    leaveTriggerRef.current?.focus?.();
                  }}
                  className="min-h-12 rounded-2xl px-5 text-base font-semibold ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={goHome}
                  className="min-h-12 rounded-2xl bg-primary px-5 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  Leave
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}