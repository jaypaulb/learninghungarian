<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import ExerciseHost from '#lib/engine/ExerciseHost.svelte';
  import { BLOCK, LEVELS, placement, type Level } from '#lib/placement.ts';
  import type { AnswerClass } from '#lib/engine/validate.ts';

  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();

  type Item = (typeof data.items)[number];
  const KEY = 'placement';

  let rights = $state<number[]>([]);
  let block = $state<Item[]>([]);
  let index = $state(0);
  let right = $state(0);
  let answer = $state<AnswerClass | null>(null);
  let result = $state<Level | null>(null);
  let previous = $state<Level | null>(untrack(() => data.saved?.level ?? null));
  let saveFailed = $state(false);
  let heading = $state<HTMLElement>();

  const item = $derived(block[index]);
  const number = $derived(rights.length * BLOCK + index + 1);

  onMount(() => {
    if (data.user) return;
    const stored = localStorage.getItem(KEY);
    if (LEVELS.includes(stored as Level)) previous = stored as Level;
  });

  // Three at random from the level's twelve, so that a second try asks other questions.
  const draw = (level: Level) =>
    data.items
      .filter((i) => i.level === level)
      .map((i) => [Math.random(), i] as const)
      .sort((a, b) => a[0] - b[0])
      .slice(0, BLOCK)
      .map(([, i]) => i);

  async function show() {
    answer = null;
    await tick();
    heading?.focus();
  }

  function start() {
    rights = [];
    index = right = 0;
    result = null;
    saveFailed = false;
    block = draw(placement([]).level);
    show();
  }

  function next() {
    // An accent slip is the right word, so it counts.
    if (answer !== 'wrong') right += 1;
    if (index + 1 < BLOCK) {
      index += 1;
      return show();
    }
    rights.push(right);
    index = right = 0;
    const step = placement(rights);
    if (step.done) return finish(step.level);
    block = draw(step.level);
    show();
  }

  async function finish(level: Level) {
    block = [];
    result = previous = level;
    await tick();
    heading?.focus();
    await save(level);
  }

  async function save(level: Level) {
    if (!data.user) return localStorage.setItem(KEY, level);
    const res = await fetch('/api/placement', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ level })
    }).catch(() => null);
    saveFailed = !res?.ok;
  }

  /** The level the learner chooses is their starting point from then on: Today goes on from it, not from the test's result. */
  async function startBelow(event: MouseEvent, level: Level) {
    event.preventDefault();
    await save(level);
    await goto(`/learn/${data.firstLesson[level]}`);
  }

  const below = $derived(result ? LEVELS[LEVELS.indexOf(result) - 1] : undefined);
  const primary = 'inline-block rounded-md bg-action px-5 py-3 text-base font-semibold text-on-action hover:bg-action-hover';
  const secondary = 'inline-block rounded-md border border-action px-4 py-2.5 text-sm font-semibold text-action hover:bg-action-tint';
</script>

<Meta
  title="Placement test · Magyarul"
  description="Know some Hungarian already? A short, free test suggests the level to start the course at."
  path="/placement"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/learn" class="text-sm text-action hover:underline">&larr; Curriculum</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Placement test</h1>

  {#if item}
    <h2 bind:this={heading} tabindex="-1" class="mt-4 text-sm font-semibold text-text-muted">Question {number}</h2>
    <div class="mt-2 rounded-xl bg-card p-4 shadow-md" data-unsaved>
      {#key item.id}
        <ExerciseHost exercise={item} onResult={(_, r) => (answer ??= r)} />
      {/key}
    </div>
    <div class="mt-4 flex flex-wrap items-center gap-3">
      {#if answer}
        <button type="button" class={primary} onclick={next}>Next &rarr;</button>
      {:else}
        <button type="button" class={secondary} onclick={() => ((answer = 'wrong'), next())}>I don’t know</button>
      {/if}
      <button type="button" class="px-2 py-2.5 text-sm text-text-muted hover:underline" onclick={() => (block = [])}>Stop the test</button>
    </div>
  {:else if result}
    <section class="mt-6 rounded-xl bg-card p-6 shadow-md" data-testid="placement-result">
      <h2 bind:this={heading} tabindex="-1" class="text-xl font-bold text-text-strong">You can start at {result}</h2>
      <p class="mt-2 text-text">
        This is a guide from a few questions, not a certificate or proof of your level. No lesson has
        been marked as done.
      </p>
      <p class="mt-5 flex flex-wrap items-center gap-3">
        {#if data.firstLesson[result]}
          <a class={primary} href="/learn/{data.firstLesson[result]}">Start the first {result} lesson &rarr;</a>
        {/if}
        {#if below && data.firstLesson[below]}
          <a class={secondary} href="/learn/{data.firstLesson[below]}" onclick={(e) => startBelow(e, below)}>Too hard? Start at {below}</a>
        {/if}
      </p>
      {#if saveFailed}
        <p class="mt-4 text-sm text-error" role="alert">Your result could not be saved. Note it down, or take the test again later.</p>
      {/if}
      <p class="mt-5 text-sm">
        <a href="/can-do" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">See what you can do at each level</a>
      </p>
      <button type="button" class="mt-3 py-2 text-sm text-text-muted hover:underline" onclick={start}>Take the test again</button>
    </section>
  {:else}
    <p class="mt-3 text-text">
      Already know some Hungarian? Answer a few questions and we’ll suggest where to start. It takes
      less than ten minutes, and you can stop at any time. Your first answer counts, and “I don’t
      know” is better than a guess. Type standard written Hungarian.
    </p>
    <p class="mt-2 text-sm text-text-muted">
      The result is a guide, not a certificate.
      {data.user ? 'It is saved to your account.' : 'It is kept in this browser only.'}
    </p>
    {#if previous}
      <p class="mt-4 text-text" data-testid="placement-previous">
        Last time you could start at
        {#if data.firstLesson[previous]}<a class="text-action underline" href="/learn/{data.firstLesson[previous]}">{previous}</a>{:else}{previous}{/if}.
      </p>
    {/if}
    <p class="mt-6"><button type="button" class={primary} onclick={start}>Start the test</button></p>
  {/if}
</main>
