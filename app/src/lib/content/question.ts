import { scrambledOrder } from '$lib/engine/validate';
import type { exercisePayloads } from '../../../scripts/content-schema.mjs';
import type { z } from 'zod';

type Exercise = {
  [K in keyof typeof exercisePayloads]: { type: K; payload: z.infer<(typeof exercisePayloads)[K]> }
}[keyof typeof exercisePayloads];

export function question(exercise: { type: string; payload: unknown }) {
  // Lesson payloads are validated on import. Grammar drills use the same exercise types.
  const { type, payload: p } = exercise as Exercise;
  switch (type) {
    case 'fill_blank':
      // As on the page, where only a fill-in shows its hint before the answer: without it, other words may fit.
      return { prompt: p.prompt, hint: [p.translation, p.hint].filter(Boolean).join('\n'), answer: p.answer };
    case 'mcq':
      return { prompt: p.prompt, hint: p.translation, choices: p.options, answer: p.options[p.correctIndex] };
    case 'dropdown':
      return { prompt: p.prompt, hint: p.translation, choices: p.options, answer: p.correct };
    case 'transform':
      return { prompt: `${p.instruction} ${p.prompt}`, hint: p.translation, answer: p.answer };
    case 'card_flip':
      return { prompt: `Give the English meaning of “${p.front}”.`, answer: p.back };
    case 'sentence_build':
      return { prompt: 'Put the words in order.', hint: p.translation,
        choices: scrambledOrder(p.words, p.answer).map((i) => p.words[i]), answer: p.answer };
    case 'dialogue':
      return {
        prompt: [p.intro, ...p.gaps.map((g) => `${g.before}______${g.after} ${g.translation ?? ''}`)].filter(Boolean).join('\n'),
        answer: p.gaps.map((g) => g.answer).join(' / ')
      };
    case 'speaking':
      return { prompt: `Read aloud, then write from memory: ${p.promptText}`, hint: p.translation, answer: p.expected };
    case 'listening':
      return p.mode === 'transcribe'
        ? { prompt: 'Ask a partner to read the answer aloud. Write what you hear.', answer: p.answer! }
        : { prompt: `Choose the meaning of “${p.audioText}”.`, choices: p.options, answer: p.options![p.correctIndex!] };
  }
}
