export type Subject = 'Mathematics' | 'General Studies' | 'English' | 'Chinese' | 'Science';

/** Optional Science inquiry formatting — only present on Science questions
 *  that benefit from it (Fair Testing, Hypothesis, Cause & Effect). Absent on
 *  simple recall / diagram questions. See SYSTEM_PROMPT Science block. */
export interface ScienceFormatting {
  investigationGoal?: string;
  independentVariable?: string;
  dependentVariable?: string;
  controlledVariables?: string[];
  expectedObservation?: string;
}

export interface Question {
  id: string;
  type: 'multiple_choice' | 'fill_blank' | 'true_false' | 'short_answer';
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint: string;
  scienceFormatting?: ScienceFormatting;
}

export interface ExerciseSession {
  topicTitle: string;
  subject: string;
  coreConceptsSummary: string[];
  tier1_fundamentals: Question[];
  tier2_extension: Question[];
  tier3_advanced: Question[];
}

export type TierKey = 'tier1_fundamentals' | 'tier2_extension' | 'tier3_advanced';
export type AnswerMap = Record<string, string>;

/** One tier's persisted outcome within a history entry. */
export interface TierOutcome {
  stars: number | null; // 1-3, null if not yet completed
  score: number; // correct count
  total: number; // auto-graded count
  reviewed: number; // short_answer count (manual review)
  completedAt: number | null; // epoch ms, null if not completed
}

/** A summarized session record for the dashboard history list.
 *  The full ExerciseSession (for re-opening) is fetched separately. */
export interface HistoryEntry {
  id: string;
  topicTitle: string;
  subject: string;
  createdAt: number;
  completedTiers: number; // 0-3, how many tiers the child finished
  bestStars: number | null; // max stars across completed tiers, null if none completed
  tier1: TierOutcome;
  tier2: TierOutcome;
  tier3: TierOutcome;
}