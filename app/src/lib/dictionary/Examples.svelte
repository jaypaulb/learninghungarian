<!-- Example sentences of a word. The licence asks for the whole credit beside every one, in both languages. -->
<script lang="ts">
  import { page } from '$app/state';
  import AudioButton from '#lib/engine/components/AudioButton.svelte';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import type { WordSection } from '#lib/server/dict/page.ts';
  import { entryPath } from '#lib/word/entry.ts';
  import HuText from '#lib/word/HuText.svelte';
  import SentenceCredit from './SentenceCredit.svelte';

  let { examples, lemma }: { examples: WordSection['examples']; lemma: string } = $props();
</script>

{#if examples.some((e) => !e.certain)}
  <p class="mt-1 text-sm text-text-muted" data-testid="suggested">
    A computer matched these sentences to the word. One may show another meaning, or a word spelled the same.
  </p>
{/if}
<ul class="mt-2 divide-y divide-line">
  {#each examples as example, i (example.id)}
    <li class="py-3" data-testid="example">
      <p lang="hu" class="font-semibold text-text-strong"><HuText text={example.hu} /></p>
      <p class="italic text-text">{example.en}</p>
      {#if i === 0 && example.audio}<p class="mt-1"><AudioButton src={example.audio} label="Hear the example" /></p>{/if}
      <SentenceCredit {example} />
      {#if page.data.user}
        <FeedbackForm small label="Report this sentence" context="About the example {example.sourceUrl} on {entryPath(lemma)}: " />
      {/if}
    </li>
  {/each}
</ul>
{#if !page.data.user}
  <p class="text-sm text-text-muted">
    Volunteers wrote these sentences. Is one wrong or unsuitable? <a href="/login" class="font-semibold text-action underline">Sign in</a> to report it.
  </p>
{/if}
