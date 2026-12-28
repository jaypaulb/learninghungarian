/**
 * Drill frames as the exercises a learner answers (docs/content-authoring.md, "Drills").
 * A new kind of frame is one more variant of `drillFrameSchema` and one more entry in ITEMS.
 */
import { and, arrayContains, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { DrillItem } from '$lib/drills/types';
import { getDb } from '$lib/server/db';
import { dictEntries, dictForms, drillFrames, drills } from '$lib/server/db/schema';
import { liveForms } from '$lib/server/dict/live';
import type { drillFrameSchema } from '../../../../scripts/content-schema.mjs';
import { bare, certainForm, fillSlot, SLOT } from '../../../../scripts/drill-frames.mjs';

export type DrillFrame = z.infer<typeof drillFrameSchema>;
type FrameOf<A extends DrillFrame['ask']> = Extract<DrillFrame, { ask: A }>;
type FormRow = { lemma: string; pos: string; form: string; tags: string[]; uncertain: boolean };
/** `filler` is what the item's ref ends with. It must differ between the items of one frame. */
type NewItem = Omit<DrillItem, 'ref' | 'exercise' | 'why'> & { filler: string; exercise: { type: string; payload: unknown } };


/** Every item a frame can give. `forms` has the dictionary forms of the words of `ask: form` frames. */
const ITEMS: { [A in DrillFrame['ask']]: (frame: FrameOf<A>, forms: FormRow[]) => NewItem[] } = {
  form: (frame, forms) =>
    Object.entries(frame.fillers).flatMap(([word, english]) => {
      const { form } = certainForm(forms.filter((f) => f.lemma === word), frame);
      // Not in this dictionary, or no longer certain: never ask it.
      if (!form) return [];
      const translation = frame.en.replace(SLOT, () => english);
      const prompt = fillSlot(frame.hu, form, `${SLOT} (${word})`);
      return [{ filler: word, exercise: { type: 'fill_blank', payload: { prompt, answer: form, translation } }, sentence: fillSlot(frame.hu, form), translation }];
    }),
  listen: (frame) =>
    frame.items.flatMap(({ hu, en, value, options, answer, audio }) => {
      // Imported without a clip: there is nothing to hear, so never ask it.
      if (!audio) return [];
      const quantity = frame.of && { of: frame.of, value: value!, said: hu };
      const shuffled = options && shuffle(options);
      const heard = shuffled
        ? { audioUrl: audio, mode: 'meaning', options: shuffled, correctIndex: shuffled.indexOf(answer!) }
        : { audioUrl: audio, mode: 'transcribe', answer: frame.of ? en : hu, quantity, instruction: frame.of && `type the ${frame.of} in digits` };
      const said = { sentence: hu, translation: en };
      const items: NewItem[] = [{ filler: value ?? hu, exercise: { type: 'listening', payload: heard }, ...said }];
      if (frame.write) {
        const payload = { prompt: `${en} in words: ${SLOT}`, answer: hu, quantity: { ...quantity!, wordsOnly: true }, wide: true };
        items.push({ filler: `write-${value}`, exercise: { type: 'fill_blank', payload }, ...said });
      }
      return items;
    }),
  choice: (frame) => {
    const options = shuffle(frame.options);
    return [
      {
        // Without the hyphen, so that writing `ban` as `-ban`, or `be` as `be-`, keeps the ref. A hyphen alone stays as it is.
        filler: bare(frame.answer) || frame.answer,
        exercise: {
          type: 'mcq',
          payload: { prompt: fillSlot(frame.hu, frame.answer, SLOT), options, correctIndex: options.indexOf(frame.answer), translation: frame.en }
        },
        sentence: fillSlot(frame.hu, frame.answer),
        translation: frame.en
      }
    ];
  },
  order: (frame) => [
    {
      // Not the sentence, so that correcting a letter in it keeps the ref: the frame's id already names the item.
      filler: 'order',
      exercise: {
        type: 'sentence_build',
        payload: { words: frame.words, answer: frame.answer, translation: frame.note ? `${frame.en} (${frame.note})` : frame.en }
      },
      sentence: frame.answer,
      translation: frame.en
    }
  ]
};

export function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Every item of a drill, or of one of its frames. Empty if there is no such drill or frame, or the drill is retired. */
export async function drillItems(drillId: string, frameId?: string): Promise<DrillItem[]> {
  const rows = await getDb()
    .select({ frame: drillFrames.frame })
    .from(drillFrames)
    .innerJoin(drills, eq(drills.id, drillFrames.drillId))
    .where(and(isNull(drills.retiredAt), eq(drillFrames.drillId, drillId), frameId === undefined ? undefined : eq(drillFrames.id, frameId)))
    .orderBy(asc(drillFrames.position));
  return itemsOf(
    drillId,
    rows.map((r) => r.frame)
  );
}

/** The items of these frames, with the forms the dictionary has now. */
export async function itemsOf(drillId: string, frames: DrillFrame[]): Promise<DrillItem[]> {
  const wanted = frames.flatMap((f) =>
    f.ask === 'form' ? [and(inArray(dictEntries.lemma, Object.keys(f.fillers)), arrayContains(dictForms.tags, f.tags))] : []
  );
  const forms = wanted.length ? (await liveForms(or(...wanted)!)).map((r) => ({ ...r, lemma: r.entry.lemma, pos: r.entry.pos })) : [];
  return frames.flatMap((frame) => {
    const make = ITEMS[frame.ask] as (frame: DrillFrame, forms: FormRow[]) => NewItem[];
    return make(frame, forms).map(({ filler, exercise, ...item }) => {
      const ref = `drill:${drillId}:${frame.id}:${filler}`;
      return { ...item, ref, exercise: { id: ref, ...exercise }, why: frame.why };
    });
  });
}
