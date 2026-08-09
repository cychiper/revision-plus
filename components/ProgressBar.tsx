'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { TIER_NAMES, TIER_ICONS, TIER_LABELS } from '@/lib/advice';

interface ProgressBarProps {
  current: number;
  total: number;
  tier: 1 | 2 | 3;
  label?: string;
}

/** Tier fill color utility (the journey track uses the tier's fill color for
 *  its active segment). Fill colors are large-graphic non-text (WCAG 1.4.11). */
const TIER_FILL: Record<1 | 2 | 3, string> = {
  1: 'bg-tier1',
  2: 'bg-tier2',
  3: 'bg-tier3',
};
const TIER_TEXT: Record<1 | 2 | 3, string> = {
  1: 'text-tier1',
  2: 'text-tier2-foreground',
  3: 'text-tier3-foreground',
};

export default function ProgressBar({
  current,
  total,
  tier,
  label,
}: ProgressBarProps) {
  const reduceMotion = useReducedMotion();
  // Fraction completed within the current tier (0..1).
  const within = total > 0 ? Math.min(1, (current - 1) / total) : 0;

  return (
    <div
      className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur"
      role="progressbar"
      aria-valuenow={current}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-label={`Level ${tier}: ${TIER_NAMES[tier]}, question ${current} of ${total}`}
    >
      <div className="container-app py-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className={`text-sm font-semibold ${TIER_TEXT[tier]}`}>
            {TIER_ICONS[tier]} {TIER_LABELS[tier]} · {TIER_NAMES[tier]}
          </span>
          <span className="text-sm font-medium text-muted-foreground">
            {label ?? `Question ${current} of ${total}`}
          </span>
        </div>
        {/* 3-segment journey track: past tiers full, current tier fills as
            questions advance, future tiers muted. A tiny tier-colored marker
            rides the leading edge of the current segment. */}
        <div className="flex h-2 w-full gap-1 overflow-hidden">
          {([1, 2, 3] as const).map((t) => {
            const isPast = t < tier;
            const isCurrent = t === tier;
            const fillPct = isPast ? 100 : isCurrent ? within * 100 : 0;
            return (
              <div
                key={t}
                className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted"
                aria-hidden
              >
                <motion.div
                  className={`h-2 rounded-full ${isPast || isCurrent ? TIER_FILL[t] : 'bg-muted'}`}
                  initial={false}
                  animate={{ width: `${fillPct}%` }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 120, damping: 14 }
                  }
                />
                {/* Leading-edge marker on the current segment — decorative,
                    the % is also conveyed by the numeric label above. */}
                {isCurrent && (
                  <motion.span
                    className={`absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full ${TIER_FILL[t]} ring-2 ring-background`}
                    style={{ left: `calc(${fillPct}% - 6px)` }}
                    aria-hidden
                    initial={false}
                    animate={{ left: `calc(${fillPct}% - 6px)` }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 120, damping: 14 }
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}