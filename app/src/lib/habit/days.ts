// Days are `YYYY-MM-DD`, in UTC, as `user_daily` keeps them.
// shortcut: a learner far from UTC sees the day change in their afternoon or morning;
// use their time zone once an account has one.
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const plusDays = (day: string, n: number) => dayOf(Date.parse(day) + n * 864e5);
export const mondayOf = (day: string) => plusDays(day, -((new Date(day).getUTCDay() + 6) % 7));

/**
 * How many of the last seven days were active, and how many active days the present run has. A run
 * goes on over one day off in any seven. Today counts only once something was done in it.
 */
export function habit(activeDays: Iterable<string>, today: string): { lastSeven: number; run: number } {
  const active = new Set(activeDays);
  let lastSeven = 0;
  for (let i = 0; i < 7; i++) if (active.has(plusDays(today, -i))) lastSeven++;
  let run = 0;
  let off = -Infinity; // the last day off met, counted back from today
  for (let i = active.has(today) ? 0 : 1; ; i++) {
    if (active.has(plusDays(today, -i))) run++;
    else if (i - off < 7) break;
    else off = i;
  }
  return { lastSeven, run };
}
