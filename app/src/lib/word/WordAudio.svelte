<script lang="ts">
  import AudioButton from '#lib/engine/components/AudioButton.svelte';
  import type { WordMedia } from '#lib/server/dict/media.ts';
  import HeadwordAudio from '#lib/dictionary/HeadwordAudio.svelte';

  // A word's recording and first example, each with its credit wherever it plays (docs/licences.md).
  let { word, media }: { word: string; media: WordMedia } = $props();
  const link = 'underline';
</script>

{#if media.audio}<HeadwordAudio {word} audio={media.audio} />{/if}
{#if media.example}
  {const e = $derived(media.example)}
  <div class="space-y-1 border-l-2 border-line pl-2" data-testid="example">
    <p class="text-text-strong"><span lang="hu">{e.hu}</span></p>
    {#if e.audio}<p><AudioButton src={e.audio} label="Hear the example" /></p>{/if}
    <p>{e.en}</p>
    <p class="text-xs text-text-muted">
      <a href={e.sourceUrl} class={link}>{e.author}</a> (<a href={e.licenceUrl} class={link}>{e.licence}</a>), translation
      <a href={e.enSourceUrl} class={link}>{e.enAuthor}</a> (<a href={e.enLicenceUrl} class={link}>{e.enLicence}</a>), Tatoeba
    </p>
  </div>
{/if}
