<script lang="ts">
  // A speaking section after the exam: the marks if there are any, what was said, and our own answers.
  import { ORAL_ACCURACY, points, SPEAKING_CRITERIA, speakingPoints, type Section, type Talk } from '#lib/engine/exam-rules.ts';
  import { SPEAKERS, STAGES } from './labels';

  let { section, talk, canMark, problem }: { section: Section; talk?: Talk; canMark: boolean; problem?: string } = $props();
  const stages = $derived(section.payload.stages ?? []);
  const lines = $derived(talk?.lines ?? []);
  let sending = $state(false);
  $effect(() => {
    if (problem) sending = false;
  });
</script>

<h2 class="mt-8 text-lg font-semibold text-text-strong">{section.title}</h2>

{#if talk?.marks}
  <div class="mt-3 rounded-lg border border-line bg-card p-4" data-testid="speaking-marks">
    <p class="font-semibold text-text-strong">
      An AI's estimate from the written transcript: {points(speakingPoints(section.points, talk.marks))} of {points(section.points)} points.
    </p>
    <p class="mt-1 text-sm text-text-muted">
      This is not an official mark or a prediction of your result, and it can be wrong. ECL marks speaking on five criteria;
      four can be judged from text, so the points are scaled to those four.
    </p>
    <dl class="mt-3 space-y-2">
      {#each SPEAKING_CRITERIA as c}
        <div>
          <dt class="font-semibold">{c.name} (<span lang="hu">{c.hu}</span>): {talk.marks[c.id].score} of 5</dt>
          <dd class="text-sm">{talk.marks[c.id].why}</dd>
        </div>
      {/each}
      <div data-testid="not-assessed">
        <dt class="font-semibold">{ORAL_ACCURACY.name} (<span lang="hu">{ORAL_ACCURACY.hu}</span>): not assessed</dt>
        <dd class="text-sm">Pronunciation and fluency cannot be judged from text.</dd>
      </div>
    </dl>
  </div>
{:else}
  <div class="mt-3 rounded-lg bg-warning-tint p-4 text-warning-strong" data-testid="speaking-unmarked">
    <p class="font-semibold">Not scored, and left out of your score.</p>
    {#if canMark}
      <p class="mt-1 text-sm">An AI can read what you typed or corrected and comment on it. It is not an official mark.</p>
      <form method="POST" action="?/mark" class="mt-2" onsubmit={() => (sending = true)}>
        <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover disabled:opacity-40" disabled={sending}>
          {sending ? 'Preparing feedback…' : 'Get feedback on your speaking'}
        </button>
      </form>
    {:else}
      <p class="mt-1 text-sm">
        A part is marked only when the AI examiner is switched on and you typed, or corrected, something after the warm-up.
      </p>
    {/if}
    {#if problem}<p class="mt-2 text-sm text-error" role="alert">{problem}</p>{/if}
  </div>
  <h3 class="mt-4 font-semibold">Check yourself</h3>
  <ul class="mt-1 list-disc space-y-1 pl-5">
    {#each [...SPEAKING_CRITERIA, ORAL_ACCURACY] as c}<li><strong>{c.name}</strong> (<span lang="hu">{c.hu}</span>): {c.ask}</li>{/each}
  </ul>
{/if}

{#each stages as stage, i}
  <article class="mt-4 rounded-lg border border-line bg-card p-4" data-stage={stage.kind}>
    <h3 class="font-semibold">{STAGES[stage.kind].name}</h3>
    {#if lines.some((l) => l.stage === i)}
      <ul class="mt-2 space-y-1">
        <li><strong>{SPEAKERS.examiner}:</strong> <span lang="hu">{stage.prompts[0]}</span></li>
        {#each lines.filter((l) => l.stage === i) as line}
          <li>
            <strong>{SPEAKERS[line.role]}{line.spoken ? ' (as heard)' : ''}:</strong> <span lang="hu">{line.text}</span>
          </li>
        {/each}
      </ul>
    {:else}
      <ul class="mt-2 list-disc pl-5">
        {#each stage.prompts as prompt}<li lang="hu">{prompt}</li>{/each}
      </ul>
    {/if}
    <h4 class="mt-3 text-sm font-semibold">A sample answer</h4>
    {#each stage.samples as sample}<p class="mt-1 text-sm" lang="hu">{sample}</p>{/each}
  </article>
{/each}
