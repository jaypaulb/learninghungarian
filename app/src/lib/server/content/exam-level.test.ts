import { expect, it } from 'vitest';
import { examTexts } from '../../../../scripts/exam-level.mjs';

it('takes the sentences of a paper, without the instructions, and titles in small letters', () => {
  const text = '1. RÉSZ\nOlvassa el!\n\nMinta: 0. Szia! (Cím: Este)\n\nA KÁVÉ\n\nKérek egy kávét. „Jó napot!” – mondja Anna.';
  const paper = { sections: [{ id: 'r', kind: 'reading', parts: [{ text }, { text: 'Itt van.' }] }, { id: 'l', kind: 'listening', parts: [{ text: 'Hallgassa meg!', audioText: '– Szia!\n– Jó napot!' }] }, { id: 'w', kind: 'writing', tasks: [{ model: 'Szia, Anna!' }] }] };
  expect(examTexts(paper as never)).toEqual([
    { id: 'r', sentences: ['a kávé', 'Kérek egy kávét.', '„Jó napot!”', '– mondja Anna.', 'Itt van.'] },
    { id: 'l', sentences: ['– Szia!', '– Jó napot!'] },
    { id: 'w', sentences: ['Szia, Anna!'] }
  ]);
});
