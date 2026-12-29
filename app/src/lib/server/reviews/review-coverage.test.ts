// Completeness of the review queue, proved on real documents of every type it covers: whatever a
// learner reads, changing it must change the hash of some review unit, so that an old confirmation
// cannot stand for it. A field added later is covered by this walk without being named here.
import { describe, it, expect } from 'vitest';
import { reviewRows } from '../../../../scripts/review-items.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { quotedSentences } from '../../../../scripts/content-strings.mjs';

type Path = (string | number)[];
type Doc = Record<string, any>;

/** What is deliberately not reviewed: the only list, each entry with its reason. */
const NOT_REVIEWED: { why: string; path: RegExp; when?: (doc: Doc) => boolean }[] = [
  // Names the files and the importer use; a learner never reads them as text.
  { why: 'ids, keys and file names', path: /(^|\.)(id|file|moduleId|series|skill|drill|redirect|exam|lemmaOf)$|(^|\.)(lessons|related|prerequisites|readers)\.\d+$|^links\.\w+\.\d+$/ },
  { why: 'settings: which kind of thing, which language, which level', path: /(^|\.)(type|kind|ask|of|mode|status|level|tier|register|voice|speaker|examTopic)$|(^|\.)lang(\.|$)/ },
  { why: 'skill tags and review card links', path: /(^|\.)(skills|defaultSkills|srs|newGrammar)\.\d+$/ },
  { why: 'audio paths', path: /(^|\.)(audio|audioUrl)(\.|$)/ },
  { why: 'source citations and authoring records', path: /(^|\.)(sources|provenance)(\.|$)/ },
  { why: 'how a paper is passed: rules in English, checked against docs/exams', path: /(^|\.)passRule(\.|$)/ },
  { why: 'how a number is judged: digits, not text', path: /(^|\.)value$/ },
  { why: 'grammar tags and parts of speech the dictionary check reads', path: /(^|\.)(tags|pos)(\.|$)|(^|\.)forms\./ },
  { why: 'who checked a hand-typed table, and why it has no dictionary check', path: /(^|\.)handTyped\./ },
  { why: 'the note an author leaves for the level check, which no page shows', path: /(^|\.)tokens\.\d+\.checked$/ },
  { why: 'the instruction a picture was drawn from; its alt text is reviewed', path: /(^|\.)images\.\d+\.prompt$|(^|\.)(illustration|image)\.prompt$/ },
  // English that frames a page and translates nothing. A Hungarian sentence quoted in it is queued.
  { why: 'headings and framing in English', path: /^(description|objectives\.\d+|summary|setting|aiRole|learnerRole|goals\.\d+)$|^sections\.\d+\.title$|(^|\.)headers\.\d+$/ },
  // A title with a `titleEn` beside it is the Hungarian one, and is checked like any other.
  { why: 'a title in English', path: /^title$/, when: (doc) => doc.titleEn === undefined },
  // The queue holds whole sentences (docs/content-authoring.md, "Native review").
  { why: 'word tiles: the sentence they build is queued', path: /\.payload\.words\.\d+$|^frames\.\d+\.(words|tiles)\.\d+$/ }
];

/** Wrong choices are wrong on purpose. */
function wrongChoice(doc: Doc, path: Path): boolean {
  const [key, i] = path.slice(-2) as [string, number];
  const owner = path.slice(0, -2).reduce((o: any, k) => o[k], doc) as any;
  if (key === 'options') {
    // A dropdown's right option is `correct`, which is walked on its own.
    if (owner.correct !== undefined) return true;
    const right = owner.answer ?? owner.options[owner.correctIndex];
    return owner.options[i] !== right;
  }
  return key === 'right' && Array.isArray(owner.pairs) && !owner.pairs.some((p: number[]) => p[1] === i);
}

const type = (name: string) => contentTypes.find((t) => t.name === name)!;
const wrap = (name: string, doc: Doc) =>
  name === 'course'
    ? { modules: [], lessons: doc.blocks ? [doc] : [], assessments: doc.blocks ? [] : [doc] }
    : name === 'placement'
      ? doc
      : [doc];
const rowsOf = (name: string, doc: Doc) => reviewRows(type(name), wrap(name, doc) as never, { contentDir: 'content', manifest: {} });
const hashes = (name: string, doc: Doc) => rowsOf(name, doc).map((r) => r.content_hash).sort().join();

function documents(name: string): Doc[] {
  const found = type(name).discover('content', { includeDrafts: true }) as any;
  if (name === 'course') return [...found.lessons, ...found.assessments];
  // The questions a paper takes from the cultural topics (`fromBank`) are queued with their topic.
  if (name === 'exams') return found.map((paper: Doc) => ({ ...paper, sections: paper.sections.filter((s: Doc) => !s.fromBank) }));
  return name === 'placement' ? [found] : found;
}

/** The shapes a document holds: exercise types, block types, drill asks, kinds of exam section. */
function shapes(value: any, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => shapes(v, out));
  else if (value && typeof value === 'object') {
    for (const key of ['type', 'ask', 'kind'] as const) if (typeof value[key] === 'string') out.add(`${key}:${value[key]}`);
    for (const key of Object.keys(value)) {
      out.add(`key:${key}`);
      shapes(value[key], out);
    }
  }
  return out;
}

const samples = new Map<string, Doc[]>();
/** A few documents that together have every shape the type's documents have. Read once for both tests, which change only copies. */
function sample(name: string): Doc[] {
  const known = samples.get(name);
  if (known) return known;
  const left = documents(name).map((doc) => ({ doc, has: shapes(doc) }));
  const want = new Set(left.flatMap((d) => [...d.has]));
  const chosen: Doc[] = [];
  while (want.size) {
    const gain = (d: (typeof left)[number]) => [...d.has].filter((s) => want.has(s)).length;
    const best = left.reduce((a, b) => (gain(b) > gain(a) ? b : a));
    chosen.push(best.doc);
    best.has.forEach((s) => want.delete(s));
  }
  samples.set(name, chosen);
  return chosen;
}

function strings(value: any, path: Path = []): Path[] {
  if (typeof value === 'string') return [path];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => strings(v, [...path, Array.isArray(value) ? Number(k) : k]));
}

const at = (doc: Doc, path: Path) => path.reduce((o: any, k) => o[k], doc);
const set = (doc: Doc, path: Path, value: unknown) => (at(doc, path.slice(0, -1))[path.at(-1)!] = value);

/** English with no Hungarian queued beside it: there is nothing to confirm it against. */
function alone(name: string, doc: Doc, path: Path): boolean {
  const rows = rowsOf(name, doc);
  // A block of prose: only what it quotes is Hungarian.
  if (path[0] === 'blocks' && path.at(-1) === 'text') return quotedSentences(at(doc, path)).length === 0;
  if (path[0] === 'exercises' || path[0] === 'questions')
    return !rows.some((r) => r.ref.startsWith(`${path[0]}[${(doc as any)[path[0]][path[1] as number].id}]`));
  return false;
}

/** Every list of things that are partners: swapping two of them must be seen. */
function swaps(value: any, path: Path = []): { path: Path; other: Path }[] {
  if (!value || typeof value !== 'object') return [];
  const out = Object.entries(value).flatMap(([k, v]) => swaps(v, [...path, Array.isArray(value) ? Number(k) : k]));
  if (value.pairs && value.right) {
    const [[, a], [, b]] = value.pairs;
    out.push({ path: [...path, 'right', a], other: [...path, 'right', b] });
  }
  // The two words of a sound pair each stand with their own meaning, whose swap is found below.
  if (value.pairs && typeof value.pairs[0][1] === 'number') {
    // Which answer belongs to which item is a list of numbers.
    out.push({ path: [...path, 'pairs', 0, 1], other: [...path, 'pairs', 1, 1] });
  }
  if (Array.isArray(value) && value.length > 1) {
    const [one, two] = value;
    // Two rows of a table, their second cells.
    if (path.at(-1) === 'rows') out.push({ path: [...path, 0, 1], other: [...path, 1, 1] });
    for (const key of ['en', 'english', 'translation', 'back', 'g'])
      if (typeof one?.[key] === 'string' && typeof two?.[key] === 'string') out.push({ path: [...path, 0, key], other: [...path, 1, key] });
  }
  return out;
}

const covered = contentTypes.filter((t) => t.review !== false).map((t) => t.name);

describe('the review queue covers all a learner reads', () => {
  it.each(covered)('%s: a changed string changes a review unit', (name) => {
    const unseen: string[] = [];
    for (const doc of sample(name)) {
      const before = hashes(name, doc);
      for (const path of strings(doc)) {
        const where = path.join('.');
        if (NOT_REVIEWED.some((n) => n.path.test(where) && (n.when?.(doc) ?? true)) || wrongChoice(doc, path)) continue;
        const changed = structuredClone(doc);
        set(changed, path, `${at(doc, path)} Zq`);
        if (hashes(name, changed) === before && !alone(name, doc, path)) unseen.push(`${doc.id ?? name} ${where}`);
      }
    }
    expect(unseen).toEqual([]);
  }, 120_000);

  it.each(covered)('%s: swapping two partners changes a review unit', (name) => {
    const unseen: string[] = [];
    for (const doc of sample(name)) {
      const before = hashes(name, doc);
      for (const { path, other } of swaps(doc)) {
        const [a, b] = [at(doc, path), at(doc, other)];
        if (a === b) continue;
        const changed = structuredClone(doc);
        set(changed, path, b);
        set(changed, other, a);
        if (hashes(name, changed) === before && !alone(name, doc, path)) unseen.push(`${doc.id ?? name} ${path.join('.')} <> ${other.join('.')}`);
      }
    }
    expect(unseen).toEqual([]);
  }, 120_000);
});
