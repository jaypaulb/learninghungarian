<script lang="ts">
  import Section from '#lib/dictionary/Section.svelte';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import { entryPath } from '#lib/word/entry.ts';
  import KeyboardSwitch from '#lib/word/KeyboardSwitch.svelte';
  import { remember } from '#lib/word/WordActions.svelte';

  let { data } = $props();
  const lemma = $derived(data.sections[0].lemma);
  const meaning = $derived(data.sections.find((s) => s.glosses.length)?.glosses[0]);
  $effect(() => {
    if (data.learner) remember(data.learner);
  });
</script>

<Meta
  title="{lemma}: meaning, forms and examples"
  description={meaning ? `${lemma} in English: ${meaning}` : `${lemma} in the Hungarian–English dictionary.`}
  path={entryPath(lemma)}
  noindex={!data.sections.some((s) => s.indexable)}
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/dictionary" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Dictionary</a>
  <h1 lang="hu" class="mt-1 text-2xl font-bold text-action">{lemma}</h1>

  <!-- another word's page starts afresh: no open popover or half-written report carries over -->
  {#key lemma}
    {#if data.sections.some((s) => s.examples.length)}<div class="mt-2"><KeyboardSwitch /></div>{/if}
    {#each data.sections as section (section.id)}<Section {section} />{/each}

    {#if data.user}
      <FeedbackForm context="About the dictionary page {entryPath(lemma)}: " />
    {:else}
      <p class="mt-8 text-sm text-text-muted">
        Found a mistake? <a href="/login" class="font-semibold text-action underline">Sign in</a> to suggest a correction.
      </p>
    {/if}
  {/key}
</main>
