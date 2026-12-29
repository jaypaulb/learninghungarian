<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  import { COURSE_NOTICE } from '#lib/content/notice.ts';
  const link = 'inline-flex min-h-11 items-center font-semibold text-action underline';
</script>

<Meta title="Open data and course downloads · Magyarul" path="/data"
  description="Download Hungarian word levels, example sentences with translations, grammar levels and course skills, or get text decks for Anki." />

<main class="mx-auto max-w-3xl px-4 py-8 leading-relaxed md:px-8">
  <h1 class="text-2xl font-bold text-text-strong">Open data and course downloads</h1>
  <a class={link} href="/data/anki">Get flashcards for Anki →</a>

  <h2 class="mt-5 text-lg font-semibold">Open data</h2>
  <p>Dictionary data comes from Wiktionary via kaikki.org under CC BY-SA. Files derived from it keep that licence.</p>
  <ul class="mt-2 divide-y divide-line">
    <li class="pb-4">
      <a class={link} href="/data/levels.tsv" download>levels.tsv</a>
      <p>Words, parts of speech, frequency ranks and our estimates of when to learn each word.
        A blank level means we only have a rank.</p>
      <p class="mt-1 text-sm text-text-muted">Magyarul, FrequencyWords (OpenSubtitles) and Wiktionary ·
        <a class="text-action underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></p>
    </li>
    <li class="py-2">
      <a class={link} href="/data/examples.tsv" download>examples.tsv</a>
      <p>Hungarian sentences and English translations from Tatoeba. Each line credits both authors.</p>
      <p class="mt-1 text-sm text-text-muted">Each text keeps its own terms ·
        <a class="text-action underline" href="https://creativecommons.org/licenses/by/2.0/fr/">CC BY 2.0 FR</a> or
        <a class="text-action underline" href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a></p>
    </li>
  </ul>

  <h2 class="mt-6 text-lg font-semibold">Course guides</h2>
  <p class="text-sm text-text-muted">{COURSE_NOTICE}</p>
  <ul class="mt-2 divide-y divide-line">
    <li class="pb-3"><a class={link} href="/data/grammar-levels.yaml" download>grammar-levels.yaml</a>
      <p>When each grammatical form appears in the course and which lesson introduces it.</p></li>
    <li class="py-1"><a class={link} href="/data/skills.yaml" download>skills.yaml</a>
      <p>The skills our exercises practise, with levels and lesson IDs.</p></li>
  </ul>
  <a class="{link} mt-4" href="/credits">All sources and credits</a>
</main>
