import { offlineReviews } from './enabled';
import { all, put, remove, type Waiting } from './db';
import { swept } from './sweep';

/** In localStorage, because signing out has to know at once whether to wait (`mayWait`). */
const MARK = 'answers-waiting';

function mark(on: boolean) {
  try {
    if (on) localStorage.setItem(MARK, '1');
    else localStorage.removeItem(MARK);
  } catch {
    // this browser keeps nothing
  }
}

/** False if nothing waits. True may be out of date: ask `waiting`. */
export function mayWait(): boolean {
  try {
    return localStorage.getItem(MARK) !== null;
  } catch {
    return false;
  }
}

async function events(): Promise<Waiting[]> {
  const found = await all('events');
  if (!found.length) mark(false);
  return found;
}

/** Only endpoints that accept a repeated answer without counting it again. */
const CAN_WAIT = /^\/(api\/attempts|api\/words\/reveal|read\/[^/]+\/progress)$/;

/** Throws if it cannot be kept. */
export async function keep(event: Waiting) {
  if (!CAN_WAIT.test(event.url) && !(offlineReviews() && event.url === '/api/review')) throw new Error(`${event.url} is never kept on the device`);
  await swept();
  await put('events', event);
  mark(true);
}

export async function forget(eventIds: string[]) {
  await remove('events', eventIds);
  await events();
}

/** This account's, oldest first. Another's stay until it signs in again, or until anyone signs out. */
export async function waiting(accountId: string): Promise<Waiting[]> {
  await swept();
  return (await events()).filter((e) => e.accountId === accountId).sort((a, b) => a.at - b.at);
}
