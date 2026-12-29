<script lang="ts">
  import { page } from '$app/state';
  import StatusBadge from '#lib/content/StatusBadge.svelte';
  import { address, LENGTHS, SERIES, STRETCH_BELOW, type Filters } from '#lib/read/library.ts';
  import Meta from '#lib/seo/Meta.svelte';
  let { data } = $props();

  const STATE = { new: 'Not started', started: 'Started', finished: 'Finished' };

  // The stories come in order, so grouping keeps it.
  const levels = $derived(
    [...Map.groupBy(data.stories, (s) => s.level)].map(([level, stories]) => ({ level, shelves: [...Map.groupBy(stories, (s) => s.series)] }))
  );
  const filtered = $derived(Object.values(data.filters).some(Boolean));

  const rows = $derived<{ label: string; key: keyof Filters; choices: [Filters[keyof Filters], string][] }[]>([
    { label: 'Level', key: 'level', choices: data.levels.map((l) => [l, l]) },
    { label: 'Series', key: 'series', choices: data.series.map((s) => [s, SERIES[s]]) },
    { label: 'Length', key: 'max', choices: LENGTHS.map((m) => [m, `up to ${m} min`]) }
  ]);
</script>

<Meta
  title="Hungarian stories · Magyarul"
  description="Short Hungarian stories for learners, A1 to B2, with English under every word or on tap. Free."
  path="/read"
  jsonLd={data.listed.length
    ? {
        '@type': 'ItemList',
        itemListElement: data.listed.map((s, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          item: {
            '@type': 'Course',
            name: s.title,
            description: `A Hungarian story at level ${s.level}: ${s.titleEn}`,
            url: new URL(`/read/${s.id}`, page.url.origin).href,
            inLanguage: 'hu',
            educationalLevel: s.level,
            isAccessibleForFree: true,
            provider: { '@type': 'Organization', name: 'Magyarul', url: page.url.origin }
          }
        }))
      }
    : undefined}
/>

{#snippet details(story: (typeof data.stories)[number])}
  <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
    <span>about {story.minutes} min</span>
    <StatusBadge status={story.status} />
    {#if story.state}<span class={story.state === 'finished' ? 'font-semibold text-success' : ''}>{STATE[story.state]}</span>{/if}
  </p>
  {#if story.known !== null}
    <p class="text-sm text-text">
      You know {story.known}% of the words
      {#if story.known < STRETCH_BELOW}<span class="ml-2 rounded-full bg-warning-tint px-2 py-0.5 text-xs text-warning-strong">A stretch for now</span>{/if}
    </p>
  {/if}
{/snippet}

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Read <span lang="hu" class="font-normal text-text-muted">Olvasás</span></h1>
  <p class="mt-2 leading-relaxed">Short stories with help for every word. The help steps back as you get to know the words.</p>
  {#if data.paste}
    <p><a href="/read/paste" class="inline-flex min-h-11 items-center text-sm font-semibold text-action underline">Read your own text</a></p>
  {/if}

  {#if data.next}
    <section class="mt-6 rounded-xl border border-action-line bg-card p-5 shadow-md" aria-labelledby="start-here" data-testid="start-here">
      <h2 id="start-here" class="text-sm font-semibold text-text-muted">Start here · {data.next.level}</h2>
      <a href="/read/{data.next.id}" lang="hu" class="mt-1 inline-flex min-h-11 items-center text-lg font-semibold text-action hover:underline">{data.next.title}</a>
      <p class="text-text">{data.next.titleEn}</p>
      {@render details(data.next)}
    </section>
  {/if}

  {#if data.levels.length}
    <nav class="mt-6 space-y-2" aria-label="Filter the stories">
      {#each rows as row (row.key)}
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="w-14 text-text-muted">{row.label}</span>
          {#each [[null, 'All'] as const, ...row.choices] as [value, label] (label)}
            {const on = $derived(data.filters[row.key] === value)}
            <a
              href={address({ ...data.filters, [row.key]: value })}
              aria-current={on ? 'true' : undefined}
              data-sveltekit-noscroll
              class="inline-flex min-h-11 items-center rounded-full border px-3 {on
                ? 'border-action bg-action font-semibold text-on-action'
                : 'border-action-line bg-card text-action hover:bg-action-tint'}">{label}</a
            >
          {/each}
        </div>
      {/each}
    </nav>
  {/if}

  {#each levels as { level, shelves } (level)}
    <section class="mt-8">
      <h2 class="text-xl font-bold text-text-strong">{level}</h2>
      {#each shelves as [series, stories] (series)}
        <h3 class="mt-3 text-sm font-semibold text-text-muted">{SERIES[series]}</h3>
        <ul class="mt-2 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">
          {#each stories as story (story.id)}
            <li class="px-5 py-3">
              <a href="/read/{story.id}" lang="hu" class="inline-flex min-h-11 items-center font-semibold text-action hover:underline">{story.title}</a>
              <p class="text-sm text-text">{story.titleEn}</p>
              {@render details(story)}
            </li>
          {/each}
        </ul>
      {/each}
    </section>
  {:else}
    <p class="mt-6">
      {#if filtered}No story fits these filters. <a href="/read" class="font-semibold text-action underline">Show all stories</a>.{:else}There are no stories yet.{/if}
    </p>
  {/each}
</main>
