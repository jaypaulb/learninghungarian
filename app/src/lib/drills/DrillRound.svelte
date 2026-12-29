<script lang="ts">
  // One round of a drill, an item at a time. For another round pass new items inside a {#key} block.
  import { onMount, tick } from 'svelte';
  import { page } from '$app/stores';
  import { EVENTS, track } from '$lib/analytics';
  import ExerciseHost from '$lib/engine/ExerciseHost.svelte';
  import { sendAnswer, type AnswerEvent } from '$lib/engine/send-answer';
  import HuText from '$lib/word/HuText.svelte';
  import type { AnswerClass } from '$lib/engine/validate';
  import type { DrillItem } from './types';

  let { drillId, items, onAgain }: { drillId: string; items: DrillItem[]; onAgain: () => Promise<unknown> } = $props();

  let index = $state(0);
  let results = $state<(AnswerClass | 'skipped')[]>([]); // the first answer to each item counts
  let unplayable = $state(false);
  let loading = $state(false);
  let next = $state<HTMLButtonElement>();
  let summary = $state<HTMLElement>();
  // Loaded only when the server offers the step. Without it the round goes on as usual.
  let SayIt = $state<typeof import('./SayIt.svelte').default>();
  let step = $state<{ focus: () => void }>();
  onMount(() => {
    if (items.some((i) => i.say)) import('./SayIt.svelte').then((m) => (SayIt = m.default), () => {});
  });
  const sending: Promise<void>[] = [];

  const item = $derived(items[index]);
  const answered = $derived(results.length > index);
  const correct = $derived(results.filter((r) => r === 'correct').length);
  const skipped = $derived(results.filter((r) => r === 'skipped').length);
  // A sound pair can come more than once in a round: list it once.
  const key = (i: DrillItem) => `${i.ref} ${i.sentence}`;
  const missed = $derived(
    items
      .flatMap((i, n) => (results[n] === 'wrong' || results[n] === 'accent' ? [{ ...i, result: results[n] }] : []))
      .filter((m, n, all) => all.findIndex((o) => key(o) === key(m)) === n)
  );

  function answer(ref: string, result: AnswerClass, event: AnswerEvent) {
    if (answered) return;
    if (results.length === skipped) track(EVENTS.drillSession, { drill: drillId });
    results.push(result);
    // A visitor's drill answers are not kept anywhere.
    // shortcut: a round whose last clip will not play is skipped there and is not counted as completed.
    const endsRound = index === items.length - 1;
    if ($page.data.user) sending.push(sendAnswer('/api/attempts', { ref, result, endsRound, ...event }));
    // Not at once: the Enter that checked the answer would go on to press the button.
    setTimeout(() => (step ?? next)?.focus());
  }

  let progress = $state<HTMLParagraphElement>();

  async function goOn() {
    index++;
    unplayable = false;
    await tick();
    if (item) progress?.focus();
    else summary?.focus();
  }

  /** An item that cannot be heard is left out: nothing is recorded. */
  function skip() {
    results.push('skipped');
    goOn();
  }

  async function again() {
    loading = true;
    await Promise.all(sending); // the next round is made from what was wrong in this one
    await onAgain();
    loading = false;
  }

  const button = 'min-h-11 rounded-md bg-action px-5 py-2 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-60';
</script>

{#if item}
  <p class="mt-6 text-sm text-text-muted" bind:this={progress} tabindex="-1" data-testid="round-progress">{index + 1} of {items.length}</p>
  <div class="mt-2 rounded-xl bg-card p-4 shadow-md md:p-6">
    {#key index}
      <ExerciseHost exercise={item.exercise} onResult={answer} onAudioFail={() => (unplayable = true)} />
    {/key}
    {#if unplayable && !answered}
      <div class="mt-4 flex flex-wrap items-center gap-3" role="alert">
        <p class="text-sm">The clip will not play.</p>
        <button onclick={skip} class={button}>Skip this one</button>
      </div>
    {/if}
    <div role="status">
      {#if answered}
        <div class="mt-4 rounded-lg bg-action-tint p-4" data-testid="solution">
          <p lang="hu" class="text-lg font-semibold text-text-strong"><HuText text={item.sentence} /></p>
          <p class="text-sm italic">{item.translation}</p>
          {#if item.also}<p class="mt-2 text-sm">Also right: <span lang="hu" class="font-semibold">{item.also.join(', ')}</span></p>{/if}
          {#if item.why}<p class="mt-2 text-sm">{item.why}</p>{/if}
          {#each item.credits ?? [] as credit}
            <p class="mt-2 text-xs text-text-muted">
              <a href={credit.url} class="underline">Recording</a> by {credit.author},
              {#if credit.licenceUrl}<a href={credit.licenceUrl} class="underline">{credit.licence}</a>{:else}{credit.licence}{/if}
            </p>
          {/each}
        </div>
      {/if}
    </div>
    {#if answered}
      {#if item.say && SayIt}{#key index}<SayIt bind:this={step} {...item.say} />{/key}{/if}
      <button bind:this={next} onclick={goOn} class="{button} mt-4">{index + 1 < items.length ? 'Next' : 'See your score'}</button>
    {/if}
  </div>
{:else}
  <section aria-labelledby="round-score" class="mt-6 rounded-xl bg-card p-6 shadow-md" data-testid="round-result">
    <h2 id="round-score" bind:this={summary} tabindex="-1" class="text-lg font-semibold text-text-strong">{correct} of {items.length - skipped} right first time</h2>
    {#if skipped}<p class="mt-2 text-sm">{skipped} left out: the clip would not play.</p>{/if}
    {#if missed.length > 0}
      <h3 class="mt-4 font-semibold">Look at these again</h3>
      <ul class="mt-2 divide-y divide-line">
        {#each missed as m (key(m))}
          <li class="py-2">
            <p lang="hu" class="font-semibold text-text-strong"><HuText text={m.sentence} /></p>
            <p class="text-sm italic">{m.translation}</p>
            {#if m.result === 'accent'}<p class="text-sm text-warning-strong">You had the right word. Check the accents.</p>{/if}
          </li>
        {/each}
      </ul>
    {:else if correct > 0}
      <p class="mt-2"><span lang="hu">Szép munka!</span> (Nice work!)</p>
    {/if}
    <div class="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
      <button onclick={again} disabled={loading} class={button}>Another round</button>
      <a href="/practice" class="inline-flex min-h-11 items-center text-sm font-semibold text-action underline">All drills</a>
    </div>
  </section>
{/if}
