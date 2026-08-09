'use client';

import { motion, useReducedMotion } from 'framer-motion';

/** Pip the Fox — decorative mascot. Pure decoration: aria-hidden, not
 *  focusable, never the sole signal of state (state is also conveyed in
 *  adjacent text). Gated by useReducedMotion — static when reduced. */

export type PipState = 'idle' | 'think' | 'hint' | 'celebrate' | 'sleep';
export type PipSize = 'sm' | 'md' | 'lg';
export type PipBounce = 'normal' | 'big';

const EMOJI: Record<PipState, string> = {
  idle: '🦊',
  think: '🤔',
  hint: '🦊💡',
  celebrate: '🦊🎉',
  sleep: '🦊😴',
};

const SIZE: Record<PipSize, string> = {
  sm: 'h-10 w-10 text-2xl',
  md: 'h-14 w-14 text-4xl',
  lg: 'h-20 w-20 text-6xl',
};

interface PipProps {
  state?: PipState;
  size?: PipSize;
  /** 'big' = slightly larger bounce amplitude (used for 3-star celebration). */
  bounce?: PipBounce;
  className?: string;
}

export default function Pip({
  state = 'idle',
  size = 'md',
  bounce = 'normal',
  className = '',
}: PipProps) {
  const reduceMotion = useReducedMotion();
  const amplitude = bounce === 'big' ? 1.08 : 1.04;

  return (
    <motion.span
      className={[
        'inline-flex select-none items-center justify-center rounded-full bg-primary-soft align-middle',
        SIZE[size],
        className,
      ].join(' ')}
      aria-hidden
      initial={reduceMotion ? false : { scale: 0.6, opacity: 0 }}
      animate={reduceMotion ? { scale: 1, opacity: 1 } : { scale: 1, opacity: 1 }}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { type: 'spring', stiffness: 200, damping: 12 }
      }
      style={{ pointerEvents: 'none' }}
    >
      {/* Inner span carries the idle bounce loop (2.4s — within the
          ≤2.4s ambient-loop cap). Reduced motion: static. */}
      <motion.span
        className="leading-none"
        aria-hidden
        animate={
          reduceMotion
            ? {}
            : { scale: [1, amplitude, 1] }
        }
        transition={
          reduceMotion
            ? { duration: 0 }
            : { repeat: Infinity, duration: 2.4, ease: 'easeInOut' }
        }
      >
        {EMOJI[state]}
      </motion.span>
    </motion.span>
  );
}