import { env } from '$env/dynamic/private';
import { parse } from 'yaml';
import promptsYaml from '../../../../content/writing/prompts.yaml?raw';

export type WritingPrompt = {
  id: string;
  level: 'A1' | 'A2' | 'B1' | 'B2';
  kind: 'free' | 'exam';
  task: string;
  prompt: { en: string; hu: string };
  points: { en: string; hu: string }[];
  minWords: number;
  maxWords: number;
  model?: string;
};

// writingSchema checks the file at import time and in prompts.test.ts, so not again here.
const file: { status: string; prompts: WritingPrompt[] } = parse(promptsYaml);

/** Draft tasks are served only where draft lessons are imported: development and tests. */
export const PROMPTS = file.status !== 'draft' || Boolean(env.IMPORT_DRAFTS) ? file.prompts : [];
export const findPrompt = (id: string) => PROMPTS.find((p) => p.id === id);
