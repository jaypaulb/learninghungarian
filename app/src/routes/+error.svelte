<script lang="ts">
  import { page } from '$app/stores';
</script>

<svelte:head><title>{$page.status} · Magyarul</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-16 md:px-8">
  <h1 class="text-2xl font-bold text-action">
    {#if $page.status === 404}<span lang="hu">Nem találjuk</span> (We can’t find that page){:else}Something went wrong{/if}
  </h1>
  <p class="mt-3 text-text">
    {$page.status === 404
      ? 'The link may be old or mistyped. The curriculum has every lesson.'
      : 'It’s on our side. Try again in a moment; your progress is saved as you go.'}
  </p>
  <p class="mt-6">
    <a href="/learn" class="rounded-md bg-action px-5 py-3 text-base font-semibold text-on-action hover:bg-action-hover">Go to the curriculum</a>
  </p>
</main>
