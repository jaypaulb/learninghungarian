<script lang="ts">
  import { t } from '$lib/i18n';
  import { page } from '$app/stores';
</script>

<svelte:head><title>{$page.status} · Magyarul</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-16 md:px-8">
  <h1 class="text-2xl font-bold text-teal-700">
    {#if $page.status === 404}<span lang="hu">Nem találjuk</span> ({$t('We can’t find that page')}){:else}{$t('Something went wrong')}{/if}
  </h1>
  <p class="mt-3 text-slate-700">
    {$page.status === 404
      ? $t('The link may be old or mistyped. The curriculum has every lesson.')
      : $t('It’s on our side. Try again in a moment; your progress is saved as you go.')}
  </p>
  <p class="mt-6">
    <a href="/learn" class="rounded-md bg-teal-700 px-5 py-3 text-base font-semibold text-white hover:bg-teal-800">{$t('Go to the curriculum')}</a>
  </p>
</main>
