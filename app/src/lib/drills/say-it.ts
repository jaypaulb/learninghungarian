import type { DrillItem } from './types';

export type SayItStep = typeof import('./SayIt.svelte').default;

/**
 * The step that lets a learner say the word, for a page's `load`: the round is shown when it is there, so no answer
 * can come before it. Not fetched unless the server offers the step. If it cannot be, the round goes on without it.
 */
export const loadSayIt = async (items: DrillItem[]): Promise<SayItStep | undefined> =>
  items.some((i) => i.say) ? import('./SayIt.svelte').then((m) => m.default, () => undefined) : undefined;
