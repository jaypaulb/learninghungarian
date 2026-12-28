<script lang="ts">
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
  {#if payload.translation}<p class="text-sm italic text-text-muted">{payload.translation}</p>{/if}
  <div class="mt-2 min-h-10 rounded-md border border-dashed border-field-line p-2" role="group" aria-label="your sentence">
    {#each placed as i}
      <button onclick={() => unplace(i)} class="mr-1 min-h-9 rounded-md bg-action px-3 py-1.5 text-sm text-on-action">{payload.words[i]}</button>
    {/each}
  </div>
  <div class="mt-2 flex flex-wrap gap-2" role="group" aria-label="word tiles">
    {#each available as { w, i }}
      <button onclick={() => place(i)} class="min-h-9 rounded-md border border-field-line px-3 py-1.5 text-sm hover:bg-panel">{w}</button>
    {/each}
  </div>
  <div class="mt-2 flex items-center gap-3">
    <button onclick={check} disabled={placed.length !== payload.words.length} class="rounded-md bg-action px-3 py-1 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-40">Check</button>
    {#if result}<span class="text-sm" role="status" data-testid="feedback">{FEEDBACK[result]}</span>{/if}
  </div>
</div>
