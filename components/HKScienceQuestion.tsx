'use client';

import { useState, useId, useEffect } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Lightbulb, CheckCircle2, PencilLine, BookOpen, FlaskConical, Target } from 'lucide-react';
import type { Question, ScienceFormatting } from '@/types';
import QuestionCard from '@/components/QuestionCard';

interface HKScienceQuestionProps {
  question: Question;
  answer?: string;
  onAnswerChange: (v: string) => void;
  submitted?: boolean;
  correct?: boolean;
}

/** Fisher–Yates shuffle (stable per call). Used for the Fair-Test chip pool. */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

// ---- Fair-Test classification zones (FIXED bilingual EDB labels) ----
type ZoneKey = 'independent' | 'controlled' | 'dependent';
const ZONE_KEYS: ZoneKey[] = ['independent', 'controlled', 'dependent'];
const ZONE_HEADERS: Record<ZoneKey, string> = {
  independent: 'Independent (改變變因)',
  controlled: 'Controlled (保持不變的變因)',
  dependent: 'Dependent (測量的變因)',
};

export default function HKScienceQuestion({
  question,
  answer,
  onAnswerChange,
  submitted = false,
  correct,
}: HKScienceQuestionProps) {
  const sf = question.scienceFormatting;

  // Fallback: no scienceFormatting → simple recall / diagram → QuestionCard.
  if (!sf) {
    return (
      <QuestionCard
        question={question}
        answer={answer}
        onAnswerChange={onAnswerChange}
        submitted={submitted}
        correct={correct}
      />
    );
  }

  // Dispatch — mutually exclusive by question.type.
  const isFairTestClassification =
    question.type === 'fill_blank' &&
    !!(sf.independentVariable || sf.dependentVariable || (sf.controlledVariables && sf.controlledVariables.length > 0));
  const isFairTestSingle = question.type === 'multiple_choice' && !!sf.investigationGoal;
  const isScienceShortAnswer = question.type === 'short_answer' && !!sf.expectedObservation;

  if (isFairTestClassification) {
    return (
      <FairTestClassification
        question={question}
        sf={sf}
        answer={answer}
        onAnswerChange={onAnswerChange}
        submitted={submitted}
        correct={correct}
      />
    );
  }
  if (isFairTestSingle) {
    return (
      <FairTestSingle
        question={question}
        sf={sf}
        answer={answer}
        onAnswerChange={onAnswerChange}
        submitted={submitted}
        correct={correct}
      />
    );
  }
  if (isScienceShortAnswer) {
    return (
      <ScienceShortAnswer
        question={question}
        sf={sf}
        answer={answer}
        onAnswerChange={onAnswerChange}
        submitted={submitted}
        correct={correct}
      />
    );
  }

  // scienceFormatting present but no specialized rendering matched → fallback.
  return (
    <QuestionCard
      question={question}
      answer={answer}
      onAnswerChange={onAnswerChange}
      submitted={submitted}
      correct={correct}
    />
  );
}

// ===========================================================================
// 3.A — Fair Test Full Classification (fill_blank + variable fields)
// Tap-chip-then-tap-zone interaction. Serializes to the canonical string:
//   "Independent: <…>; Controlled: <…>; Dependent: <…>"
// which MUST match the model's correctAnswer (graded by QuizPlayer's normalize).
// ===========================================================================
function FairTestClassification({
  question,
  sf,
  answer,
  onAnswerChange,
  submitted,
  correct,
}: {
  question: Question;
  sf: ScienceFormatting;
  answer?: string;
  onAnswerChange: (v: string) => void;
  submitted?: boolean;
  correct?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const baseId = useId();

  // Chip pool: combine all variable strings, dedupe, shuffle once (lazy
  // initializer — stable per mount, like QuestionCard's microcopy).
  const [pool] = useState<string[]>(() => {
    const list: string[] = [];
    if (sf.independentVariable) list.push(sf.independentVariable);
    if (sf.dependentVariable) list.push(sf.dependentVariable);
    if (sf.controlledVariables) list.push(...sf.controlledVariables);
    const seen = new Set<string>();
    const unique = list.filter((c) => (seen.has(c) ? false : (seen.add(c), true)));
    return shuffle(unique);
  });

  const [zones, setZones] = useState<Record<ZoneKey, string[]>>({
    independent: [],
    controlled: [],
    dependent: [],
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');

  // Hint toggle + clear selection on submit (React 19 adjust-during-render).
  const [hintOpen, setHintOpen] = useState(false);
  const [prevSubmitted, setPrevSubmitted] = useState(submitted);
  if (submitted !== prevSubmitted) {
    setPrevSubmitted(submitted);
    if (submitted) setSelected(null);
    if (submitted && correct === false) setHintOpen(true);
  }

  // Pool display = chips not currently in any zone.
  const assignedSet = new Set<string>([
    ...zones.independent,
    ...zones.controlled,
    ...zones.dependent,
  ]);
  const poolChips = pool.filter((c) => !assignedSet.has(c));

  // Ground-truth mapping for post-submit per-zone feedback.
  const truth: Partial<Record<string, ZoneKey>> = {};
  if (sf.independentVariable) truth[sf.independentVariable] = 'independent';
  if (sf.dependentVariable) truth[sf.dependentVariable] = 'dependent';
  (sf.controlledVariables ?? []).forEach((c) => {
    truth[c] = 'controlled';
  });

  // Canonical serialization (zones in fixed order; chips joined with ", ").
  const assignedCount =
    zones.independent.length + zones.controlled.length + zones.dependent.length;
  const canonical =
    assignedCount === 0
      ? ''
      : `Independent: ${zones.independent.join(', ')}; Controlled: ${zones.controlled.join(', ')}; Dependent: ${zones.dependent.join(', ')}`;

  // Sync the answer whenever the canonical string changes. When no chip is
  // placed, pass '' so QuizPlayer's "hasAnswer" gate keeps Submit disabled.
  useEffect(() => {
    if (canonical !== (answer ?? '')) onAnswerChange(canonical);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonical]);

  const tapPoolChip = (chip: string) => {
    if (submitted) return;
    if (selected === chip) {
      setSelected(null);
      setAnnounce('Selection cleared');
    } else {
      setSelected(chip);
      setAnnounce(`Selected: ${chip}`);
    }
  };

  const tapZone = (zone: ZoneKey) => {
    if (submitted) return;
    if (selected === null) {
      setAnnounce('Select a variable first, then tap a category');
      return;
    }
    const chip = selected;
    setZones((prev) => {
      const next: Record<ZoneKey, string[]> = {
        independent: prev.independent.filter((c) => c !== chip),
        controlled: prev.controlled.filter((c) => c !== chip),
        dependent: prev.dependent.filter((c) => c !== chip),
      };
      next[zone] = [...prev[zone], chip];
      return next;
    });
    setSelected(null);
    setAnnounce(`${chip} moved to ${ZONE_HEADERS[zone]}`);
  };

  const removeChipFromZone = (chip: string, zone: ZoneKey) => {
    if (submitted) return;
    setZones((prev) => ({ ...prev, [zone]: prev[zone].filter((c) => c !== chip) }));
    setSelected(null);
    setAnnounce(`${chip} removed`);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Prompt (the investigation scenario) */}
      <p className="text-lg font-semibold leading-snug text-foreground md:text-xl lg:text-2xl">
        {question.prompt}
      </p>

      {/* sr-only live region for screen readers */}
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>

      {/* Category zones — stacked on mobile, row on desktop */}
      <div className="flex flex-col gap-3 md:flex-row">
        {ZONE_KEYS.map((z) => {
          const isTargetable = selected !== null && !submitted;
          return (
            <div
              key={z}
              className={[
                'flex flex-1 flex-col gap-2 rounded-2xl p-2',
                'ring-1 bg-muted/40',
                isTargetable ? 'ring-primary/50' : 'ring-border',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <button
                type="button"
                onClick={() => tapZone(z)}
                disabled={submitted}
                aria-label={`Place the selected variable into ${ZONE_HEADERS[z]}`}
                className={[
                  'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-3 text-center text-sm font-semibold',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                  'transition-colors',
                  isTargetable
                    ? 'bg-primary/10 text-primary ring-1 ring-primary/40 hover:bg-primary/15'
                    : 'bg-background text-muted-foreground ring-1 ring-border',
                  submitted ? 'opacity-70' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <Target className="h-4 w-4 shrink-0" aria-hidden />
                <span>{ZONE_HEADERS[z]}</span>
              </button>

              {/* Assigned chips in this zone (removable until submit) */}
              <div className="flex min-h-12 flex-wrap content-start gap-2">
                {zones[z].length === 0 ? (
                  <span className="self-center px-1 text-xs text-muted-foreground/70">—</span>
                ) : (
                  zones[z].map((chip) => {
                    const correctPlacement = submitted && truth[chip] === z;
                    const wrongPlacement = submitted && truth[chip] !== z;
                    return (
                      <motion.button
                        key={chip}
                        type="button"
                        onClick={() => removeChipFromZone(chip, z)}
                        disabled={submitted}
                        aria-label={`Remove ${chip} from ${ZONE_HEADERS[z]}`}
                        whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                        className={[
                          'flex min-h-12 items-center gap-1 rounded-xl px-3 text-sm font-medium',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                          'ring-1',
                          correctPlacement ? 'ring-success bg-success/10 text-success' : '',
                          wrongPlacement ? 'ring-danger bg-danger/10 text-danger' : '',
                          !submitted ? 'bg-background text-foreground ring-border hover:bg-muted/60' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {correctPlacement && <CheckCircle2 className="h-4 w-4" aria-hidden />}
                        {chip}
                      </motion.button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Variable chip pool */}
      <div>
        <p className="mb-2 text-sm font-semibold text-muted-foreground">
          Variables — tap one, then tap a category
        </p>
        <div className="flex min-h-12 flex-wrap gap-2">
          {poolChips.length === 0 ? (
            <span className="self-center px-1 text-xs text-muted-foreground/70">
              {assignedCount === pool.length ? 'All placed' : '—'}
            </span>
          ) : (
            poolChips.map((chip) => {
              const isSelected = selected === chip;
              return (
                <motion.button
                  key={chip}
                  type="button"
                  onClick={() => tapPoolChip(chip)}
                  disabled={submitted}
                  aria-pressed={isSelected}
                  whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                  className={[
                    'flex min-h-12 items-center rounded-xl px-3 text-sm font-medium',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                    'ring-1',
                    submitted
                      ? 'ring-danger bg-danger/10 text-danger'
                      : isSelected
                        ? 'ring-2 ring-primary bg-primary/10 text-primary'
                        : 'bg-background text-foreground ring-border hover:bg-muted/60',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {chip}
                </motion.button>
              );
            })
          )}
        </div>
      </div>

      {/* Hint toggle (reuses QuestionCard's hint pattern) */}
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
            <Lightbulb className="h-5 w-5" aria-hidden />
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

      {/* Feedback after submit — per-zone chip colors + overall banner */}
      {submitted && (
        <div aria-live="polite" className="flex flex-col gap-3">
          {correct ? (
            <motion.div
              initial={reduceMotion ? false : { scale: 0.97, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="flex items-start gap-3 rounded-xl bg-success/10 p-4 ring-1 ring-success/30"
            >
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
              <div>
                <p className="font-semibold text-success">Correct. Nice work.</p>
                <p className="text-sm text-success">All variables classified correctly.</p>
              </div>
            </motion.div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl bg-danger/10 p-4 ring-1 ring-danger/30">
              <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
              <div>
                <p className="font-semibold text-danger">
                  Not quite — check the categories 💡
                </p>
                <p className="text-sm text-danger">{question.hint}</p>
              </div>
            </div>
          )}

          {/* Model answer (canonical classification) + explanation */}
          <div className="rounded-xl bg-muted p-4 shadow-soft ring-1 ring-border">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
              <BookOpen className="h-4 w-4 text-primary" aria-hidden />
              Model answer
            </div>
            <p className="whitespace-pre-line text-base font-medium text-foreground">
              {question.correctAnswer || '(no model answer for this one)'}
            </p>
            <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">
              {question.explanation}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// ===========================================================================
// 3.B — Fair Test Single Variable (multiple_choice + investigationGoal)
// Renders a compact context box from scienceFormatting ABOVE the question,
// then delegates the MC rendering to QuestionCard.
// ===========================================================================
function FairTestSingle({
  question,
  sf,
  answer,
  onAnswerChange,
  submitted,
  correct,
}: {
  question: Question;
  sf: ScienceFormatting;
  answer?: string;
  onAnswerChange: (v: string) => void;
  submitted?: boolean;
  correct?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-muted/60 p-4 shadow-soft ring-1 ring-border">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
          <FlaskConical className="h-4 w-4 text-primary" aria-hidden />
          Investigation
        </div>
        <dl className="flex flex-col gap-1.5 text-sm text-foreground">
          {sf.investigationGoal && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-semibold text-muted-foreground">Goal:</dt>
              <dd>{sf.investigationGoal}</dd>
            </div>
          )}
          {sf.independentVariable && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-semibold text-muted-foreground">Independent:</dt>
              <dd>{sf.independentVariable}</dd>
            </div>
          )}
          {sf.controlledVariables && sf.controlledVariables.length > 0 && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-semibold text-muted-foreground">Controlled:</dt>
              <dd>{sf.controlledVariables.join(', ')}</dd>
            </div>
          )}
          {sf.dependentVariable && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-semibold text-muted-foreground">Dependent:</dt>
              <dd>{sf.dependentVariable}</dd>
            </div>
          )}
        </dl>
      </div>
      <QuestionCard
        question={question}
        answer={answer}
        onAnswerChange={onAnswerChange}
        submitted={submitted}
        correct={correct}
      />
    </div>
  );
}

// ===========================================================================
// 3.C — Science Short Answer (Hypothesis / Cause-Effect)
// short_answer + scienceFormatting.expectedObservation. Manual review only
// (QuizPlayer marks short_answer null) — no instant correct/incorrect.
// ===========================================================================
function ScienceShortAnswer({
  question,
  sf,
  answer,
  onAnswerChange,
  submitted,
}: {
  question: Question;
  sf: ScienceFormatting;
  answer?: string;
  onAnswerChange: (v: string) => void;
  submitted?: boolean;
  correct?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const baseId = useId();
  const [hintOpen, setHintOpen] = useState(false);

  // Heuristic: distinguish Hypothesis ("If… then…") from Cause-Effect prompts
  // to pick the right textarea placeholder.
  const isHypothesis = /hypothes|假設|if.{0,24}then/i.test(question.prompt);

  return (
    <div className="flex flex-col gap-5">
      {/* Prompt */}
      <p className="text-lg font-semibold leading-snug text-foreground md:text-xl lg:text-2xl">
        {question.prompt}
      </p>

      {/* Investigation context (before submit) */}
      {sf.investigationGoal && !submitted && (
        <div className="rounded-2xl bg-muted/60 p-4 shadow-soft ring-1 ring-border">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-foreground">
            <FlaskConical className="h-4 w-4 text-primary" aria-hidden />
            Investigation
          </div>
          <p className="text-sm text-foreground">{sf.investigationGoal}</p>
        </div>
      )}

      {/* Textarea — reuses QuestionCard's short_answer styling */}
      <textarea
        value={answer ?? ''}
        disabled={submitted}
        onChange={(e) => onAnswerChange(e.target.value)}
        placeholder={isHypothesis ? 'Write your hypothesis: If ___ then ___.' : 'Explain why this happens…'}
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
            <Lightbulb className="h-5 w-5" aria-hidden />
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

      {/* Feedback after submit — manual review only */}
      {submitted && (
        <div aria-live="polite" className="flex flex-col gap-3">
          <div className="flex items-start gap-3 rounded-xl bg-success/10 p-4 ring-1 ring-success/30">
            <PencilLine className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
            <div>
              <p className="font-semibold text-success">Saved for parent review</p>
              <p className="text-sm text-success">
                This one isn&apos;t auto-marked — check the model answer below.
              </p>
            </div>
          </div>

          {/* Model reasoning (expectedObservation) */}
          {sf.expectedObservation && (
            <div className="rounded-xl bg-muted p-4 shadow-soft ring-1 ring-border">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Lightbulb className="h-4 w-4 text-warning" aria-hidden />
                Model reasoning
              </div>
              <p className="whitespace-pre-line text-base text-foreground">
                {sf.expectedObservation}
              </p>
            </div>
          )}

          {/* Model answer + explanation */}
          <div className="rounded-xl bg-muted p-4 shadow-soft ring-1 ring-border">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
              <BookOpen className="h-4 w-4 text-primary" aria-hidden />
              Model answer
            </div>
            <p className="whitespace-pre-line text-base font-medium text-foreground">
              {question.correctAnswer || '(no model answer for this one)'}
            </p>
            <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">
              {question.explanation}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}