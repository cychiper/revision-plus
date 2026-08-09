// shared — pure functions. Safe to import from client and server.
// No Node-only APIs, no DOM access.

import type { HistoryEntry, TierOutcome } from '@/types';

/** Tier display names (used consistently across advice + UI). */
export const TIER_NAMES: Record<1 | 2 | 3, string> = {
  1: 'Warm-Up',
  2: 'Challenge',
  3: 'Boss Level',
};
/** Tier journey icons (rendered next to TIER_NAMES — color never sole signal). */
export const TIER_ICONS: Record<1 | 2 | 3, string> = { 1: '🌱', 2: '🚀', 3: '👑' };
/** Tier short labels (the "Level N" prefix shown next to the name). */
export const TIER_LABELS: Record<1 | 2 | 3, string> = { 1: 'Level 1', 2: 'Level 2', 3: 'Level 3' };

export type TierStatus = 'not_attempted' | 'excellent' | 'good' | 'needs_work';

export interface TierAdvice {
  tier: 1 | 2 | 3;
  status: TierStatus;
  message: string;
  suggestion: string;
}

/**
 * Deterministic, kid-friendly, encouraging advice for a single tier.
 * Praise effort not talent. The advice is parent-facing (addressed to the
 * parent) but the message line is the child-facing praise phrase.
 */
export function getTierAdvice(
  tier: 1 | 2 | 3,
  stars: number | null,
  // `score` and `total` are part of the public signature (the caller has them)
  // but the deterministic advice only keys off `stars`. Kept for API symmetry.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  score: number,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  total: number,
): TierAdvice {
  if (stars === null) {
    return {
      tier,
      status: 'not_attempted',
      message: 'Not attempted yet',
      suggestion: 'Try this tier when your child is ready.',
    };
  }
  if (stars >= 3) {
    return {
      tier,
      status: 'excellent',
      message: 'Excellent work! 🌟',
      suggestion:
        "Your child has mastered this — try the next tier or a harder topic.",
    };
  }
  if (stars === 2) {
    return {
      tier,
      status: 'good',
      message: 'Good effort! 👍',
      suggestion: 'Review the questions your child missed, then try again.',
    };
  }
  // 1 star
  return {
    tier,
    status: 'needs_work',
    message: 'Keep practicing! 💪',
    suggestion:
      'Re-read the core concepts together, then retry this tier.',
  };
}

export interface SessionAdvice {
  /** One-line summary, encouraging tone. */
  overall: string;
  /** What the child did well. */
  strengths: string[];
  /** What to review next. */
  focusAreas: string[];
  /** Concrete suggestions (worksheets, topics, tier to redo). */
  nextSteps: string[];
}

/**
 * Build parent-facing advice for a whole session from its HistoryEntry.
 * Tone: gentle, short sentences; address the parent.
 */
export function getSessionAdvice(entry: HistoryEntry): SessionAdvice {
  const tiers: Array<{ n: 1 | 2 | 3; o: TierOutcome }> = [
    { n: 1, o: entry.tier1 },
    { n: 2, o: entry.tier2 },
    { n: 3, o: entry.tier3 },
  ];
  const completed = tiers.filter((t) => t.o.completedAt !== null);
  const topic = entry.topicTitle;

  // ---- overall ----
  let overall: string;
  if (completed.length === 0) {
    overall = `A new session on ${topic} is ready — your child can start with ${TIER_NAMES[1]}.`;
  } else if (completed.length === 3) {
    const best = entry.bestStars ?? 0;
    if (best >= 3) {
      overall = `Outstanding — your child has mastered ${topic}!`;
    } else if (best === 2) {
      overall = `Great progress — your child finished all three tiers of ${topic}.`;
    } else {
      overall = `Good effort — your child completed every tier of ${topic}. A little more practice will build confidence.`;
    }
  } else if (completed.length === 1) {
    const only = completed[0];
    if ((only.o.stars ?? 0) >= 3) {
      overall = `Strong start on ${topic} — your child nailed the first tier!`;
    } else {
      overall = `Good start on ${topic} — keep going!`;
    }
  } else {
    // 2 tiers completed
    const best = entry.bestStars ?? 0;
    if (best >= 3) {
      overall = `Nicely done on ${topic} — two tiers down, one to go.`;
    } else {
      overall = `Good work on ${topic} — two tiers complete. A little review will help the rest click.`;
    }
  }

  // ---- strengths ---- (3-star tiers)
  const strengths = tiers
    .filter((t) => t.o.completedAt !== null && (t.o.stars ?? 0) >= 3)
    .map((t) => `Strong grasp of ${TIER_NAMES[t.n]} concepts.`);

  // ---- focusAreas ---- (1-star tiers + not-attempted tiers)
  const focusAreas: string[] = [];
  for (const t of tiers) {
    if (t.o.completedAt === null) {
      focusAreas.push(`Your child hasn't tried ${TIER_NAMES[t.n]} yet.`);
    } else if ((t.o.stars ?? 0) <= 1) {
      focusAreas.push(`${TIER_NAMES[t.n]} needs more practice.`);
    }
  }

  // ---- nextSteps ---- (concrete, actionable)
  const nextSteps: string[] = [];
  // tiers below 3 stars → re-attempt
  for (const t of completed) {
    if ((t.o.stars ?? 0) < 3) {
      nextSteps.push(`Re-attempt ${TIER_NAMES[t.n]} to improve your child's stars.`);
    }
  }
  // not-attempted tiers → start the lowest one
  const notAttempted = tiers.filter((t) => t.o.completedAt === null);
  if (notAttempted.length > 0 && completed.length > 0) {
    nextSteps.push(`Move on to ${TIER_NAMES[notAttempted[0].n]} next.`);
  } else if (notAttempted.length > 0 && completed.length === 0) {
    nextSteps.push(`Start with Level 1: ${TIER_NAMES[1]}.`);
  }
  // all done with 3 stars → fresh worksheet
  if (completed.length === 3 && (entry.bestStars ?? 0) >= 3) {
    nextSteps.push('Generate a fresh worksheet for a new challenge.');
  }
  // safety: always at least one next step
  if (nextSteps.length === 0) {
    nextSteps.push('Encourage your child to keep practicing regularly.');
  }

  return { overall, strengths, focusAreas, nextSteps };
}