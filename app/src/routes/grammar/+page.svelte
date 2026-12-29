<script lang="ts">
  import Endings from '#lib/content/Endings.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  let { data } = $props();

  let query = $state('');
  // Without accents, so that "tobbes" finds "többes".
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const found = $derived(data.topics.filter((t) => fold(t.title).includes(fold(query.trim()))));
  const levels = $derived(Object.entries(Object.groupBy(found, (t) => t.level)));
</script>

<Meta
  title="Hungarian grammar · Magyarul"
  description="Hungarian grammar explained in plain English, one point per page: a table, examples you can hear and practice on each. A1 to B2, free."
  path="/grammar"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Grammar <span lang="hu" class="font-normal text-text-muted">Nyelvtan</span></h1>
  <p class="mt-2 leading-relaxed">One point to a page: what it means, how it looks, and a short drill to try it.</p>

  <label for="grammar-search" class="mt-6 block text-sm font-semibold">Search by title</label>
  <input
    id="grammar-search"
    type="search"
    autocomplete="off"
    maxlength="100"
    bind:value={query}
    class="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 text-text-strong"
  />
  <p role="status" class="mt-1 text-sm text-text-muted">{query.trim() ? `${found.length} ${found.length === 1 ? 'page' : 'pages'} found` : ''}</p>

  {#each levels as [level, topics] (level)}
    <section aria-labelledby={level} class="mt-6">
      <h2 id={level} class="text-lg font-semibold text-text-strong">{level}</h2>
      <ul class="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">
        {#each topics ?? [] as topic (topic.id)}
          <li class="px-5 py-3">
            <a href="/grammar/{topic.id}" class="inline-flex min-h-11 items-center font-semibold text-action hover:underline"><Endings text={topic.title} /></a>
            {#if topic.status === 'draft'}<span class="ml-2 rounded-full bg-warning-tint px-2 py-0.5 text-xs text-warning-strong">draft</span>{/if}
            <p class="text-sm text-text-muted"><Endings text={topic.summary} /></p>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    {#if data.topics.length === 0}<p class="mt-6">There are no grammar pages yet.</p>{/if}
  {/each}
</main>
