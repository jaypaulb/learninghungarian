<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { tick } from 'svelte';
  import Verdict from './Verdict.svelte';
  import { classifySequence, scrambledOrder, type AnswerClass } from '#lib/engine/validate.ts';

  let { payload, langs = {}, help, onResult }: { payload: { words: string[]; answer: string; translation?: string }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  // Click-to-place tiles: keyboard-accessible, no drag-drop dependency.
  let placed = $state<number[]>([]);
  let result = $state<AnswerClass | null>(null);

  const available = $derived(
    scrambledOrder(payload.words, payload.answer)
      .filter((i) => !placed.includes(i))
      .map((i) => ({ w: payload.words[i], i }))
  );

  let tiles: HTMLDivElement;
  let checkButton: HTMLButtonElement;
  async function keepFocus() {
    await tick();
    if (document.activeElement === document.body) (tiles.querySelector('button') ?? checkButton).focus();
  }

  function place(i: number) {
    placed = [...placed, i];
    result = null;
    keepFocus();
  }
  function unplace(i: number) {
    placed = placed.filter((p) => p !== i);
    result = null;
    keepFocus();
  }
  function check() {
    result = classifySequence(placed.map((i) => payload.words[i]), payload.answer);
    onResult?.(result, undefined, placed.map((i) => payload.words[i]).join(' '));
  }
</script>

<div>
  {#if payload.translation}<p lang={help} class="text-sm italic text-text-muted">{payload.translation}</p>{/if}
  <div class="mt-2 min-h-10 rounded-md border border-dashed border-field-line p-2" role="group" aria-label={$t('your sentence')}>
    {#each placed as i}
      <button lang="hu" onclick={() => unplace(i)} class="mr-1 min-h-9 rounded-md bg-action px-3 py-1.5 text-on-action">{payload.words[i]}</button>
    {/each}
  </div>
  <div class="mt-2 flex flex-wrap gap-2" bind:this={tiles} role="group" aria-label={$t('word tiles')}>
    {#each available as { w, i }}
      <button lang="hu" onclick={() => place(i)} class="min-h-9 rounded-md border border-field-line px-3 py-1.5 hover:bg-action-tint">{w}</button>
    {/each}
  </div>
  <div class="mt-2 flex flex-wrap items-center gap-3">
    <button bind:this={checkButton} onclick={check} disabled={placed.length !== payload.words.length} class="rounded-md bg-action px-3 py-1 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-40">{$t('Check')}</button>
    <Verdict {result} />
  </div>
</div>
