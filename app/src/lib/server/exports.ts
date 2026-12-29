import { glob, readFile } from 'node:fs/promises';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { parse } from 'yaml';
import { COURSE_NOTICE } from '#lib/content/notice.ts';
import { COURSE_LEVELS, LEVELS, type CourseLevel, type Level } from '#lib/placement.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, lessons, modules, sentenceLemmas, sentences } from '#lib/server/db/schema.ts';
import { liveEntries } from '#lib/server/dict/live.ts';
import { sentenceUrl } from '../../../scripts/dict/sentence-licences.mjs';
import levels from '../../../content/wordlists/levels.tsv?raw';
import grammar from '../../../content/wordlists/grammar-levels.yaml?raw';
import skills from '../../../content/skills.yaml?raw';

export function row(...fields: string[]) {
  return fields.map((field) => {
    const text = field.replace(/[\t\r\n\u2028\u2029]+/g, ' ');
    return /^#|"/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join('\t');
}

const licence = 'CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/';
const source = '# Magyarul https://magyarul.nyolc.cc · Wiktionary via https://kaikki.org/dictionary/Hungarian/ · ' + licence;
const examples = '# Tatoeba (tatoeba.org) · Sentence and translation unchanged, each credited separately.';

function credit(s: typeof sentences.$inferSelect) {
  return `${s.author}, tatoeba.org, ${s.licence} ${sentenceUrl(s.sourceId)} ${s.licenceUrl} | ` +
    `${s.enAuthor}, tatoeba.org, ${s.enLicence} ${sentenceUrl(s.enSourceId)} ${s.enLicenceUrl}`;
}

async function exampleFile() {
  const pairs = await getDb().select().from(sentences).where(eq(sentences.source, 'tatoeba')).orderBy(sentences.id);
  return [examples, row('Hungarian', 'English', 'Credit'), ...pairs.map((s) => row(s.hu, s.en, credit(s)))].join('\n') + '\n';
}

function headers(level: CourseLevel, kind: string, ...columns: string[]) {
  // Anki matches field names. Language labels leave Back empty and can turn English into tags.
  return ['#separator:Tab', '#html:false', '#notetype:Basic', `#deck:Magyarul::${kind}::${level}`, `#tags:Magyarul ${level}`,
    '#columns:' + row('Front', 'Back', ...columns)];
}

async function dictionaryDeck(level: Level) {
  const words = await liveEntries(eq(dictEntries.level, level)).orderBy(dictEntries.freqRank, dictEntries.id);
  // As on the word page, prefer certain matches, then the easiest and shortest. One query for the whole deck.
  const pairs = await getDb().selectDistinctOn([sentenceLemmas.entryId], { id: sentenceLemmas.entryId, certain: sentenceLemmas.certain, s: sentences })
    .from(sentenceLemmas).innerJoin(sentences, eq(sentences.id, sentenceLemmas.sentenceId))
    .where(and(inArray(sentenceLemmas.entryId, words.map((w) => w.id)), eq(sentences.source, 'tatoeba')))
    .orderBy(sentenceLemmas.entryId, desc(sentenceLemmas.certain), sentences.level, sql`length(${sentences.hu})`, sentences.id);
  const byWord = new Map(pairs.map((pair) => [pair.id, pair]));
  const lines = [
    ...headers(level, 'Dictionary', 'Part of speech', 'Example sentence', 'Example translation', 'Credit'),
    source, '# Levels adapted from FrequencyWords (OpenSubtitles) https://github.com/hermitdave/FrequencyWords · ' + licence, examples
  ];
  for (const word of words) {
    const pair = byWord.get(word.id);
    const s = pair?.s;
    const example = s && !pair?.certain ? '[Suggested match] ' + s.hu : s?.hu ?? '';
    lines.push(row(word.lemma, word.glosses.join('; '), word.pos, example, s?.en ?? '',
      `Wiktionary, CC BY-SA 4.0 ${word.sourceUrl}` + (s ? ' | ' + credit(s) : '')));
  }
  return lines.join('\n') + '\n';
}

type Card = { id: string; payload: { front: string; back: string } };

async function courseDeck(level: CourseLevel) {
  const published = await getDb().select({ id: lessons.id, version: lessons.contentVersion }).from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(and(eq(modules.tier, level), ne(lessons.status, 'draft')))
    .orderBy(modules.position, lessons.position, lessons.id);
  // The database merges cards by ID and only links them to lessons via exercises. Some cards have no exercise.
  const cards = new Map<string, Card[]>();
  for await (const file of glob(`content/${level}/*/*.yaml`, { exclude: ['**/_module.yaml'] })) {
    const lesson = parse(await readFile(file, 'utf8'));
    if (lesson.status !== 'draft' && published.some((p) => p.id === lesson.id && p.version === lesson.version))
      cards.set(lesson.id, lesson.srsItems ?? []);
  }
  const lines = [...headers(level, 'Course', 'Lesson'), '#tags column:3', '# ' + COURSE_NOTICE];
  for (const { id } of published) {
    for (const card of cards.get(id) ?? []) {
      if (card.id.startsWith('vocab:')) lines.push(row(card.payload.front, card.payload.back, id));
    }
  }
  return lines.join('\n') + '\n';
}

const files = new Map<string, () => Promise<string>>([
  ['levels.tsv', async () => source + '\n' + levels],
  ['skills.yaml', async () => '# ' + COURSE_NOTICE + '\n' + skills],
  ['grammar-levels.yaml', async () => '# ' + COURSE_NOTICE + '\n' + grammar],
  ['examples.tsv', exampleFile]
]);
for (const level of LEVELS) files.set(`anki/${level}.txt`, () => dictionaryDeck(level));
for (const level of COURSE_LEVELS) files.set(`anki/course-${level}.txt`, () => courseDeck(level));

// One build per file per app instance, including concurrent requests. Retry failed builds.
const cache = new Map<string, Promise<string>>();
export function download(file: string) {
  const build = files.get(file);
  if (!build) return;
  if (!cache.has(file)) cache.set(file, build().catch((error) => {
    cache.delete(file);
    throw error;
  }));
  return cache.get(file);
}
