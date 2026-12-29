import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { writingSchema } from '../../../../scripts/content-schema.mjs';
import { countWords, MAX_CHARS } from '#lib/writing.ts';
import { MAX_PROMPT_BYTES, messagesFor } from '#lib/server/ai/writing.ts';

const { prompts } = writingSchema.parse(parse(readFileSync('content/writing/prompts.yaml', 'utf8')));
type Prompt = (typeof prompts)[number];
const of = (level: string) => prompts.filter((p: Prompt) => p.level === level);

describe('the writing tasks', () => {
  it('has 8, 10, 10 and 12 tasks, with the exam-style ones where planned', () => {
    expect(['A1', 'A2', 'B1', 'B2'].map((level) => of(level).length)).toEqual([8, 10, 10, 12]);
    expect(of('B1').filter((p: Prompt) => p.kind === 'exam')).toHaveLength(5);
    expect(of('B2').every((p: Prompt) => p.kind === 'exam')).toBe(true);
    // ECL: four points to cover (docs/exams/ecl.md, "Writing").
    expect(prompts.every((p: Prompt) => p.points.length === 4)).toBe(true);
  });

  it('has a model answer for every task, inside its own length', () => {
    for (const p of prompts as Prompt[]) {
      const words = countWords(p.model ?? '');
      expect(words, `${p.id}: ${words} words`).toBeGreaterThanOrEqual(p.minWords);
      expect(words, `${p.id}: ${words} words`).toBeLessThanOrEqual(p.maxWords);
      expect(p.model!.length, p.id).toBeLessThanOrEqual(MAX_CHARS);
    }
  });

  it('gives content:qa every Hungarian string, and nothing to check for structure', () => {
    const type = contentTypes.find((t) => t.name === 'writing')! as unknown as {
      discover: (dir: string) => unknown[];
      hungarianStrings: (docs: unknown[]) => { text: string; kind: string; at: string }[];
      items: (docs: unknown[]) => unknown[];
    };
    const docs = type.discover('content');
    const strings = type.hungarianStrings(docs);
    // Task text, four points and the model answer of each task; the English has no accented words.
    expect(strings).toHaveLength(prompts.length * 6);
    expect(strings.filter((s) => s.kind === 'answer')).toHaveLength(prompts.length);
    expect(type.items(docs)).toEqual([]);
  });

  it('fits every task with a full text of three-byte characters in the byte limit, far below the 100,000 token price step', () => {
    for (const p of prompts) {
      // The worst the endpoint lets through: three bytes in UTF-8, or escaped once for each JSON layer.
      for (const worst of ['€', '"', '\\', '\n', '\t']) {
        const messages = messagesFor(p as never, worst.repeat(MAX_CHARS));
        expect(Buffer.byteLength(JSON.stringify(messages))).toBeLessThan(MAX_PROMPT_BYTES);
      }
    }
  });
});
