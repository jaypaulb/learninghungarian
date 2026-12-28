<script lang="ts">
  import AudioButton from '$lib/engine/components/AudioButton.svelte';
  import type { WordMedia } from '$lib/server/dict/media';
  import { licenceUrl } from './licence';

  // A word's recording and first example, each with its credit wherever it plays (docs/licences.md).
  let { word, media }: { word: string; media: WordMedia } = $props();
  const link = 'underline';
</script>

{#if media.audio}
  <p class="flex flex-wrap items-center gap-2">
    <AudioButton src={media.audio.src} label="Hear {word}" />
    {#if media.audio.credit}
      {@const c = media.audio.credit}
      <span class="text-xs text-text-muted" data-testid="recording-credit">
        Recording: <a href={c.sourceUrl} class={link}>{c.author}</a>,
        {#if licenceUrl(c.licence)}<a href={licenceUrl(c.licence)} class={link}>{c.licence}</a>{:else}{c.licence}{/if}
      </span>
    {/if}
  </p>
{/if}
{#if media.example}
  {@const e = media.example}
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
