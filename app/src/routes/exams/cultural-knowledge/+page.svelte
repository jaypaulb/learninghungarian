<script lang="ts">
  import { ABOUT_PAGES } from '$lib/exams/about';
  import { CHECKED_NAME } from '$lib/exams/labels';
  import Readers from '$lib/exams/Readers.svelte';
  import Meta from '$lib/seo/Meta.svelte';

  let { data } = $props();
  const about = ABOUT_PAGES.find((p) => p.slug === 'cultural-knowledge')!;
</script>

<Meta
  title="Study for the cultural knowledge exam · Magyarul"
  description="The six topics of the Hungarian cultural knowledge exam for residence cards: easy readers in Hungarian, the words you need and a practice quiz each."
  path="/exams/cultural-knowledge"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams" class="text-sm text-action hover:underline">&larr; Exams</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{about.title} <span lang="hu" class="font-normal">· Kulturális ismereti vizsga</span></h1>
  <p class="mt-2 text-sm text-text-muted" data-testid="checked">
    Last checked {CHECKED_NAME}. This page is a study aid, not legal advice. Check the official page before you apply.
  </p>

  {#each about.sections.slice(0, 2) as section}
    <section class="mt-6">
      <h2 class="text-lg font-semibold text-text-strong">{section.heading}</h2>
      {#each section.statements as statement}<p class="mt-2 leading-relaxed">{statement.text}</p>{/each}
    </section>
  {/each}
  <p class="mt-4"><a href="/exams/about/cultural-knowledge" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Applying, cost and resits</a></p>

  <section class="mt-6 rounded-lg border border-line bg-card p-4">
    <h2 class="font-semibold text-text-strong">Official sources</h2>
    <ul class="mt-2 space-y-1 text-sm">
      {#each about.links as [label, url]}<li><a href={url} rel="external" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{label}</a></li>{/each}
    </ul>
  </section>

  <h2 class="mt-10 text-xl font-bold text-text-strong">The six topics</h2>
  <ol class="mt-3 space-y-4">
    {#each data.topics as topic, i (topic.id)}
      <li class="rounded-xl bg-card p-4 shadow-md" data-topic={topic.id}>
        <h3 class="font-semibold text-text-strong">{i + 1}. {topic.title.en} <span lang="hu" class="font-normal">· {topic.title.hu}</span></h3>
        {#if topic.readers.length}<Readers readers={topic.readers} />{/if}
        <p class="mt-2">
          <a href="/exams/cultural-knowledge/{topic.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline">{topic.words} words<span class="sr-only">: {topic.title.en}</span></a> ·
          <a href="/exams/cultural-knowledge/{topic.id}/quiz" class="inline-flex min-h-11 items-center font-semibold text-action underline">Practice quiz<span class="sr-only">: {topic.title.en}</span></a>
        </p>
      </li>
    {/each}
  </ol>

  {#if data.mocks.length}
    <h2 id="mocks" class="mt-10 text-xl font-bold text-text-strong">Mock exams</h2>
    <p class="mt-2">
      Each has 12 questions, two on each topic, in Hungarian only: 60 minutes, 30 points, and 16 points pass. The official
      question types and points per question are not published, so the ones here are our own. You need an account to sit one.
    </p>
    <ul class="mt-3 space-y-1" data-testid="mocks">
      {#each data.mocks as mock (mock.id)}
        <li><a href="/exams/{mock.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline">{mock.title}</a></li>
      {/each}
    </ul>
  {/if}
</main>
