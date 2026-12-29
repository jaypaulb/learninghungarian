import { describe, expect, test, vi } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import {
  attemptLog, drills, examAttempts, examSections, exams, grammarTopics, lessonProgress, lessons, modules, stories, userStoryProgress, users
} from '#lib/server/db/schema.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { actions } from '../../../routes/exams/plan/+page.server';
import { POST } from '../../../routes/api/placement/+server';
import { today } from '#lib/exams/plan.ts';
import { setSetting } from '#lib/server/settings.ts';
import * as placement from '#lib/server/placement.ts';
import { savePlacement } from '#lib/server/placement.ts';
import { getPlan, goalCounts, restartPlan } from './plan';

const off = vi.hoisted(() => new Set<string>());
vi.mock('#lib/features.ts', async (original) => ({ ...(await original<typeof import('#lib/features.ts')>()), isSwitchedOff: (path: string) => off.has(path) }));

const lesson = (id: string, moduleId: string, status: 'draft' | 'reviewed' = 'reviewed') => ({ id, moduleId, position: 1, title: id, status, estimatedMinutes: 30 });
const story = (id: string, level: 'A1' | 'B1') => ({
  id, title: id, titleEn: id, level, series: 'single' as const, position: 1, status: 'reviewed' as const,
  contentVersion: 1, minutes: 4, newWords: [], phrases: [], provenance: {}
});
const paper = (id: string, level: 'B1' | 'B2') => ({
  id, exam: 'ecl' as const, level, title: id, status: 'reviewed' as const, contentVersion: 1, contentHash: id, passRules: []
});

describe('what the planner counts', () => {
  useOwnDatabase('plan');

  test('published content of the goal, and what of it is done', async () => {
    const db = getDb();
    const [{ id: userId }] = await db.insert(users).values({ email: 'plan@example.com' }).returning({ id: users.id });

    await db.insert(modules).values([
      { id: 'a1', tier: 'A1', title: 'a1', position: 1 },
      { id: 'b1', tier: 'B1', title: 'b1', position: 1 },
      { id: 'b2', tier: 'B2', title: 'b2', position: 1 }
    ]);
    await db.insert(lessons).values([lesson('one', 'a1'), lesson('two', 'b1'), lesson('above', 'b2'), lesson('draft', 'a1', 'draft')]);
    await db.insert(lessonProgress).values({ userId, lessonId: 'one', status: 'completed' });

    await db.insert(stories).values([story('here', 'B1'), story('read', 'B1'), story('below', 'A1')]);
    await db.insert(userStoryProgress).values({ userId, storyId: 'read', status: 'finished', finishedAt: new Date() });

    await db.insert(drills).values(
      ['d1', 'd10'].map((id) => ({ id, title: id, skill: 's', level: 'A1' as const, status: 'reviewed' as const, srs: [], contentVersion: 1, contentHash: id }))
    );
    await db.insert(grammarTopics).values(
      ['d1', 'd10'].map((drillId) => ({
        id: drillId, title: drillId, summary: '', level: 'A1' as const, skill: 's', status: 'reviewed' as const, drillId,
        lessons: [], related: [], blocks: [], sources: [], contentVersion: 1, contentHash: drillId
      }))
    );
    await db.insert(attemptLog).values({ userId, eventId: crypto.randomUUID(), source: 'drill', ref: 'drill:d10:f:x', result: 'correct', occurredAt: new Date() });

    await db.insert(exams).values([paper('p1', 'B1'), paper('p2', 'B1'), paper('other', 'B2')]);
    await db.insert(examSections).values(
      ['p1', 'p2', 'other'].map((examId) => ({ examId, id: 's', position: 1, kind: 'quiz' as const, title: 's', minutes: 45, points: 1, payload: { parts: [] } }))
    );
    await db.insert(examAttempts).values({ userId, examId: 'p1', finishedAt: new Date(), state: {} as never });

    expect(await goalCounts(userId, 'ecl', 'B1')).toEqual({
      lessons: { total: 2, done: 1, minutesLeft: 30 },
      stories: { total: 2, done: 1, minutesLeft: 4 },
      grammar: { total: 2, done: 1, minutesLeft: 10 },
      mocks: { total: 2, done: 1, minutesLeft: 45 }
    });
    expect((await goalCounts(userId, 'origo', 'B1')).mocks).toEqual({ total: 0, done: 0, minutesLeft: 0 });

    // Grammar on, practice off: no page can be marked as done, so none is counted.
    off.add('/practice');
    expect((await goalCounts(userId, 'ecl', 'B1')).grammar).toEqual({ total: 0, done: 0, minutesLeft: 0 });
    off.clear();

    // Placed at B1: the lessons below, done or not, are neither in the total nor in what is done.
    await savePlacement(userId, 'B1');
    expect((await goalCounts(userId, 'ecl', 'B2')).lessons).toEqual({ total: 2, done: 0, minutesLeft: 60 });
    // A goal below the placed level has no lessons left to count, and the plan still saves.
    expect((await goalCounts(userId, 'cultural', 'A2')).lessons).toEqual({ total: 0, done: 0, minutesLeft: 0 });
    const body = new URLSearchParams({ exam: 'cultural', level: 'A2', date: new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10) });
    const request = new Request('http://localhost', { method: 'POST', body });
    expect(await actions.save({ locals: { user: { id: userId } }, request } as never)).toBeUndefined();
    expect(await getPlan(userId)).toMatchObject({ level: 'A2', from: 'B1', done: { lessons: 0 } });

    // A new starting level changes the lessons that count, so the comparison starts again; the same level leaves the plan alone.
    const place = (level: string) =>
      POST({ locals: { user: { id: userId } }, request: new Request('http://localhost', { method: 'POST', body: JSON.stringify({ level }) }) } as never);
    await place('A1');
    expect(await getPlan(userId)).toMatchObject({ start: today(), from: 'A1', done: { lessons: 1 } });
    await setSetting(userId, 'examPlan', { ...(await getPlan(userId))!, start: '2026-01-01' });
    await place('A1');
    expect(await getPlan(userId)).toMatchObject({ start: '2026-01-01', done: { lessons: 1 } });
    await place('B1');
    expect(await getPlan(userId)).toMatchObject({ start: today(), from: 'B1', done: { lessons: 0 } });

    // A placement saved without its restart (the second write failed) is put right by saving the same result again.
    await savePlacement(userId, 'A1');
    await place('A1');
    expect(await getPlan(userId)).toMatchObject({ from: 'A1', done: { lessons: 1 } });

    // A newer result (B1) arrived while an older restart was still counting: the older one, which read A1, must not write.
    await place('B1');
    const stale = vi.spyOn(placement, 'getPlacement').mockResolvedValueOnce({ level: 'A1', date: new Date().toISOString() });
    await restartPlan(userId);
    expect(stale).toHaveBeenCalledOnce();
    stale.mockRestore();
    expect(await getPlan(userId)).toMatchObject({ from: 'B1', done: { lessons: 0 } });
  });
});
