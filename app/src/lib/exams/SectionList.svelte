<script lang="ts">
  // What the paper holds and how it is passed, before it is sat.
  import { minutesLabel, points, type outline, type PassRule } from '#lib/engine/exam-rules.ts';

  let {
    sections,
    rules,
    writingAi
  }: { sections: (ReturnType<typeof outline>[number] & { done?: boolean })[]; rules: PassRule[]; writingAi?: boolean } = $props();
</script>

<h2 class="mt-6 text-lg font-semibold text-text-strong">Sections</h2>
<ol class="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
  {#each sections as s}
    <li class="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
      <span class="font-semibold">{s.title}{s.done ? ' (done)' : ''}</span>
      <span class="text-sm text-text-muted">
        {minutesLabel(s.minutes)} · {points(s.points)} points
      </span>
    </li>
  {/each}
</ol>

<h2 class="mt-6 text-lg font-semibold text-text-strong">How it is passed</h2>
<ul class="mt-2 list-disc space-y-1 pl-5">
  {#each rules as rule}<li>{rule.label}</li>{/each}
</ul>
{#if sections.some((s) => s.kind === 'speaking')}
  <p class="mt-2 text-sm text-text-muted">
    Speaking is commented on by an AI, from a written transcript, only while the AI is switched on. Otherwise it is
    practice and is left out of the score.
  </p>
{/if}
{#if sections.some((s) => s.kind === 'writing')}
  <p class="mt-2 text-sm text-text-muted" data-testid="writing-before">
    {writingAi
      ? 'Writing: when the exam is over, your texts are sent to an AI provider and scored on the exam’s published criteria, so leave out anything private.'
      : 'Writing: AI marking is switched off, so this section is not scored. You write under the clock, then check your texts yourself against a list and a model answer, and the pass rules are applied to the other sections only.'}
  </p>
{/if}
