import { randomBytes } from 'node:crypto';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { record, tooMany } from './auth/rate-limit';
import { getDb } from './db';
import { classes, classMembers, stories } from './db/schema';
import { publishedLessons } from './placement';

const newCode = () => randomBytes(15).toString('base64url');

export async function createClass(userId: string, name: string) {
  const joinCode = newCode();
  const [created] = await getDb().insert(classes).values({ userId, name, joinCode }).returning();
  return created;
}

export async function invitation(userId: string, code: string) {
  const key = `class:${userId}`;
  if (tooMany(key, 20, 3_600_000)) return 'limited';
  record(key);
  if (!/^[\w-]{20}$/.test(code)) return null;
  const [group] = await getDb().select({ id: classes.id, name: classes.name }).from(classes)
    .where(and(eq(classes.joinCode, code), ne(classes.userId, userId)));
  return group ?? null;
}

export async function joinClass(userId: string, classId: string, nickname: string, code: string) {
  // A teacher can replace the code between preview and joining, even during the request.
  const result = await getDb().execute(sql`
    insert into class_members (class_id, user_id, nickname)
    select id, ${userId}, ${nickname} from classes
    where id = ${classId} and join_code = ${code} and user_id <> ${userId} for share
    on conflict do nothing`);
  return result.rowCount === 1;
}

export async function replaceCode(userId: string, classId: string) {
  const result = await getDb().update(classes).set({ joinCode: newCode() })
    .where(and(eq(classes.id, classId), eq(classes.userId, userId)));
  return result.rowCount === 1;
}

export async function removeMember(userId: string, classId: string, nickname: string) {
  const result = await getDb().execute(sql`
    delete from class_members m using classes c
    where c.id = ${classId} and c.user_id = ${userId} and m.class_id = c.id and m.nickname = ${nickname}`);
  return result.rowCount === 1;
}

export function leaveClass(userId: string, classId: string) {
  return getDb().delete(classMembers).where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
}

export async function choices() {
  const lessons = await publishedLessons();
  const reading = isSwitchedOff('/read') ? [] : await getDb()
    .select({ id: stories.id, title: stories.titleEn, tier: stories.level }).from(stories)
    .where(and(ne(stories.status, 'draft'), isNull(stories.retiredAt))).orderBy(stories.level, stories.titleEn);
  return { lessons, stories: reading };
}

export async function assign(userId: string, classId: string, item: string, due: string) {
  const story = item.startsWith('story:');
  if (story ? isSwitchedOff('/read') : !item.startsWith('lesson:')) return false;
  const id = item.slice(item.indexOf(':') + 1);
  const target = story
    ? sql`select id from stories where id = ${id} and retired_at is null and status <> 'draft'`
    : sql`select id from lessons where id = ${id} and status <> 'draft'`;
  const result = await getDb().execute(sql`
    insert into class_assignments (class_id, user_id, ${story ? sql`story_id` : sql`lesson_id`}, due)
    select c.id, c.user_id, work.id, ${due} from classes c cross join (${target}) work
    where c.id = ${classId} and c.user_id = ${userId}
    on conflict do nothing`);
  return result.rowCount === 1;
}

const published = () => sql`
  left join lessons l on l.id = a.lesson_id and l.status <> 'draft'
  left join stories s on s.id = a.story_id and s.retired_at is null and s.status <> 'draft' and ${!isSwitchedOff('/read')}`;

export async function assignments(classId: string) {
  return (await getDb().execute<{ title: string; href: string; due: string }>(sql`
    select coalesce(l.title, s.title_en) as title, a.due::text as due,
      coalesce('/learn/' || l.id, '/read/' || s.id) as href
    from class_assignments a ${published()}
    where a.class_id = ${classId} and (l.id is not null or s.id is not null)
    order by a.due, a.id`)).rows;
}

// Check ownership, current membership and the assignment together, on every read.
// Even the server load receives no learner identifiers, answers, counts or times.
export async function roster(userId: string, classId: string) {
  return (await getDb().execute<{
    nickname: string; href: string | null; complete: boolean; accuracy: number | null;
  }>(sql`
    select m.nickname, coalesce('/learn/' || l.id, '/read/' || s.id) as href,
      coalesce(lp.status = 'completed', sp.status = 'finished', false) as complete,
      case when l.id is not null then lp.first_accuracy else (
        select avg((p.first_result = 'correct')::int)::real
        from exercises e join exercise_progress p on p.exercise_id = e.id and p.user_id = m.user_id
        where e.story_id = s.id and e.retired_at is null
      ) end as accuracy
    from classes c join class_members m on m.class_id = c.id
    left join class_assignments a on a.class_id = c.id
    ${published()}
    left join lesson_progress lp on lp.lesson_id = l.id and lp.user_id = m.user_id
    left join user_story_progress sp on sp.story_id = s.id and sp.user_id = m.user_id
    where c.id = ${classId} and c.user_id = ${userId}
    order by m.nickname, a.due, a.id`)).rows;
}

export async function classPage(userId: string) {
  const db = getDb();
  const owned = await db.select({ id: classes.id, name: classes.name, code: classes.joinCode })
    .from(classes).where(eq(classes.userId, userId)).orderBy(classes.name);
  const joined = await db.select({ id: classes.id, name: classes.name, nickname: classMembers.nickname })
    .from(classMembers).innerJoin(classes, eq(classes.id, classMembers.classId)).where(eq(classMembers.userId, userId));
  return {
    choices: owned.length ? await choices() : null,
    teaching: await Promise.all(owned.map(async (c) => ({
      ...c, work: await assignments(c.id), results: await roster(userId, c.id)
    }))),
    learning: await Promise.all(joined.map(async (c) => ({ ...c, work: await assignments(c.id) })))
  };
}
