<script lang="ts">
  // One written text and what was found in it: the writing lab's result, and a mock exam's.
  import type { Snippet } from 'svelte';
  import { CRITERIA, segments, type WritingFeedback, type WritingScores } from '#lib/writing.ts';

  let {
    text,
    feedback,
    scores,
    prompt,
    scoresNote,
    heading = 'h2'
  }: {
    text: string;
    feedback: Pick<WritingFeedback, 'spelling' | 'marking'> | null;
    scores: WritingScores | null;
    /** null when the task has been taken away since: no self-check and no model answer. */
    prompt: { kind: 'free' | 'exam'; points: { en: string }[]; minWords: number; maxWords: number; model?: string } | null;
    scoresNote: Snippet;
    heading?: 'h2' | 'h4';
  } = $props();

  const shownId = $props.id();
  const marking = $derived(feedback?.marking);
  const pieces = $derived(segments(text, marking?.corrections ?? []));
  let open = $state<number | null>(null);
</script>

{#snippet correction(i: number)}
  {const c = $derived(marking!.corrections[i])}
  <p><span lang="hu" class="line-through">{c.original}</span> → <strong lang="hu">{c.corrected}</strong></p>
  <p class="text-sm">{c.reason}</p>
{/snippet}

<svelte:element this={heading} class="mt-6 text-lg font-semibold text-text-strong">What you wrote</svelte:element>
<div class="mt-2 whitespace-pre-wrap rounded-lg border border-line bg-card p-4 leading-loose" lang="hu" data-testid="marked-text">{#each pieces as piece}{#if piece.correction === undefined}{piece.text}{:else}<button type="button" class="rounded bg-warning-tint px-0.5 text-left underline decoration-wavy underline-offset-4" aria-expanded={open === piece.correction} aria-controls={shownId} onclick={() => (open = open === piece.correction ? null : piece.correction!)}>{piece.text}</button>{/if}{/each}</div>

<div id={shownId} role="status">
  {#if open !== null && marking}
    <div class="mt-2 rounded-lg border border-action-line bg-action-tint p-3" data-testid="correction">{@render correction(open)}</div>
  {/if}
</div>

{#if marking}
  {#if marking.corrections.length}
    <details class="mt-4">
      <summary class="min-h-11 cursor-pointer py-2 font-semibold text-text-strong">All corrections ({marking.corrections.length})</summary>
      <ol class="space-y-3">
        {#each marking.corrections as _, i}
          <li class="rounded-lg border border-line bg-card p-3">{@render correction(i)}</li>
        {/each}
      </ol>
    </details>
  {:else}
    <p class="mt-4">No corrections were suggested.</p>
  {/if}
  {#if marking.praise}<p class="mt-4" data-testid="praise"><strong>Done well:</strong> {marking.praise}</p>{/if}
{/if}

{#if scores}
  <section class="mt-6" data-testid="scores">
    <svelte:element this={heading} class="text-lg font-semibold text-text-strong">The five criteria ECL marks writing on</svelte:element>
    <p class="text-sm text-text-muted">
      {@render scoresNote()}
      <a href="https://eclexam.eu/exam-assessment/" class="text-action underline">How ECL marks</a>.
    </p>
    <dl class="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
      {#each CRITERIA as c}
        <div class="px-4 py-3">
          <dt class="flex justify-between gap-3 font-semibold text-text-strong">
            <span>{c.name} <span lang="hu" class="font-normal text-text-muted">· {c.hu}</span></span>
            <span class="whitespace-nowrap">{scores[c.id].score} / 5</span>
          </dt>
          <dd class="text-sm">{scores[c.id].why}</dd>
        </div>
      {/each}
    </dl>
  </section>
{/if}

<section class="mt-6">
  <svelte:element this={heading} class="text-lg font-semibold text-text-strong">Spelling</svelte:element>
  {#if !feedback || feedback.spelling === null}
    <p class="mt-1">The spelling could not be checked.</p>
  {:else if feedback.spelling.length}
    <p class="mt-1">The spelling dictionary does not know these words. Names can be on the list too.</p>
    <ul class="mt-2 flex flex-wrap gap-2" lang="hu" data-testid="spelling">
      {#each feedback.spelling as word}<li class="rounded-md bg-warning-tint px-2 py-1 text-warning-strong">{word}</li>{/each}
    </ul>
  {:else}
    <p class="mt-1">The spelling dictionary found nothing.</p>
  {/if}
</section>

{#if prompt && !marking}
  <section class="mt-6" data-testid="self-check">
    <svelte:element this={heading} class="text-lg font-semibold text-text-strong">Check it yourself</svelte:element>
    {#snippet item(label: string)}
      <li><label class="flex min-h-11 items-center gap-3"><input type="checkbox" class="size-5 shrink-0 accent-action" /><span>{label}</span></label></li>
    {/snippet}
    <ul class="mt-1">
      {#each prompt.points as point}{@render item(`I wrote about ${point.en}.`)}{/each}
      {@render item(`It is ${prompt.minWords} to ${prompt.maxWords} words long.`)}
      {#if prompt.kind === 'exam'}
        {#each CRITERIA as c}{@render item(`${c.name}: ${c.ask}`)}{/each}
      {/if}
    </ul>
    <p class="text-sm text-text-muted">The ticks are not saved.</p>
  </section>
{/if}

{#if prompt?.model}
  <details class="mt-6" open={!marking} data-testid="model-answer">
    <summary class="min-h-11 cursor-pointer py-2 text-lg font-semibold text-text-strong">A model answer</summary>
    <p class="text-sm text-text-muted">One way to do the task, written by an AI and checked by a second one.</p>
    <p class="mt-2 whitespace-pre-line rounded-lg border border-line bg-card p-4" lang="hu">{prompt.model}</p>
  </details>
{/if}
