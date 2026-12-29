<script lang="ts">
  import { ABOUT_PAGES } from '$lib/exams/about';
  import { CHECKED_NAME, RECHECKED_NAME } from '$lib/exams/labels';
  import Meta from '$lib/seo/Meta.svelte';

  let { data } = $props();
  const about = $derived(data.about);
</script>

{#snippet links(list: [string, string][])}
  <ul class="mt-2 space-y-1 text-sm">
    {#each list as [label, url]}
      <li><a href={url} rel="external" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{label}</a></li>
    {/each}
  </ul>
{/snippet}

<Meta title="{about.title} · Magyarul" description={about.description} path="/exams/about/{about.slug}" />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">{about.title}</h1>
  <p class="mt-2 text-sm text-text-muted" data-testid="checked">Last checked {['ecl', 'origo', 'citizenship'].includes(about.slug) ? RECHECKED_NAME : CHECKED_NAME}. This page is a study aid, not legal advice.</p>

  {#each about.sections as section}
    <section class="mt-8">
      <h2 class="text-lg font-semibold text-text-strong">{section.heading}</h2>
      {#each section.statements as statement}<p class="mt-2 leading-relaxed">{statement.text}</p>{/each}
      {#if section.links}{@render links(section.links)}{/if}
    </section>
  {/each}

  {#if about.slug === 'cultural-knowledge'}
    <p class="mt-8"><a href="/exams/cultural-knowledge" class="max-md:inline-flex max-md:min-h-11 max-md:items-center font-semibold text-action underline">Study the six topics</a></p>
  {/if}

  <section class="mt-8 rounded-lg border border-line bg-card p-4">
    <h2 class="font-semibold text-text-strong">Official sources</h2>
    <p class="mt-1 text-sm text-text-muted">Rules change, so check the official pages.</p>
    {@render links(about.links)}
  </section>

  <nav aria-label="Exam pages" class="mt-8 text-sm">
    <ul class="space-y-1">
      {#each ABOUT_PAGES.filter((p) => p.slug !== about.slug) as other}
        <li><a href="/exams/about/{other.slug}" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{other.title}</a></li>
      {/each}
      <li><a href="/exams/plan" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Plan for your exam date</a></li>
    </ul>
  </nav>
</main>
