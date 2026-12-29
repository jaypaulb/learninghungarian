<script lang="ts">
  import ExamNotice from '#lib/exams/ExamNotice.svelte';
  import LateNotice from '#lib/exams/LateNotice.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import { page } from '$app/state';
  import { minutesLabel } from '#lib/engine/exam-rules.ts';
  import { EXAM_NOTES } from '#lib/exams/labels.ts';
  import ExamSection from '#lib/exams/ExamSection.svelte';
  import { RUN_TEXT } from '#lib/exams/run-text.ts';
  import SectionList from '#lib/exams/SectionList.svelte';
  import { TRACKS, trackOf } from '#lib/exams/tracks.ts';
  import SpeakingSection from '#lib/exams/SpeakingSection.svelte';

  let { data } = $props();
  // The exams with a track are only in Hungarian, so their mocks are too while they are sat.
  const track = $derived(trackOf(data.paper.exam));
  const hungarian = $derived(!!track && !!data.attempt?.running);
  const title = $derived(track && hungarian ? TRACKS[track].mockHu : data.paper.title);
  // Svelte writes document.title and forbids attributes on <title>.
  $effect(() => {
    if (!hungarian) return;
    const element = document.querySelector('title');
    element?.setAttribute('lang', 'hu');
    return () => element?.removeAttribute('lang');
  });
  const next = $derived(data.sections.find((s) => s.id === data.attempt?.sectionId));
  const hasWriting = $derived(data.sections.some((s) => s.kind === 'writing'));
</script>

<Meta title="{hungarian ? title : `${title}: exam`} · Magyarul" description={hungarian ? 'Próbavizsga időkorláttal.' : 'A timed mock exam.'} path="/exams/{data.paper.id}/run" noindex />

<main lang={hungarian ? 'hu' : undefined} class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams/{data.paper.id}" class="text-sm text-action hover:underline">&larr; {hungarian ? 'A vizsgáról' : 'About this exam'}</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{title}</h1>

  <LateNotice text={RUN_TEXT[hungarian ? 'hu' : 'en']} />

  {#if data.attempt?.running}
    {#if next?.kind === 'writing'}
      <p class="mt-4 rounded-lg bg-info-tint p-3 text-sm text-info-strong" data-testid="writing-marking">
        {data.attempt.aiNotice
          ? 'When the exam is over, your texts are sent to an AI provider to be scored, so leave out anything private.'
          : 'Your texts are not sent to an AI. You get a self-check list and a model answer for each.'}
      </p>
    {/if}
    <div class="mt-4">
      {#key data.attempt.sectionId}
        {const running = $derived(data.attempt.running)}
        {#if running.talk}
          <SpeakingSection
            examId={data.paper.id}
            attemptId={data.attempt.id}
            accountId={page.data.user!.id}
            section={running.section}
            remainingMs={running.remainingMs}
            talk={running.talk}
          />
        {:else}
          <ExamSection examId={data.paper.id} attemptId={data.attempt.id} accountId={page.data.user!.id} {...running} lang={hungarian ? 'hu' : undefined} />
        {/if}
      {/key}
    </div>
  {:else}
    <p class="mt-2 text-sm text-text-muted">{EXAM_NOTES[data.paper.exam]}</p>
    <SectionList sections={data.sections} rules={data.rules} writingAi={data.writingAi} />
    <h2 class="mt-6 text-lg font-semibold text-text-strong">While you sit it</h2>
    <ul class="mt-2 list-disc space-y-1 pl-5">
      <li>Each section has its own countdown. Once started it keeps running, also if you close the page.</li>
      <li>At zero the section is handed in as it stands. A finished section cannot be opened again.</li>
      <li>Answers are saved as you give them. You see which were right only at the end.</li>
      <li>A recording can be played only the number of times shown next to it.</li>
      <li>In this mock a short answer scores only with its accents right.</li>
      {#if hasWriting}<li>Writing is typed here, without a dictionary. The real ECL writing module allows a printed general one (<a href="https://eclexam.eu/exam-regulation/" rel="external" class="text-action underline">ECL exam regulations</a>).</li>{/if}
    </ul>
    <form method="POST" action={data.attempt ? '?/begin' : '?/start'} class="mt-6">
      {#if data.attempt}<input type="hidden" name="sectionId" value={data.attempt.sectionId} />{/if}
      <!-- Says that the notice about the AI was on this page: without it no text is sent to one. -->
      {#if data.writingAi}<input type="hidden" name="ai" value="1" />{/if}
      <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">
        {data.attempt ? `Start “${next!.title}” (${minutesLabel(next!.minutes)})` : 'Start the exam'}
      </button>
    </form>
  {/if}
  {#if hungarian}
    <p class="mt-8 text-sm text-text-muted">Ez gyakorlás, nem a hivatalos vizsga.</p>
  {:else}
    <ExamNotice kinds={[data.paper.exam]} />
  {/if}
</main>
