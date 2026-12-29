// The cards of the review page: which are served today, what each asks, and the set-aside words.
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { cutGap, meaningOptions } from '#lib/engine/review-cards.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms, srsItems, userSrsState } from '#lib/server/db/schema.ts';
import { examplesFor } from '#lib/server/dict/examples.ts';
import { liveEntries, liveForms } from '#lib/server/dict/live.ts';
import { OFFLINE_REVIEWS } from '#lib/features.ts';
import { cardState, type StoredCard } from './schedule-review';
import { dueToday } from './review-cap';

type Payload = { front: string; back: string; audioUrl?: string; oneVoice?: boolean };
// Raw queries return timestamp strings, unlike Drizzle's typed selects.
type Row = Omit<StoredCard, 'dueAt' | 'lastReviewAt'> & { dueAt: string; lastReviewAt: string | null } & { srs_item_id: string; skill: string; modality: string; direction: string; payload: Payload; kind: string; entry_id: number | null };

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
 * Today's cards, the most overdue first, with the numbers of dueToday. `limit` asks for fewer (a Today
 * session) and changes none of them. The card's type follows its modality and direction.
 */
export async function reviewQueue(userId: string, limit?: number) {
  const { rows, today, waiting, left } = await dueToday(userId);
  const due = rows as unknown as Row[];
  const meanings = due.filter((r) => r.kind !== 'grammar').map((r) => r.payload.back);
  const cards = await Promise.all(
    due.slice(0, Math.min(today, limit ?? today)).map(async (r) => {
      const state = OFFLINE_REVIEWS
        ? cardState({ ...r, dueAt: new Date(r.dueAt), lastReviewAt: r.lastReviewAt ? new Date(r.lastReviewAt) : null })
        : undefined;
      const card = { state, srsItemId: r.srs_item_id, skill: r.skill, modality: r.modality, direction: r.direction, payload: r.payload };
      if (r.modality === 'audio' && r.payload.audioUrl) {
        const options = r.direction === 'recognition' ? meaningOptions(r.payload.back, meanings) : null;
        return options ? { ...card, type: 'choice' as const, options } : { ...card, type: 'dictation' as const };
      }
      const gap = r.modality === 'text' && r.kind === 'vocab' && r.entry_id !== null ? await sentenceCard(r.entry_id) : null;
      return gap ? { ...card, type: 'gap' as const, gap } : { ...card, type: 'flip' as const };
    })
  );
  return { cards, today, waiting, remaining: OFFLINE_REVIEWS ? left : undefined };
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
 * Put a set-aside item back into review, due at once: a row that the migration set aside may have been
 * due weeks ahead. One more wrong answer sets it aside again. False if it was not set aside.
 */
export async function bringBack(userId: string, srsItemId: string): Promise<boolean> {
  const rows = await getDb()
    .update(userSrsState)
    .set({ suspendedAt: null, dueAt: sql`least(${userSrsState.dueAt}, now())` })
    .where(and(eq(userSrsState.userId, userId), eq(userSrsState.srsItemId, srsItemId), isNotNull(userSrsState.suspendedAt)))
    .returning({ id: userSrsState.srsItemId });
  return rows.length > 0;
}
