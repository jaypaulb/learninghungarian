import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { assign, assignments, classPage, createClass, invitation, joinClass, leaveClass, removeMember, replaceCode } from '#lib/server/classes.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) redirect(303, '/login');
  return classPage(locals.user.id);
};

function signedIn(locals: App.Locals) {
  if (!locals.user) error(401, 'Sign in first.');
  return locals.user.id;
}

const name = z.string().trim().min(1).max(60).regex(/^[^\x00-\x1f]+$/);
const id = z.string().uuid();

async function checkCode(userId: string, form: FormData) {
  const code = String(form.get('code') ?? '').trim();
  const group = await invitation(userId, code);
  if (group === 'limited') return fail(429, { message: 'Too many codes. Try again in an hour.' });
  if (!group) return fail(400, { message: 'Check the code with your teacher.' });
  return { group, code };
}

export const actions = {
  create: async ({ locals, request }) => {
    const userId = signedIn(locals);
    const parsed = name.safeParse((await request.formData()).get('name'));
    if (!parsed.success) return fail(400, { message: 'Enter a class name of up to 60 characters.' });
    const group = await createClass(userId, parsed.data);
    redirect(303, '/classes#class-' + group.id);
  },
  preview: async ({ locals, request }) => {
    const result = await checkCode(signedIn(locals), await request.formData());
    if (!('group' in result)) return result;
    return { invite: { ...result, work: await assignments(result.group.id) } };
  },
  join: async ({ locals, request }) => {
    const userId = signedIn(locals);
    const form = await request.formData();
    const result = await checkCode(userId, form);
    if (!('group' in result)) return result;
    const nickname = name.safeParse(form.get('nickname'));
    if (!nickname.success || form.get('agree') !== 'yes' || form.get('classId') !== result.group.id)
      return fail(400, { message: 'Check the class, enter a nickname and confirm sharing before joining.' });
    if (!(await joinClass(userId, result.group.id, nickname.data, result.code)))
      return fail(409, { message: 'Check your code, membership and nickname with your teacher.' });
    redirect(303, '/classes');
  },
  replaceCode: async ({ locals, request }) => {
    const userId = signedIn(locals);
    const group = id.safeParse((await request.formData()).get('classId'));
    if (!group.success || !(await replaceCode(userId, group.data)))
      return fail(400, { message: 'Could not replace the code. Check the class.' });
    redirect(303, '/classes#class-' + group.data);
  },
  removeMember: async ({ locals, request }) => {
    const userId = signedIn(locals);
    const form = await request.formData();
    const group = id.safeParse(form.get('classId'));
    const nickname = name.safeParse(form.get('nickname'));
    if (!group.success || !nickname.success || !(await removeMember(userId, group.data, nickname.data)))
      return fail(400, { message: 'Could not remove that member. Check the class list.' });
    redirect(303, '/classes#class-' + group.data);
  },
  leave: async ({ locals, request }) => {
    const userId = signedIn(locals);
    const group = id.safeParse((await request.formData()).get('classId'));
    if (!group.success) return fail(400, { message: 'Check the class.' });
    await leaveClass(userId, group.data);
    redirect(303, '/classes');
  },
  assign: async ({ locals, request }) => {
    const userId = signedIn(locals);
    const form = await request.formData();
    const fields = z.object({
      classId: id, item: z.string().max(200).regex(/^(lesson|story):[a-z0-9-]+$/),
      due: z.string().date().refine((d) => !d.startsWith('0000'))
    }).safeParse(Object.fromEntries(form));
    if (!fields.success) return fail(400, { message: 'Choose work and a valid due date.' });
    const { classId, item, due } = fields.data;
    if (!(await assign(userId, classId, item, due)))
      return fail(400, { message: 'That work is unavailable or already assigned.' });
    redirect(303, '/classes#class-' + classId);
  }
} satisfies Actions;
