export type Subject = 'Mathematics' | 'General Studies' | 'English' | 'Chinese';

export interface Question {
  id: string;
  type: 'multiple_choice' | 'fill_blank' | 'true_false' | 'short_answer';
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint: string;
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