import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { itemsOf, type DrillFrame } from './items';

// The refs of drill-vowel-harmony when its options had no hyphen. Recorded answers point at them.
const BEFORE = `ban-haz:ban ban-iskola:ban ban-park:ban ban-varos:ban ban-auto:ban ban-mozi:ban ban-kocsi:ban ban-konyvtar:ban ban-furdoszoba:ban ben-kert:ben ben-etterem:ben ben-huto:ben ben-bogre:ben ben-viz:ben ben-december:ben hoz-ablak:hoz hoz-ajto:hoz hoz-orvos:hoz hoz-nagymama:hoz hoz-folyo:hoz hoz-hid:hoz hez-szekreny:hez hez-gyerek:hez hez-eger:hez hoez-tukor:höz hoez-fonok:höz hoez-holgy:höz hoez-no:höz hoez-tuz:höz nak-kutya:nak nak-lo:nak nak-tanar:nak nak-lany:nak nak-fiu:nak nak-kislany:nak nak-zsiraf:nak nek-neni:nek nek-rendor:nek nek-nover:nek nek-tehen:nek`;

describe('the ref of a choice item', () => {
  it('is the same after the options got their hyphen', async () => {
    const { id, frames } = parse(readFileSync('content/drills/vowel-harmony.yaml', 'utf8'));
    expect(frames[0].options).toEqual(['-ban', '-ben']);
    const refs = (await itemsOf(id, frames)).map((i) => i.ref);
    // Frames may be added later; every old ref has to stay.
    expect(refs).toEqual(expect.arrayContaining(BEFORE.split(' ').map((r) => `drill:drill-vowel-harmony:${r}`)));
  });

  it.each(['-', '—'])('keeps the answer %s, which is no ending', async (answer) => {
    const frame: DrillFrame = { id: 'f', ask: 'choice', hu: 'a ház___', en: 'the house', options: [answer, '-ban'], answer };
    const [item] = await itemsOf('d', [frame]);
    expect(item.ref).toBe(`drill:d:f:${answer}`);
    expect(item.sentence).toBe('A ház');
  });

  it.each(['be', 'be-'])('is the same for the prefix %s', async (answer) => {
    const frame: DrillFrame = { id: 'f', ask: 'choice', hu: 'Anna ___megy.', en: 'Anna goes in.', options: [answer, 'ki-'], answer };
    const [item] = await itemsOf('d', [frame]);
    expect(item).toMatchObject({ ref: 'drill:d:f:be', sentence: 'Anna bemegy.', exercise: { payload: { prompt: 'Anna ___megy.' } } });
  });
});

it('an order frame is one item, whose ref does not depend on its sentence', async () => {
  const words = ['nem', 'olvastam', 'el', 'a könyvet'];
  const frame: DrillFrame = { id: 'f', ask: 'order', en: "I didn't read the book.", note: "end with 'a könyvet'", words, answer: 'Nem olvastam el a könyvet.', why: 'After nem.' };
  expect(await itemsOf('d', [frame])).toEqual([
    {
      ref: 'drill:d:f:order',
      exercise: { id: 'drill:d:f:order', type: 'sentence_build', payload: { words, answer: frame.answer, translation: "I didn't read the book. (end with 'a könyvet')" } },
      sentence: 'Nem olvastam el a könyvet.',
      translation: "I didn't read the book.",
      why: 'After nem.'
    }
  ]);
});
