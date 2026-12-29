<!-- A headword's clip. A recording is credited wherever it plays (docs/licences.md). -->
<script lang="ts">
  import AudioButton from '#lib/engine/components/AudioButton.svelte';
  import type { HeadwordClip } from '#lib/server/dict/media.ts';
  import { licenceUrl } from '#lib/word/licence.ts';

  let { word, audio }: { word: string; audio: HeadwordClip } = $props();
</script>

<span class="flex flex-wrap items-center gap-2">
  <AudioButton src={audio.src} label="Hear {word}" />
  {#if audio.credit}
    {const c = $derived(audio.credit)}
    <span class="text-xs text-text-muted" data-testid="recording-credit">
      Recording: <a href={c.sourceUrl} class="underline">{c.author}</a>,
      {#if licenceUrl(c.licence)}<a href={licenceUrl(c.licence)} rel="license" class="underline">{c.licence}</a>{:else}{c.licence}{/if}
    </span>
  {/if}
</span>
