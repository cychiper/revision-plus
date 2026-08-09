'use client';

import { useState, useId, useRef, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Lightbulb, CheckCircle2, PencilLine, BookOpen } from 'lucide-react';
import Confetti from '@/components/Confetti';
import type { Question } from '@/types';

interface QuestionCardProps {
  question: Question;
  answer?: string;
  onAnswerChange: (v: string) => void;
  submitted?: boolean;
  correct?: boolean;
}

const MICROCOPY = ['Yes! 🎯', 'Nice one! 🎉', 'You got it! ✨', 'Well done! 🌟', 'Brilliant! 💫'];

export default function QuestionCard({
  question,
  answer,
  onAnswerChange,
  submitted = false,
  correct,
}: QuestionCardProps) {
  const reduceMotion = useReducedMotion();
  const [hintOpen, setHintOpen] = useState(false);
  const baseId = useId();

  // Pick a microcopy once per mount (lazy initializer — pure across re-renders)
  const [micro] = useState(() => MICROCOPY[Math.floor(Math.random() * MICROCOPY.length)]);

  // Auto-expand hint after an incorrect submit — adjust state during render
  // when the submitted prop changes (React 19 recommended pattern).
  const [prevSubmitted, setPrevSubmitted] = useState(submitted);
  if (submitted !== prevSubmitted) {
    setPrevSubmitted(submitted);
    if (submitted && correct === false) setHintOpen(true);
  }

  const isShortAnswer = question.type === 'short_answer';

  const selectedCls = 'ring-2 ring-primary bg-primary/5';
  const idleCls = 'ring-1 ring-border bg-surface shadow-soft hover:bg-muted/60';

  // ---- Roving tabindex + arrow-key nav for radio groups (H3) ----
  const groupRef = useRef<HTMLDivElement>(null);

  // The list of option values for the current question's radio group.
  const radioOptions: string[] = useMemo(
    () =>
      question.type === 'multiple_choice'
        ? question.options ?? []
        : question.type === 'true_false'
          ? ['true', 'false']
          : [],
    [question.type, question.options],
  );

  // On mount (i.e. when the question changes — the card remounts via AnimatePresence
  // key=qid), autofocus the selected option or the first option for keyboard users.
  useEffect(() => {
    if (radioOptions.length === 0) return;
    const target = answer && radioOptions.includes(answer) ? answer : radioOptions[0];
    const btns = groupRef.current?.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
    const idx = radioOptions.indexOf(target);
    btns?.[idx]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moveRadio = useCallback(
    (dir: -1 | 1) => {
      if (radioOptions.length === 0) return;
      const currentIdx = answer ? radioOptions.indexOf(answer) : -1;
      let nextIdx = currentIdx === -1 ? (dir === 1 ? 0 : radioOptions.length - 1) : currentIdx + dir;
      // wrap
      if (nextIdx >= radioOptions.length) nextIdx = 0;
      if (nextIdx < 0) nextIdx = radioOptions.length - 1;
      const opt = radioOptions[nextIdx];
      onAnswerChange(opt);
      const btns = groupRef.current?.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
      btns?.[nextIdx]?.focus();
    },
    [radioOptions, answer, onAnswerChange],
  );

  const onGroupKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation(); // prevent the global question-nav handler from firing
      moveRadio(1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      moveRadio(-1);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Prompt */}
      <p className="text-lg font-semibold leading-snug text-foreground md:text-xl lg:text-2xl">
        {question.prompt}
      </p>

      {/* Answer area */}
      {question.type === 'multiple_choice' && (
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label="Answer choices"
          onKeyDown={onGroupKeyDown}
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
        >
          {(question.options ?? []).map((opt) => {
            const selected = answer === opt;
            const isCorrect = submitted && opt === question.correctAnswer;
            const isWrongSelection = submitted && selected && opt !== question.correctAnswer;
            // Roving tabindex: selected (or first if none) is tab-stoppable.
            const isFirst = opt === radioOptions[0];
            const tabIdx = selected || (!answer && isFirst) ? 0 : -1;
            return (
              <motion.button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={tabIdx}
                disabled={submitted}
                onClick={() => onAnswerChange(opt)}
                whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                whileHover={reduceMotion || submitted ? undefined : { scale: 1.01 }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 20 }}
                className={[
                  'flex min-h-14 items-start gap-3 rounded-2xl p-4 text-left text-base transition-colors md:min-h-12',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                  selected && !submitted ? selectedCls : idleCls,
                  isCorrect ? 'ring-2 ring-success bg-success/10' : '',
                  isWrongSelection ? 'ring-2 ring-danger bg-danger/10' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
                  {isCorrect ? (
                    <CheckCircle2 className="h-6 w-6 text-success" aria-hidden />
                  ) : isWrongSelection ? (
                    <span
                      className="text-base font-bold text-danger"
                      aria-label="Your answer"
                    >
                      ●
                    </span>
                  ) : selected ? (
                    <span
                      className="h-3 w-3 rounded-full bg-primary"
                      aria-hidden
                    />
                  ) : (
                    <span className="h-3 w-3 rounded-full border-2 border-border" aria-hidden />
                  )}
                </span>
                <span className="text-foreground">{opt}</span>
              </motion.button>
            );
          })}
        </div>
      )}

      {question.type === 'fill_blank' && (
        <input
          type="text"
          value={answer ?? ''}
          disabled={submitted}
          onChange={(e) => onAnswerChange(e.target.value)}
          placeholder="Type your answer…"
          aria-label="Your answer"
          className={[
            'min-h-12 w-full rounded-xl border-2 p-3 text-lg',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
            submitted && correct ? 'border-success bg-success/10' : '',
            submitted && correct === false ? 'border-danger bg-danger/10' : '',
            !submitted ? 'border-border bg-background' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      )}

      {question.type === 'true_false' && (
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label="True or false"
          onKeyDown={onGroupKeyDown}
          className="grid grid-cols-2 gap-3"
        >
          {radioOptions.map((opt) => {
            const selected = answer === opt;
            const isCorrect = submitted && opt === question.correctAnswer;
            const isWrongSelection = submitted && selected && opt !== question.correctAnswer;
            const isFirst = opt === radioOptions[0];
            const tabIdx = selected || (!answer && isFirst) ? 0 : -1;
            return (
              <motion.button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={tabIdx}
                disabled={submitted}
                onClick={() => onAnswerChange(opt)}
                whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                whileHover={reduceMotion || submitted ? undefined : { scale: 1.01 }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 20 }}
                className={[
                  'flex min-h-14 items-center justify-center gap-2 rounded-2xl text-lg font-semibold capitalize transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                  selected && !submitted ? selectedCls : idleCls,
                  isCorrect ? 'ring-2 ring-success bg-success/10 text-success' : '',
                  isWrongSelection ? 'ring-2 ring-danger bg-danger/10 text-danger' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {isCorrect && <CheckCircle2 className="h-5 w-5" aria-hidden />}
                {opt}
              </motion.button>
            );
          })}
        </div>
      )}

      {question.type === 'short_answer' && (
        <textarea
          value={answer ?? ''}
          disabled={submitted}
          onChange={(e) => onAnswerChange(e.target.value)}
          placeholder="Write your answer (a parent will review this)…"
          aria-label="Your answer"
          rows={3}
          className={[
            'min-h-24 w-full rounded-xl border-2 p-3 text-base',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
            submitted ? 'border-success bg-success/10' : 'border-border bg-background',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      )}

      {/* Hint toggle */}
      {!submitted && (
        <div>
          <button
            type="button"
            onClick={() => setHintOpen((v) => !v)}
            aria-expanded={hintOpen}
            aria-label="Show a hint"
            aria-controls={`${baseId}-hint`}
            className="flex min-h-12 items-center gap-2 rounded-full bg-warning/10 px-4 text-sm font-semibold text-warning-foreground ring-1 ring-warning/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <motion.span
              aria-hidden
              animate={hintOpen && !reduceMotion ? { opacity: [0.5, 1, 0.8, 1] } : { opacity: 1 }}
              transition={hintOpen && !reduceMotion ? { duration: 0.4, times: [0, 0.33, 0.66, 1] } : { duration: 0 }}
            >
              <Lightbulb className="h-5 w-5" aria-hidden />
            </motion.span>
            {hintOpen ? 'Hide hint' : 'Show a hint'}
          </button>
          <AnimatePresence initial={false}>
            {hintOpen && (
              <motion.div
                id={`${baseId}-hint`}
                initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <p className="mt-3 rounded-xl bg-warning/10 p-3 text-base text-warning-foreground ring-1 ring-warning/30">
                  💡 {question.hint}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Feedback after submit */}
      {submitted && (
        <div aria-live="polite" className="flex flex-col gap-3">
          {isShortAnswer ? (
            <div className="flex items-start gap-3 rounded-xl bg-success/10 p-4 ring-1 ring-success/30">
              <PencilLine className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
              <div>
                <p className="font-semibold text-success">Saved for parent review</p>
                <p className="text-sm text-success">
                  This one isn&apos;t auto-marked — check the model answer below.
                </p>
              </div>
            </div>
          ) : correct ? (
            <motion.div
              initial={reduceMotion ? false : { scale: 0.97, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="relative flex items-start gap-3 rounded-xl bg-success/10 p-4 ring-1 ring-success/30"
            >
              {/* Confetti burst from the check icon — one-shot, aria-hidden,
                  reduce-motion safe (returns null). */}
              {!reduceMotion && (
                <span className="pointer-events-none absolute left-3 top-3.5 flex h-6 w-6 items-center justify-center" aria-hidden>
                  <Confetti
                    count={9}
                    origin={{ x: 0.5, y: 0.5 }}
                    duration={800}
                    colors={['#047857', '#10B981', '#EC4899', '#7C3AED', '#F59E0B']}
                  />
                </span>
              )}
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
              <div>
                <p className="font-semibold text-success">Correct! 🎉</p>
                <p className="text-sm text-success">{micro}</p>
              </div>
            </motion.div>
          ) : (
            <motion.div
              initial={reduceMotion ? false : { x: 0 }}
              animate={reduceMotion ? { opacity: 1 } : { x: [0, -4, 4, -2, 0] }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.25, ease: 'easeInOut' }}
              className="flex items-start gap-3 rounded-xl bg-danger/10 p-4 ring-1 ring-danger/30"
            >
              <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
              <div>
                <p className="font-semibold text-danger">
                  Not yet — here&apos;s a hint 💡
                </p>
                <p className="text-sm text-danger">{question.hint}</p>
              </div>
            </motion.div>
          )}

          {/* Model answer + explanation — always after submit */}
          <div className="rounded-xl bg-muted p-4 shadow-soft ring-1 ring-border">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
              <BookOpen className="h-4 w-4 text-primary" aria-hidden />
              Model answer
            </div>
            <p className={[
              'text-base font-medium text-foreground',
              // short_answer correctAnswer may be multi-line (HK Math 3-step
              // marking scheme 算式/答案與單位/答句, or GS True/False with
              // Correction). Preserve newlines so each labeled part sits on
              // its own line for parent review.
              isShortAnswer ? 'whitespace-pre-line' : '',
            ]
              .filter(Boolean)
              .join(' ')}>
              {question.correctAnswer || '(no model answer for this one)'}
            </p>
            <p className="mt-2 text-sm text-muted-foreground whitespace-pre-line">
              {question.explanation}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}