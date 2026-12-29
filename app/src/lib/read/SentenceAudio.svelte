<!--
  The clip of one sentence, and after it the learner's own recording if there is one. One <audio>
  element plays both: browsers let an element that a tap has started go on by itself, but may refuse
  a second one. Use it inside {#key sentence}.
-->
<script lang="ts">
  import * as env from '$app/env/public';
  import AudioFailed from '#lib/engine/components/AudioFailed.svelte';
  import { savedHere } from '#lib/offline/status.ts';
  import { forVoice, voice, withBase } from '#lib/voice.ts';
  import PlayIcon from './PlayIcon.svelte';

  // oneVoice: play this very clip, whichever voice the visitor chose
  let { src, own = null, speed = $bindable(1), oneVoice = false }: { src: string; own?: string | null; speed?: number; oneVoice?: boolean } = $props();

  let player: HTMLAudioElement;
  let playing = $state(false);
  let failed = $state(false);
  let then: string | null = null; // played when the model ends
  let model = false; // the element holds the model's clip
  let stored = false; // the chosen voice lacks this clip, so the stored one plays

  function load(url: string) {
    player.src = url;
    player.defaultPlaybackRate = player.playbackRate = model ? speed : 1;
    // A clip that cannot be loaded is reported by the error event; AbortError only means another took its place.
    player.play().catch((e) => e.name === 'NotAllowedError' && (playing = false));
  }

  function playModel(after: string | null) {
    then = after;
    model = true;
    failed = false;
    playing = true;
    load(withBase(stored || oneVoice ? src : forVoice(src, $voice), env.PUBLIC_AUDIO_BASE_URL));
  }

  function playOwn() {
    then = null;
    model = false;
    playing = true;
    load(own!);
  }

  export function stop() {
    then = null;
    playing = false;
    player.pause();
  }

  function ended() {
    if (then) {
      model = false;
      load(then);
      then = null;
    } else playing = false;
  }

  function error() {
    if (model && !stored && !oneVoice && forVoice(src, $voice) !== src) {
      stored = true;
      return playModel(then);
    }
    playing = false;
    if (model) failed = true;
  }

  const primary = 'flex min-h-11 items-center gap-2 rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover';
  const secondary = 'min-h-11 rounded-md border border-action-line bg-card px-4 text-sm font-semibold text-action hover:bg-action-tint';
</script>

<audio bind:this={player} crossorigin={$savedHere ? 'anonymous' : undefined} onended={ended} onerror={error}></audio>
<div class="flex flex-wrap items-center gap-2">
  <button type="button" class={primary} onclick={() => (playing ? stop() : playModel(null))}>
    <PlayIcon name={playing ? 'pause' : 'play'} />
    {playing ? 'Stop' : 'Play the sentence'}
  </button>
  <div role="group" aria-label="Speed" class="flex overflow-hidden rounded-md border border-action-line text-xs font-semibold">
    {#each [0.75, 1] as n}
      <button
        type="button"
        class="min-h-11 min-w-11 px-2 text-text-muted hover:bg-action-tint aria-pressed:bg-action aria-pressed:text-on-action"
        aria-pressed={speed === n}
        onclick={() => {
          speed = n;
          if (model) player.playbackRate = n;
        }}>{n}×</button
      >
    {/each}
  </div>
  {#if failed}<AudioFailed />{/if}
  {#if own}
    <button type="button" class={secondary} onclick={() => playModel(own)}>Play both</button>
    <button type="button" class={secondary} onclick={playOwn}>Play my recording</button>
  {/if}
</div>
