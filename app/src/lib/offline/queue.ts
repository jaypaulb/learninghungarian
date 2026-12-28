import { all, put, remove, swept, type Waiting } from './db';

export const keep = (event: Waiting) => swept().then(() => put('events', event));
export const forget = (eventIds: string[]) => remove('events', eventIds);

/** This account's, oldest first. Another's stay until it signs in again, or until anyone signs out. */
export async function waiting(accountId: string): Promise<Waiting[]> {
  await swept();
  return (await all('events')).filter((e) => e.accountId === accountId).sort((a, b) => a.at - b.at);
}
