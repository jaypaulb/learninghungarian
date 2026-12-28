<script lang="ts">
  import { tick } from 'svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import AudioButton from '$lib/engine/components/AudioButton.svelte';
  import GradeButtons from '$lib/engine/components/GradeButtons.svelte';
  import type { AnswerClass } from '$lib/engine/validate';
  import type { SelfGrade } from '$lib/engine/scheduler';
  import { newAnswerEvent, sendAnswer } from '$lib/engine/send-answer';
  import { offline } from '$lib/offline/status';
  import { track, EVENTS } from '$lib/analytics';

  let { data } = $props();
  let index = $state(0);
  let flipped = $state(false);

  const current = $derived(data.due[index] ?? null);
  // An audio card asks by ear: the word itself shows only after the flip.
  const byEar = $derived(current?.modality === 'audio' && !!current.payload.audioUrl);
  let next = $state<HTMLElement>();
  async function grade(result: AnswerClass, selfGraded?: SelfGrade) {
    const item = current!;
    if (index === 0) track(EVENTS.reviewSession);
    // Not awaited: retries must not hold up the next card.
    sendAnswer('/api/review', {
      srsItemId: item.srsItemId,
      skill: item.skill,
      modality: item.modality,
      direction: item.direction,
      result,
      selfGraded,
      ...newAnswerEvent(data.user?.id)
    });
    flipped = false;
    index += 1;
    await tick();
    next?.focus();
  }
</script>

<Meta title="Review · Magyarul" description="Your Hungarian words that are due for review." path="/review" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/" class="text-sm text-teal-700 hover:underline">&larr; Home</a>
  <h1 class="mt-2 text-2xl font-bold text-teal-700">Review</h1>

  {#if !current}
    <p class="mt-6 text-slate-600" bind:this={next} tabindex="-1" data-testid="review-done">
      {data.due.length ? 'That’s all for now.' : 'Nothing due.'} <span lang="hu">Szép munka</span> (nice work), come back later! 🎉
    </p>
  {:else}
    <p class="mt-1 text-sm text-text-muted">
      {data.due.length - index} due. Recall each word, then tap the card to check yourself.
    </p>
    <button
      bind:this={next}
      aria-live="polite"
      onclick={() => (flipped = !flipped)}
      class="mt-6 w-full rounded-xl border border-slate-200 bg-white p-10 text-center text-xl font-semibold text-slate-700 shadow-md hover:bg-slate-50"
    >
      <span class="sr-only">flip review card:</span>
      {#if byEar && !flipped}
        Listen: what does it mean?
      {:else}
        {#if !flipped || byEar}<span lang="hu">{current.payload.front}</span>{/if}
        {#if flipped}{byEar ? ' = ' : ''}{current.payload.back}{/if}
      {/if}
      {#if !flipped}
        <span class="mt-1 block text-xs font-normal text-text-muted">tap to reveal</span>
      {/if}
    </button>
    {#if current.payload.audioUrl}
      <div class="mt-3 flex justify-center">
        <AudioButton src={current.payload.audioUrl} oneVoice={current.payload.oneVoice} label={current.srsItemId.startsWith('phrase:') ? 'Hear the phrase' : 'Hear the word'} />
      </div>
    {/if}
    {#if flipped}
      <div class="mt-4">
        {#if $offline}
          <p role="status" class="text-center text-sm text-warning-strong" data-testid="no-grading">
            You are offline. You can grade this card when you are connected again, because your grade decides when it comes back.
          </p>
        {:else}
          <GradeButtons onGrade={grade} />
        {/if}
      </div>
    {/if}
  {/if}
</main>
