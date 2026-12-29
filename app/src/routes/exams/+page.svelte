<script lang="ts">
  import ExamNotice from '#lib/exams/ExamNotice.svelte';
  import { TRACKS } from '#lib/exams/tracks.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import { EXAM_NAMES, EXAM_NOTES, STATUS_LABELS } from '#lib/exams/labels.ts';

  let { data } = $props();
  const kinds = $derived(
    (['cultural', 'citizenship', 'ecl'] as const)
      .map((kind) => ({ kind, papers: data.exams.filter((e) => e.exam === kind) }))
      .filter((k) => k.papers.length)
  );
</script>

<Meta title="Mock exams · Magyarul" description="Timed Hungarian mock exams: practise with a clock and a pass rule, then see every answer explained." path="/exams" />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Mock exams <span lang="hu" class="font-normal">· Vizsgák</span></h1>
  <p class="mt-2">Practise against the clock, then see every answer explained.</p>
  <ul class="mt-3 space-y-1">
    <li><a href="/exams/about/which-exam" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Which exam do I need?</a></li>
    {#each data.tracks as slug}
      <li><a href="/exams/{slug}" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Study for the {TRACKS[slug].name}</a></li>
    {/each}
    <li><a href="/exams/plan" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Plan for your exam date</a> (signed in)</li>
  </ul>

  {#each kinds as { kind, papers }}
    <section class="mt-8">
      <h2 class="text-lg font-semibold text-text-strong">{EXAM_NAMES[kind]}</h2>
      <p class="mt-1 text-sm text-text-muted">{EXAM_NOTES[kind]}</p>
      <ul class="mt-3 space-y-3">
        {#each papers as paper}
          <li class="rounded-lg border border-line bg-card p-4">
            <a href="/exams/{paper.id}" class="max-md:inline-flex max-md:min-h-11 max-md:items-center font-semibold text-action hover:underline">{paper.title}</a>
            <p class="mt-1 text-sm text-text-muted">
              {#if paper.level}<span class="mr-2">Level {paper.level}</span>{/if}
              <span class="rounded-full bg-info-tint px-2 py-0.5 text-xs text-info-strong">{STATUS_LABELS[paper.status]}</span>
            </p>
            {#if paper.description}<p class="mt-1 text-sm">{paper.description}</p>{/if}
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <p class="mt-8">No mock exams yet.</p>
  {/each}
  <ExamNotice kinds={kinds.map((k) => k.kind)} />
</main>
