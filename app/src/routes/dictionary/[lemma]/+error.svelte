<script lang="ts">
  import { page } from '$app/stores';
  import SearchBox from '$lib/dictionary/SearchBox.svelte';
  import Meta from '$lib/seo/Meta.svelte';

  const missing = $derived($page.status === 404);
  const word = $derived(($page.params.lemma ?? '').slice(0, 100));
</script>

<Meta title="{missing ? 'Word not found' : $page.status} · Magyarul" description="The Hungarian–English dictionary." path="/dictionary" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/dictionary" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Dictionary</a>
  <h1 class="mt-1 text-2xl font-bold text-action">
    {#if missing}<span lang="hu">Ismeretlen szó</span> (unknown word){:else}Something went wrong{/if}
  </h1>
  {#if missing}
    <p class="mb-6 mt-2 leading-relaxed">
      We have no page for <span lang="hu" class="font-semibold">{word}</span>. It may be a form of another word, or one our dictionary does not have.
    </p>
    {#key word}<SearchBox value={word} />{/key}
  {:else}
    <p class="mt-2">It’s on our side. Try again in a moment.</p>
  {/if}
</main>
