<script lang="ts">
  import LateNotice from '$lib/exams/LateNotice.svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import { page } from '$app/stores';
  import { minutesLabel } from '$lib/engine/exam-rules';
  import { EXAM_NOTES } from '$lib/exams/labels';
  import ExamSection from '$lib/exams/ExamSection.svelte';
  import SectionList from '$lib/exams/SectionList.svelte';
  import SpeakingSection from '$lib/exams/SpeakingSection.svelte';

  let { data } = $props();
  const next = $derived(data.sections.find((s) => s.id === data.attempt?.sectionId));
</script>

<Meta title="{data.paper.title}: exam · Magyarul" description="A timed mock exam." path="/exams/{data.paper.id}/run" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams/{data.paper.id}" class="text-sm text-action hover:underline">&larr; About this exam</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{data.paper.title}</h1>

  <LateNotice />

  {#if data.attempt?.running}
    <div class="mt-4">
      {#key data.attempt.sectionId}
        {@const running = data.attempt.running}
        {#if running.talk}
          <!-- Keyed: if the AI goes off in mid-stage, the page starts over as self-practice. -->
          {#key running.talk.ai}
            <SpeakingSection
              examId={data.paper.id}
              attemptId={data.attempt.id}
              accountId={$page.data.user!.id}
              section={running.section}
              remainingMs={running.remainingMs}
              talk={running.talk}
            />
          {/key}
        {:else}
          <ExamSection examId={data.paper.id} attemptId={data.attempt.id} accountId={$page.data.user!.id} {...running} />
        {/if}
      {/key}
    </div>
  {:else}
    <p class="mt-2 text-sm text-text-muted">{EXAM_NOTES[data.paper.exam]}</p>
    <SectionList sections={data.sections} rules={data.rules} />
    <h2 class="mt-6 text-lg font-semibold text-text-strong">While you sit it</h2>
    <ul class="mt-2 list-disc space-y-1 pl-5">
      <li>Each section has its own countdown. Once started it keeps running, also if you close the page.</li>
      <li>At zero the section is handed in as it stands. A finished section cannot be opened again.</li>
      <li>Answers are saved as you give them. You see which were right only at the end.</li>
      <li>A recording can be played only the number of times shown next to it.</li>
      <li>In this mock a written answer scores only with its accents right.</li>
    </ul>
    {#if data.sections.some((s) => s.available)}
      <form method="POST" action={data.attempt ? '?/begin' : '?/start'} class="mt-6">
        {#if data.attempt}<input type="hidden" name="sectionId" value={data.attempt.sectionId} />{/if}
        <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">
          {data.attempt ? `Start “${next!.title}” (${minutesLabel(next!.minutes)})` : 'Start the exam'}
        </button>
      </form>
    {:else}
      <p class="mt-6">No part of this exam is available yet.</p>
    {/if}
  {/if}
</main>
