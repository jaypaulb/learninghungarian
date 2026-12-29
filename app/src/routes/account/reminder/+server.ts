import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { reminderFile } from '#lib/habit/reminder.ts';

/** `?time=HH:MM`: a calendar file with a daily reminder. Nothing is stored and nothing is sent later. */
export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.user) error(401, 'Not signed in');
  let file: string;
  try {
    file = reminderFile(url.searchParams.get('time') ?? '', url.origin, Date.now(), randomUUID());
  } catch {
    error(400, 'expected time=HH:MM');
  }
  return new Response(file, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="magyarul-reminder.ics"',
      'Cache-Control': 'private, no-store'
    }
  });
};
