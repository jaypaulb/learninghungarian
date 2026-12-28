// shortcut: in-memory per process (single container), resets on restart; move to Postgres if we ever run >1 replica.
const hits = new Map<string, number[]>();

/** True if this key has used up `max` attempts in the last `windowMs`. Where a secret is checked, record() before the check and unrecord() if it was right. */
export function tooMany(key: string, max = 8, windowMs = 15 * 60_000): boolean {
  if (process.env.AUTH_RATE_LIMIT === 'off') return false; // e2e runs only
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.set(key, recent);
  return recent.length >= max;
}
export function record(key: string): void {
  hits.set(key, [...(hits.get(key) ?? []), Date.now()]);
}
/** Takes back one record(), for an attempt that was counted before it was checked and turned out right. */
export function unrecord(key: string): void {
  hits.get(key)?.pop();
}
