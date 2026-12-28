<script lang="ts">
  import StatusBadge from '$lib/content/StatusBadge.svelte';
  import Meta from '$lib/seo/Meta.svelte';
  let { data } = $props();
</script>

<Meta
  title="Hungarian stories · Magyarul"
  description="Short Hungarian stories for learners, A1 to B2, with English under every word or on tap. Free."
  path="/read"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Read <span lang="hu" class="font-normal text-text-muted">Olvasás</span></h1>
  <p class="mt-2 leading-relaxed">Short stories with help for every word. The help steps back as you get to know the words.</p>
  {#if data.stories.length}
    <ul class="mt-6 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">
      {#each data.stories as story (story.id)}
        <li class="px-5 py-3">
          <a href="/read/{story.id}" lang="hu" class="inline-flex min-h-11 items-center font-semibold text-action hover:underline">{story.title}</a>
          <p class="flex flex-wrap items-center gap-2 text-sm text-text-muted">
            <span>{story.titleEn}</span> <span>{story.level}</span> <span>about {story.minutes} min</span> <StatusBadge status={story.status} />
          </p>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="mt-6">There are no stories yet.</p>
  {/if}
</main>
