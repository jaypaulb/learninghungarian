<script lang="ts">
  import { t } from '$lib/i18n';
  import { classifySequence, scrambledOrder, FEEDBACK, type AnswerClass } from '$lib/engine/validate';

  let { payload, onResult }: { payload: { words: string[]; answer: string; translation?: string }; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  // Click-to-place tiles: keyboard-accessible, no drag-drop dependency.
  let placed = $state<number[]>([]);
  let result = $state<AnswerClass | null>(null);

  const available = $derived(
    scrambledOrder(payload.words, payload.answer)
      .filter((i) => !placed.includes(i))
      .map((i) => ({ w: payload.words[i], i }))
  );

  function place(i: number) {
    placed = [...placed, i];
    result = null;
  }
  function unplace(i: number) {
    placed = placed.filter((p) => p !== i);
    result = null;
  }
  function check() {
    result = classifySequence(placed.map((i) => payload.words[i]), payload.answer);
    onResult?.(result, undefined, placed.map((i) => payload.words[i]).join(' '));
  }
</script>

<div>
  {#if payload.translation}<p class="text-sm italic text-slate-600">{payload.translation}</p>{/if}
  <div class="mt-2 min-h-10 rounded-md border border-dashed border-slate-300 p-2" role="group" aria-label={$t('your sentence')}>
    {#each placed as i}
      <button onclick={() => unplace(i)} class="mr-1 min-h-9 rounded-md bg-teal-700 px-3 py-1.5 text-sm text-white">{payload.words[i]}</button>
    {/each}
  </div>
  <div class="mt-2 flex flex-wrap gap-2" role="group" aria-label={$t('word tiles')}>
    {#each available as { w, i }}
      <button onclick={() => place(i)} class="min-h-9 rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">{w}</button>
    {/each}
  </div>
  <div class="mt-2 flex items-center gap-3">
    <button onclick={check} disabled={placed.length !== payload.words.length} class="rounded-md bg-teal-700 px-3 py-1 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40">{$t('Check')}</button>
    {#if result}<span class="text-sm" role="status" data-testid="feedback">{$t(FEEDBACK[result])}</span>{/if}
  </div>
</div>
