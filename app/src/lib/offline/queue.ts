import { all, put, remove, swept, type Waiting } from './db';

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

export async function keep(event: Waiting) {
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
