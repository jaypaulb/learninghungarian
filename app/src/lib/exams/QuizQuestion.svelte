<script lang="ts">
  // One question of a topic quiz: its English at a tap, and the answer checked at once.
  import { onMount } from 'svelte';
  import { scoreItem, type Answer, type Item, type ItemScore } from '#lib/engine/exam-rules.ts';
  import { newAnswerEvent, sendAnswer } from '#lib/engine/send-answer.ts';
  import type { TrackExam } from './tracks';
  import ExamItem from './ExamItem.svelte';
  import Explanation from './Explanation.svelte';

  let {
    exam,
    question,
    number,
    accountId,
    onright
  }: { exam: TrackExam; question: Item & { sources: { title: string; url: string }[] }; number: number; accountId?: string; onright: () => void } = $props();

  let value = $state<Answer>();
  let score = $state<ItemScore>();
  let ready = $state(false); // an answer given before the scripts run would be lost
  onMount(() => void (ready = true));
  const empty = $derived(value === undefined || value === '' || (Array.isArray(value) && value.includes(null)));

  function check() {
    if (score) {
      score = value = undefined;
      return;
    }
    if (empty) return;
    score = scoreItem(question, value);
    if (score.result === 'correct') onright();
    // A visitor's answers are not kept.
    if (accountId) sendAnswer('/api/attempts', { ref: `${exam}:${question.id}`, result: score.result, answer: score.given, ...newAnswerEvent(accountId) });
  }
</script>

<article class="rounded-xl bg-card p-4 shadow-md" data-question={question.id}>
  <fieldset class="min-w-0" disabled={!ready || !!score}>
    <ExamItem item={question} {number} {value} lang="hu" onanswer={(v) => (value = v)} />
  </fieldset>
  <details class="mt-2 text-sm">
    <summary class="inline-flex min-h-11 cursor-pointer items-center font-semibold text-action">In English</summary>
    <p>{question.payload.translation}</p>
  </details>
  <button
    type="button"
    onclick={check}
    disabled={!ready}
    aria-disabled={empty}
    class="mt-2 min-h-11 rounded-md bg-action px-5 font-semibold text-on-action hover:bg-action-hover disabled:opacity-60 aria-disabled:opacity-60">{score ? 'Try again' : 'Check'}</button
  >
  <div role="status" aria-atomic="true">
    {#if score}
      <div class="mt-3 text-sm" data-testid="feedback">
        <p class="font-semibold {score.result === 'correct' ? 'text-success' : 'text-error'}">
          {score.result === 'correct' ? '✓ Right' : score.result === 'accent' ? 'Almost: check the accents' : score.got ? 'Partly right' : 'Not right'}
        </p>{' '}
        {#if score.result !== 'correct'}<p class="mt-1">Right answer: <span lang="hu" class="font-semibold">{score.right}</span></p>{' '}{/if}
        <p class="mt-1"><Explanation text={question.explanation} /></p>{' '}
        <p class="mt-1 text-text-muted">
          Checked in:
          <!-- Orca announces the whole line. Suppress separate live updates for its links. -->
          {#each question.sources as source, i}{i ? ', ' : ' '}<a href={source.url} rel="external" aria-live="off" class="text-action underline">{source.title}</a>{/each}
        </p>
      </div>
    {/if}
  </div>
</article>
