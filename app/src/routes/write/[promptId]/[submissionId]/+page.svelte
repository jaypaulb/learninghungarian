<script lang="ts">
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import WritingReview from '#lib/WritingReview.svelte';
  import { countWords } from '#lib/writing.ts';

  let { data } = $props();
  const submission = $derived(data.submission);
  const prompt = $derived(data.prompt);
  const feedback = $derived(submission.feedback);
  const marking = $derived(feedback?.marking);
  const words = $derived(countWords(submission.text));

  const WHY_NOT = {
    off: 'AI feedback is switched off, so nobody has corrected this text.',
    limit: 'The AI has reached its daily limit, so this text was not corrected.',
    failed: 'This text could not be checked by the AI. It is saved.',
    ok: ''
  };
</script>

<Meta title="Your text · Writing · Magyarul" description="Your Hungarian text and what was found in it." path="/write/{submission.promptId}/{submission.id}" noindex />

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
      {WHY_NOT[feedback?.ai ?? 'failed']}
    </p>
  {/if}

  <WritingReview text={submission.text} {feedback} scores={submission.scores} {prompt}>
    {#snippet scoresNote()}
      An AI's estimate from 0 to 5. It is not an official mark and does not predict an exam result.
    {/snippet}
  </WritingReview>

  <p class="mt-6"><a href="/write/{submission.promptId}" class="inline-flex min-h-11 items-center text-action underline">Write this task again</a></p>
  <FeedbackForm context="[writing {submission.id}, task {submission.promptId}] " />
</main>
