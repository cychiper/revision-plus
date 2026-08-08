'use client';

import { motion, useReducedMotion } from 'framer-motion';

const TIER_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Quick Core Check',
  2: 'Practice & Deepen',
  3: 'Mastery & Beyond',
};

interface ProgressBarProps {
  current: number;
  total: number;
  tier: 1 | 2 | 3;
  label?: string;
}

export default function ProgressBar({
  current,
  total,
  tier,
  label,
}: ProgressBarProps) {
  const reduceMotion = useReducedMotion();
  const pct = total > 0 ? Math.min(100, (current / total) * 100) : 0;

  return (
    <div
      className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur"
      role="progressbar"
      aria-valuenow={current}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-label={`Tier ${tier}: ${TIER_LABELS[tier]}, question ${current} of ${total}`}
    >
      <div className="container-app py-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-muted-foreground">
            Tier {tier} · {TIER_LABELS[tier]}
          </span>
          <span className="text-sm font-medium text-muted-foreground">
            {label ?? `Question ${current} of ${total}`}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <motion.div
            className="h-2 rounded-full bg-primary"
            initial={false}
            animate={{ width: `${pct}%` }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.3, ease: 'easeOut' }}
          />
        </div>
      </div>
    </div>
  );
}