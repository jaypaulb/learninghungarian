import { textLangs } from '../../../scripts/i18n.mjs';
import { around, english } from '#lib/i18n.ts';
import { scrambledOrder } from '#lib/engine/validate.ts';
import type { exercisePayloads } from '../../../scripts/content-schema.mjs';
import type { z } from 'zod';

type Exercise = {
  [K in keyof typeof exercisePayloads]: { type: K; payload: z.infer<(typeof exercisePayloads)[K]> }
}[keyof typeof exercisePayloads];

/**
 * A piece of a question: `lang` is 'hu' for Hungarian, 'own' for what the sheet itself says, in the
 * learner's language, and anything else for the exercise's help, in the language that is in.
 */
export type Piece = { text: string; lang?: string };
export type Question = { prompt: Piece[]; hint?: string; choices?: Piece[]; answer: Piece };

const hu = (text: string): Piece => ({ text, lang: 'hu' });
const help = (text = ''): Piece => ({ text });
const own = (text: string): Piece => ({ text, lang: 'own' });

export function question(exercise: { type: string; payload: unknown }, t = english): Question {
  // Lesson payloads are validated on import. Grammar drills use the same exercise types.
  const { type, payload: p } = exercise as Exercise;
  const langs = textLangs(exercise);
  const prompt = (text: string): Piece => ({ text, lang: langs.prompt });
  const choice = (text: string): Piece => ({ text, lang: langs.options });
  /** A sentence of the sheet with this Hungarian in it. */
  const about = (en: string, slot: string, text: string) => {
    const [before, after] = around(t, en, slot);
    return [own(before), hu(text), own(after)];
  };
  switch (type) {
    case 'fill_blank':
      // As on the page, where only a fill-in shows its hint before the answer: without it, other words may fit.
      return { prompt: [prompt(p.prompt)], hint: [p.translation, p.hint].filter(Boolean).join('\n'), answer: hu(p.answer) };
    case 'mcq':
      return { prompt: [prompt(p.prompt)], hint: p.translation, choices: p.options.map(choice), answer: choice(p.options[p.correctIndex]) };
    case 'dropdown':
      return { prompt: [prompt(p.prompt)], hint: p.translation, choices: p.options.map(choice), answer: choice(p.correct) };
    case 'transform':
      return { prompt: [help(`${p.instruction} `), hu(p.prompt)], hint: p.translation, answer: hu(p.answer) };
    case 'card_flip':
      return { prompt: about(/* i18n */ 'Give the English meaning of “{front}”.', 'front', p.front), answer: help(p.back) };
    case 'sentence_build':
      return { prompt: [own(t('Put the words in order.'))], hint: p.translation,
        choices: scrambledOrder(p.words, p.answer).map((i) => hu(p.words[i])), answer: hu(p.answer) };
    case 'dialogue':
      return {
        prompt: [
          ...(p.intro ? [help(`${p.intro}\n`)] : []),
          ...p.gaps.flatMap((g, i) => [hu(`${g.before}______${g.after}`), help(` ${g.translation ?? ''}${i < p.gaps.length - 1 ? '\n' : ''}`)])
        ],
        answer: hu(p.gaps.map((g) => g.answer).join(' / '))
      };
    case 'speaking':
      return { prompt: about(/* i18n */ 'Read aloud, then write from memory: {text}', 'text', p.promptText), hint: p.translation, answer: hu(p.expected) };
    case 'listening':
      return p.mode === 'transcribe'
        ? { prompt: [own(t('Ask a partner to read the answer aloud. Write what you hear.'))], answer: hu(p.answer!) }
        : { prompt: about(/* i18n */ 'Choose the meaning of “{text}”.', 'text', p.audioText), choices: p.options!.map(choice), answer: choice(p.options![p.correctIndex!]) };
  }
}
