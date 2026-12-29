<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  import { page } from '$app/state';
  import { DESTINATIONS } from '#lib/features.ts';
  const area = $derived(DESTINATIONS.find((d) => d.href === page.url.pathname));
</script>

<Meta title="{area?.label} · Magyarul" description="This part of the course is not built yet." path={page.url.pathname} noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">{area?.label} <span lang="hu" class="font-normal text-text-muted">{area?.hu}</span></h1>
  <p class="mt-3">This part of the course is not built yet. The lessons are ready now.</p>
  <p class="mt-6">
    <a href="/learn" class="inline-block rounded-md bg-action px-5 py-3 text-base font-semibold text-on-action hover:bg-action-hover">Go to the lessons</a>
  </p>
</main>
