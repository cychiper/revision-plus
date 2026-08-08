'use client';

import { useEffect, useRef, useId } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Star } from 'lucide-react';
import { getFocusable } from '@/lib/focus';

const TIER_NAMES: Record<1 | 2 | 3, string> = {
  1: 'Quick Core Check',
  2: 'Practice & Deepen',
  3: 'Mastery & Beyond',
};

interface TierCompletionModalProps {
  open: boolean;
  tier: 1 | 2 | 3;
  score: number;
  total: number;
  reviewed?: number;
  stars: number;
  onNextTier?: () => void;
  onRetry: () => void;
  onHome: () => void;
  /** Dismiss the modal back to the current question (Esc / "Done for now"). */
  onClose: () => void;
  hasNextTier: boolean;
}

function encouragement(score: number, total: number): string {
  if (total === 0) return 'Great effort!';
  const pct = score / total;
  if (pct >= 0.9) return 'Amazing work! You really mastered this. 🌟';
  if (pct >= 0.7) return 'Strong effort — you\u2019re getting there!';
  return 'Good try! Practicing again builds understanding. 💪';
}

export default function TierCompletionModal({
  open,
  tier,
  score,
  total,
  reviewed = 0,
  stars,
  onNextTier,
  onRetry,
  onHome,
  onClose,
  hasNextTier,
}: TierCompletionModalProps) {
  const reduceMotion = useReducedMotion();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstBtnRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  // Focus the first button on open; Tab-trap; Esc dismisses (onClose).
  // Restore focus to the trigger on close/unmount.
  useEffect(() => {
    if (!open) return;
    // Save the element that had focus before the modal opened.
    triggerRef.current = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => firstBtnRef.current?.focus(), 50);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = getFocusable(dialogRef.current);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (active === first || !dialogRef.current?.contains(active)) {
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
  }, [open, onClose]);

  // Restore focus to the trigger when the modal closes or on unmount while open.
  useEffect(() => {
    return () => {
      if (open) triggerRef.current?.focus?.();
    };
  }, [open]);

  const reviewedLine = reviewed > 0;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end bg-black/50 sm:items-center sm:justify-center sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-background p-6 shadow-xl sm:max-w-md sm:rounded-3xl"
            initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            transition={reduceMotion ? { duration: 0 } : { type: 'spring', damping: 30, stiffness: 300 }}
          >
            <div className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-muted sm:hidden" />

            <h2 id={titleId} className="text-center text-xl font-bold text-foreground">
              Tier {tier} complete!
            </h2>
            <p className="mt-1 text-center text-sm text-muted-foreground">
              {TIER_NAMES[tier]}
            </p>

            {/* Stars — stagger in, static fade when reduced-motion */}
            <div
              className="mt-4 flex justify-center gap-2"
              aria-label={`${stars} out of 3 stars`}
            >
              {[0, 1, 2].map((i) => (
                <motion.span
                  key={i}
                  initial={reduceMotion ? { opacity: 0 } : { scale: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={
                    reduceMotion
                      ? { duration: 0.15 }
                      : { delay: 0.1 + i * 0.15, type: 'spring', stiffness: 300, damping: 15 }
                  }
                >
                  <Star
                    className={i < stars ? 'h-12 w-12 fill-warning text-warning' : 'h-12 w-12 text-border'}
                    aria-hidden
                  />
                </motion.span>
              ))}
            </div>

            {/* Score — guard the all-short-answer tier (total === 0) */}
            <p className="mt-4 text-center text-2xl font-bold text-foreground">
              {total === 0 ? (
                <span className="text-lg font-medium text-muted-foreground">Completed — see review notes</span>
              ) : (
                <>
                  {score} <span className="text-lg font-medium text-muted-foreground">/ {total}</span>
                </>
              )}
            </p>
            <p className="mt-1 text-center text-base text-muted-foreground">
              {encouragement(score, total)}
            </p>

            {/* Parent-review nudge — only when short_answer questions exist */}
            {reviewedLine && (
              <p className="mt-3 flex justify-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-3 py-1 text-sm font-medium text-danger ring-1 ring-danger/30">
                  📝 {reviewed} answer{reviewed === 1 ? '' : 's'} for parent review
                </span>
              </p>
            )}

            {/* Actions — stacked on mobile, row on ≥sm; never auto-advance */}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              {hasNextTier && onNextTier && (
                <button
                  ref={firstBtnRef}
                  type="button"
                  onClick={onNextTier}
                  className="min-h-14 w-full rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
                >
                  Start Tier {tier + 1} →
                </button>
              )}
              {!hasNextTier && (
                <button
                  ref={firstBtnRef}
                  type="button"
                  onClick={onHome}
                  className="min-h-14 w-full rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
                >
                  Back to dashboard
                </button>
              )}
              {hasNextTier && (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-14 w-full rounded-2xl bg-muted px-6 text-base font-semibold text-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
                >
                  Done for now
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="min-h-14 w-full rounded-2xl px-6 text-base font-semibold text-primary ring-1 ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
              >
                Review answers
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}