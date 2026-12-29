import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { Resolution } from '#lib/server/dict/lookup.ts';
import { storySchema } from '../../../../scripts/content-schema.mjs';
import { readStory } from '../../../../scripts/content-types.mjs';
import { addTokens, draftToken, newStory, replaceFile, requireStoryFile, reviewPrompt } from '../../../../scripts/story-tools.mjs';

const found = (lemma: string, pos: string, gloss: string, parts?: string[], candidates?: object[]) =>
  ({
    found: true,
    lemma,
    pos,
    glosses: [gloss],
    ...(parts && { parts: parts.map((text) => ({ text })) }),
    candidates: candidates ?? [{ lemma, pos }]
  }) as unknown as Resolution;
const not = { found: false } as const;

describe('stories:new', () => {
  const dir = mkdtempSync(join(tmpdir(), 'story-new-'));
  const story = { slug: 'where-is-it', level: 'A1', series: 'bedtime', title: 'Hol van? "Itt"', titleEn: 'Where: is it?' };

  it('writes a draft at version 1 that does not import until it is filled in', () => {
    const file = newStory(story, dir);
    expect(file).toBe(join(dir, 'stories/A1/where-is-it.yaml'));
    expect(parse(readFileSync(file, 'utf8'))).toMatchObject({ id: 'story-where-is-it', title: story.title, titleEn: story.titleEn, status: 'draft', version: 1 });
    expect(() => readStory(file)).toThrow('sentences.0.hu');
    expect(readFileSync(file, 'utf8')).not.toContain('register');
    expect(parse(readFileSync(newStory({ ...story, slug: 'talk', series: 'real-life' }, dir), 'utf8'))).toMatchObject({ register: 'formal' });
  });

  it('never takes over a slug, at any level', () => {
    expect(() => newStory({ ...story, level: 'B1' }, dir)).toThrow('already exists');
  });

  it.each([
    { slug: '../x' },
    { level: 'C1' },
    { series: 'misc' }
  ])('refuses %o', (bad) => expect(() => newStory({ ...story, slug: 'other', ...bad }, dir)).toThrow());
});

describe('stories:tokens', () => {
  it('takes only a story file', () => {
    expect(() => requireStoryFile('content/stories/A1/smoke-test.yaml')).not.toThrow();
    for (const file of ['content/stories/A1/smoke-test.pass', 'content/stories/_series/x.yaml', 'content/skills.yaml', 'content/stories/A1/../../skills.yaml', '/tmp/x.yaml']) {
      expect(() => requireStoryFile(file)).toThrow('not a story file');
    }
  });

  it('writes over nothing but the story itself', () => {
    const dir = mkdtempSync(join(tmpdir(), 'story-write-'));
    writeFileSync(join(dir, 'a.yaml'), 'old');
    writeFileSync(join(dir, 'a.yaml.tmp'), 'keep');
    replaceFile(join(dir, 'a.yaml'), 'new');
    expect(readdirSync(dir).sort()).toEqual(['a.yaml', 'a.yaml.tmp']);
    expect([readFileSync(join(dir, 'a.yaml'), 'utf8'), readFileSync(join(dir, 'a.yaml.tmp'), 'utf8')]).toEqual(['new', 'keep']);
  });

  it('marks the dictionary gloss as a draft and keeps only a division that every reading shares', () => {
    expect(draftToken('kávét', found('kávé', 'noun', 'coffee', ['kávé', 't']), undefined)).toEqual({ t: 'kávét', g: 'coffee ??', lemma: 'kávé', parts: ['kávé', 't'] });
    const two = [{ lemma: 'vár', pos: 'verb', parts: [{ text: 'vár' }, { text: 't' }] }, { lemma: 'várt', pos: 'adj', parts: [{ text: 'várt' }] }];
    expect(draftToken('várt', found('vár', 'verb', 'wait', ['vár', 't'], two), undefined)).toEqual({ t: 'várt', g: 'wait ??', lemma: 'vár' });
  });

  it('writes a prefix without its hyphen, a name as a name, and asks for what nobody knows', () => {
    expect(draftToken('meg', found('meg-', 'prefix', 'completely'), undefined)).toMatchObject({ lemma: 'meg' });
    expect(draftToken('Péter', found('Péter', 'name', 'Peter'), undefined)).toEqual({ t: 'Péter', g: 'Péter ??', name: true });
    expect(draftToken('Zizi', not, { lemma: 'Zizi', pos: 'PROPN' })).toMatchObject({ name: true });
    expect(draftToken('brekeke', not, { lemma: 'brekeke', pos: 'X' })).toEqual({ t: 'brekeke', g: '(write the meaning) ??', lemma: 'brekeke' });
  });

  it('fills only the sentences without tokens, keeps the rest of the file, and makes a story that parses', async () => {
    const source = `# a comment that stays
id: story-x
title: "Cím"
titleEn: "Title"
level: A1
series: single
version: 1
minutes: 1
sentences:
  - id: s1
    hu: "– Hol a hold?"
    en: "Where is the moon?"
  - id: s2
    hu: "Itt."
    en: "Here."
    tokens:
      - { t: "Itt", g: "here", lemma: "itt" }
`;
    const asked: [string, number][] = [];
    const draft = async (t: string, _hu: string, offset: number) => {
      asked.push([t, offset]);
      return { ...draftToken(t, found(t.toLowerCase(), 'noun', 'x'), undefined), note: 'look' };
    };
    const { text, drafted, notes } = await addTokens(source, draft);
    expect(asked).toEqual([['Hol', 2], ['a', 6], ['hold', 8]]);
    expect([drafted, notes.length]).toEqual([1, 3]);
    expect(text).toContain('# a comment that stays');
    expect(text).toContain('- { t: "Hol", g: "x ??", lemma: "hol" }');
    expect(text).toContain('- { t: "Itt", g: "here", lemma: "itt" }');
    expect(storySchema.safeParse(parse(text)).success).toBe(true);
    expect((await addTokens(text, draft)).drafted).toBe(0);
  });
});

describe('stories:review-prompt', () => {
  it('keeps the original prompt byte for byte and includes earlier decisions only on request', () => {
    const file = 'content/stories/A1/smoke-test.yaml';
    const original = reviewPrompt(readStory(file));
    expect(createHash('sha256').update(original).digest('hex')).toBe('9a52cef4b7ae6a33df6d2c40172c844ddc211ca94de824b4a930325168d2ff68');
    const decisions = join(mkdtempSync(join(tmpdir(), 'story-review-')), 'decisions.txt');
    const lines = 's1 gloss | rejected | matches the context\ns2 punctuation | accepted | typo';
    writeFileSync(decisions, lines);
    const prompt = execFileSync(process.execPath, ['scripts/story-tools.mjs', 'review-prompt', file, '--decisions', decisions], { encoding: 'utf8' });
    expect(prompt).toContain('raise a rejected finding again only if you have a new reason');
    expect(prompt).toContain(lines);
  });

  it('holds every sentence, gloss and question, and asks for the findings format', () => {
    const story = readStory('content/stories/A1/smoke-test.yaml');
    const prompt = reviewPrompt(story);
    for (const s of story.sentences) expect(prompt).toContain(`hu: ${s.hu}\n  en: ${s.en}`);
    expect(prompt).toContain('kávét = coffee (object) (lemma kávé) [kávé|t]');
    expect(prompt).toContain('q1 (mcq): ');
    expect(prompt).toContain('sentence id | severity | problem | correction');
    expect(prompt).not.toContain('picture: ');
    expect(prompt).not.toContain('register: ');
    expect(reviewPrompt(readStory('content/stories/A1/reader-test.yaml'))).toContain('néni = a polite word for an older woman');
    expect(reviewPrompt({ ...story, register: 'formal' })).toContain('register: formal (ön) throughout');
    const picture = (alt: string) => ({ file: 'stories/x.webp', alt, prompt: 'p', seed: 0 });
    const pictured = reviewPrompt({ ...story, illustration: picture('The cover.'), sentences: [{ ...story.sentences[0], image: picture('A cat.') }] });
    expect(pictured).toContain('cover picture: The cover.\n');
    expect(pictured).toContain('picture above it: A cat.\n');
  });
});
