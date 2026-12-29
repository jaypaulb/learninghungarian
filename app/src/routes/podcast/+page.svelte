<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  import StatusBadge from '#lib/content/StatusBadge.svelte';
  let { data } = $props();
</script>

<Meta title="Story podcast · Magyarul" description="Subscribe to short Hungarian stories in your podcast app. Choose a voice and follow the text as you listen." path="/podcast" />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Story podcast</h1>
  <p class="mt-2">Listen to short Hungarian stories in your podcast app. Each episode has a pause between sentences so you can repeat what you hear.</p>

  <h2 class="mt-6 text-lg font-semibold">How to subscribe</h2>
  <ol class="mt-2 list-decimal space-y-2 pl-5">
    <li>Press and hold a voice link below, or right-click it, and choose <strong>Copy link</strong>.</li>
    <li>In your podcast app, choose <strong>Add by URL</strong> or <strong>Follow by RSS</strong>.</li>
    <li>Paste the link and choose <strong>Follow</strong>.</li>
  </ol>

  <ul class="mt-5 divide-y divide-line rounded-xl border border-line bg-card">
    {#each data.feeds as feed}
      <li class="flex flex-wrap items-center justify-between gap-2 p-3">
        <span class="font-semibold">{feed.label}</span>
        <div class="flex gap-2">
          {#each [['Female', feed.female], ['Male', feed.male]] as [voice, href]}
            <a {href} data-sveltekit-reload type="application/rss+xml" class="rounded-md border border-action-line px-3 py-3 text-sm font-semibold text-action underline hover:bg-action-tint">
              {voice}<span class="sr-only"> voice, {feed.label}</span>
            </a>
          {/each}
        </div>
      </li>
    {/each}
  </ul>
  {#if data.read}
    <p class="mt-5">To read along, open the story link in an episode or <a class="font-semibold text-action underline" href="/read">browse the story library</a>.</p>
  {/if}
  <div class="mt-6"><StatusBadge status="reviewed" /></div>
  <p class="mt-2 text-sm text-text-muted">{data.rights}</p>
</main>
