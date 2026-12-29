/** The stepping rule of the placement test. Pure and client-safe. */
export const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];
/** The levels with course lessons. C1 is an extra: no placement, stories or dictionary words. */
export const COURSE_LEVELS = [...LEVELS, 'C1'] as const;
export type CourseLevel = (typeof COURSE_LEVELS)[number];
export const BLOCK = 3;
const PASS = 2;
const START = 1; // A2

/**
 * `rights`: how many of each block so far were right. Passing a block moves up a level, failing it
 * moves down. The test is over when the next level has already been decided the other way, or there
 * is no level left in that direction: the result can no longer change. That is at most three blocks,
 * so the specification's cap of 24 questions is never reached.
 */
export function placement(rights: number[]): { done: false; level: Level } | { done: true; level: Level } {
  let at = START;
  const passed = new Set<number>();
  const failed = new Set<number>();
  for (const right of rights) {
    const pass = right >= PASS;
    (pass ? passed : failed).add(at);
    const next = at + (pass ? 1 : -1);
    if (next < 0 || next >= LEVELS.length || (pass ? failed : passed).has(next)) {
      // The highest level with a passed block; A1 if none was passed.
      return { done: true, level: LEVELS[Math.max(0, ...passed)] };
    }
    at = next;
  }
  return { done: false, level: LEVELS[at] };
}
