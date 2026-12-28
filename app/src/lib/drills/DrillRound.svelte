<script lang="ts">
  // One round of a drill, an item at a time. For another round pass new items inside a {#key} block.
  import { tick } from 'svelte';
  import { page } from '$app/stores';
  import { EVENTS, track } from '$lib/analytics';
  import ExerciseHost from '$lib/engine/ExerciseHost.svelte';
  import { sendAnswer, type AnswerEvent } from '$lib/engine/send-answer';
  import HuText from '$lib/word/HuText.svelte';
  import KeyboardSwitch from '$lib/word/KeyboardSwitch.svelte';
  import type { AnswerClass } from '$lib/engine/validate';
  import type { DrillItem } from './types';

  let { drillId, items, onAgain }: { drillId: string; items: DrillItem[]; onAgain: () => Promise<unknown> } = $props();

  let index = $state(0);
  let results = $state<AnswerClass[]>([]); // the first answer to each item counts
  let loading = $state(false);
  let next = $state<HTMLButtonElement>();
  let summary = $state<HTMLElement>();
  const sending: Promise<void>[] = [];

  const item = $derived(items[index]);
  const answered = $derived(results.length > index);
  const correct = $derived(results.filter((r) => r === 'correct').length);
  const missed = $derived(items.flatMap((i, n) => (results[n] && results[n] !== 'correct' ? [{ ...i, result: results[n] }] : [])));

  function answer(ref: string, result: AnswerClass, event: AnswerEvent) {
    if (answered) return;
    if (index === 0) track(EVENTS.drillSession, { drill: drillId });
    results.push(result);
    // A visitor's drill answers are not kept anywhere.
    if ($page.data.user) sending.push(sendAnswer('/api/attempts', { ref, result, ...event }));
    // Not at once: the Enter that checked the answer would go on to press the button.
    setTimeout(() => next?.focus());
  }

  async function goOn() {
    index++;
    await tick();
    summary?.focus();
  }

  async function again() {
    loading = true;
    await Promise.all(sending); // the next round is made from what was wrong in this one
    await onAgain();
    loading = false;
  }

  const button = 'min-h-11 rounded-md bg-action px-5 py-2 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-60';
</script>

<KeyboardSwitch />

{#if item}
  <p class="mt-6 text-sm text-text-muted" data-testid="round-progress">{index + 1} of {items.length}</p>
  <div class="mt-2 rounded-xl bg-card p-4 shadow-md md:p-6">
    {#key item.ref}
      <ExerciseHost exercise={item.exercise} onResult={answer} />
    {/key}
    <div role="status">
      {#if answered}
        <div class="mt-4 rounded-lg bg-action-tint p-4" data-testid="solution">
          <p lang="hu" class="text-lg font-semibold text-text-strong"><HuText text={item.sentence} /></p>
          <p class="text-sm italic">{item.translation}</p>
          {#if item.why}<p class="mt-2 text-sm">{item.why}</p>{/if}
        </div>
      {/if}
    </div>
    {#if answered}
      <button bind:this={next} onclick={goOn} class="{button} mt-4">{index + 1 < items.length ? 'Next' : 'See your score'}</button>
    {/if}
  </div>
{:else}
  <section aria-labelledby="round-score" class="mt-6 rounded-xl bg-card p-6 shadow-md" data-testid="round-result">
    <h2 id="round-score" bind:this={summary} tabindex="-1" class="text-lg font-semibold text-text-strong">{correct} of {items.length} right first time</h2>
    {#if missed.length > 0}
      <h3 class="mt-4 font-semibold">Look at these again</h3>
      <ul class="mt-2 divide-y divide-line">
        {#each missed as m (m.ref)}
          <li class="py-2">
            <p lang="hu" class="font-semibold text-text-strong"><HuText text={m.sentence} /></p>
            <p class="text-sm italic">{m.translation}</p>
            {#if m.result === 'accent'}<p class="text-sm text-warning-strong">You had the right word. Check the accents.</p>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="mt-2">Szép munka! (Nice work!)</p>
    {/if}
    <div class="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
      <button onclick={again} disabled={loading} class={button}>Another round</button>
      <a href="/practice" class="inline-flex min-h-11 items-center text-sm font-semibold text-action underline">All drills</a>
    </div>
  </section>
{/if}
