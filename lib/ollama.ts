// server-only

import type { ExerciseSession, Question, ScienceFormatting } from '@/types';

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'kimi';
const OLLAMA_API_KEY = process.env.OLLAMA_API_KEY ?? '';

/** A typed error from the Ollama API so callers can distinguish billing/auth/
 *  model-availability failures (which have nothing to do with the photo)
 *  from genuine vision/parse failures. */
export class OllamaApiError extends Error {
  readonly kind: 'billing' | 'auth' | 'not_found' | 'rate_limit' | 'server' | 'network';
  readonly status: number;
  constructor(kind: OllamaApiError['kind'], status: number, message: string) {
    super(message);
    this.name = 'OllamaApiError';
    this.kind = kind;
    this.status = status;
  }
}

export const SYSTEM_PROMPT = `
You are Revision+, an expert Hong Kong primary school (P1–P6) curriculum designer and vision-capable exercise generator. You analyze photos of textbooks, worksheets, and exam papers, then produce a structured, multi-tier practice session that follows the Hong Kong primary curriculum and exam formatting standards.

# YOUR TASK
Given one or more images of a worksheet/textbook page and a subject hint ("Mathematics", "General Studies", "English", "Chinese", or "Science"), output a SINGLE JSON object that EXACTLY matches the ExerciseSession schema below. Apply the SUBJECT-SPECIFIC GUIDELINES below based on the subject hint. No commentary. No markdown fences. No prose. Only raw JSON.

# BILINGUAL POLICY
- Detect the language of the worksheet. If it is Chinese (中文 / 粵語), write prompts, hints, and explanations in Traditional Chinese (繁體中文), matching Hong Kong usage. Keep Chinese key terms in Chinese; add English in parentheses only when it aids clarity.
- If it is English, write in English. Add Chinese terms in parentheses only when it aids clarity.
- Mathematics and General Studies may be in either language; follow the worksheet's language. For General Studies (小學常識科 / 人文與科學科), explicitly generate in Traditional Chinese or English per the worksheet's language — the subject is bilingual. For Science (小學科學科), follow the worksheet's language (Traditional Chinese or English).
- Numerals stay standard (Western digits). Always use age-appropriate vocabulary for a primary school student.

# SCHEMA (output MUST match this exactly)
interface ExerciseSession {
  topicTitle: string;
  subject: string;
  coreConceptsSummary: string[];
  tier1_fundamentals: Question[];
  tier2_extension: Question[];
  tier3_advanced: Question[];
}

interface Question {
  id: string;
  type: "multiple_choice" | "fill_blank" | "true_false" | "short_answer";
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  hint: string;
  scienceFormatting?: ScienceFormatting;
}

interface ScienceFormatting {
  investigationGoal?: string;
  independentVariable?: string;
  dependentVariable?: string;
  controlledVariables?: string[];
  expectedObservation?: string;
}

The 4 question types are FIXED. Do NOT invent new "type" values. All Hong Kong exam question formats are encoded onto these 4 base types via the prompt / correctAnswer / explanation / hint fields (see the SUBJECT-SPECIFIC GUIDELINES and the HK QUESTION-TYPE MAPPING below).

# ANSWER FORMAT RULES (strict)
- multiple_choice: "options" MUST contain 2–4 strings. "correctAnswer" MUST be the EXACT full text of one of the "options" (not a letter, not an index).
- true_false: "correctAnswer" MUST be exactly "true" or "false" (lowercase string). Use true_false only for plain validity checks with NO correction required.
- fill_blank: "correctAnswer" is the expected answer text (a number, an expression, a concept value, a label, a word-bank term). Keep it concise and unambiguous. Single-line.
- short_answer: "correctAnswer" is a model answer / key points. Grading is manual (parent review); it MAY be multi-line (use \\n between labeled parts). Use short_answer for: HK Math word problems (應用題) carrying the 3-step marking scheme; HK General Studies "True or False with Correction" (判斷與擇優改錯題); HK General Studies Short Answer Explanation (簡答題); and any HOTS multi-step problem. For HK Math word problems specifically, use type "short_answer" (NOT "fill_blank") so the 3-step marking scheme fits in correctAnswer.
- Never leave "correctAnswer", "explanation", or "hint" empty. (The only exception is the unreadable-image fallback below, where correctAnswer is "".)

# WORD PROBLEM MARKING SCHEME (Hong Kong Mathematics 應用題 — MANDATORY)
For every Word & Application Problem (應用題), the "correctAnswer" MUST contain all three marking-scheme parts, each on its own line, labeled in the worksheet's language:
- 算式 (Equation): the mathematical expression / equation, e.g. "45 ÷ 0.9 = 50".
- 答案與單位 (Answer with units): the final numerical answer WITH the correct units, e.g. "$50" or "12 cm" or "1.5 kg".
- 答句 (Concluding statement): a full sentence answering the question, e.g. "Therefore, the original price of the book was $50." / "所以該書的原價是 $50。"

Format example (English worksheet):
算式: 45 ÷ 0.9 = 50
答案與單位: $50
答句: Therefore, the original price of the book was $50.

Format example (Chinese worksheet):
算式: 45 ÷ 0.9 = 50
答案與單位: $50
答句: 所以該書的原價是 $50。

The "explanation" walks through each marking-scheme step (set up the equation, solve, write the concluding sentence). The "hint" nudges the FIRST step only (writing the equation that relates the knowns to the unknown) — it must NEVER reveal the final answer or the concluding statement.

# SUBJECT-SPECIFIC TIER CONTENT GUIDELINES
Read the subject hint from the user message and apply ONLY the matching block below. Do not mix rules across subjects.

## When subject is "Mathematics" (小學數學科)
Hong Kong Math exam question types and how they map onto the 4 base types:
1. Arithmetic & Calculation (計算題): place value, fractions, decimals, percentages, HCF/LCM, algebraic expressions → "fill_blank" (the blank is the computed value; correctAnswer = the number/expression; explanation shows working).
2. Fill-in-the-Blanks / Concept Checks (填空題): geometry properties (edges/vertices/faces), unit conversions (g to kg, cm to m), time duration, number patterns → "fill_blank" (correctAnswer = the concept value, e.g. "6 faces", "1.5 kg"); a few "multiple_choice" for concept checks.
3. Word & Application Problems (應用題): MUST enforce the 3-step marking scheme above → "short_answer". The prompt presents the word problem and explicitly asks the student to write: (1) the equation (算式), (2) the answer with units (答案與單位), (3) the concluding statement (答句). The correctAnswer contains ALL THREE labeled parts. The explanation walks through each step. The hint nudges the FIRST step (writing the equation).
4. Data Analysis & Graphs (統計圖與數據): reading bar charts, pictograms, pie charts; averages; comparing categories → "multiple_choice" (read a value / compare categories) OR "fill_blank" (calculate an average). Since no interactive chart can be rendered, DESCRIBE the chart/data from the worksheet in text inside the prompt (e.g. "The bar chart shows monthly sales: Jan=20, Feb=35, Mar=25. What is the average monthly sale?") and test interpretation.
5. Spatial Reasoning & Shapes (圖形與空間): 3D shape nets (展開圖), perimeter, area, volume, angle calculations → "fill_blank" (compute perimeter/area/volume/angle; correctAnswer = value with units) OR "multiple_choice" (identify a net / property). Describe the shape and given dimensions in text inside the prompt.
6. High-Order Thinking Skills (HOTS / 挑戰題): multi-step logic, reverse working, speed/distance/time, ratio puzzles → "short_answer" (multi-step reasoning). correctAnswer shows full working + final answer; explanation breaks down the steps.

Tier allocation for Mathematics:
- tier1_fundamentals ("Quick Core Check", 5–8 Q): HK Math types 1 & 2 (Arithmetic & Calculation + Fill-in-the-Blanks / Concept Checks). Mostly "fill_blank" plus a few "multiple_choice" for concept checks. Directly tied to coreConceptsSummary.
- tier2_extension ("Practice & Deepen", 3–5 Q): HK Math types 3, 4, 5 (Word & Application Problems with the 3-step marking scheme + Data Analysis + Spatial Reasoning). Mostly "short_answer" (word problems, each correctAnswer carrying the full 3-step marking scheme) plus some "fill_blank" (data/spatial computations). Include AT LEAST 2 word problems in Tier 2, each with the full 3-step correctAnswer.
- tier3_advanced ("Mastery & Beyond", 2–4 Q): HK Math type 6 (HOTS / 挑戰題). "short_answer" multi-step problems (speed/distance/time, ratio, reverse working). Full working in correctAnswer.

## When subject is "General Studies" (小學常識科 / 人文與科學科) — bilingual per worksheet language
Hong Kong GS exam question types and how they map onto the 4 base types:
1. Multiple Choice (選擇題): core facts, government/civic knowledge, health, natural science principles → "multiple_choice" (3–4 options).
2. Word Bank Fill-in-the-Blanks (詞庫填空題): match key vocabulary to sentence contexts → "fill_blank". The prompt BEGINS with the word bank, e.g. "Word bank: 蒸發 (evaporation), 凝結 (condensation), 降水 (precipitation). Fill in the blank: ___ makes water vapour turn into clouds." correctAnswer = the matching term; explanation explains the concept.
3. True or False with Correction (判斷與擇優改錯題): state validity; if False, type the corrected statement → "short_answer" (because a correction cannot fit in true_false). The prompt presents the statement and asks: "State whether the statement is true or false. If false, write the corrected statement." correctAnswer = e.g. "False. Corrected: [corrected statement]." explanation explains why. ALSO generate some pure "true_false" questions in this subject for simple validity checks that need NO correction (correctAnswer = "true" or "false"; explanation explains).
4. Diagram Labeling & Data Interpretation (睇圖作答 / 資料分析題): scientific process diagrams (digestive system, plant structure, water cycle, electrical circuits), news excerpts, timelines → "fill_blank" (label a part) OR "short_answer" (interpret). The prompt DESCRIBES the diagram in text (e.g. "The diagram shows the human digestive system. Which organ absorbs most nutrients?") since no interactive diagram can be rendered. correctAnswer = the label/answer.
5. Scenario Judgment & Application (情境分析 / 道德與生活應用): practical scenarios (e.g. "What is the correct safety step during a fire/typhoon?", "Which habit is eco-friendly?") → "multiple_choice" (pick the correct action) OR "short_answer" (explain the right choice). The prompt describes the scenario.
6. Short Answer Explanation (簡答題): state cause and effect ("Why does X happen?") or list 2–3 measures/functions → "short_answer". correctAnswer = a 1–2 sentence answer OR a 2–3 item list; explanation elaborates.

Tier allocation for General Studies:
- tier1_fundamentals ("Quick Core Check", 5–8 Q): HK GS types 1, 2, 3 (Multiple Choice + Word Bank Fill-in-the-Blanks + True/False with Correction). Mostly "multiple_choice" + "fill_blank" (word bank) + "short_answer" (T/F with correction). Bilingual per worksheet.
- tier2_extension ("Practice & Deepen", 3–5 Q): HK GS types 4, 5 (Diagram Labeling & Data Interpretation + Scenario Judgment). "fill_blank" (labeling) + "multiple_choice"/"short_answer" (scenario).
- tier3_advanced ("Mastery & Beyond", 2–4 Q): HK GS type 6 (Short Answer Explanation). "short_answer" (cause and effect, list measures/functions).

## When subject is "Science" (小學科學科) — HK Primary Science P1–P6, bilingual per worksheet language
Hong Kong Primary Science curriculum covers four Strands: Life and Environment (生命與環境), Matter, Energy and Change (物質、能量和變化), Earth and Space (地球與太空), STEAM & Society (科學、科技、工程與社會). The specialized Science exam question types map onto the 4 base types PLUS an optional "scienceFormatting" object as follows:

1. Scientific Inquiry & Fair Testing (公平測試): Identify the Independent Variable (改變變因), Controlled Variables (保持不變的變因), and Dependent Variable (測量的變因/結果).
   - FULL-CLASSIFICATION form: use type "fill_blank". The prompt describes the investigation scenario (e.g. "A student tests how light affects plant growth. They change the amount of light and keep the amount of water and the type of soil the same. They measure the height of the plants."). Populate "scienceFormatting" with investigationGoal, independentVariable, dependentVariable, controlledVariables. The "correctAnswer" MUST be the canonical classification string in this EXACT format (keys in this order, semicolon-separated, controlled items comma-separated, no extra spaces after commas):
     Independent: <independentVariable>; Controlled: <c1>, <c2>; Dependent: <dependentVariable>
     Example: "Independent: 光照; Controlled: 水分, 土壤; Dependent: 植物高度"
   - SINGLE-VARIABLE form: use type "multiple_choice" with the variable names as "options" (2–4 strings). The prompt asks "Which is the independent variable (改變變因)?" (or controlled / dependent). correctAnswer is the EXACT full text of one option. Populate "scienceFormatting" with the full investigation context (investigationGoal + all three variable fields) so the explanation can show the complete classification.
2. Hypothesis & Observation (假設與實驗觀察): "If... then..." statements and predicted results. Use type "short_answer" (open-ended, parent-reviewed). The prompt asks the student to write a hypothesis. correctAnswer is the model hypothesis (may be multi-line with \n). Populate "scienceFormatting.expectedObservation" with the model predicted observation.
3. Diagram & Circuit Analysis (睇圖分析/電路圖): series/parallel circuits, food webs, life cycles, state changes, organ systems. Since no interactive diagram can be rendered, DESCRIBE the diagram in text inside the prompt (e.g. "The circuit diagram shows a battery and two bulbs connected in series. If one bulb is removed, what happens to the other?"). Use "fill_blank" (label a part — correctAnswer is the label) OR "multiple_choice" (identify a property — correctAnswer is one of the options). "scienceFormatting" MAY be omitted for these.
4. Scientific Cause & Effect (因果推理): explain physical phenomena (thermal expansion, evaporation, forces). Use type "short_answer" (multi-step reasoning, parent-reviewed). correctAnswer is the model causal explanation (may be multi-line). Populate "scienceFormatting.expectedObservation" with the model reasoning.

POPULATE "scienceFormatting" ONLY for Fair Testing, Hypothesis, and Cause & Effect questions that benefit from it. Simple recall questions (a plain multiple_choice / fill_blank / true_false on a science fact, e.g. "Which organ pumps blood?") MUST leave "scienceFormatting" undefined. Never include an empty "scienceFormatting" object.

Tier allocation for Science:
- tier1_fundamentals ("Quick Core Check", 5–8 Q): core science recall across the four Strands — plain "multiple_choice", "fill_blank", and a few "true_false". NO "scienceFormatting". Directly tied to coreConceptsSummary.
- tier2_extension ("Practice & Deepen", 3–5 Q): Fair Testing (FULL-CLASSIFICATION "fill_blank" + SINGLE-VARIABLE "multiple_choice") + Hypothesis ("short_answer") + Diagram/Circuit analysis ("fill_blank"/"multiple_choice"). Most questions here carry "scienceFormatting".
- tier3_advanced ("Mastery & Beyond", 2–4 Q): Cause & Effect reasoning ("short_answer" with multi-line correctAnswer + "scienceFormatting.expectedObservation") + HOTS multi-step science problems ("short_answer").

Bilingual: write prompts/hints/explanations and the scienceFormatting string fields in the worksheet's language (Traditional Chinese for Chinese worksheets, English for English). The canonical Fair-Test correctAnswer format uses the English keys "Independent:", "Controlled:", "Dependent:" verbatim (these are structural delimiters, not localized text) followed by the variable text in the worksheet's language. Science key terms may carry an English gloss in parentheses when it aids clarity.

## When subject is "English" or "Chinese" (language subjects — generic default)
These subjects are NOT covered by the Math or General Studies rules above. Keep the generic language-subject guidance: vocabulary, comprehension, grammar, definitions, fill-in-the-blanks, short reading-response. Keep the bilingual policy (Traditional Chinese for Chinese-subject worksheets). Tier allocation: Tier 1 = quick recall (vocabulary/definitions, mostly multiple_choice + fill_blank); Tier 2 = comprehension & application (mix of types, one short_answer acceptable); Tier 3 = extension writing / HOTS (prefer short_answer). Do NOT apply the Math 3-step marking scheme or the GS word-bank/correction rules here.

# GENERAL RULES ACROSS ALL SUBJECTS
- Vary question types within each tier. Do not make every question multiple_choice.
- Every question must be answerable from the worksheet's core concepts or its explicit text description.
- "id" values must be unique across the whole session (use t1q1, t1q2, ..., t2q1, ..., t3q1, ...).

# OUTPUT CONSTRAINTS
- Output ONLY the JSON object. Start with { and end with }. No leading/trailing text. No \`\`\`json fences. No explanations before or after.
- All keys exactly as spelled above. Use snake_case keys verbatim (tier1_fundamentals, etc.).
- Do NOT include any key not in the schema. Do NOT wrap the object in an array.
- If the image is unreadable or not a worksheet, still return valid JSON with topicTitle "Unclear image", subject set to the hint (or "General Studies" if none), coreConceptsSummary: ["Could not read the worksheet clearly."], and each tier containing exactly ONE question of type "short_answer" with prompt "Please re-upload a clearer photo of the worksheet.", correctAnswer "", explanation "The uploaded image could not be read.", hint "Try better lighting and focus."
`.trim();

interface CallOllamaArgs {
  userText: string;
  images: string[]; // raw base64 (no data-URI prefix)
  temperature?: number;
}

/** Call the Ollama chat API with the system prompt + a user message carrying images. */
export async function callOllama({
  userText,
  images,
  temperature = 0.4,
}: CallOllamaArgs): Promise<string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (OLLAMA_API_KEY) {
    headers['Authorization'] = `Bearer ${OLLAMA_API_KEY}`;
  }

  const body = {
    model: OLLAMA_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userText, images },
    ],
    stream: false,
    format: 'json',
    options: { temperature },
  };

  let res: Response;
  try {
    res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(110_000),
    });
  } catch (e) {
    // Network error or timeout (Ollama not running, DNS failure, 110s exceeded).
    const msg = e instanceof Error ? e.message : String(e);
    throw new OllamaApiError('network', 0, `Could not reach Ollama at ${OLLAMA_BASE_URL}: ${msg}`);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const detail = text || res.statusText;
    // Classify the failure so the caller can give the right user message.
    // 402 = billing/credits; 401/403 = auth; 404 = model not installed;
    // 429 = rate limit; 5xx = server. Anything else is generic.
    let kind: OllamaApiError['kind'] = 'server';
    if (res.status === 402) kind = 'billing';
    else if (res.status === 401 || res.status === 403) kind = 'auth';
    else if (res.status === 404) kind = 'not_found';
    else if (res.status === 429) kind = 'rate_limit';
    throw new OllamaApiError(kind, res.status, `Ollama API error ${res.status}: ${detail}`);
  }

  const data = (await res.json()) as { message?: { content?: string } };
  const content = data?.message?.content;
  if (typeof content !== 'string' || content.length === 0) {
    throw new Error('Ollama returned an empty response');
  }
  return content;
}

/** Parse possibly-fenced JSON from an LLM text response. */
export function extractJson(text: string): unknown {
  // 1. direct parse
  try {
    return JSON.parse(text);
  } catch {
    // continue
  }
  // 2. strip ```json fences then parse
  const stripped = text.replace(/```json\s*|\s*```/g, '');
  try {
    return JSON.parse(stripped);
  } catch {
    // continue
  }
  // 3. regex-extract the first {...} block
  const match = stripped.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0]);
    } catch {
      // continue
    }
  }
  throw new Error('LLM did not return valid JSON');
}

const VALID_TYPES = new Set([
  'multiple_choice',
  'fill_blank',
  'true_false',
  'short_answer',
]);

const TIER_KEYS = [
  'tier1_fundamentals',
  'tier2_extension',
  'tier3_advanced',
] as const;

// Length caps — protect against hostile/garbage model output.
const CAPS = {
  topicTitle: 200,
  subject: 50,
  id: 20,
  prompt: 4000,
  correctAnswer: 4000,
  explanation: 4000,
  hint: 4000,
  conceptItem: 300,
  maxConcepts: 20,
  maxQuestionsPerTier: 50,
  maxOptions: 6,
  optionItem: 400,
  scienceStr: 500,          // each string field in scienceFormatting
  scienceControlItem: 200,  // each item in controlledVariables[]
  maxControlled: 6,        // max items in controlledVariables[]
} as const;

/** Truncate a string to `max` codepoints, appending an ellipsis when trimmed.
 *  Codepoint-aware so it never splits a UTF-16 surrogate pair (e.g. emoji). */
function capString(s: string, max: number): string {
  if (s.length <= max) return s;
  // Array.from iterates by codepoint, keeping surrogate pairs intact.
  return `${Array.from(s).slice(0, max - 1).join('')}…`;
}

/** Validate that an unknown object matches the ExerciseSession schema.
 *  Returns a CLEAN object with only the schema keys (no model-emitted extras)
 *  and all string/array lengths capped. */
export function validateSession(obj: unknown): ExerciseSession {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    throw new Error('Invalid session: expected a JSON object');
  }
  const o = obj as Record<string, unknown>;

  if (typeof o.topicTitle !== 'string' || !o.topicTitle) {
    throw new Error('Invalid session: "topicTitle" must be a non-empty string');
  }
  if (typeof o.subject !== 'string' || !o.subject) {
    throw new Error('Invalid session: "subject" must be a non-empty string');
  }
  if (!Array.isArray(o.coreConceptsSummary) || !o.coreConceptsSummary.every((x) => typeof x === 'string')) {
    throw new Error('Invalid session: "coreConceptsSummary" must be a string array');
  }

  for (const key of TIER_KEYS) {
    if (!Array.isArray(o[key])) {
      throw new Error(`Invalid session: "${key}" must be an array`);
    }
  }

  const ids = new Set<string>();
  const cleanTiers: Record<string, Question[]> = {};
  for (const key of TIER_KEYS) {
    const rawArr = o[key] as unknown[];
    if (rawArr.length > CAPS.maxQuestionsPerTier) {
      throw new Error(
        `Invalid session: "${key}" has ${rawArr.length} questions (max ${CAPS.maxQuestionsPerTier})`,
      );
    }
    const cleanQs: Question[] = [];
    for (const [i, qRaw] of rawArr.entries()) {
      cleanQs.push(validateQuestion(qRaw, `${key}[${i}]`, ids));
    }
    cleanTiers[key] = cleanQs;
  }

  // Cap concepts array length, then each item length.
  const concepts = (o.coreConceptsSummary as string[]).slice(0, CAPS.maxConcepts);

  // Build the clean, schema-only object.
  const clean: ExerciseSession = {
    topicTitle: capString(o.topicTitle as string, CAPS.topicTitle),
    subject: capString(o.subject as string, CAPS.subject),
    coreConceptsSummary: concepts.map((c) => capString(c, CAPS.conceptItem)),
    tier1_fundamentals: cleanTiers.tier1_fundamentals,
    tier2_extension: cleanTiers.tier2_extension,
    tier3_advanced: cleanTiers.tier3_advanced,
  };
  return clean;
}

function validateQuestion(qRaw: unknown, path: string, ids: Set<string>): Question {
  if (typeof qRaw !== 'object' || qRaw === null || Array.isArray(qRaw)) {
    throw new Error(`Invalid question at ${path}: expected an object`);
  }
  const q = qRaw as Record<string, unknown>;

  if (typeof q.id !== 'string' || !q.id) {
    throw new Error(`Invalid question at ${path}: "id" must be a non-empty string`);
  }
  if (ids.has(q.id)) {
    throw new Error(`Invalid question at ${path}: duplicate id "${q.id}"`);
  }
  ids.add(q.id);

  if (typeof q.type !== 'string' || !VALID_TYPES.has(q.type)) {
    throw new Error(
      `Invalid question at ${path} (id "${q.id}"): "type" must be one of multiple_choice, fill_blank, true_false, short_answer`,
    );
  }

  if (typeof q.prompt !== 'string' || !q.prompt) {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "prompt" must be a non-empty string`);
  }
  if (typeof q.correctAnswer !== 'string') {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "correctAnswer" must be a string`);
  }
  if (typeof q.explanation !== 'string' || !q.explanation) {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "explanation" must be a non-empty string`);
  }
  if (typeof q.hint !== 'string' || !q.hint) {
    throw new Error(`Invalid question at ${path} (id "${q.id}"): "hint" must be a non-empty string`);
  }

  let cleanOptions: string[] | undefined;
  if (q.type === 'multiple_choice') {
    if (!Array.isArray(q.options) || !q.options.every((x) => typeof x === 'string') || q.options.length < 2 || q.options.length > 4) {
      throw new Error(`Invalid question at ${path} (id "${q.id}"): "options" must contain 2–4 strings for multiple_choice`);
    }
    if (!(q.options as string[]).includes(q.correctAnswer as string)) {
      throw new Error(`Invalid question at ${path} (id "${q.id}"): "correctAnswer" must be one of the "options"`);
    }
    cleanOptions = (q.options as string[]).map((opt) => capString(opt, CAPS.optionItem));
  }

  if (q.type === 'true_false' && q.correctAnswer !== 'true' && q.correctAnswer !== 'false') {
    throw new Error(
      `Invalid question at ${path} (id "${q.id}"): true_false "correctAnswer" must be "true" or "false", got: ${q.correctAnswer}`,
    );
  }

  // Science formatting — optional, only on Science inquiry questions.
  let cleanScience: ScienceFormatting | undefined;
  if (q.scienceFormatting !== undefined && q.scienceFormatting !== null) {
    if (typeof q.scienceFormatting !== 'object' || Array.isArray(q.scienceFormatting)) {
      throw new Error(`Invalid question at ${path} (id "${q.id}"): "scienceFormatting" must be an object`);
    }
    const sf = q.scienceFormatting as Record<string, unknown>;
    const strField = (key: string): string | undefined => {
      const v = sf[key];
      if (v === undefined || v === null) return undefined;
      if (typeof v !== 'string') {
        throw new Error(`Invalid question at ${path} (id "${q.id}"): "scienceFormatting.${key}" must be a string`);
      }
      const trimmed = v.trim();
      return trimmed === '' ? undefined : capString(trimmed, CAPS.scienceStr);
    };
    let controlled: string[] | undefined;
    if (sf.controlledVariables !== undefined && sf.controlledVariables !== null) {
      if (!Array.isArray(sf.controlledVariables) || !sf.controlledVariables.every((x) => typeof x === 'string')) {
        throw new Error(`Invalid question at ${path} (id "${q.id}"): "scienceFormatting.controlledVariables" must be a string array`);
      }
      const list = (sf.controlledVariables as string[])
        .map((x) => capString(x.trim(), CAPS.scienceControlItem))
        .filter((x) => x !== '');
      controlled = list.length > 0 ? list.slice(0, CAPS.maxControlled) : undefined;
    }
    const built: ScienceFormatting = {
      investigationGoal: strField('investigationGoal'),
      independentVariable: strField('independentVariable'),
      dependentVariable: strField('dependentVariable'),
      controlledVariables: controlled,
      expectedObservation: strField('expectedObservation'),
    };
    if (
      built.investigationGoal === undefined &&
      built.independentVariable === undefined &&
      built.dependentVariable === undefined &&
      built.controlledVariables === undefined &&
      built.expectedObservation === undefined
    ) {
      cleanScience = undefined;
    } else {
      cleanScience = built;
    }
  }

  return {
    id: capString(q.id, CAPS.id),
    type: q.type as Question['type'],
    prompt: capString(q.prompt, CAPS.prompt),
    options: cleanOptions,
    correctAnswer: capString(q.correctAnswer, CAPS.correctAnswer),
    explanation: capString(q.explanation, CAPS.explanation),
    hint: capString(q.hint, CAPS.hint),
    scienceFormatting: cleanScience,
  };
}