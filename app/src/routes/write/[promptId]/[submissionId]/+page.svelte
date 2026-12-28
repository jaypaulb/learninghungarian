<script lang="ts">
  import FeedbackForm from '$lib/engine/FeedbackForm.svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import { countWords, CRITERIA, segments } from '$lib/writing';

  let { data } = $props();
  const submission = $derived(data.submission);
  const prompt = $derived(data.prompt);
  const feedback = $derived(submission.feedback);
  const marking = $derived(feedback?.marking);
  const pieces = $derived(segments(submission.text, marking?.corrections ?? []));
  const words = $derived(countWords(submission.text));
  let open = $state<number | null>(null);

  const WHY_NOT = {
    off: 'AI feedback is switched off, so nobody has corrected this text.',
    limit: 'The AI has reached its daily limit, so this text was not corrected.',
    failed: 'The AI could not mark this text. It is saved.',
    ok: ''
  };
</script>

<Meta title="Your text · Writing · Magyarul" description="Your Hungarian text and what was found in it." path="/write/{submission.promptId}/{submission.id}" noindex />

{#snippet correction(i: number)}
  {@const c = marking!.corrections[i]}
  <p><span lang="hu" class="line-through">{c.original}</span> → <strong lang="hu">{c.corrected}</strong></p>
  <p class="text-sm">{c.reason}</p>
{/snippet}

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/write" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; All writing tasks</a>
  <h1 class="text-2xl font-bold text-action">{prompt?.prompt.en ?? 'Your text'}</h1>
  {#if prompt}
    <p class="text-sm text-text-muted">{words} words · target {prompt.minWords} to {prompt.maxWords}</p>
  {/if}

  {#if marking}
    <p class="mt-4 rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-strong">
      Feedback is written by an AI model and can be wrong. You can suggest a correction at the end of the page.
    </p>
  {:else}
    <p class="mt-4 rounded-md bg-info-tint px-3 py-2 text-sm text-info-strong" data-testid="not-marked">
      {feedback ? WHY_NOT[feedback.ai] : 'This text is still being checked. Load the page again in a minute.'}
    </p>
  {/if}

  <h2 class="mt-6 text-lg font-semibold text-text-strong">What you wrote</h2>
  <div class="mt-2 whitespace-pre-wrap rounded-lg border border-line bg-card p-4 leading-loose" lang="hu" data-testid="marked-text">{#each pieces as piece}{#if piece.correction === undefined}{piece.text}{:else}<button type="button" class="rounded bg-warning-tint px-0.5 text-left underline decoration-wavy underline-offset-4" aria-expanded={open === piece.correction} aria-controls="shown-correction" onclick={() => (open = open === piece.correction ? null : piece.correction!)}>{piece.text}</button>{/if}{/each}</div>

  <div id="shown-correction" role="status">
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
    <p class="mt-4" data-testid="praise"><strong>Done well:</strong> {marking.praise}</p>
  {/if}

  {#if submission.scores}
    <section class="mt-6" data-testid="scores">
      <h2 class="text-lg font-semibold text-text-strong">The five criteria ECL marks writing on</h2>
      <p class="text-sm text-text-muted">
        An AI's estimate from 0 to 5. It is not an official mark and does not predict an exam result.
        <a href="https://eclexam.eu/exam-assessment/" class="text-action underline">How ECL marks</a>.
      </p>
      <dl class="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
        {#each CRITERIA as c}
          <div class="px-4 py-3">
            <dt class="flex justify-between gap-3 font-semibold text-text-strong">
              <span>{c.name} <span lang="hu" class="font-normal text-text-muted">· {c.hu}</span></span>
              <span class="whitespace-nowrap">{submission.scores[c.id].score} / 5</span>
            </dt>
            <dd class="text-sm">{submission.scores[c.id].why}</dd>
          </div>
        {/each}
      </dl>
    </section>
  {/if}

  <section class="mt-6">
    <h2 class="text-lg font-semibold text-text-strong">Spelling</h2>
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
      <h2 class="text-lg font-semibold text-text-strong">Check it yourself</h2>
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

  <p class="mt-6"><a href="/write/{submission.promptId}" class="inline-flex min-h-11 items-center text-action underline">Write this task again</a></p>
  <FeedbackForm context="[writing {submission.id}, task {submission.promptId}] " />
</main>
