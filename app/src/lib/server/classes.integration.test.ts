import { describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { getDb } from './db';
import { classAssignments, classMembers, classes, exerciseProgress, lessonProgress, lessons, stories, userStoryProgress } from './db/schema';
import { exportUserData } from './db/user-data';
import { deleteUserById, getOrCreateUserByEmail } from './auth/user-repo';
import { assign, classPage, createClass, invitation, joinClass, leaveClass, removeMember, replaceCode, roster } from './classes';

const account = () => getOrCreateUserByEmail(`classes-${crypto.randomUUID()}@example.com`);
const due = '2030-01-15';

describe.skipIf(!process.env.DATABASE_URL)('class privacy', () => {
  it('only the owner sees current members and only the assigned results, even across classes', async () => {
    const db = getDb();
    const [teacher, member, outsider] = await Promise.all([account(), account(), account()]);
    const group = await createClass(teacher.id, 'Evening');
    const other = await createClass(outsider.id, 'Other');
    expect(await joinClass(member.id, group.id, 'Sam', group.joinCode)).toBe(true);
    expect(await joinClass(member.id, other.id, 'Different nickname', other.joinCode)).toBe(true);
    expect(await assign(outsider.id, group.id, 'lesson:a1-alphabet', due)).toBe(false);
    expect(await assign(teacher.id, group.id, 'lesson:a1-smoke-test', due)).toBe(false);
    expect(await assign(teacher.id, group.id, 'lesson:a1-alphabet', due)).toBe(true);
    expect(await assign(outsider.id, other.id, 'lesson:a1-numbers', due)).toBe(true);
    await db.insert(lessonProgress).values([
      { userId: member.id, lessonId: 'a1-alphabet', status: 'completed', firstAccuracy: 0.75 },
      { userId: member.id, lessonId: 'a1-numbers', status: 'completed', firstAccuracy: 0.25 },
      { userId: outsider.id, lessonId: 'a1-alphabet', status: 'completed', firstAccuracy: 1 }
    ]);
    const [{ story, exercise }] = (await db.execute<{ story: string; exercise: string }>(sql`
      select s.id as story, e.id as exercise from stories s join exercises e on s.id = e.story_id
      where s.status <> 'draft' and s.retired_at is null and e.retired_at is null order by s.id, e.id limit 1`)).rows;
    await db.insert(userStoryProgress).values({ userId: member.id, storyId: story, status: 'finished' });
    await db.insert(exerciseProgress).values({ userId: member.id, exerciseId: exercise, firstResult: 'wrong', bestResult: 'correct' });
    const lesson = { nickname: 'Sam', href: '/learn/a1-alphabet', complete: true, accuracy: 0.75 };
    expect(await roster(teacher.id, group.id)).toEqual([lesson]);
    expect(await roster(member.id, group.id)).toEqual([]);
    expect(await roster(outsider.id, group.id)).toEqual([]);
    expect(await assign(teacher.id, group.id, 'story:' + story, due)).toBe(true);
    const page = await classPage(teacher.id);
    expect(page.teaching[0].results.sort((a, b) => a.href!.localeCompare(b.href!))).toEqual([
      lesson, { nickname: 'Sam', href: '/read/' + story, complete: true, accuracy: 0 }
    ]);
    expect((await classPage(member.id)).teaching).toEqual([]);
    expect((await exportUserData(teacher)).classMemberships).toEqual([]);
    expect((await exportUserData(teacher)).classes).toEqual([{ id: group.id, name: 'Evening' }]);
    expect((await exportUserData(member)).classAssignments).toEqual([]);
    await leaveClass(outsider.id, group.id);
    expect(await roster(teacher.id, group.id)).toHaveLength(2);
    await leaveClass(member.id, group.id);
    expect((await classPage(teacher.id)).teaching[0].results).toEqual([]);
    expect(await roster(outsider.id, other.id)).toEqual([
      { nickname: 'Different nickname', href: '/learn/a1-numbers', complete: true, accuracy: 0.25 }
    ]);
  });

  it('removes memberships on account deletion and the whole class on teacher deletion', async () => {
    const [teacher, first, second] = await Promise.all([account(), account(), account()]);
    const group = await createClass(teacher.id, 'Morning');
    await joinClass(first.id, group.id, 'First', group.joinCode);
    await joinClass(second.id, group.id, 'Second', group.joinCode);
    expect(await assign(teacher.id, group.id, 'lesson:a1-alphabet', due)).toBe(true);
    await deleteUserById(first.id);
    expect((await roster(teacher.id, group.id)).map((r) => r.nickname)).toEqual(['Second']);
    await deleteUserById(teacher.id);
    const db = getDb();
    expect(await db.select().from(classes).where(eq(classes.id, group.id))).toEqual([]);
    expect(await db.select().from(classMembers).where(eq(classMembers.classId, group.id))).toEqual([]);
    expect(await db.select().from(classAssignments).where(eq(classAssignments.classId, group.id))).toEqual([]);
  });

  it('only the owner can replace the code or remove a member, including after a preview', async () => {
    const [teacher, member, outsider] = await Promise.all([account(), account(), account()]);
    const group = await createClass(teacher.id, 'Morning');
    expect(await joinClass(member.id, group.id, 'Sam', group.joinCode)).toBe(true);
    expect(await removeMember(outsider.id, group.id, 'Sam')).toBe(false);
    expect(await replaceCode(outsider.id, group.id)).toBe(false);
    expect(await invitation(outsider.id, group.joinCode)).toMatchObject({ id: group.id });
    expect(await replaceCode(teacher.id, group.id)).toBe(true);
    expect(await invitation(outsider.id, group.joinCode)).toBeNull();
    expect(await joinClass(outsider.id, group.id, 'Alex', group.joinCode)).toBe(false);
    expect(await roster(teacher.id, group.id)).toHaveLength(1);
    expect(await removeMember(teacher.id, group.id, 'Sam')).toBe(true);
    expect(await roster(teacher.id, group.id)).toEqual([]);
    expect((await classPage(member.id)).learning).toEqual([]);
    const [{ code }] = (await classPage(teacher.id)).teaching;
    expect(await joinClass(outsider.id, group.id, 'Alex', code)).toBe(true);
  });

  it('deleting a story or lesson deletes only its own assignments', async () => {
    const teacher = await account();
    const group = await createClass(teacher.id, 'Afternoon');
    await getDb().transaction(async (tx) => {
      const [lesson] = await tx.select().from(lessons).limit(1);
      const [story] = await tx.select().from(stories).limit(1);
      const lessonId = crypto.randomUUID();
      const storyId = crypto.randomUUID();
      await tx.insert(lessons).values({ ...lesson, id: lessonId });
      await tx.insert(stories).values({ ...story, id: storyId });
      const work = { classId: group.id, userId: teacher.id, due };
      await tx.insert(classAssignments).values([{ ...work, lessonId }, { ...work, storyId }]);
      const remaining = () => tx.select({ lessonId: classAssignments.lessonId }).from(classAssignments)
        .where(eq(classAssignments.classId, group.id));
      await tx.delete(stories).where(eq(stories.id, storyId));
      expect(await remaining()).toEqual([{ lessonId }]);
      await tx.delete(lessons).where(eq(lessons.id, lessonId));
      expect(await remaining()).toEqual([]);
    });
  });

  it('limits code lookups per account for one hour', async () => {
    const [teacher, learner, other] = await Promise.all([account(), account(), account()]);
    const group = await createClass(teacher.id, 'Evening');
    vi.stubEnv('AUTH_RATE_LIMIT', 'on');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let i = 0; i < 20; i++) expect(await invitation(learner.id, 'incorrect')).toBeNull();
      expect(await invitation(learner.id, group.joinCode)).toBe('limited');
      expect(await invitation(other.id, group.joinCode)).toEqual({ id: group.id, name: 'Evening' });
      vi.setSystemTime(Date.now() + 3_600_000);
      expect(await invitation(learner.id, group.joinCode)).toEqual({ id: group.id, name: 'Evening' });
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });
});
