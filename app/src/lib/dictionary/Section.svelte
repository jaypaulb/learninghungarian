<!-- One word of a spelling: a part of speech with its meanings, forms, examples and where the course has it. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import type { WordSection } from '$lib/server/dict/page';
  import { entryPath, partOfSpeech } from '$lib/word/entry';
  import WordActions from '$lib/word/WordActions.svelte';
  import Examples from './Examples.svelte';
  import Forms from './Forms.svelte';
  import HeadwordAudio from './HeadwordAudio.svelte';
  import Links from './Links.svelte';

  let { section }: { section: WordSection } = $props();

  // The learner's own state of the word is known in the browser only: WordActions keeps it per page.
  let mounted = $state(false);
  onMount(() => void (mounted = true));
</script>

<section aria-labelledby={section.pos} class="mt-6 rounded-xl bg-card p-4 shadow-md md:p-6" data-testid="word-section">
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
    <h2 id={section.pos} class="text-lg font-semibold text-text-strong">
      <span lang="hu">{section.lemma}</span> <span class="font-normal text-text-muted">{partOfSpeech(section.pos)}</span>
    </h2>
    {#if section.ipa}<span class="text-text-muted"><span class="sr-only">Pronunciation: </span>{section.ipa}</span>{/if}
    {#if section.audio}<HeadwordAudio word={section.lemma} audio={section.audio} />{/if}
    {#if section.level}
      <span class="text-sm">
        <span class="rounded-full bg-info-tint px-2 py-0.5 text-xs font-semibold text-info-strong">Level {section.level}</span>
        <span class="text-xs text-text-muted">our estimate</span>
      </span>
    {/if}
  </div>

  {#if section.formOf}
    <p class="mt-2">
      A form of {#each section.formOf as word, i}{i ? ', ' : ''}<a href={entryPath(word)} lang="hu" class="font-semibold text-action underline">{word}</a>{/each}.
    </p>
  {/if}

  {#if section.glosses.length}
    <ol class="mt-3 list-decimal space-y-1 pl-6 text-text-strong" data-testid="meanings">
      {#each section.glosses as gloss}<li>{gloss}</li>{/each}
    </ol>
  {:else}
    <p class="mt-3">We have no meaning for this word.</p>
  {/if}

  {#if mounted && $page.data.user && !section.formOf}
    <div class="mt-4 space-y-2 text-sm"><WordActions entryId={section.id} hasMeaning={section.glosses.length > 0} /></div>
  {/if}

  <Forms pos={section.pos} />

  {#if section.examples.length}
    <section aria-labelledby="{section.pos}-examples" class="mt-5">
      <h3 id="{section.pos}-examples" class="font-semibold text-text-strong">Examples</h3>
      <Examples examples={section.examples} lemma={section.lemma} />
    </section>
  {/if}

  <Links id="{section.pos}-grammar" title="How its endings work" links={section.grammar.map((t) => ({ href: `/grammar/${t.id}`, text: t.title }))} />
  <Links id="{section.pos}-lessons" title="Taught in" links={section.lessons.map((l) => ({ href: `/learn/${l.id}`, text: l.title }))} />

  <p class="mt-5 text-xs text-text-muted">
    <a href={section.sourceUrl} class="text-action underline">Dictionary data from Wiktionary</a>,
    <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license" class="text-action underline">CC BY-SA</a>
  </p>
</section>
