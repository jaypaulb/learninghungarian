// Content validation schemas — plain JS + zod so BOTH the import script
// (runtime image, no TS tooling) and the SvelteKit app (re-exported via
// $lib/content) share one source of truth. Payloads are versioned and
// type-discriminated: new exercise types (listening/speaking, SP3) are
// additive — no schema migration.
import { z } from 'zod';
import { CANONICAL_TAGS } from './dict/tags.mjs';
import { SLOT, dangling, fillSlot, oneSoundApart, tilesMake, wrongArticle } from './drill-frames.mjs';
// @ts-ignore: Node strips the types itself; the type check does not allow a .ts path
import { QUANTITY_KINDS } from '../src/lib/engine/numbers-hu.ts';

export const PAYLOAD_SCHEMA_VERSION = 1;

const base = { translation: z.string().optional(), hint: z.string().optional() };

export const exercisePayloads = {
  fill_blank: z.object({
    ...base,
    prompt: z.string().min(1), // sentence containing ___
    answer: z.string().min(1)
  }),
  mcq: z.object({
    ...base,
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    correctIndex: z.number().int().nonnegative()
  }),
  dropdown: z.object({
    ...base,
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    correct: z.string().min(1)
  }),
  card_flip: z.object({
    ...base,
    front: z.string().min(1),
    back: z.string().min(1)
  }),
  sentence_build: z.object({
    ...base,
    words: z.array(z.string().min(1)).min(2),
    answer: z.string().min(1)
  }),
  transform: z.object({
    ...base,
    prompt: z.string().min(1),
    instruction: z.string().min(1),
    answer: z.string().min(1)
  }),
  dialogue: z.object({
    ...base,
    intro: z.string().optional(),
    gaps: z
      .array(
        z.object({
          before: z.string(),
          answer: z.string().min(1),
          after: z.string(),
          translation: z.string().optional()
        })
      )
      .min(1)
  }),
  speaking: z.object({
    ...base,
    // Whisper mangles isolated words; phrases of 2+ words transcribe well
    // (verified on HAL 2026-07-05). Enforce at authoring time.
    promptText: z.string().regex(/\s/, 'speaking prompts must be phrases (2+ words), not single words'),
    expected: z.string().min(1)
  }),
  listening: z
    .object({
      ...base,
      audioText: z.string().min(1), // Hungarian the learner HEARS, never sees
      mode: z.enum(['transcribe', 'meaning']),
      answer: z.string().optional(), // transcribe: accent-aware compare
      options: z.array(z.string().min(1)).min(2).optional(), // meaning
      correctIndex: z.number().int().nonnegative().optional()
    })
    .superRefine((p, ctx) => {
      if (p.mode === 'transcribe' && !p.answer)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'transcribe mode requires answer' });
      if (p.mode === 'meaning' && (!p.options || p.correctIndex === undefined))
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'meaning mode requires options + correctIndex' });
    })
};

export const exerciseTypes = Object.keys(exercisePayloads);

// Which language a field is in, for `content:qa` (scripts/content-strings.mjs). Learners never see it,
// so it is left out of the content hash and changing it needs no version bump.
const language = z.enum(['hu', 'en', 'quoted']);
const marks = z
  .object({ prompt: language, options: language, left: language, right: language, points: language, back: language })
  .partial()
  .strict()
  .optional();

// Ids from content/skills.yaml; the content type checks that they exist.
const skillTags = z.array(z.string().min(1)).min(1).optional();

export const exerciseSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'exercise id must be kebab-case'),
    type: z.enum(/** @type {[string, ...string[]]} */ (exerciseTypes)),
    srs: z.array(z.string()).default([]),
    skills: skillTags, // replaces the lesson's defaultSkills
    lang: marks,
    payload: z.unknown()
  })
  .superRefine((ex, ctx) => {
    const result = exercisePayloads[/** @type {keyof typeof exercisePayloads} */ (ex.type)].safeParse(ex.payload);
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['payload', ...issue.path],
          message: `${ex.type}: ${issue.message}`
        });
      }
    }
  });

/** A picture in story YAML. `file` is its key in image-manifest.json; seed is a legacy field, zero for new pictures. */
export const illustrationSchema = z
  .object({
    file: z.string().regex(/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*\.webp$/),
    alt: z.string().trim().min(1),
    prompt: z.string().trim().min(1),
    seed: z.number().int().nonnegative()
  })
  .strict();

export const contentBlockSchema = z.object({
  type: z.enum(['prose', 'table', 'example', 'callout']),
  payload: z.record(z.string(), z.unknown()),
  lang: z.array(language).optional() // one per table column
});

export const srsItemSchema = z.object({
  id: z.string().regex(/^(vocab|grammar):[a-z0-9-]+$/),
  payload: z.record(z.string(), z.unknown()),
  lang: marks
});

// "Keep going" at the end of a lesson: what to read, look up, practise and act out next. checkLessonLinks
// (content-types.mjs) finds out whether they exist.
const linkIds = z.array(z.string().min(1)).min(1).refine((ids) => unique(ids), 'an id is listed twice').optional();
export const lessonLinksSchema = z.object({ stories: linkIds, grammar: linkIds, drills: linkIds, scenarios: linkIds }).strict();

export const lessonSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  version: z.number().int().positive(),
  position: z.number().int().nonnegative(),
  status: z.enum(['draft', 'reviewed', 'community_verified']).default('draft'),
  objectives: z.array(z.string()).default([]),
  prerequisites: z.array(z.string()).default([]),
  skills: z.array(z.enum(['reading', 'writing', 'listening', 'speaking'])).default([]),
  minutes: z.number().int().positive().optional(),
  defaultSkills: skillTags,
  sources: z.array(z.string()).default([]),
  provenance: z.record(z.string(), z.string()).default({}),
  blocks: z.array(contentBlockSchema).default([]),
  hungarianInEnglish: z.array(z.string().min(1)).default([]),
  srsItems: z.array(srsItemSchema).default([]),
  exercises: z.array(exerciseSchema).default([]),
  links: lessonLinksSchema.default({})
});

export const assessmentSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  tier: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
  title: z.string().min(1),
  description: z.string().optional(),
  version: z.number().int().positive(),
  hungarianInEnglish: z.array(z.string().min(1)).default([]),
  exercises: z.array(exerciseSchema).min(1)
});

export const skillsSchema = z.array(
  z.object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'skill id must be kebab-case'),
    name: z.string().min(1),
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    lesson: z.string().min(1)
  })
);

// Conversation role-plays (content/scenarios/). The limits also bound the size of the AI prompt
// (src/lib/server/ai/conversation.ts).
const bilingual = z.object({ hu: z.string().min(1).max(200), en: z.string().min(1).max(200) });
export const scenarioSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/).max(60),
    title: z.string().min(1).max(80),
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    register: z.enum(['formal', 'informal']),
    setting: z.string().min(1).max(200),
    aiRole: z.string().min(1).max(100),
    learnerRole: z.string().min(1).max(100),
    goals: z.array(z.string().min(1).max(100)).min(2).max(4),
    opening: bilingual,
    phrases: z.array(bilingual).min(1).max(15),
    maxTurns: z.number().int().min(2).max(20).default(12),
    version: z.number().int().positive(),
    status: z.enum(['draft', 'reviewed', 'community_verified']).default('draft'),
    sources: z.array(z.string().min(1)).min(1),
    provenance: z.record(z.string(), z.string()).optional()
  })
  .strict();

export const moduleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  tier: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
  title: z.string().min(1),
  description: z.string().optional(),
  position: z.number().int().nonnegative()
});

// ---- Mock exams (content/exams/<exam>/<slug>.yaml) ----

// Ids are used as object keys, where a name such as `constructor` is already taken.
const examKey = z
  .string()
  .regex(/^[a-z0-9-]+$/, 'id must be kebab-case')
  .refine((s) => !(s in {}), 'this id is reserved');
const unique = (/** @type {unknown[]} */ list) => new Set(list).size === list.length;
// A key that is only spaces or punctuation would give the point to a blank answer.
const answerKey = z.string().max(200).regex(/[\p{L}\p{N}]/u, 'an answer needs a letter or a digit');
const oneSlot = (/** @type {string} */ s) => s.split(SLOT).length === 2;
const oneGap = (/** @type {{ prompt: string }} */ p) => oneSlot(p.prompt);

const itemBase = {
  id: examKey,
  points: z.number().positive(),
  explanation: z
    .string()
    .min(1)
    .regex(/^[^`]*(`[^`]+`[^`]*)*$/, 'a ` that marks Hungarian is unbalanced or marks nothing'), // shown only in the results
  lang: marks
};

const matchPayload = z
  .object({
    ...base,
    prompt: z.string().min(1),
    left: z.array(z.string().min(1)).min(2),
    right: z.array(z.string().min(1)).min(2), // may hold more than `left`, as distractors
    pairs: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])) // [left, right]
  })
  .superRefine((p, ctx) => {
    const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pairs'], message });
    if (p.pairs.some(([l, r]) => l >= p.left.length || r >= p.right.length)) fail('a pair points outside left or right');
    if (p.pairs.length !== p.left.length || new Set(p.pairs.map(([l]) => l)).size !== p.left.length) fail('each left item needs exactly one pair');
    if (new Set(p.pairs.map(([, r]) => r)).size !== p.pairs.length) fail('a right item is used twice');
    if (!unique(p.right) || !unique(p.left)) fail('two items on one side read the same');
  });

export const examItemPayloads = {
  mcq: exercisePayloads.mcq
    .refine((p) => p.correctIndex < p.options.length, 'correctIndex is outside options')
    .refine((p) => unique(p.options), 'two options read the same'),
  dropdown: exercisePayloads.dropdown
    .refine((p) => p.options.includes(p.correct), 'correct is not one of the options')
    .refine((p) => unique(p.options), 'two options read the same')
    .refine(oneGap, 'the prompt needs exactly one ___'),
  fill_blank: exercisePayloads.fill_blank
    .extend({ answer: answerKey, accept: z.array(answerKey).min(1).optional() })
    .refine(oneGap, 'the prompt needs exactly one ___'),
  match: matchPayload
};

const examItem = z
  .object({ ...itemBase, type: z.enum(['mcq', 'dropdown', 'fill_blank', 'match']), payload: z.unknown() })
  .superRefine((item, ctx) => {
    const result = examItemPayloads[item.type].safeParse(item.payload);
    if (!result.success)
      for (const issue of result.error.issues)
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['payload', ...issue.path], message: `${item.type}: ${issue.message}` });
  });

const sectionBase = {
  id: examKey,
  title: z.string().min(1),
  minutes: z.number().positive(),
  points: z.number().positive()
};
const items = z.array(examItem).min(1);
const sectionSchema = z.discriminatedUnion('kind', [
  // `fromBank`: the ids of the exam topics' questions its one part was made of (content-types.mjs).
  z.object({ ...sectionBase, kind: z.literal('quiz'), fromBank: z.array(z.string()).min(1).optional(), parts: z.array(z.object({ items }).strict()).min(1) }),
  z.object({ ...sectionBase, kind: z.literal('reading'), parts: z.array(z.object({ text: z.string().min(1).optional(), items }).strict()).min(1) }),
  z.object({
    ...sectionBase,
    kind: z.literal('listening'),
    parts: z
      .array(
        z
          .object({
            text: z.string().min(1).optional(), // the instructions, shown above the recording
            audioText: z.string().min(1),
            dialogue: z.literal(true).optional(), // two voices: see dialogueLines in audio-lib.mjs
            plays: z.number().int().positive().default(2),
            items
          })
          .strict()
          .refine((p) => !p.dialogue || /^– \S.*(\n– \S.*)+$/.test(p.audioText.trim()), 'every line of a dialogue starts with "– ", and there are at least two')
      )
      .min(1)
  }),
  z.object({
    ...sectionBase,
    kind: z.literal('writing'),
    // The lengths keep the marking prompt small (app/src/lib/server/exams/writing.ts).
    tasks: z
      .array(
        z
          .object({
            id: examKey,
            task: z.string().min(1).max(100), // the kind of text
            prompt: z.object({ en: z.string().min(1).max(500), hu: z.string().min(1).max(500) }).strict(),
            points: z.array(z.object({ en: z.string().min(1).max(200), hu: z.string().min(1).max(200) }).strict()).min(1).max(6), // what the text must cover
            words: z
              .tuple([z.number().int().positive(), z.number().int().positive().max(200)])
              .refine(([min, max]) => min <= max, 'the word range is the wrong way round'),
            model: z.string().min(1).max(2500) // shown with the result
          })
          .strict()
      )
      .min(1)
      .max(2)
  }),
  z.object({
    ...sectionBase,
    kind: z.literal('speaking'),
    // The three stages of the ECL speaking exam (docs/exams/ecl.md), each with its own clock.
    stages: z
      .array(
        z
          .object({
            lang: marks,
            kind: z.enum(['introduction', 'conversation', 'picture']), // picture: the individual talk
            minutes: z.number().positive(),
            prompts: z.array(z.string().min(1).max(200)).min(1).max(6), // the examiner's; the first opens the stage
            images: z.array(illustrationSchema).min(1).max(4).optional(),
            samples: z.array(z.string().min(1)).min(1) // our own answers, to compare with
          })
          .strict()
          .refine((s) => s.kind !== 'picture' || s.images, 'a picture stage needs images')
      )
      .min(1)
      .max(3)
  })
]);

// A paper says how it is passed (app/src/lib/engine/exam-rules.ts judges it). Every threshold a rule
// names must be reached; `sections` narrows a rule to some sections, such as the written part.
const passRule = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    label: z.string().min(1),
    sections: z.array(z.string()).min(1).optional(),
    minPoints: z.number().positive().optional(), // of the sections' total
    minEach: z.number().positive().max(1).optional(), // share of the points, in every section
    minAverage: z.number().positive().max(1).optional() // mean of the sections' shares
  })
  .strict()
  .refine((r) => r.minPoints ?? r.minEach ?? r.minAverage, 'a pass rule needs minPoints, minEach or minAverage');

export const examSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    exam: z.enum(['cultural', 'citizenship', 'ecl']),
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).optional(),
    title: z.string().min(1),
    description: z.string().optional(),
    version: z.number().int().positive(),
    status: z.enum(['draft', 'reviewed', 'community_verified']).default('draft'),
    sources: z.array(z.string()).default([]),
    provenance: z.record(z.string(), z.string()).default({}),
    passRule: z.array(passRule).min(1),
    sections: z.array(sectionSchema).min(1)
  })
  .superRefine((p, ctx) => {
    const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (p.exam === 'ecl' && !p.level) fail('an ecl paper needs a level');
    const sectionIds = p.sections.map((s) => s.id);
    if (new Set(sectionIds).size !== sectionIds.length) fail('duplicate section id');
    // Writing tasks share the items' ids: an attempt's answers are stored by them.
    const itemIds = p.sections.flatMap((s) =>
      'parts' in s ? s.parts.flatMap((part) => part.items.map((i) => i.id)) : 'tasks' in s ? s.tasks.map((t) => t.id) : []
    );
    if (new Set(itemIds).size !== itemIds.length) fail('duplicate item id');
    // The notice about the AI is kept once for the attempt, so there is one place it can be given.
    if (p.sections.filter((s) => s.kind === 'writing').length > 1) fail('a paper has at most one writing section');
    if (p.sections.some((s) => s.kind === 'writing') && !(p.exam === 'ecl' && ['A2', 'B1', 'B2'].includes(p.level ?? ''))) {
      fail('a writing section is marked on the ECL criteria: it needs an ecl paper at A2, B1 or B2');
    }
    for (const s of p.sections) {
      if (s.kind === 'speaking') {
        const sum = s.stages.reduce((n, stage) => n + stage.minutes, 0);
        if (Math.abs(sum - s.minutes) > 1e-6) fail(`section ${s.id}: says ${s.minutes} minutes, its stages add up to ${sum}`);
      }
      if (!('parts' in s)) continue;
      const sum = s.parts.flatMap((part) => part.items).reduce((n, i) => n + i.points, 0);
      if (Math.abs(sum - s.points) > 1e-6) fail(`section ${s.id}: says ${s.points} points, its items add up to ${sum}`);
    }
    for (const rule of p.passRule) {
      const named = rule.sections ?? sectionIds;
      for (const id of named) if (!sectionIds.includes(id)) fail(`pass rule ${rule.id}: no section ${id}`);
      const max = p.sections.filter((s) => named.includes(s.id)).reduce((n, s) => n + s.points, 0);
      if ((rule.minPoints ?? 0) > max) fail(`pass rule ${rule.id}: needs more points than there are`);
    }
  });

/** content/writing/prompts.yaml: the tasks of /write. */
const taskText = z.object({ en: z.string().min(1), hu: z.string().min(1) }).strict();
export const writingSchema = z
  .object({
    status: z.enum(['draft', 'reviewed', 'community_verified']),
    version: z.number().int().min(1),
    sources: z.array(z.string()).min(1),
    provenance: z.record(z.string(), z.unknown()).optional(),
    prompts: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z0-9-]+$/),
            level: z.enum(['A1', 'A2', 'B1', 'B2']),
            kind: z.enum(['free', 'exam']),
            task: z.enum(['message', 'email', 'postcard', 'post', 'report', 'comment', 'essay']),
            prompt: taskText,
            points: z.array(taskText).min(3).max(6),
            minWords: z.number().int().min(1),
            maxWords: z.number().int().min(1),
            model: z.string().optional()
          })
          .strict()
          .refine((p) => p.minWords < p.maxWords, 'minWords must be below maxWords')
          .refine((p) => p.kind !== 'exam' || p.model, 'an exam task needs a model answer')
      )
      .min(1)
      .refine((all) => new Set(all.map((p) => p.id)).size === all.length, 'duplicate prompt id')
  })
  .strict();

// ---- Drills (content/drills/*.yaml) ----

const kebab = z.string().regex(/^[a-z0-9-]+$/, 'id must be kebab-case');
const frameBase = {
  id: kebab,
  hu: z.string().min(1).refine(oneSlot, `hu needs exactly one ${SLOT}`),
  en: z.string().min(1),
  why: z.string().min(1).optional() // one line, shown after the answer
};

/** One word of a sound pair. */
const pairWord = z
  .object({
    hu: z.string().regex(/^\p{Ll}+$/u, 'a sound pair is made of single words in lower case'),
    en: z.string().min(1),
    // Added by the import: whose recording the `commons` clip is.
    credit: z.object({ author: z.string(), licence: z.string(), licenceUrl: z.string().optional(), url: z.string() }).optional()
  })
  .strict();
const soundPairs = z.array(z.tuple([pairWord, pairWord])).min(1);

/** One variant per `ask`. What the app makes of each is in src/lib/server/drills/items.ts. */
export const drillFrameSchema = z.discriminatedUnion('ask', [
  z
    .object({
      ...frameBase,
      ask: z.literal('form'),
      en: frameBase.en.refine(oneSlot, `en needs exactly one ${SLOT}`),
      pos: z.enum(['noun', 'verb', 'adj', 'num', 'pron', 'name', 'det', 'adv', 'postp']), // dict_entries.pos
      tags: z
        .array(z.enum(/** @type {[string, ...string[]]} */ (CANONICAL_TAGS)))
        .min(1)
        .refine(unique, 'the same tag twice'),
      several: z.literal(true).optional(), // take fillers with more than one right form: each is accepted
      fillers: z // dictionary word: its English in this sentence
        .record(z.string().min(1), z.string().min(1))
        .refine((f) => Object.keys(f).length > 0, 'a frame needs fillers')
    })
    .strict(),
  z
    .object({
      ...frameBase,
      ask: z.literal('choice'),
      options: z.array(z.string().min(1)).min(2),
      answer: z.string().min(1)
    })
    .strict(),
  z
    .object({
      id: kebab,
      why: z.string().min(1), // required here: the order alone does not say which rule made it
      ask: z.literal('order'),
      en: frameBase.en,
      words: z // the tiles, in the right order
        .array(z.string().regex(/^\S+( \S+)*$/, 'a tile has no space at its ends').regex(/[^.?!…]$/, 'a tile has no closing . ? or !: it would show the last place'))
        .min(3),
      answer: z.string().min(1) // the sentence as it is written; the only order that counts as right
    })
    .strict(),
  z
    .object({
      id: kebab,
      why: frameBase.why,
      ask: z.literal('listen'),
      // What was heard is a number, price, time or date: `value` is judged, not the spelling
      of: z.enum(/** @type {['number', 'price', 'time', 'date']} */ ([...QUANTITY_KINDS])).optional(),
      write: z.boolean().default(false), // also ask it the other way round: show `en`, type `hu`
      items: z
        .array(
          z
            .object({
              hu: z.string().min(1), // what is said
              en: z.string().min(1), // shown after the answer, and the question of `write`
              value: z.string().min(1).optional(),
              options: z.array(z.string().min(1)).min(2).optional(),
              answer: z.string().min(1).optional(),
              voice: z.enum(['n', 'm']).default('n'),
              audio: z.string().optional() // added by the import
            })
            .strict()
        )
        .min(1)
    })
    .strict(),
  // Which of the two words was said?
  z.object({ id: kebab, why: frameBase.why, ask: z.literal('hear'), pairs: soundPairs }).strict(),
  // Two clips: the same word twice, or both?
  z.object({ id: kebab, why: frameBase.why, ask: z.literal('same'), pairs: soundPairs }).strict()
]);

// How `value` is written for each `of`
const QUANTITY_VALUE = {
  number: /^(0|[1-9]\d{0,5})$/,
  price: /^(0|[1-9]\d{0,5})$/,
  time: /^([1-9]|1[0-2]):[0-5]\d$/,
  date: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
};
const QUANTITY_EXAMPLE = { number: '1500', price: '1500', time: '7:30', date: '03-15' };

export const drillSchema = z
  .object({
    id: kebab,
    title: z.string().min(1),
    skill: z.string().min(1), // an id from content/skills.yaml
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    version: z.number().int().positive(),
    status: z.enum(['draft', 'reviewed', 'community_verified']).default('draft'),
    srs: z.array(z.string()).default([]), // review cards that every answer counts for
    sources: z.array(z.string()).default([]),
    provenance: z.record(z.string(), z.string()).default({}),
    frames: z.array(drillFrameSchema).min(1)
  })
  .strict()
  .superRefine((drill, ctx) => {
    const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (!unique(drill.frames.map((f) => f.id))) fail('duplicate frame id');
    for (const f of drill.frames) {
      if (f.ask === 'choice') {
        if (!unique(f.options.map((o) => fillSlot(f.hu, o)))) fail(`frame ${f.id}: two options give the same sentence`);
        for (const o of f.options) {
          if (dangling(f.hu, o)) fail(`frame ${f.id}: "${o}" would leave its hyphen in the sentence, as the slot does not touch a word there; write it without`);
        }
        if (!f.options.includes(f.answer)) fail(`frame ${f.id}: answer is not one of the options`);
      }
      if (f.ask === 'order') {
        if (!tilesMake(f.words, f.answer)) {
          fail(`frame ${f.id}: the words, joined in the order they are listed, are not the answer; only the answer has the first capital and the closing . ? or !, after a letter`);
        }
        continue;
      }
      if (f.ask === 'hear' || f.ask === 'same') {
        if (!unique(f.pairs.map((p) => p.map((w) => w.hu).sort().join()))) fail(`frame ${f.id}: the same pair twice`);
        for (const [a, b] of f.pairs) {
          if (!oneSoundApart(a.hu, b.hu)) fail(`frame ${f.id}: "${a.hu}" and "${b.hu}" do not differ in exactly one sound`);
        }
        continue;
      }
      if (f.ask === 'listen') {
        if (!unique(f.items.map((i) => i.hu))) fail(`frame ${f.id}: the same thing said twice`);
        if (!unique(f.items.map((i) => i.value ?? i.hu))) fail(`frame ${f.id}: two items with the same value, which names the item`);
        if (f.of === 'date' && f.items.some((i) => !i.options)) fail(`frame ${f.id}: a date is picked from options, so every item needs them`);
        if (f.write && (!f.of || f.items.some((i) => !i.value))) fail(`frame ${f.id}: write needs of, and a value on every item`);
        for (const i of f.items) {
          if (i.options ? !i.options.includes(i.answer ?? '') || !unique(i.options) : i.answer !== undefined) {
            fail(`frame ${f.id}, "${i.hu}": answer must be one of options, which must differ`);
          }
          if (f.of && !QUANTITY_VALUE[f.of].test(i.value ?? '')) fail(`frame ${f.id}, "${i.hu}": of ${f.of} needs a value like ${QUANTITY_EXAMPLE[f.of]}`);
        }
        continue;
      }
      for (const word of f.ask === 'form' ? Object.keys(f.fillers) : [f.answer]) {
        if (wrongArticle(f.hu, word)) fail(`frame ${f.id}: "${fillSlot(f.hu, word)}" has the wrong article; write a(z) before the slot`);
      }
    }
  });

// ---- Grammar guide pages (content/grammar/<id>.yaml) ----

const words = z.string().trim().min(1);
const column = z.number().int().nonnegative();
const tags = z
  .array(z.enum(/** @type {[string, ...string[]]} */ (CANONICAL_TAGS)))
  .min(1)
  .refine(unique, 'the same tag twice');

const tablePayload = z
  .object({
    headers: z.array(words).min(2),
    rows: z.array(z.array(words)).min(1),
    audioColumns: z.array(column).optional(),
    forms: z // the import compares these cells with the dictionary
      .object({
        lemma: column, // the column with the dictionary word
        pos: z.enum(['noun', 'verb', 'adj', 'num', 'pron', 'name', 'det', 'adv', 'postp']), // dict_entries.pos
        columns: z.record(z.string().regex(/^\d+$/, 'a column number'), tags)
      })
      .strict()
      .optional(),
    handTyped: z // the exception, for Hungarian the dictionary cannot check
      .object({ why: words.min(20, 'say why the dictionary cannot check this table'), reviewedBy: words })
      .strict()
      .optional()
  })
  .strict();

/** Stricter than a lesson's blocks: a misspelt field must not be dropped silently. */
const grammarBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('prose'), payload: z.object({ text: words }).strict() }).strict(),
  z.object({ type: z.literal('callout'), payload: z.object({ text: words }).strict() }).strict(),
  z.object({ type: z.literal('example'), payload: z.object({ hungarian: words, english: words }).strict() }).strict(),
  z.object({ type: z.literal('table'), lang: z.array(z.enum(['hu', 'en'])), payload: tablePayload }).strict()
]);

export const grammarSchema = z
  .object({
    id: kebab,
    title: words,
    summary: words.max(160, 'the summary is the page description: 160 characters at most'),
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    skill: words, // an id from content/skills.yaml
    version: z.number().int().positive(),
    status: z.enum(['draft', 'reviewed', 'community_verified']).default('draft'),
    sources: z.array(z.string()).default([]),
    provenance: z.record(z.string(), z.string()).default({}),
    lessons: z.array(kebab).default([]).refine(unique, 'the same lesson twice'),
    related: z.array(kebab).default([]).refine(unique, 'the same topic twice'),
    drill: kebab,
    retired: z.boolean().default(false), // the address answers "gone", or leads to `redirect`
    redirect: kebab.optional(),
    blocks: z.array(grammarBlockSchema).min(1),
    hungarianInEnglish: z.array(words).default([])
  })
  .strict()
  .superRefine((topic, ctx) => {
    if (topic.related.includes(topic.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['related'], message: 'a topic is not related to itself' });
    if (topic.redirect && !topic.retired) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['redirect'], message: 'only a retired page redirects' });
    topic.blocks.forEach((block, i) => {
      if (block.type !== 'table') return;
      const { headers, rows, audioColumns = [], forms, handTyped } = block.payload;
      const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['blocks', i], message });
      if (block.lang.length !== headers.length) fail('lang needs one entry per column');
      if (rows.some((row) => row.length !== headers.length)) fail('every row needs one cell per column');
      const hungarian = block.lang.flatMap((l, c) => (l === 'hu' ? [c] : []));
      if (audioColumns.some((c) => !hungarian.includes(c))) fail('only a hu column can have audio');
      if (forms && handTyped) fail('forms and handTyped exclude each other');
      if (!forms) {
        if (hungarian.length && !handTyped) fail('a table with a hu column needs forms, or handTyped with why and reviewedBy');
        return;
      }
      const checked = Object.keys(forms.columns).map(Number);
      if (!hungarian.includes(forms.lemma)) fail('forms.lemma must be a hu column');
      if (!checked.length || checked.some((c) => c === forms.lemma || !hungarian.includes(c))) fail('forms.columns must name other hu columns');
      if (hungarian.some((c) => c !== forms.lemma && !checked.includes(c))) fail('every hu column must be forms.lemma or in forms.columns');
      // Seen without a dictionary, so also where the import has none to compare with.
      if (rows.some((row) => [forms.lemma, ...checked].some((c) => /[.,;:!?()/"]/.test(row[c] ?? '')))) fail('a forms cell is one bare form: no punctuation');
    });
  });

// ---- stories (docs/story-authoring.md, "The story file") ----

export const STORY_LEVELS = /** @type {const} */ (['A1', 'A2', 'B1', 'B2']);
export const STORY_SERIES = /** @type {const} */ (['bedtime', 'budapest', 'real-life', 'hungary', 'classics', 'single']);
/** The six topics of the cultural knowledge exam, in the official order (docs/exams/cultural-knowledge-exam.md, "The six topics"). */
export const EXAM_TOPICS = /** @type {const} */ (['symbols', 'history', 'literature-music', 'institutions', 'rights-duties', 'everyday-life']);
/** The nine topics of the citizenship exam, in the order of the decree (docs/exams/citizenship.md). No id is in both lists. */
export const CITIZENSHIP_TOPICS = /** @type {const} */ (['europe', 'emblems', 'turning-points', 'arts-sciences', 'literature', 'state-institutions', 'administration', 'civic-rights', 'citizenship']);
/** Not a dictionary tag: a possessive ending with a case ending after it, `könyvemet` (my book, as an object). */
export const POSSESSIVE_WITH_CASE = 'possessive-with-case';
/** Nor is this: `látható` (can be seen), which the dictionary tags potential and present-participle. */
export const POTENTIAL_PARTICIPLE = 'potential-participle';
const COMBINATIONS = /** @type {const} */ ([POSSESSIVE_WITH_CASE, POTENTIAL_PARTICIPLE]);
const grammarTag = z.enum(/** @type {[string, ...string[]]} */ (CANONICAL_TAGS));

// One accented letter can be written as two characters; clips and look-ups go by the exact text.
const hungarian = z
  .string()
  .min(1)
  .refine((s) => s === s.normalize('NFC'), 'accented letters must be single characters (Unicode NFC)')
  .refine((s) => s === s.trim(), 'no spaces at the start or end');

/** A gloss that `stories:tokens` drafted and nobody has confirmed. The check and the import both refuse it. */
export const isDraftGloss = (/** @type {string} */ g) => g.includes('??');

export const storyTokenSchema = z
  .object({
    t: hungarian.pipe(z.string().regex(/^[\p{L}\p{N}]+(?:[-–'’.:][\p{L}\p{N}]+)*$/u, 'a token is one word, without the punctuation around it')),
    g: z.string().trim().min(1), // the English under the word
    lemma: hungarian.optional(), // the dictionary form
    parts: z.array(z.string().min(1)).min(1).optional(),
    name: z.literal(true).optional(),
    sound: z.literal(true).optional(),
    // The author's answers to `stories:check`, needed only where it asks.
    pos: z.string().min(1).optional(),
    tags: z.array(grammarTag).optional(),
    checked: z.string().trim().min(1).optional()
  })
  .strict()
  .superRefine((w, ctx) => {
    const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (w.parts && w.parts.join('') !== w.t) fail(`"${w.t}": parts join to "${w.parts.join('')}"`);
    if (w.name && w.sound) fail(`"${w.t}": a name or a sound word, not both`);
    if (!w.lemma && !w.name && !w.sound) fail(`"${w.t}" needs a lemma`);
    if (w.name && !/^\p{Lu}/u.test(w.t)) fail(`"${w.t}": a name starts with a capital letter`);
  });

/** Why the tokens are not exactly the words of the sentence, in order; undefined when they are. */
function tokenProblem(/** @type {string} */ hu, /** @type {{ t: string }[]} */ tokens) {
  let at = 0;
  for (const [i, { t }] of tokens.entries()) {
    const gap = /^[\s\p{P}]*/u.exec(hu.slice(at))?.[0].length ?? 0;
    // Without a gap the "token" is the rest of the word before it.
    if (!hu.startsWith(t, at + gap) || (i > 0 && gap === 0)) return `expected the token "${t}" at "${hu.slice(at)}"`;
    at += gap + t.length;
  }
  return /^[\s\p{P}]*$/u.test(hu.slice(at)) ? undefined : `no token for "${hu.slice(at).trim()}"`;
}

const storySentence = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'sentence id must be kebab-case'),
    // One sentence, said in one clip; a dictation answer may be twice as long (src/lib/read/dictation.ts).
    hu: hungarian.refine((s) => s.length <= 250, 'a sentence is at most 250 characters'),
    en: z.string().trim().min(1),
    speaker: z.enum(['a', 'b']).nullable().default(null),
    paragraph: z.boolean().optional().transform((start) => start || undefined), // omit false from the content hash
    image: illustrationSchema.optional(), // the reader shows it above the sentence
    tokens: z.array(storyTokenSchema).min(1)
  })
  .strict()
  .superRefine((s, ctx) => {
    const problem = tokenProblem(s.hu, s.tokens);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${s.id}: ${problem}` });
  });

// `srs` is left out of the exercise format on purpose: an answer in a story moves no review card.
const storyQuestion = z
  .object({
    id: examKey,
    type: z.enum(['mcq', 'dropdown', 'fill_blank']),
    // The language of the prompt and of the choices: nothing may guess it. The answer of a fill_blank is
    // Hungarian; translation and hint are English.
    lang: z.object({ prompt: z.enum(['en', 'hu']), options: z.enum(['en', 'hu']).optional() }).strict(),
    skills: skillTags,
    payload: z.unknown()
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.type !== 'fill_blank' && !q.lang.options)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lang', 'options'], message: `${q.type}: say which language the options are in` });
    const result = examItemPayloads[q.type].safeParse(q.payload);
    if (!result.success)
      for (const issue of result.error.issues)
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['payload', ...issue.path], message: `${q.type}: ${issue.message}` });
  });

export const storySchema = z
  .object({
    id: z.string().regex(/^story-[a-z0-9]+(-[a-z0-9]+)*$/, 'a story id is story-<slug>'),
    title: hungarian,
    titleEn: z.string().trim().min(1),
    level: z.enum(STORY_LEVELS),
    series: z.enum(STORY_SERIES),
    position: z.number().int().nonnegative().default(0), // order within the series
    examTopic: z.enum(EXAM_TOPICS).optional(), // a reader for the cultural knowledge exam
    register: z.enum(['formal', 'informal']).optional(), // of a real-life dialogue: ön or te. For the reviewer; not stored
    version: z.number().int().positive(),
    status: z.enum(['draft', 'reviewed', 'community_verified']).default('draft'),
    minutes: z.number().int().positive(),
    illustration: illustrationSchema.optional(),
    notes: z.array(z.object({ hu: hungarian, en: z.string().trim().min(1) }).strict()).optional(),
    newWords: z.array(hungarian).max(8, 'at most 8 new words').default([]),
    newGrammar: z.array(z.union([grammarTag, z.enum(COMBINATIONS)])).default([]),
    sources: z.array(z.string()).default([]),
    provenance: z.record(z.string(), z.string()).default({}),
    sentences: z.array(storySentence).min(1),
    questions: z.array(storyQuestion).min(3).max(5).optional(),
    // `n` is the number of the phrase's review card, which learners hold: it stays with the phrase.
    phrases: z.array(z.object({ n: z.number().int().positive(), hu: hungarian, en: z.string().trim().min(1) }).strict()).min(3).max(5).optional()
  })
  .strict()
  .superRefine((s, ctx) => {
    const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (s.series === 'real-life') {
      if (!s.register) fail('a real-life dialogue says its register (formal or informal)');
      for (const x of s.sentences) if (!x.speaker) fail(`${x.id}: every sentence of a real-life dialogue has a speaker (a or b)`);
    } else if (s.register) fail('only a real-life dialogue has a register');
    if (!unique(s.sentences.map((x) => x.id))) fail('duplicate sentence id');
    if (!unique((s.questions ?? []).map((q) => q.id))) fail('duplicate question id');
    if (!unique(s.newWords)) fail('a new word is listed twice');
    if (!unique((s.phrases ?? []).map((p) => p.hu))) fail('a phrase is listed twice');
    if (!unique((s.phrases ?? []).map((p) => p.n))) fail('two phrases have the same number (n)');
    const asked = s.level === 'A1' ? 'en' : 'hu';
    for (const q of s.questions ?? [])
      if (q.lang.prompt !== asked) fail(`${q.id}: at ${s.level} a question is asked in ${asked === 'en' ? 'English' : 'Hungarian'} (lang.prompt: ${asked})`);
    const lemmas = new Set(s.sentences.flatMap((x) => x.tokens.map((w) => w.lemma)));
    for (const word of s.newWords) if (!lemmas.has(word)) fail(`new word "${word}" is the lemma of no token`);
  });

/** content/wordlists/grammar-levels.yaml: the lowest level at which a story may use each form. */
export const grammarLevelsSchema = z
  .object({
    tags: z.record(
      z.string(),
      z
        .object({
          level: z.enum(STORY_LEVELS).nullable(), // null: the course does not teach it
          lesson: z.string().min(1).nullable(),
          example: z.string().min(1),
          note: z.string().min(1).optional()
        })
        .strict()
        .refine((r) => (r.level === null) === (r.lesson === null), 'a level needs a lesson, and a form without one has neither')
    ),
    setForms: z.array(z.object({ form: hungarian, level: z.enum(STORY_LEVELS), lesson: z.string().min(1), en: z.string().min(1) }).strict())
  })
  .strict()
  .superRefine((g, ctx) => {
    // Revision 10 distinguishes dated from archaic in lookup. Both share the course's out-of-date register.
    if (!g.tags.dated && g.tags.archaic) g.tags.dated = g.tags.archaic;
    const known = [...CANONICAL_TAGS, ...COMBINATIONS];
    const missing = known.filter((t) => !(t in g.tags));
    const extra = Object.keys(g.tags).filter((t) => !known.includes(t));
    if (missing.length || extra.length)
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `missing: ${missing.join(', ') || 'none'}; not a tag: ${extra.join(', ') || 'none'}` });
  });

const bankItem = examItem.and(z.object({ sources: z.array(z.string()).min(1) }));

/** content/cultural/<topic>.yaml and content/citizenship/<topic>.yaml: one topic of an exam with a study track (docs/content-authoring.md). */
export const culturalSchema = z
  .object({
    id: z.enum([...EXAM_TOPICS, ...CITIZENSHIP_TOPICS]),
    title: taskText,
    version: z.number().int().positive(),
    status: z.enum(['draft', 'reviewed', 'community_verified']),
    provenance: z.record(z.string(), z.string()).default({}),
    words: z
      .array(z.object({ hu: hungarian, en: z.string().min(1) }).strict())
      .min(30)
      .max(50),
    // The ids of its stories, in the order to read them. A cultural knowledge topic has none: there a story names its `examTopic`.
    readers: z.array(z.string().startsWith('story-')).min(1).optional(),
    // By key: where the facts of the questions were checked. A question names its own.
    sources: z.record(z.string(), z.object({ title: z.string().min(1), url: z.string().url().startsWith('https://') }).strict()),
    questions: z.array(bankItem).length(20)
  })
  .strict()
  .superRefine((t, ctx) => {
    const fail = (/** @type {string} */ message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    t.questions.forEach((q, i) => {
      // Learners' answers are kept by this id, and the mocks name it.
      const id = `${t.id}-${String(i + 1).padStart(2, '0')}`;
      if (q.id !== id) fail(`question ${i + 1} must have the id ${id}, not ${q.id}`);
      if (!(/** @type {{ translation?: string }} */ (q.payload).translation)) fail(`${q.id}: no translation`);
      for (const key of q.sources) if (!t.sources[key]) fail(`${q.id}: no source ${key}`);
    });
    for (const key of Object.keys(t.sources)) if (!t.questions.some((q) => q.sources.includes(key))) fail(`source ${key} is not used`);
  });
