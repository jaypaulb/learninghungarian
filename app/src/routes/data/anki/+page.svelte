<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  import { COURSE_NOTICE } from '#lib/content/notice.ts';
  import { COURSE_LEVELS, LEVELS } from '#lib/placement.ts';
</script>

<Meta title="Hungarian flashcards for Anki · Magyarul" path="/data/anki"
  description="Download A1 to C1 Hungarian vocabulary decks as plain text and learn how to import them into Anki." />

{#snippet downloads(course: boolean)}
  <ul class="mt-3 flex flex-wrap gap-2">
    {#each course ? COURSE_LEVELS : LEVELS as level}
      <li><a href="/data/anki/{course ? 'course-' : ''}{level}.txt" download
        class="inline-flex min-h-11 items-center rounded-md border border-action px-4 font-semibold text-action hover:bg-action-tint">
        {level}<span class="sr-only"> {course ? 'course' : 'dictionary'} deck</span>
      </a></li>
    {/each}
  </ul>
{/snippet}

<main class="mx-auto max-w-3xl px-4 py-6 leading-relaxed md:px-8">
  <a href="/data" class="inline-flex min-h-11 items-center text-action underline">← All downloads</a>
  <h1 class="text-2xl font-bold text-text-strong">Hungarian flashcards for Anki</h1>
  <p class="mt-2">Choose a level to download a text file. You can study these cards without sound.</p>

  <h2 class="mt-6 text-lg font-semibold">Dictionary decks</h2>
  <p>Words by estimated level, with English meanings, parts of speech and examples where available. “Suggested match” means a computer linked the example to the word and may have picked a different meaning.</p>
  {@render downloads(false)}
  <p class="mt-3 text-sm text-text-muted">Wiktionary via kaikki.org and FrequencyWords (OpenSubtitles) ·
    <a class="text-action underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
    Tatoeba examples and translations credit each author under
    <a class="text-action underline" href="https://creativecommons.org/licenses/by/2.0/fr/">CC BY 2.0 FR</a> or
    <a class="text-action underline" href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>.</p>

  <h2 class="mt-6 text-lg font-semibold">Course decks</h2>
  <p>Vocabulary cards in lesson order. Filter by lesson ID in Anki’s tag list. C1 has a course deck only: the dictionary’s levels end at B2.</p>
  {@render downloads(true)}
  <p class="mt-3 text-sm text-text-muted">{COURSE_NOTICE}</p>

  <h2 class="mt-8 text-lg font-semibold">Import a deck in Anki</h2>
  <ol class="mt-3 list-decimal space-y-3 pl-5 marker:font-semibold">
    <li>Save one of the files above. Open Anki on your computer (version 2.1.54 or later).</li>
    <li>Choose <strong>File → Import</strong> and open the downloaded .txt file.</li>
    <li>Check the deck name and the <strong>Basic</strong> note type. The separator should be Tab and HTML should be off.</li>
    <li>Check that Front shows Hungarian and Back shows English. Tags should use column 3, the lesson ID for
      course cards or the part of speech for dictionary cards. Basic skips dictionary columns 4–6 (example,
      translation and credit). To keep all six, choose a note type with six fields, clear the Tags mapping
      and map each column to its own field.</li>
    <li>Choose how to handle duplicates, then select <strong>Import</strong>. Anki checks the first field.
      Import as new notes to keep different meanings of the same word on your first import.</li>
  </ol>
  <a class="mt-3 inline-flex min-h-11 items-center text-action underline" href="https://docs.ankiweb.net/manual/importing/text-files">Anki manual on text imports</a>
</main>
