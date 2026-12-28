// shortcut: in-memory per process (single container), resets on restart; move to Postgres if we ever run >1 replica.
const hits = new Map<string, number[]>();
let longest = 15 * 60_000;
let swept = 0;

/** Once a minute, drops the keys whose attempts are all older than any window: the map would only grow. */
function sweep(now: number): void {
  if (now - swept < 60_000) return;
  swept = now;
  for (const [key, times] of hits) if (now - (times.at(-1) ?? 0) >= longest) hits.delete(key);
}
export const bucketCount = () => hits.size;

/** True if this key has used up `max` attempts in the last `windowMs`. Where a secret is checked, record() before the check and unrecord() if it was right. */
export function tooMany(key: string, max = 8, windowMs = 15 * 60_000): boolean {
  if (process.env.AUTH_RATE_LIMIT === 'off') return false; // e2e runs only
  const now = Date.now();
  longest = Math.max(longest, windowMs);
  sweep(now);
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.set(key, recent);
  return recent.length >= max;
}
export function record(key: string): void {
  sweep(Date.now());
  hits.set(key, [...(hits.get(key) ?? []), Date.now()]);
}
/** Takes back one record(), for an attempt that was counted before it was checked and turned out right. */
export function unrecord(key: string): void {
  hits.get(key)?.pop();
}
