<script lang="ts">
  import { untrack } from 'svelte';
  import type { Snapshot } from './$types';
  import ConjugationRule from '#lib/dictionary/ConjugationRule.svelte';
  import SearchBox from '#lib/dictionary/SearchBox.svelte';
  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();
  let query = $state(untrack(() => data.q));

  // Back from a verb's page, the search is as it was left.
  export const snapshot: Snapshot<string> = { capture: () => query, restore: (value) => (query = value) };
</script>

<Meta
  title="Hungarian verb conjugator: both conjugations, explained"
  description="Find a Hungarian verb by any of its forms or in English, and see its indefinite and definite endings side by side, with the rule for choosing."
  path="/conjugate"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/dictionary" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Dictionary</a>
  <h1 class="mt-1 text-2xl font-bold text-action">Verb conjugator</h1>
  <p class="mt-2 leading-relaxed">Type a verb as you met it, with or without accents, or in English. Its page has the tables of its forms.</p>
  <div class="mt-6"><SearchBox bind:value={query} found={data.results} verbs><ConjugationRule /></SearchBox></div>
</main>
