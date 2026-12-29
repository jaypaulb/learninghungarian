import * as env from '$app/env/private';
import { asc, eq, ne } from 'drizzle-orm';
import { parse } from 'yaml';
import canDoYaml from '../../../content/can-do.yaml?raw';
import placementYaml from '../../../content/placement.yaml?raw';
import { getDb } from '#lib/server/db/index.ts';
import { lessons, modules } from '#lib/server/db/schema.ts';
import { getSetting, setListItem, setSetting } from '#lib/server/settings.ts';
import type { Level } from '#lib/placement.ts';

export type PlacementItem = { id: string; level: Level; skills: string[]; type: string; payload: unknown };
export type CanDoLevel = { level: Level; statements: { id: string; text: string; lessons: string[] }[] };

// placement.test.ts and can-do.test.ts check both files, so they are not validated again here.
const placementFile: { status: string; items: PlacementItem[] } = parse(placementYaml);
export const PLACEMENT_ITEMS = placementFile.items;
/** Draft questions are served only where draft lessons are imported: development and tests, never production. */
export const placementServed = placementFile.status !== 'draft' || Boolean(env.IMPORT_DRAFTS);
export const CAN_DO: CanDoLevel[] = parse(canDoYaml);

/** The published lessons in course order. */
export async function publishedLessons(): Promise<{ id: string; title: string; tier: string }[]> {
  return getDb()
    .select({ id: lessons.id, title: lessons.title, tier: modules.tier })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(ne(lessons.status, 'draft'))
    .orderBy(asc(modules.tier), asc(modules.position), asc(lessons.position));
}

export type PlacementResult = { level: Level; date: string };

export const getPlacement = (userId: string) => getSetting<PlacementResult | null>(userId, 'placement', null);

/** Stores where the learner may start. It completes no lesson: a test does not tick anything off. */
export async function savePlacement(userId: string, level: Level): Promise<void> {
  await setSetting(userId, 'placement', { level, date: new Date().toISOString() } satisfies PlacementResult);
}

export const getTicks = (userId: string) => getSetting<string[]>(userId, 'canDo', []);

export const setTick = (userId: string, id: string, done: boolean) => setListItem(userId, 'canDo', id, done);
