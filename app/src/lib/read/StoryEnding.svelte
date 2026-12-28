<!--
  What follows a story: a few questions, and its new words and phrases to put in the review.
  Use it inside {#key storyId}, as the reader.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import ExerciseHost from '$lib/engine/ExerciseHost.svelte';
  import { sendAnswer, type AnswerEvent } from '$lib/engine/send-answer';
  import type { AnswerClass } from '$lib/engine/validate';
  import { addGuestEvent, guestEvents } from '$lib/guest-progress';
  import type { EndingItem, StoryEnding } from '$lib/server/stories/ending';

  let { storyId, ending, accountId }: { storyId: string; ending: StoryEnding; accountId?: string } = $props();

  // What a visitor has answered on this device.
  let done = $state(new Set<string>());
  let ready = $state(false);
  onMount(() => {
    ready = true;
    if (!accountId) done = new Set(guestEvents().map((e) => e.exerciseId));
  });

  function record(exerciseId: string, result: AnswerClass, event: AnswerEvent) {
    if (accountId) return sendAnswer('/api/attempts', { exerciseId, result, ...event });
    addGuestEvent({ exerciseId, result, ...event });
    done = new Set([...done, exerciseId]);
  }

  let added = $state<Record<string, true>>({});
  let busy = $state(false);
  let failure = $state('');
  const has = (item: EndingItem) => item.inReview || !!added[item.cardId!];
  const cards = $derived([...ending.words, ...ending.phrases].filter((i) => i.cardId));
  const allAdded = $derived(cards.every(has));

  /** One card, or all of them. */
  async function add(cardId?: string) {
    if (busy) return;
    busy = true;
    failure = '';
    try {
      const res = await fetch(`/read/${storyId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId })
      });
      if (res.ok) for (const card of cards) if (!cardId || card.cardId === cardId) added[card.cardId!] = true;
      if (!res.ok) failure = (await res.json().catch(() => null))?.message ?? 'Couldn’t save that. Try again.';
    } catch {
      failure = 'Couldn’t save that. Check your connection and try again.';
    }
    busy = false;
  }

  // Not `disabled` once pressed, which would drop the focus.
  const button =
    'min-h-11 shrink-0 rounded-md border border-action px-3 text-sm font-semibold text-action hover:bg-action-tint disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60';
</script>

{#snippet list(items: EndingItem[])}
  <ul class="divide-y divide-line">
    {#each items as item (item.hu)}
      <li class="flex items-center justify-between gap-4 py-3">
        <p class="min-w-0"><span lang="hu" class="text-lg text-text-strong">{item.hu}</span>{#if item.en}<span class="sr-only">: </span><span class="block text-sm text-text-muted">{item.en}</span>{/if}</p>
        {#if accountId && item.cardId}
          {@const mine = has(item)}
          <button type="button" class={button} disabled={!ready} aria-disabled={mine || busy} onclick={() => mine || add(item.cardId!)}
            >{mine ? '✓ In your review' : 'Add to my review'}<span class="sr-only">&nbsp;<span lang="hu">{item.hu}</span></span></button
          >
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#if ending.questions.length}
  <section aria-labelledby="questions" class="mt-10" data-testid="story-questions">
    <h2 id="questions" class="text-lg font-semibold text-text-strong">Check your understanding</h2>
    <div class="mt-3 space-y-4 rounded-xl bg-card p-4 shadow-md md:p-6">
      {#each ending.questions as exercise (exercise.id)}
        <ExerciseHost {exercise} done={done.has(exercise.id)} onResult={record} />
      {/each}
    </div>
  </section>
{/if}

{#if ending.words.length || ending.phrases.length}
  <section aria-labelledby="story-words" class="mt-10" data-testid="story-words">
    <h2 id="story-words" class="text-lg font-semibold text-text-strong">{ending.words.length ? 'Words from this story' : 'Useful phrases'}</h2>
    <div class="mt-3 rounded-xl bg-card px-4 py-2 shadow-md md:px-6">
      {#if ending.words.length}{@render list(ending.words)}{/if}
      {#if ending.phrases.length}
        {#if ending.words.length}<h3 class="mt-2 border-t border-line pt-4 font-semibold text-text-strong">Useful phrases</h3>{/if}
        {@render list(ending.phrases)}
      {/if}
    </div>
    {#if !accountId}
      <p class="mt-3 text-sm text-text-muted"><a href="/login" class="font-semibold text-action underline">Sign in</a> to add these to your review.</p>
    {:else if cards.length}
      <button type="button" class="{button} mt-3" disabled={!ready} aria-disabled={allAdded || busy} onclick={() => allAdded || add()}
        >{allAdded ? '✓ All in your review' : 'Add all to my review'}</button
      >
    {/if}
    {#if failure}<p role="alert" class="mt-2 text-sm text-error">{failure}</p>{/if}
  </section>
{/if}
