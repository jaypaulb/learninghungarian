<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';

  let { data } = $props();
  const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
</script>

<Meta title="Changelog · Magyarul" description="What’s new in Magyarul, from lessons and reviews to reading and listening practice." path="/changelog" />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Changelog</h1>
  <div class="mt-5 divide-y divide-line">
    {#each data.changelog as entry (entry.release)}
      <article id="release-{entry.release}" class="py-5 first:pt-0">
        <time datetime={entry.date} class="text-sm text-text-muted">{date.format(Date.parse(entry.date))}</time>
        <h2 class="mt-1 text-lg font-semibold text-text-strong">
          <a href="#release-{entry.release}" class="hover:underline">{entry.title}</a>
        </h2>
        <ul class="mt-2 list-disc space-y-1 pl-5 marker:text-action">
          {#each entry.points as point}<li>{point}</li>{/each}
        </ul>
      </article>
    {/each}
  </div>
</main>
