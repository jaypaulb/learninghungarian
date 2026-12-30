import {
  pgTable,
  pgEnum,
  text,
  uuid,
  timestamp,
  date,
  integer,
  smallint,
  real,
  jsonb,
  primaryKey,
  bigint,
  bigserial,
  customType,
  unique,
  index,
  serial,
  boolean,
  numeric,
  check
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { WHITE_SPACE } from '../../../../scripts/dict/sentence-licences.mjs';
import type { CardState } from '../../engine/scheduler';
import type { Feedback, Line } from '../../conversation';
import type { DrillFrame } from '../drills/items';
import type { Answers, AttemptState, PassRule, Scores, SectionPayload } from '../../engine/exam-rules';
import type { ExamTopic, Illustration, StoryNote, StoryPhrase, StoryPicture, StorySeries, StoryToken } from '../../engine/story';
import type { WritingFeedback, WritingScores } from '../../writing';

// Minimal table proving migrations run end-to-end.
export const appMeta = pgTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
});

// ---------------------------------------------------------------------------
// Accounts (SP1 Plan 2). Identity arrives via trusted X-Forwarded-User header
// during the gated testing phase; rows auto-provision on first request.
// ---------------------------------------------------------------------------
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  // scrypt hash (see auth/password.ts); null for accounts created before in-app sign-up
  passwordHash: text('password_hash'),
  // `reviewer` may use /review-queue. Admins are the addresses in ADMIN_EMAILS, not a role.
  role: text('role', { enum: ['learner', 'reviewer'] }).notNull().default('learner'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
}, (t) => ({ roleValues: check('users_role_check', sql`${t.role} IN ('learner', 'reviewer')`) }));

export type User = typeof users.$inferSelect;

// Browser sessions. The cookie holds a random token; only its sha256 is stored.
export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
});

// Forgot-password requests. No email is sent: the admin sets a new password at /admin/resets
// and replies to the address, which is what proves the requester owns it.
export const passwordResets = pgTable('password_resets', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  handledAt: timestamp('handled_at', { withTimezone: true })
});

const bytea = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Buffer }>({
  dataType: () => 'bytea',
  fromDriver: (value) => new Uint8Array(value),
  toDriver: (value) => Buffer.from(value)
});

export const passkeys = pgTable(
  'passkeys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialId: text('credential_id').notNull().unique(),
    publicKey: bytea('public_key').notNull(),
    counter: bigint('counter', { mode: 'number' }).notNull(),
    transports: text('transports').array().notNull(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true })
  },
  (t) => ({ byUser: index('passkeys_user_idx').on(t.userId) })
);

// One-time codes for signing in without the password. Only scrypt hashes are stored.
export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true })
  },
  (t) => ({ byUser: index('recovery_codes_user_idx').on(t.userId) })
);

// Passkey ceremonies under way. user_id is null when signing in: nobody is known yet.
export const webauthnChallenges = pgTable('webauthn_challenges', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  challenge: text('challenge').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
});

// ---------------------------------------------------------------------------
// Tier-aware content model (SP1 Plan 3). Stable text IDs (author-chosen
// slugs) everywhere so user progress survives re-imports; content_version
// is author-managed and bumped on any content change (drift-guarded).
// ---------------------------------------------------------------------------
export const cefrTier = pgEnum('cefr_tier', ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
export const lessonStatus = pgEnum('lesson_status', ['draft', 'reviewed', 'community_verified']);

export const modules = pgTable('modules', {
  id: text('id').primaryKey(),
  tier: cefrTier('tier').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  position: integer('position').notNull()
});

export type LessonLinks = Partial<Record<'stories' | 'grammar' | 'drills' | 'scenarios', string[]>>;

export const lessons = pgTable('lessons', {
  id: text('id').primaryKey(),
  moduleId: text('module_id')
    .notNull()
    .references(() => modules.id),
  position: integer('position').notNull(),
  title: text('title').notNull(),
  objectives: jsonb('objectives').$type<string[]>().notNull().default([]),
  prerequisites: jsonb('prerequisites').$type<string[]>().notNull().default([]),
  skillTags: jsonb('skill_tags').$type<string[]>().notNull().default([]),
  status: lessonStatus('status').notNull().default('draft'),
  contentVersion: integer('content_version').notNull().default(1),
  sources: jsonb('sources').$type<string[]>().notNull().default([]),
  provenance: jsonb('provenance').$type<Record<string, string>>().notNull().default({}),
  estimatedMinutes: integer('estimated_minutes'),
  links: jsonb('links').$type<LessonLinks>().notNull().default({}) // ids; what they name may be retired since
});

export const contentBlocks = pgTable(
  'content_blocks',
  {
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lessons.id),
    position: integer('position').notNull(),
    type: text('type').notNull(), // prose | table | example | callout
    payload: jsonb('payload').notNull()
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.position] })]
);

export const assessments = pgTable('assessments', {
  id: text('id').primaryKey(),
  tier: cefrTier('tier').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  position: integer('position').notNull().default(0)
});

// Graded stories (content/stories/, docs/story-authoring.md). Sentences are replaced on every import.
export const stories = pgTable('stories', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  titleEn: text('title_en').notNull(),
  level: cefrTier('level').notNull(),
  series: text('series').$type<StorySeries>().notNull(),
  position: integer('position').notNull(), // within the series
  examTopic: text('exam_topic').$type<ExamTopic>(), // null: not a reader for the cultural knowledge exam
  status: lessonStatus('status').notNull(),
  contentVersion: integer('content_version').notNull(),
  minutes: integer('minutes').notNull(),
  illustration: jsonb('illustration').$type<Illustration>(),
  newWords: jsonb('new_words').$type<string[]>().notNull(), // dictionary forms
  notes: jsonb('notes').$type<StoryNote[]>().notNull().default([]),
  phrases: jsonb('phrases').$type<StoryPhrase[]>().notNull(),
  provenance: jsonb('provenance').$type<Record<string, string>>().notNull(),
  retiredAt: timestamp('retired_at', { withTimezone: true }) // set while the content has no such story
});

export const storySentences = pgTable(
  'story_sentences',
  {
    storyId: text('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    sid: text('sid').notNull(), // the sentence's id in the file, unique within the story
    hu: text('hu').notNull(),
    en: text('en').notNull(),
    speaker: text('speaker', { enum: ['a', 'b'] }), // dialogues only
    paragraph: boolean('paragraph').notNull().default(false),
    tokens: jsonb('tokens').$type<StoryToken[]>().notNull(),
    audioUrl: text('audio_url'), // null only until the next import: rows from before the column
    image: jsonb('image').$type<StoryPicture>() // shown above the sentence
  },
  (t) => [primaryKey({ columns: [t.storyId, t.position] })]
);

// How far a learner has read a story. Once finished it stays finished, also while it is read again.
export const userStoryProgress = pgTable(
  'user_story_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    storyId: text('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['started', 'finished'] }).notNull(),
    lastPosition: integer('last_position').notNull().default(0), // a position of story_sentences
    finishedAt: timestamp('finished_at', { withTimezone: true }), // the first time
    lastReadingId: uuid('last_reading_id') // of the last finish: the same one sent again counts nothing
  },
  (t) => [primaryKey({ columns: [t.userId, t.storyId] })]
);

// An exercise belongs to exactly one of a lesson, an assessment or a story. A story's current questions
// are the rows that are not retired: older ones stay because answers refer to them.
export const exercises = pgTable(
  'exercises',
  {
    id: text('id').primaryKey(),
    lessonId: text('lesson_id').references(() => lessons.id),
    assessmentId: text('assessment_id').references(() => assessments.id),
    storyId: text('story_id').references(() => stories.id),
    position: integer('position').notNull(),
    type: text('type').notNull(),
    payloadSchemaVersion: integer('payload_schema_version').notNull().default(1),
    payload: jsonb('payload').notNull(),
    contentVersion: integer('content_version').notNull().default(1),
    // Set by the import when the exercise has left its lesson. The row stays: answers point at it.
    retiredAt: timestamp('retired_at', { withTimezone: true })
  },
  (t) => [
    check('exercises_one_owner', sql`num_nonnulls(${t.lessonId}, ${t.assessmentId}, ${t.storyId}) = 1`),
    index().on(t.lessonId, t.position).where(sql`${t.retiredAt} is null and ${t.lessonId} is not null`),
    index().on(t.storyId, t.position).where(sql`${t.retiredAt} is null and ${t.storyId} is not null`)
  ]
);

export const srsItems = pgTable('srs_items', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(), // vocab | grammar | phrase (of a story)
  payload: jsonb('payload').notNull(),
  // The dictionary word of a vocabulary card, where the look-up is certain of it (server/words/link.ts).
  entryId: integer('entry_id').references(() => dictEntries.id)
}, (t) => [
  index().on(t.entryId),
  // The unlinked spelling fallback in dict/page.ts, including long card fronts.
  index('srs_items_unlinked_front_idx').using('hash', sql`rtrim(${t.payload}->>'front', '?!.… ')`).where(sql`${t.entryId} is null`)
]);

export const exerciseSrsItems = pgTable(
  'exercise_srs_items',
  {
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id),
    srsItemId: text('srs_item_id')
      .notNull()
      .references(() => srsItems.id)
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.srsItemId] }), index().on(t.srsItemId)]
);

export type Lesson = typeof lessons.$inferSelect;
export type Module = typeof modules.$inferSelect;
export type Exercise = typeof exercises.$inferSelect;

// ---------------------------------------------------------------------------
// Progress & SRS (SP1 Plan 5). All user FKs cascade on delete so the GDPR
// account-delete stays a single statement.
// ---------------------------------------------------------------------------
export const answerClass = pgEnum('answer_class', ['correct', 'accent', 'wrong']);
export const lessonProgressStatus = pgEnum('lesson_progress_status', ['in_progress', 'completed']);

export const exerciseProgress = pgTable(
  'exercise_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id),
    firstResult: answerClass('first_result').notNull(),
    bestResult: answerClass('best_result').notNull(),
    attempts: integer('attempts').notNull().default(1),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.userId, t.exerciseId] })]
);

export const lessonProgress = pgTable(
  'lesson_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lessons.id),
    status: lessonProgressStatus('status').notNull().default('in_progress'),
    firstAccuracy: real('first_accuracy'),
    lastVisitedAt: timestamp('last_visited_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.userId, t.lessonId] })]
);

// Every answer as one event. The id is made where the answer was given, so the same event can
// arrive twice (retry, visitor progress, offline use) and is stored once per user.
export const attemptLog = pgTable(
  'attempt_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    exerciseId: text('exercise_id'),
    source: text('source', { enum: ['lesson', 'assessment', 'review', 'drill', 'story', 'exam', 'writing'] }).notNull(),
    result: answerClass('result').notNull(),
    ref: text('ref'), // what was answered when it is not an exercise, e.g. story:<id>:<sentence>
    answerText: text('answer_text'),
    durationMs: integer('duration_ms'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [unique().on(t.userId, t.eventId), index().on(t.userId, t.occurredAt)]
);

// Small per-learner preferences, read and written through #lib/server/settings.ts.
export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({})
});

// What each learner did, per day (UTC). #lib/server/habit/activity.ts adds what every answer, finished
// story, lesson and drill is worth; #lib/server/today/daily.ts adds the rest of the time of a Today
// session. `reviews` and `exercises` are those done in sessions only.
// `minutes` comes from the milliseconds, so that many short stretches are not each rounded down.
// `countedUntil`: time up to here has been counted. Only later time is added, so the same moment
// never counts twice, whatever is sent again or from another tab.
export const userDaily = pgTable(
  'user_daily',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    activeMs: integer('active_ms').notNull().default(0),
    minutes: integer('minutes')
      .notNull()
      .generatedAlwaysAs(sql`active_ms / 60000`),
    reviews: integer('reviews').notNull().default(0),
    exercises: integer('exercises').notNull().default(0),
    stories: integer('stories').notNull().default(0),
    lessons: integer('lessons').notNull().default(0), // completed for the first time
    drills: integer('drills').notNull().default(0), // rounds completed
    countedUntil: timestamp('counted_until', { withTimezone: true })
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })]
);

// AI usage metering (SP2): per-user per-day ledger enforcing the free daily
// quota (hybrid cost model). date is a YYYY-MM-DD string (UTC).
export const aiUsage = pgTable(
  'ai_usage',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    requests: integer('requests').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    /** Answered requests per AI job, such as {"tutor_chat": 3}. */
    jobs: jsonb('jobs').$type<Record<string, number>>().notNull().default({})
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })]
);

// Feedback capture (SP1 Plan 7). Private-first: message text and user link
// stay in Postgres; the GitHub issue carries only the row's UUID.
export const feedbackStatus = pgEnum('feedback_status', ['new', 'triaged', 'accepted', 'rejected']);

export const feedback = pgTable('feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  lessonId: text('lesson_id').references(() => lessons.id),
  exerciseId: text('exercise_id').references(() => exercises.id),
  contentVersion: integer('content_version'),
  message: text('message').notNull(),
  consentContact: integer('consent_contact').notNull().default(0), // 0/1; email lives on users
  status: feedbackStatus('status').notNull().default('new'),
  githubIssue: integer('github_issue'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const userSrsState = pgTable(
  'user_srs_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    srsItemId: text('srs_item_id')
      .notNull()
      .references(() => srsItems.id),
    skill: text('skill').notNull(), // reading | writing | listening | speaking
    // text | audio. Rows with scheduler `sm2` always say text, also when the practice was audio.
    modality: text('modality').notNull(),
    direction: text('direction').notNull(), // recognition | production
    ease: real('ease').notNull().default(2.5), // SM-2 only; kept so that a release can be rolled back
    intervalDays: real('interval_days').notNull().default(0),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull().defaultNow(),
    reps: integer('reps').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    // FSRS state, null until the row's first review after the change from SM-2. That review converts
    // the row (see engine/scheduler.ts); until then `scheduler` says sm2 and the old due date stands.
    stability: real('stability'),
    difficulty: real('difficulty'),
    fsrsState: smallint('fsrs_state'), // 0 new, 2 reviewed
    lastReviewAt: timestamp('last_review_at', { withTimezone: true }),
    scheduler: text('scheduler', { enum: ['sm2', 'fsrs'] }).notNull().default('sm2'),
    // Set when a card has failed too often (schedule-review.ts): the item leaves review until the
    // learner asks for it again.
    suspendedAt: timestamp('suspended_at', { withTimezone: true })
  },
  (t) => [primaryKey({ columns: [t.userId, t.srsItemId, t.skill, t.modality, t.direction] })]
);

// Every review of a card. One answer can review several cards, because an exercise can practise
// several items, so an event is unique per item.
export const reviewLog = pgTable(
  'review_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    srsItemId: text('srs_item_id')
      .notNull()
      .references(() => srsItems.id),
    skill: text('skill').notNull(),
    modality: text('modality').notNull(),
    direction: text('direction').notNull(),
    rating: smallint('rating').notNull(), // 1 again, 2 hard, 3 good, 4 easy
    eventId: uuid('event_id').notNull(), // the answer in attempt_log
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull(),
    elapsedDays: real('elapsed_days'), // since the card's last review; null for the first
    // Server checkpoint for replay when a grade arrives out of order.
    beforeCard: jsonb('before_card').$type<Omit<CardState, 'lastReviewAt'> & { lastReviewAt: string | null }>(),
    scheduledDays: real('scheduled_days').notNull() // the interval this review set
  },
  (t) => [unique().on(t.userId, t.eventId, t.srsItemId)]
);

// The skill tags of an exercise (content/skills.yaml), replaced on every import.
export const exerciseTags = pgTable(
  'exercise_tags',
  {
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull()
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.tag] })]
);

// How well a learner does on each skill tag; every recorded exercise answer updates it.
export const userSkillState = pgTable(
  'user_skill_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull(),
    attempts: integer('attempts').notNull(),
    correct: integer('correct').notNull(),
    score: real('score').notNull(), // weighted average of recent answers, 0 to 1
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.userId, t.tag] })]
);

// Mock exams (content/exams/). Sections are replaced on every import; an attempt keeps its own copy
// of the paper in `state`, so a past result still matches what was sat after the paper changes.
export const exams = pgTable('exams', {
  id: text('id').primaryKey(),
  exam: text('exam', { enum: ['cultural', 'citizenship', 'ecl'] }).notNull(),
  level: cefrTier('level'),
  title: text('title').notNull(),
  description: text('description'),
  status: lessonStatus('status').notNull(),
  contentVersion: integer('content_version').notNull(),
  contentHash: text('content_hash').notNull(),
  passRules: jsonb('pass_rules').$type<PassRule[]>().notNull()
});

export const examSections = pgTable(
  'exam_sections',
  {
    examId: text('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    position: integer('position').notNull(),
    kind: text('kind', { enum: ['quiz', 'reading', 'listening', 'writing', 'speaking'] }).notNull(),
    title: text('title').notNull(),
    minutes: real('minutes').notNull(),
    points: real('points').notNull(),
    payload: jsonb('payload').$type<SectionPayload>().notNull() // parts, tasks or stages
  },
  (t) => [primaryKey({ columns: [t.examId, t.id] })]
);

export const examAttempts = pgTable(
  'exam_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: text('exam_id')
      .notNull()
      .references(() => exams.id),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    state: jsonb('state').$type<AttemptState>().notNull(),
    answers: jsonb('answers').$type<Answers>().notNull().default({}),
    scores: jsonb('scores').$type<Scores>() // set when the attempt is finished
  },
  (t) => [index().on(t.userId, t.examId)]
);

// Drills (content/drills/). Frames are replaced on every import. Answers are in attempt_log, with
// source `drill` and ref `drill:<drill id>:<frame id>:<filler>`.
export const drills = pgTable('drills', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  skill: text('skill').notNull(), // an id from content/skills.yaml
  level: cefrTier('level').notNull(),
  status: lessonStatus('status').notNull(),
  srs: jsonb('srs').$type<string[]>().notNull(), // srs_items that every answer reviews
  contentVersion: integer('content_version').notNull(),
  contentHash: text('content_hash').notNull(),
  retiredAt: timestamp('retired_at', { withTimezone: true }) // set while the content has no such drill
});

export const drillFrames = pgTable(
  'drill_frames',
  {
    drillId: text('drill_id')
      .notNull()
      .references(() => drills.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    position: integer('position').notNull(),
    frame: jsonb('frame').$type<DrillFrame>().notNull()
  },
  (t) => [primaryKey({ columns: [t.drillId, t.id] })]
);

// Grammar guide pages (content/grammar/). Nothing refers to a row, so a page that leaves the content
// is deleted on the next import. The id is the page's address.
export const grammarTopics = pgTable('grammar_topics', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  level: cefrTier('level').notNull(),
  skill: text('skill').notNull(), // an id from content/skills.yaml
  status: lessonStatus('status').notNull(),
  drillId: text('drill_id').references(() => drills.id), // null only for a retired page
  retired: boolean('retired').notNull().default(false),
  redirectTo: text('redirect_to'), // where a retired page's address leads; null: gone
  lessons: text('lessons').array().notNull(),
  related: text('related').array().notNull(),
  blocks: jsonb('blocks').$type<{ type: string; payload: Record<string, unknown> }[]>().notNull(),
  sources: jsonb('sources').$type<string[]>().notNull(),
  contentVersion: integer('content_version').notNull(),
  contentHash: text('content_hash').notNull()
});

// ---------------------------------------------------------------------------
// Dictionary (W02), derived from Wiktionary (CC BY-SA). Seeded by
// `npm run dict:import`, never at container start. No extensions: the
// production role may not create them.
// ---------------------------------------------------------------------------
export const dictEntries = pgTable(
  'dict_entries',
  {
    id: serial('id').primaryKey(),
    lemma: text('lemma').notNull(),
    lemmaPlain: text('lemma_plain').notNull(), // lowercased, accents stripped
    pos: text('pos').notNull(),
    glosses: jsonb('glosses').$type<string[]>().notNull(),
    glossesText: text('glosses_text').notNull(),
    ipa: text('ipa'),
    audio: jsonb('audio').$type<string[]>(), // source addresses only
    sourceUrl: text('source_url').notNull(),
    // Set on a kept page for an inflected form (könyvem): the words it is a form of, not a word itself.
    formOf: text('form_of').array(),
    freqRank: integer('freq_rank'), // W03
    level: text('level'), // W03
    // Set when the word left the source. Rows are never deleted, so references to them stay good.
    retiredAt: timestamp('retired_at', { withTimezone: true })
  },
  (t) => [
    unique().on(t.lemma, t.pos),
    index('dict_entries_lemma_plain_idx').on(t.lemmaPlain.op('text_pattern_ops')),
    index('dict_entries_starters_idx').on(t.level, t.freqRank, t.lemma, t.id).where(sql`${t.retiredAt} is null and ${t.formOf} is null and ${t.level} is not null`),
    index('dict_entries_glosses_fts_idx').using('gin', sql`to_tsvector('english', ${t.glossesText})`)
  ]
);

export const dictForms = pgTable(
  'dict_forms',
  {
    form: text('form').notNull(),
    formPlain: text('form_plain').notNull(),
    entryId: integer('entry_id')
      .notNull()
      .references(() => dictEntries.id, { onDelete: 'cascade' }),
    tags: text('tags').array().notNull(), // docs/word-engine/tags.md, sorted
    rawTags: text('raw_tags').array().notNull(), // source tags that could not be mapped
    // The analysis is not to be trusted: never show it to a learner as fact.
    uncertain: boolean('uncertain').notNull().default(false),
    // The place among the forms with the same tags, 0 for the usual one.
    position: smallint('position').notNull().default(0),
    // Only another word spelled the same has it: szélek (edges) in the entry of szél (wind; edge).
    otherWord: boolean('other_word').notNull().default(false)
  },
  // The key starts with `form`, so it also serves exact (accented) look-ups.
  (t) => [unique().on(t.form, t.entryId, t.tags), index().on(t.formPlain), index().on(t.entryId)]
);

// How often each dictionary word occurs in a story, filled at import from the tokens' lemmas. Empty
// until the content is imported on a database that has the dictionary.
export const storyLemmas = pgTable(
  'story_lemmas',
  {
    storyId: text('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    entryId: integer('entry_id')
      .notNull()
      .references(() => dictEntries.id, { onDelete: 'cascade' }),
    occurrences: integer('occurrences').notNull()
  },
  (t) => [primaryKey({ columns: [t.storyId, t.entryId] })]
);

export const dictMeta = pgTable('dict_meta', {
  source: text('source').primaryKey(),
  revision: text('revision').notNull(),
  importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
  entries: integer('entries').notNull(),
  forms: integer('forms').notNull()
});

// The headword's recording (W12), written by `npm run dict:audio` from audio-manifest.json.
// `audio_id` is the clip's path under /audio without `.mp3`: `<voice>/<id>`. No user data.
export const dictAudio = pgTable(
  'dict_audio',
  {
    entryId: integer('entry_id')
      .primaryKey()
      .references(() => dictEntries.id, { onDelete: 'cascade' }),
    audioId: text('audio_id').notNull(),
    source: text('source').notNull(), // 'commons' | 'tts'
    // Set for a recording: its licence asks for the credit wherever it plays.
    author: text('author'),
    licence: text('licence'),
    sourceUrl: text('source_url')
  },
  (t) => [
    check(
      'dict_audio_credit',
      sql`${t.source} = 'tts' or (${t.source} = 'commons' and coalesce(${t.author}, '') <> '' and coalesce(${t.licence}, '') <> '' and coalesce(${t.sourceUrl}, '') <> '')`
    )
  ]
);

// Example sentences (W07), from Tatoeba. Seeded by `npm run dict:sentences:import`, never at
// container start. Every row carries the credit its licence asks for, for both languages.
export const sentences = pgTable(
  'sentences',
  {
    id: serial('id').primaryKey(),
    hu: text('hu').notNull(),
    en: text('en').notNull(),
    source: text('source').notNull(), // 'tatoeba'
    sourceId: text('source_id').notNull(),
    author: text('author').notNull(),
    licence: text('licence').notNull(),
    // The translation is a sentence of its own, with its own author and licence.
    licenceUrl: text('licence_url').notNull(),
    enSourceId: text('en_source_id').notNull(),
    enAuthor: text('en_author').notNull(),
    enLicence: text('en_licence').notNull(),
    enLicenceUrl: text('en_licence_url').notNull(),
    level: text('level'), // of the vocabulary; grammar is not graded
    // As dict_audio.audio_id. Written by `npm run dict:audio`.
    audioId: text('audio_id')
  },
  (t) => [
    unique().on(t.source, t.sourceId),
    // No sentence without its credit: the author, what the links are made of, and the licence.
    // Each needs a character that is not white space: btrim() would let a tab through.
    check(
      'sentences_credit_not_blank',
      sql.join(
        [t.author, t.sourceId, t.licence, t.licenceUrl, t.enAuthor, t.enSourceId, t.enLicence, t.enLicenceUrl].map(
          (c) => sql`${c} ~ ${sql.raw(`'[^${WHITE_SPACE}]'`)}`
        ),
        sql` and `
      )
    )
  ]
);

export const sentenceLemmas = pgTable(
  'sentence_lemmas',
  {
    sentenceId: integer('sentence_id')
      .notNull()
      .references(() => sentences.id, { onDelete: 'cascade' }),
    entryId: integer('entry_id')
      .notNull()
      .references(() => dictEntries.id, { onDelete: 'cascade' }),
    // False: the spelling has several readings and the language model chose this one (a suggestion).
    certain: boolean('certain').notNull()
  },
  (t) => [primaryKey({ columns: [t.sentenceId, t.entryId] }), index().on(t.entryId)]
);

// What a learner has met and said they know (server/words/state.ts). Meeting a word is not knowing it.
export const userLemmaState = pgTable(
  'user_lemma_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entryId: integer('entry_id')
      .notNull()
      .references(() => dictEntries.id),
    // The normalised English gloss a story gives the word, so that a second meaning counts apart.
    senseKey: text('sense_key').notNull().default(''),
    exposures: integer('exposures').notNull().default(0),
    reveals: integer('reveals').notNull().default(0),
    lastRevealId: uuid('last_reveal_id'), // of the last one: the same one sent again counts nothing
    markedKnownAt: timestamp('marked_known_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.userId, t.entryId, t.senseKey] })]
);

/** Money spent on AI, and held for calls in flight, per month (server/ai/budget.ts). */
export const aiBudget = pgTable('ai_budget', {
  month: text('month').primaryKey(), // YYYY-MM
  reservedUsd: numeric('reserved_usd', { precision: 10, scale: 4 }).notNull().default('0'),
  spentUsd: numeric('spent_usd', { precision: 10, scale: 4 }).notNull().default('0')
});

/** One open call each, so what a dead process held can be released. */
export const aiReservations = pgTable('ai_reservations', {
  id: uuid('id').primaryKey().defaultRandom(),
  month: text('month').notNull(),
  usd: numeric('usd', { precision: 10, scale: 4 }).notNull(),
  /** Older than five minutes and counted as spent; a late settlement still corrects it. */
  expired: boolean('expired').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

// Conversation role-plays (content/scenarios/).
export const scenarios = pgTable('scenarios', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  level: cefrTier('level').notNull(),
  register: text('register', { enum: ['formal', 'informal'] }).notNull(),
  setting: text('setting').notNull(),
  aiRole: text('ai_role').notNull(),
  learnerRole: text('learner_role').notNull(),
  goals: jsonb('goals').$type<string[]>().notNull(),
  opening: jsonb('opening').$type<{ hu: string; en: string }>().notNull(),
  phrases: jsonb('phrases').$type<{ hu: string; en: string }[]>().notNull(),
  maxTurns: integer('max_turns').notNull(),
  status: lessonStatus('status').notNull(),
  contentVersion: integer('content_version').notNull(),
  contentHash: text('content_hash').notNull()
});

/** One learner's conversation. The text is kept until the account is deleted; recordings never are. */
export const conversationSessions = pgTable(
  'conversation_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    scenarioId: text('scenario_id')
      .notNull()
      .references(() => scenarios.id),
    transcript: jsonb('transcript').$type<Line[]>().notNull(),
    feedback: jsonb('feedback').$type<Feedback>(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true })
  },
  (t) => [index().on(t.userId, t.startedAt)]
);

/** One piece a learner wrote on /write. `promptId` is an id of content/writing/prompts.yaml. */
export const writingSubmissions = pgTable(
  'writing_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    promptId: text('prompt_id').notNull(),
    text: text('text').notNull(),
    feedback: jsonb('feedback').$type<WritingFeedback>(), // null while it is being checked
    scores: jsonb('scores').$type<WritingScores>(), // exam tasks marked by the AI only
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index().on(t.userId, t.createdAt)]
);

// ---------------------------------------------------------------------------
// Native review queue (R05). The importer fills review_items from every content type's
// hungarianStrings; rows are never deleted. A confirmation belongs to a wording: it is found
// by content_hash, so it survives a re-import and a move, and a changed sentence has none.
// ---------------------------------------------------------------------------
export const reviewQueueItems = pgTable(
  'review_items',
  {
    id: serial('id').primaryKey(),
    kind: text('kind').notNull(), // lesson, story, grammar, audio, or another content type's name
    ownerId: text('owner_id').notNull(),
    ref: text('ref').notNull(), // the place in the file
    file: text('file'), // below app/content
    level: text('level'),
    hu: text('hu').notNull(),
    en: text('en'),
    audioUrl: text('audio_url'),
    contentHash: text('content_hash').notNull(), // sha256 of `hu`, or of the audio file for kind `audio`
    current: boolean('current').notNull().default(true), // false once the content no longer has it
    onPage: boolean('on_page').notNull().default(true) // false: not shown on the owner's page, so not part of its label
  },
  (t) => ({
    wording: unique('review_items_wording').on(t.kind, t.ownerId, t.ref, t.contentHash),
    byHash: index('review_items_hash_idx').on(t.contentHash),
    byOwner: index('review_items_owner_idx').on(t.kind, t.ownerId)
  })
);

export const contentReviews = pgTable(
  'content_reviews',
  {
    id: serial('id').primaryKey(),
    itemId: integer('item_id')
      .notNull()
      .references(() => reviewQueueItems.id, { onDelete: 'cascade' }),
    // Kept when the account goes: see USER_DATA.
    reviewerId: uuid('reviewer_id').references(() => users.id, { onDelete: 'set null' }),
    contentHash: text('content_hash').notNull(),
    hu: text('hu').notNull(), // what was judged, also for the reviewer's data export
    verdict: text('verdict', { enum: ['ok', 'fix'] }).notNull(),
    correction: text('correction'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Set when the answer no longer counts: undone by its reviewer, or set aside by an administrator.
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    // A correction stays in the administrator's report until this is set.
    settledAt: timestamp('settled_at', { withTimezone: true })
  },
  (t) => ({
    verdictValues: check('content_reviews_verdict_check', sql`${t.verdict} IN ('ok', 'fix')`),
    byHash: index('content_reviews_hash_idx').on(t.contentHash, t.id),
    byReviewer: index('content_reviews_reviewer_idx').on(t.reviewerId, t.createdAt)
  })
);

/** Replies spoken by ElevenLabs, kept so that each is bought once (server/speech/tts.ts). About nobody:
 *  `id` is a hash of the request, and neither the text nor who asked for it is stored. */
export const speechClips = pgTable('speech_clips', {
  id: text('id').primaryKey(),
  audio: bytea('audio').notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }).notNull().defaultNow()
});

/** Characters sent to ElevenLabs for one person in a day (UTC). A clip that was kept costs nobody anything. */
export const speechDays = pgTable(
  'speech_days',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(), // YYYY-MM-DD
    characters: bigint('characters', { mode: 'number' }).notNull()
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })]
);

/** ElevenLabs monthly usage: YYYY-MM counts spoken characters, stt:YYYY-MM counts audio seconds. */
export const speechMonths = pgTable('speech_months', {
  month: text('month').primaryKey(),
  characters: bigint('characters', { mode: 'number' }).notNull()
});

export const classes = pgTable('classes', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  joinCode: text('join_code').notNull().unique()
}, (t) => [index().on(t.userId)]);

export const classMembers = pgTable('class_members', {
  classId: uuid('class_id').notNull().references(() => classes.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  nickname: text('nickname').notNull()
}, (t) => [primaryKey({ columns: [t.classId, t.userId] }), unique().on(t.classId, t.nickname), index().on(t.userId)]);

export const classAssignments = pgTable('class_assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  classId: uuid('class_id').notNull().references(() => classes.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  lessonId: text('lesson_id').references(() => lessons.id, { onDelete: 'cascade' }),
  storyId: text('story_id').references(() => stories.id, { onDelete: 'cascade' }),
  due: date('due').notNull()
}, (t) => [
  check('class_assignment_one_item', sql`num_nonnulls(${t.lessonId}, ${t.storyId}) = 1`),
  unique().on(t.classId, t.lessonId),
  unique().on(t.classId, t.storyId)
]);

// The owner's list of things to check or decide, answered with Yes or No at /admin/checks. The rows are
// added with SQL on the host and never from this repository, which is public (docs/runbooks/hal-deploy.md).
export const ownerChecks = pgTable('owner_checks', {
  id: text('id').primaryKey(),
  section: text('section').notNull(),
  position: integer('position').notNull().default(0),
  question: text('question').notNull(),
  detail: text('detail').notNull().default(''),
  /** A path on the site or an https address. */
  link: text('link'),
  /** `y` or `n`; empty until answered. */
  answer: text('answer'),
  note: text('note').notNull().default(''),
  answeredAt: timestamp('answered_at', { withTimezone: true })
});
