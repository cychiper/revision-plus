'use client';

import { useEffect, useRef, useId } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Star } from 'lucide-react';
import { getFocusable } from '@/lib/focus';
import { TIER_NAMES, TIER_ICONS } from '@/lib/advice';
import Pip from '@/components/Pip';
import Confetti from '@/components/Confetti';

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
  /** Dismiss the modal back to the current question (Esc / "Take a break"). */
  onClose: () => void;
  hasNextTier: boolean;
}

const TIER_TEXT: Record<1 | 2 | 3, string> = {
  1: 'text-tier1',
  2: 'text-tier2-foreground',
  3: 'text-tier3-foreground',
};
const TIER_FILL: Record<1 | 2 | 3, string> = {
  1: 'bg-tier1',
  2: 'bg-tier2',
  3: 'bg-tier3',
};

function encouragement(score: number, total: number): string {
  if (total === 0) return 'Great effort! 💪';
  const pct = score / total;
  if (pct >= 0.9) return 'Amazing! You mastered this level! 🌟';
  if (pct >= 0.7) return 'Great effort — you\'re getting there! 🚀';
  return 'Good try! Every try makes you stronger. 💪';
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
  const isThreeStar = stars >= 3;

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
          {/* 3-star celebration: screen-wide confetti rains from top.
              Behind the modal (z-40 < modal z-50). One-shot, aria-hidden,
              gated by reduce-motion (returns null when reduced). */}
          {isThreeStar && (
            <div className="pointer-events-none fixed inset-0 z-40" aria-hidden>
              <Confetti count={36} origin="top" duration={1200} fall />
            </div>
          )}
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-soft-lg ring-1 ring-border sm:max-w-md sm:rounded-3xl"
            initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            transition={reduceMotion ? { duration: 0 } : { type: 'spring', damping: 30, stiffness: 300 }}
          >
            {/* Tier-colored glow halo behind modal — pulses once on entrance.
                Decorative; reduced → no halo. */}
            {!reduceMotion && (
              <motion.span
                className={`pointer-events-none absolute inset-0 -z-10 rounded-3xl ${TIER_FILL[tier]} opacity-0 blur-2xl`}
                initial={{ scale: 1, opacity: 0.6 }}
                animate={{ scale: 1.15, opacity: 0 }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
                aria-hidden
              />
            )}
            <div className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-muted sm:hidden" />

            {/* Pip mascot — celebrate state, lg. Bigger bounce on 3-star. */}
            <div className="flex justify-center" aria-hidden>
              <Pip state="celebrate" size="lg" bounce={isThreeStar ? 'big' : 'normal'} />
            </div>

            <h2 id={titleId} className="text-center text-xl font-bold text-foreground">
              Level {tier} complete! 🎉
            </h2>
            <p className={`mt-1 text-center text-sm font-semibold ${TIER_TEXT[tier]}`}>
              {TIER_ICONS[tier]} {TIER_NAMES[tier]}
            </p>

            {/* Stars — bigger (h-16), each pops with a radial confetti burst +
                gold glow ring. Reduced: fade-in scale only (no confetti). */}
            <div
              className="relative mt-4 flex justify-center gap-2"
              aria-label={`${stars} out of 3 stars`}
            >
              {[0, 1, 2].map((i) => (
                <motion.span
                  key={i}
                  className="relative"
                  initial={reduceMotion ? { opacity: 0 } : { scale: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={
                    reduceMotion
                      ? { duration: 0.15 }
                      : { delay: 0.1 + i * 0.15, type: 'spring', stiffness: 300, damping: 15 }
                  }
                >
                  {/* Per-star radial confetti burst (only on earned stars,
                      one-shot, aria-hidden, reduce-motion safe). */}
                  {i < stars && !reduceMotion && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
                      <Confetti
                        count={8}
                        origin={{ x: 0.5, y: 0.5 }}
                        duration={800}
                        colors={['#F59E0B', '#FCD34D', '#EC4899', '#7C3AED']}
                      />
                    </span>
                  )}
                  <Star
                    className={
                      i < stars
                        ? 'h-16 w-16 fill-warning text-warning'
                        : 'h-16 w-16 text-border'
                    }
                    style={
                      i < stars && !reduceMotion
                        ? { filter: 'drop-shadow(0 0 8px rgba(245,158,11,0.45))' }
                        : undefined
                    }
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

            {/* Unlock notice — when the next tier exists and the child earned
                >= 2 stars. Tier-colored (next tier's color), conveys progress. */}
            {hasNextTier && stars >= 2 && onNextTier && (
              <p className={`mt-3 text-center text-sm font-semibold ${TIER_TEXT[(tier + 1) as 1 | 2 | 3]}`}>
                You unlocked Level {tier + 1}! 🔓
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
                  Next level →
                </button>
              )}
              {!hasNextTier && (
                <button
                  ref={firstBtnRef}
                  type="button"
                  onClick={onHome}
                  className="min-h-14 w-full rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
                >
                  Back home 🏠
                </button>
              )}
              {hasNextTier && (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-14 w-full rounded-2xl bg-muted px-6 text-base font-semibold text-foreground ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
                >
                  Take a break
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="min-h-14 w-full rounded-2xl px-6 text-base font-semibold text-primary ring-1 ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto"
              >
                See my answers
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}