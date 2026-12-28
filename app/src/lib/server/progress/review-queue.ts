// The cards of the review page: which are served today, what each asks, and the set-aside words.
import { and, eq, isNotNull } from 'drizzle-orm';
import { cutGap, meaningOptions } from '$lib/engine/review-cards';
import { getDb } from '$lib/server/db';
import { dictEntries, dictForms, srsItems, userSrsState } from '$lib/server/db/schema';
import { examplesFor } from '$lib/server/dict/examples';
import { liveEntries, liveForms } from '$lib/server/dict/live';
import { dueSrsItems } from './record-attempt';
import { reviewsLeft } from './review-cap';

type Payload = { front: string; back: string; audioUrl?: string };
type Row = { srs_item_id: string; skill: string; modality: string; direction: string; payload: Payload; kind: string; entry_id: number | null };

/** The word's dictionary entry, if it is still there, with every spelling of it that can be trusted. */
async function word(entryId: number) {
  const [entry] = await liveEntries(eq(dictEntries.id, entryId));
  if (!entry) return null;
  const forms = await liveForms(and(eq(dictEntries.id, entryId), eq(dictForms.uncertain, false), eq(dictForms.otherWord, false))!);
  return { lemma: entry.lemma, forms: [entry.lemma, ...forms.map((f) => f.form)] };
}

/** A sentence to ask a vocabulary card in, with its word left out; null if no example has it. */
async function sentenceCard(entryId: number) {
  const found = await word(entryId);
  if (!found) return null;
  for (const { hu, audio: _, certain: __, level: ___, id: ____, ...example } of await examplesFor(entryId)) {
    const gap = cutGap(hu, found.forms);
    if (gap) return { ...gap, ...example };
  }
  return null;
}

/**
 * Today's cards, the most overdue first, and how many more are due than the day allows. `limit`
 * asks for fewer (a Today session). The card's type follows its modality and direction.
 */
export async function reviewQueue(userId: string, limit?: number) {
  const due = (await dueSrsItems(userId)).rows as unknown as Row[];
  const left = await reviewsLeft(userId);
  const meanings = due.filter((r) => r.kind !== 'grammar').map((r) => r.payload.back);
  const cards = await Promise.all(
    due.slice(0, Math.min(left, limit ?? left)).map(async (r) => {
      const card = { srsItemId: r.srs_item_id, skill: r.skill, modality: r.modality, direction: r.direction, payload: r.payload };
      if (r.modality === 'audio' && r.payload.audioUrl) {
        const options = r.direction === 'recognition' ? meaningOptions(r.payload.back, meanings) : null;
        return options ? { ...card, type: 'choice' as const, options } : { ...card, type: 'dictation' as const };
      }
      const gap = r.modality === 'text' && r.kind === 'vocab' && r.entry_id !== null ? await sentenceCard(r.entry_id) : null;
      return gap ? { ...card, type: 'gap' as const, gap } : { ...card, type: 'flip' as const };
    })
  );
  return { cards, waiting: Math.max(0, due.length - left) };
}

/** The set-aside words, each with a sentence and its dictionary page where there is one. */
export async function setAsideWords(userId: string) {
  const rows = await getDb()
    .selectDistinct({ srsItemId: srsItems.id, payload: srsItems.payload, entryId: srsItems.entryId })
    .from(userSrsState)
    .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
    .where(and(eq(userSrsState.userId, userId), isNotNull(userSrsState.suspendedAt)))
    .orderBy(srsItems.id);
  return Promise.all(
    rows.map(async ({ srsItemId, payload, entryId }) => {
      const [found, examples] = entryId === null ? [null, []] : await Promise.all([word(entryId), examplesFor(entryId, 1)]);
      const { front, back } = payload as Payload;
      return { srsItemId, front, back, lemma: found?.lemma ?? null, example: examples[0] ?? null };
    })
  );
}

/**
 * Put a set-aside item back into review. Its due date stays where the last wrong answer left it, so
 * it is due at once; one more wrong answer sets it aside again. False if it was not set aside.
 */
export async function bringBack(userId: string, srsItemId: string): Promise<boolean> {
  const rows = await getDb()
    .update(userSrsState)
    .set({ suspendedAt: null })
    .where(and(eq(userSrsState.userId, userId), eq(userSrsState.srsItemId, srsItemId), isNotNull(userSrsState.suspendedAt)))
    .returning({ id: userSrsState.srsItemId });
  return rows.length > 0;
}
