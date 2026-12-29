<script lang="ts">
  import ExamNotice from '#lib/exams/ExamNotice.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import { points } from '#lib/engine/exam-rules.ts';
  import { EXAM_NAMES, EXAM_NOTES, STATUS_LABELS } from '#lib/exams/labels.ts';
  import SectionList from '#lib/exams/SectionList.svelte';

  let { data } = $props();
  const open = $derived(data.attempts.some((a) => !a.finished));
  const when = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<Meta
  title="{data.paper.title} · Magyarul"
  description={data.paper.description ?? `${EXAM_NAMES[data.paper.exam]}: ${data.paper.title}`}
  path="/exams/{data.paper.id}"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams" class="text-sm text-action hover:underline">&larr; All mock exams</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{data.paper.title}</h1>
  <p class="mt-1 text-sm text-text-muted">
    {EXAM_NAMES[data.paper.exam]}{data.paper.level ? `, level ${data.paper.level}` : ''}
    <span class="ml-2 rounded-full bg-info-tint px-2 py-0.5 text-xs text-info-strong">{STATUS_LABELS[data.paper.status]}</span>
  </p>
  {#if data.paper.description}<p class="mt-2">{data.paper.description}</p>{/if}
  <p class="mt-2 text-sm text-text-muted">{EXAM_NOTES[data.paper.exam]}</p>

  <SectionList sections={data.sections} rules={data.rules} writingAi={data.writingAi} />

  <p class="mt-6">
    <!-- A full load: the run page counts time from when the server answered. -->
    <a data-sveltekit-reload href={data.signedIn ? `/exams/${data.paper.id}/run` : '/login'} class="inline-flex min-h-11 items-center rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">
      {!data.signedIn ? 'Sign in to sit this exam' : open ? 'Carry on with your attempt' : 'Sit this exam'}
    </a>
  </p>

  {#if data.attempts.some((a) => a.finished)}
    <h2 class="mt-8 text-lg font-semibold text-text-strong">Your past attempts</h2>
    <ul class="mt-2 divide-y divide-line rounded-lg border border-line bg-card" data-testid="past-attempts">
      {#each data.attempts.filter((a) => a.finished) as a}
        <li class="px-4 py-3">
          <a href="/exams/{data.paper.id}/results/{a.id}" class="font-semibold text-action hover:underline">
            {when(a.startedAt)}: {a.max ? `${points(a.got)} of ${points(a.max)} points` : 'practice, not scored'}
          </a>
          {#if a.verdicts.length && !a.speakingEstimate}
            <p class="text-sm text-text-muted">
              Passed {a.verdicts.filter((v) => v.passed).length} of {a.verdicts.length}
              {a.verdicts.length === 1 ? 'pass rule' : 'pass rules'}
            </p>
          {/if}
          {#if a.estimated.length}<p class="text-sm text-text-muted">{a.estimated.join(', ')} was scored by an AI model.</p>{/if}
          {#if a.notScored.length}<p class="text-sm text-text-muted">{a.notScored.join(', ')} was not scored and is left out.</p>{/if}
        </li>
      {/each}
    </ul>
  {/if}

  <ExamNotice kinds={[data.paper.exam]} />
</main>
