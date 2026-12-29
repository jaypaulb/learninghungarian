<script lang="ts">
  import { untrack } from 'svelte';
  import type { Snapshot } from './$types';
  import SearchBox from '#lib/dictionary/SearchBox.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import { entryPath } from '#lib/word/entry.ts';

  let { data } = $props();
  let query = $state(untrack(() => data.q));

  // Back from a word's page, the search is as it was left.
  export const snapshot: Snapshot<string> = { capture: () => query, restore: (value) => (query = value) };
</script>

<Meta
  title="Hungarian–English dictionary · Magyarul"
  description="Look up a Hungarian word by any of its forms, with or without accents, or search in English. Meanings, levels and example sentences, free."
  path="/dictionary"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Dictionary <span lang="hu" class="font-normal text-text-muted">Szótár</span></h1>
  <p class="mb-6 mt-2 leading-relaxed">
    Type a word as you met it, with its endings and with or without accents, or an English word.
    For verbs only, use the <a href="/conjugate" class="text-action underline">verb conjugator</a>.
  </p>

  <SearchBox bind:value={query} found={data.results}>
    {#if data.starters.length}
      <section aria-labelledby="starters" class="mt-4">
        <h2 id="starters" class="text-lg font-semibold text-text-strong">Words to start with</h2>
        <p class="text-sm text-text-muted">The {data.starters.length} commonest words of level A1.</p>
        <ul class="mt-2 grid gap-x-6 rounded-xl bg-card px-5 py-2 shadow-md sm:grid-cols-2">
          {#each data.starters as word (word.lemma)}
            <li>
              <a href={entryPath(word.lemma)} class="flex min-h-11 items-center gap-2 hover:bg-action-tint">
                <span lang="hu" class="shrink-0 font-bold text-action">{word.lemma}</span>
                <span class="min-w-0 truncate text-sm">{word.gloss}</span>
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {:else}
      <p class="mt-4">The dictionary has no words yet.</p>
    {/if}
  </SearchBox>
</main>
