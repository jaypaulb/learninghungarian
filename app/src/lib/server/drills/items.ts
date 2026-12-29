/**
 * Drill frames as the exercises a learner answers (docs/content-authoring.md, "Drills").
 * A new kind of frame is one more variant of `drillFrameSchema` and one more entry in ITEMS.
 */
import { and, arrayContains, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { DrillItem } from '#lib/drills/types.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms, drillFrames, drills } from '#lib/server/db/schema.ts';
import { liveEntries, liveForms } from '#lib/server/dict/live.ts';
import { judged, type Judged } from '#lib/server/pron/client.ts';
import { confirmedClips } from '#lib/server/reviews/status.ts';
import { linked } from './credits';
import type { drillFrameSchema } from '../../../../scripts/content-schema.mjs';
import { bare, certainForm, fillSlot, SLOT, soundsApart } from '../../../../scripts/drill-frames.mjs';

export type DrillFrame = z.infer<typeof drillFrameSchema>;
type FrameOf<A extends DrillFrame['ask']> = Extract<DrillFrame, { ask: A }>;
type FormRow = { lemma: string; pos: string; form: string; tags: string[]; uncertain: boolean; otherWord: boolean };
/** `filler` is what the item's ref ends with. It must differ between the items of one frame. */
type NewItem = Omit<DrillItem, 'ref' | 'exercise' | 'why'> & { filler: string; exercise: { type: string; payload: unknown } };
type Clip = Awaited<ReturnType<typeof confirmedClips>>[number];
type SoundPair = FrameOf<'hear'>['pairs'][number];

/** A pair is asked only when each of its words has this many confirmed voices. */
const MIN_VOICES = 3;

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const creditsOf = (...heard: { clip: Clip; word: SoundPair[number] }[]) => {
  const credits = heard.flatMap(({ clip, word }) => (clip.voice === 'commons' && word.credit ? linked(word.credit) : []));
  return credits.length ? { credits } : {};
};

/** The pairs that may be asked, each word with its confirmed clips. A clip nobody confirmed is not in `clips`. */
const askable = (pairs: SoundPair[], clips: Clip[]) =>
  pairs
    .map((pair) => pair.map((word) => ({ ...word, clips: clips.filter((c) => c.word === word.hu) })))
    .filter((pair) => pair.every((word) => new Set(word.clips.map((c) => c.voice)).size >= MIN_VOICES));

/** What the refs of a sound pair's items end with, whether or not its clips may be played now. */
const pairFillers = (ask: 'hear' | 'same', [a, b]: { hu: string }[]) =>
  (ask === 'hear' ? [a.hu, b.hu] : ['same', 'different']).map((end) => `${a.hu}-${b.hu}-${end}`);

/** Every item a frame can give. `forms` has the dictionary forms of the words of `ask: form` frames, `clips` the confirmed clips of the drill, `canJudge` the sounds a recording can be judged on. */
const ITEMS: { [A in DrillFrame['ask']]: (frame: FrameOf<A>, forms: FormRow[], clips: Clip[], canJudge: Judged) => NewItem[] } = {
  form: (frame, forms) =>
    Object.entries(frame.fillers).flatMap(([word, english]) => {
      const { form, also, rare = [] } = certainForm(forms.filter((f) => f.lemma === word), frame);
      // Not in this dictionary, or no longer certain: never ask it.
      if (!form) return [];
      const translation = frame.en.replace(SLOT, () => english);
      const prompt = fillSlot(frame.hu, form, `${SLOT} (${word})`);
      return [{ filler: word, exercise: { type: 'fill_blank', payload: { prompt, answer: form, accept: also || rare.length ? [...(also ?? []), ...rare] : undefined, translation } }, sentence: fillSlot(frame.hu, form), translation, also }];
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
        const payload = { prompt: `${en} in words: ${SLOT}`, answer: hu, quantity: { ...quantity!, wordsOnly: true }, wide: true, lang: { prompt: 'en' } };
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
          payload: { prompt: fillSlot(frame.hu, frame.answer, SLOT), options, correctIndex: options.indexOf(frame.answer), translation: frame.en, lang: { prompt: 'hu', options: 'hu' } }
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
        payload: { words: frame.words, answer: frame.answer, translation: frame.en }
      },
      sentence: frame.answer,
      translation: frame.en
    }
  ],
  // Which voice is heard is drawn for every round, so it is not in the ref.
  hear: (frame, _forms, clips, canJudge) =>
    askable(frame.pairs, clips).flatMap((pair) =>
      pair.map((word, i) => {
        const clip = pick(word.clips);
        const other = pair[1 - i];
        const [sound, instead] = soundsApart(word.hu, other.hu) ?? [];
        const otherClip = sound && canJudge[sound]?.includes(instead!) ? pick(other.clips) : undefined;
        return {
          filler: pairFillers('hear', pair)[i],
          exercise: {
            type: 'listening',
            payload: { audioUrl: clip.url, oneVoice: true, mode: 'meaning', instruction: 'which word did you hear?', optionsLang: 'hu', options: pair.map((w) => w.hu), correctIndex: i }
          },
          sentence: word.hu,
          translation: `${word.en} (not ${other.hu}: ${other.en})`,
          ...(otherClip && { say: { word: { hu: word.hu, en: word.en, url: clip.url }, other: { hu: other.hu, en: other.en, url: otherClip.url } } }),
          ...creditsOf({ clip, word }, ...(otherClip ? [{ clip: otherClip, word: other }] : []))
        };
      })
    ),
  // Always two voices, also for one word twice: otherwise the voice would tell.
  same: (frame, _forms, clips) =>
    askable(frame.pairs, clips).flatMap((pair) =>
      (['same', 'different'] as const).map((answer, i) => {
        const [a, b] = shuffle(pair);
        const words = answer === 'same' ? [a, a] : [a, b];
        const first = pick(words[0].clips);
        const second = pick(words[1].clips.filter((c) => c.voice !== first.voice));
        return {
          filler: pairFillers('same', pair)[i],
          exercise: {
            type: 'listening',
            payload: { audioUrl: first.url, secondUrl: second.url, oneVoice: true, mode: 'meaning', instruction: 'the same word twice, or two different words?', options: ['Same', 'Different'], correctIndex: answer === 'same' ? 0 : 1 }
          },
          sentence: `${words[0].hu} – ${words[1].hu}`,
          translation: `${words[0].en} – ${words[1].en}`,
          ...creditsOf({ clip: first, word: words[0] }, { clip: second, word: words[1] })
        };
      })
    )
};

/** The kinds of frame that wait for confirmed clips. */
export const SOUND_ASKS: DrillFrame['ask'][] = ['hear', 'same'];

export function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The frames of a drill, or one of them. Empty if there is no such drill or frame, or the drill is retired. */
async function framesOf(drillId: string, frameId?: string): Promise<DrillFrame[]> {
  const rows = await getDb()
    .select({ frame: drillFrames.frame })
    .from(drillFrames)
    .innerJoin(drills, eq(drills.id, drillFrames.drillId))
    .where(and(isNull(drills.retiredAt), eq(drillFrames.drillId, drillId), frameId === undefined ? undefined : eq(drillFrames.id, frameId)))
    .orderBy(asc(drillFrames.position));
  return rows.map((r) => r.frame);
}

/** Every item of a drill that can be asked now. */
export const drillItems = async (drillId: string): Promise<DrillItem[]> => itemsOf(drillId, await framesOf(drillId));

const refOf = (drillId: string, frame: DrillFrame, filler: string) => `drill:${drillId}:${frame.id}:${filler}`;

/**
 * The exercise type of the item a ref names, or undefined if there is none. A sound pair counts even
 * when it cannot be asked now: its clips may have lost their confirmation since the round was built.
 */
export async function answeredType(ref: string): Promise<string | undefined> {
  const [kind, drillId, frameId] = ref.split(':');
  if (kind !== 'drill' || !frameId) return;
  const [frame] = await framesOf(drillId, frameId);
  if (!frame) return;
  if (frame.ask === 'hear' || frame.ask === 'same') {
    const { ask, pairs } = frame;
    return pairs.some((pair) => pairFillers(ask, pair).some((filler) => refOf(drillId, frame, filler) === ref)) ? 'listening' : undefined;
  }
  return (await itemsOf(drillId, [frame])).find((i) => i.ref === ref)?.exercise.type;
}

/** The items of these frames, with the forms the dictionary has now. */
export async function itemsOf(drillId: string, frames: DrillFrame[]): Promise<DrillItem[]> {
  // Give Postgres the entry IDs up front. Joining on the frame alternatives scanned every dictionary form.
  const wanted = frames.filter((f) => f.ask === 'form');
  const words = [...new Set(wanted.flatMap((f) => Object.keys(f.fillers)))];
  const entries = words.length ? await liveEntries(inArray(dictEntries.lemma, words)) : [];
  const tags = or(...wanted.map((f) => arrayContains(dictForms.tags, f.tags)));
  const rows = entries.length ? await liveForms(and(inArray(dictForms.entryId, entries.map((e) => e.id)), tags)!) : [];
  const forms = rows.map((r) => ({ ...r, lemma: r.entry.lemma, pos: r.entry.pos }));
  const clips = frames.some((f) => SOUND_ASKS.includes(f.ask)) ? await confirmedClips(drillId) : [];
  const canJudge = clips.length ? await judged() : {};
  return frames.flatMap((frame) => {
    const make = ITEMS[frame.ask] as (frame: DrillFrame, forms: FormRow[], clips: Clip[], canJudge: Judged) => NewItem[];
    return make(frame, forms, clips, canJudge).map(({ filler, exercise, ...item }) => {
      const ref = refOf(drillId, frame, filler);
      return { ...item, ref, exercise: { id: ref, ...exercise }, why: frame.why };
    });
  });
}
