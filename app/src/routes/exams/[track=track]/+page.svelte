<script lang="ts">
  import { ABOUT_PAGES } from '#lib/exams/about.ts';
  import { CHECKED_NAME } from '#lib/exams/labels.ts';
  import { TRACKS } from '#lib/exams/tracks.ts';
  import Readers from '#lib/exams/Readers.svelte';
  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();
  const track = $derived(TRACKS[data.track]);
  const about = $derived(ABOUT_PAGES.find((p) => p.slug === data.track)!);
  // The published pairs of oral questions (docs/exams/citizenship.md, Z4).
  const PAIRS = 'https://kormanyhivatalok.hu/sites/default/files/2026-02/alkotmanyos-alapismeretek-vizsga-tetelsor.pdf';
</script>

<Meta
  title="Study for the {track.name} · Magyarul"
  description={track.description}
  path="/exams/{data.track}"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams" class="text-sm text-action hover:underline">&larr; Exams</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{about.title} <span lang="hu" class="font-normal">· {track.hu}</span></h1>
  <p class="mt-2 text-sm text-text-muted" data-testid="checked">
    Last checked {CHECKED_NAME}. This page is a study aid, not legal advice. Check the official page before you apply.
  </p>

  {#each about.sections.slice(0, 2) as section}
    <section class="mt-6">
      <h2 class="text-lg font-semibold text-text-strong">{section.heading}</h2>
      {#each section.statements as statement}<p class="mt-2 leading-relaxed">{statement.text}</p>{/each}
    </section>
  {/each}
  <p class="mt-4"><a href="/exams/about/{data.track}" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Applying, cost and resits</a></p>

  <section class="mt-6 rounded-lg border border-line bg-card p-4">
    <h2 class="font-semibold text-text-strong">Official sources</h2>
    <ul class="mt-2 space-y-1 text-sm">
      {#each about.links as [label, url]}<li><a href={url} rel="external" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{label}</a></li>{/each}
    </ul>
  </section>

  <h2 class="mt-10 text-xl font-bold text-text-strong">The {track.count} topics</h2>
  <ol class="mt-3 space-y-4">
    {#each data.topics as topic, i (topic.id)}
      <li class="rounded-xl bg-card p-4 shadow-md" data-topic={topic.id}>
        <h3 class="font-semibold text-text-strong">{i + 1}. {topic.title.en} <span lang="hu" class="font-normal">· {topic.title.hu}</span></h3>
        {#if topic.readers.length}<Readers readers={topic.readers} />{/if}
        <p class="mt-2">
          <a href="/exams/{data.track}/{topic.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline">{topic.words} words<span class="sr-only">: {topic.title.en}</span></a> ·
          <a href="/exams/{data.track}/{topic.id}/quiz" class="inline-flex min-h-11 items-center font-semibold text-action underline">Practice quiz<span class="sr-only">: {topic.title.en}</span></a>
        </p>
      </li>
    {/each}
  </ol>

  {#if data.oral.length}
    <h2 id="oral" class="mt-10 text-xl font-bold text-text-strong">The oral part</h2>
    <p class="mt-2">
      The office publishes <a href={PAIRS} rel="external" class="text-action underline">20 pairs of questions (in Hungarian)</a>. These practice
      conversations cover all 20, two pairs in each, asked in our own words. How the pairs are given out on the day is not published.
    </p>
    <ul class="mt-3 space-y-1" data-testid="oral">
      {#each data.oral as talk (talk.id)}
        <li><a href="/speak/{talk.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline">{talk.title}</a></li>
      {/each}
    </ul>
  {/if}

  {#if data.mocks.length}
    <h2 id="mocks" class="mt-10 text-xl font-bold text-text-strong">Mock exams</h2>
    <p class="mt-2">
      {track.mocks} You need an account to sit one.
    </p>
    <ul class="mt-3 space-y-1" data-testid="mocks">
      {#each data.mocks as mock (mock.id)}
        <li><a href="/exams/{mock.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline">{mock.title}</a></li>
      {/each}
    </ul>
  {/if}
</main>
