<script module lang="ts">
  // Starting one clip stops the one that is playing.
  let sounding: HTMLAudioElement | undefined;
</script>

<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import * as env from '$app/env/public';
  import { voice, forVoice, withBase } from '#lib/voice.ts';
  import { savedHere } from '#lib/offline/status.ts';
  import AudioFailed from './AudioFailed.svelte';
  // compact: icon only, for tables with dozens of buttons; the area to touch is 44 px, larger than what shows
  // oneVoice: play this very file, whichever voice the visitor chose
  let { src, label = $t('Play audio'), compact = false, oneVoice = false, onFail }: { src: string; label?: string; compact?: boolean; oneVoice?: boolean; onFail?: () => void } = $props();
  let audio: HTMLAudioElement | undefined = $state();
  let playing = $state(false);
  let failed = $state(false);
  // The spoken name starts with the visible text, so voice control finds the button (WCAG 2.5.3).
  const text = $derived(playing ? $t('playing') : $t('play'));

  function fail() {
    failed = true; // loud, not silent
    onFail?.();
  }

  async function play() {
    if (!audio) return;
    try {
      audio.currentTime = 0;
      await audio.play();
    } catch (e) {
      // AbortError: a voice change swapped the file before it started. Nothing failed.
      if ((e as Error).name !== 'AbortError') fail();
    }
  }
</script>

<audio
  bind:this={audio}
  src={withBase(oneVoice ? src : forVoice(src, $voice), env.PUBLIC_AUDIO_BASE_URL)}
  crossorigin={$savedHere ? 'anonymous' : undefined}
  preload="none"
  onplay={() => {
    if (sounding !== audio) sounding?.pause();
    sounding = audio;
    playing = true;
  }}
  onended={() => (playing = false)}
  onpause={() => (playing = false)}
  onemptied={() => (playing = false)}
  onerror={fail}
></audio>
{#if failed}
  <AudioFailed />
{:else}
  <button
    lang={$t.own}
    onclick={play}
    class="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-action-line px-2 text-action motion-safe:transition-colors {playing
      ? 'bg-action-line text-action-hover'
      : 'bg-action-tint hover:bg-action-line hover:text-action-hover'} {compact ? "relative shrink-0 after:absolute after:-inset-[7px] after:content-['']" : 'max-md:min-h-11'}"
    aria-label={compact ? label : `${text}: ${label}`}
    title={label}
    type="button"
  >
    <span>{playing ? '🔊' : '🔉'}</span>
    {#if !compact}<span class="text-xs font-semibold">{text}</span>{/if}
  </button>
{/if}
