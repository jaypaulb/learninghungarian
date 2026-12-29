<!--
  Plays a story, one clip for each sentence, in a bar fixed to the bottom of the page. The reader shows
  what is in `audio`: which sentence is current, which of its words is being said (only for a clip whose
  words have been timed), which clips failed and which have been heard.

  One <audio> element plays everything. Browsers let an element that a tap has started go on to its next
  clip by itself, but may refuse a new element.
-->
<script module lang="ts">
  import { forVoice, voice, withBase, type Voice } from '$lib/voice';

  export type StoryAudio = {
    current: number; // the sentence that plays, or that Play starts from; -1 for none
    playing: boolean; // also during the pause between two sentences
    word: number; // the token of the current sentence that is being said; -1 for none, also without word times
    failed: Record<number, true>;
    heard: Record<number, true>; // played to the end, or could not be played
  };
  export const silent = (): StoryAudio => ({ current: -1, playing: false, word: -1, failed: {}, heard: {} });

  const PAUSE = 300; // ms between two sentences
  const SPEEDS = [0.75, 1];
  const VOICES: [Voice, string][] = [['f', 'Female'], ['m', 'Male']];
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { env } from '$env/dynamic/public';
  import { savedHere } from '$lib/offline/status';
  import type { Times } from '$lib/server/stories/timings';
  import { spokenAt } from './timings';
  import PlayIcon from './PlayIcon.svelte';

  // oneVoice: each line plays in its speaker's voice, whichever the visitor chose
  let { sentences, audio = $bindable(), ready, oneVoice = false }: { sentences: { sid: string; audioUrl: string | null; times?: Times }[]; audio: StoryAudio; ready: boolean; oneVoice?: boolean } = $props();

  let player: HTMLAudioElement;
  let speed = $state(1);
  let chosen: Voice = 'f';
  let through = true; // on to the next sentence at the end of this one
  let loaded = -1; // the sentence whose clip the element holds, in the chosen voice
  let inBothVoices = true; // until the chosen voice turns out to lack this clip
  let timer: ReturnType<typeof setTimeout> | undefined;
  let upcoming: HTMLAudioElement | undefined; // only fetches the next clip
  let times: number[] | undefined; // of the words in the loaded clip
  let timed: string | undefined; // the clip's own path, while it is asked for by its take
  const untimed = new Set<string>(); // clips whose timed take could not be had
  let frame = 0;

  const next = $derived(sentences.findIndex((s, i) => i > audio.current && s.audioUrl));
  const previous = $derived(sentences.findLastIndex((s, i) => i < audio.current && s.audioUrl));

  // A timed clip is asked for by its take, from the site itself: see $lib/offline/take.
  const clipOf = (index: number) => {
    const stored = sentences[index].audioUrl!;
    const path = inBothVoices ? forVoice(stored, chosen) : stored;
    const [, voice, file] = path.match(/\/audio\/(\w+)\/(\w+\.mp3)$/) ?? [];
    const found = untimed.has(path) ? undefined : sentences[index].times?.[voice as keyof Times];
    return found
      ? { src: `/audio/take/${found.take}/${voice}/${file}`, path, times: found.ms }
      : { src: withBase(path, env.PUBLIC_AUDIO_BASE_URL), path, times: undefined };
  };

  function goTo(index: number) {
    clearTimeout(timer);
    audio.current = index;
    audio.word = -1;
    loaded = -1;
    document.getElementById(sentences[index].sid)?.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    });
  }

  function start(index: number) {
    goTo(index);
    delete audio.failed[index];
    audio.playing = true;
    inBothVoices = !oneVoice;
    load();
    if (through && next >= 0) {
      upcoming = new Audio();
      upcoming.crossOrigin = player.crossOrigin;
      upcoming.src = clipOf(next).src;
    }
  }

  function load() {
    loaded = audio.current;
    const clip = clipOf(loaded);
    times = clip.times;
    timed = times && clip.path;
    audio.word = -1;
    player.src = clip.src;
    // A new clip starts at the default speed.
    player.defaultPlaybackRate = player.playbackRate = speed;
    play();
  }

  /** Marks the word at the player's place, at every frame while it plays: `timeupdate` comes too seldom. */
  function follow() {
    cancelAnimationFrame(frame);
    audio.word = loaded === audio.current ? spokenAt(times, player.currentTime) : -1;
    if (times && !player.paused) frame = requestAnimationFrame(follow);
  }

  // A clip that cannot be loaded is reported by the element's error event, and AbortError only means that another took its place.
  const play = () => player.play().catch((e) => e.name === 'NotAllowedError' && (audio.playing = false));

  /** Goes on where it was paused, or from the current sentence, or from the first. */
  function resume() {
    through = true;
    if (loaded >= 0 && loaded === audio.current && !player.ended && !player.error) play();
    else start(audio.current < 0 ? next : audio.current);
  }

  function pause() {
    clearTimeout(timer);
    audio.playing = false;
    player.pause();
  }

  /** Plays one sentence and stops, or pauses it if it is playing. */
  export function toggle(index: number) {
    if (audio.playing && audio.current === index) return pause();
    through = false;
    start(index);
  }

  function step(index: number) {
    if (index < 0) return;
    if (!audio.playing) return goTo(index);
    through = true;
    start(index);
  }

  function done() {
    audio.heard[audio.current] = true;
    audio.word = -1;
    if (through && next >= 0) {
      goTo(next);
      if (audio.playing) timer = setTimeout(() => start(audio.current), PAUSE);
      return;
    }
    audio.playing = false;
    if (through) audio.current = -1; // Play starts the story again
  }

  function fail() {
    // Paused while it was loading: Play asks for it again, and only then is it another voice's turn, or the next sentence's.
    if (!audio.playing || loaded !== audio.current) return;
    // The timed take is not to be had: the clip as it is now, without marks.
    if (timed) {
      untimed.add(timed);
      return load();
    }
    // The stored address always exists; the other voice may not.
    if (inBothVoices && forVoice(sentences[loaded].audioUrl!, chosen) !== sentences[loaded].audioUrl) {
      inBothVoices = false;
      return load();
    }
    audio.failed[loaded] = true;
    done();
  }

  // The other voice says the current sentence from its start; between two sentences the next one has it anyway.
  const stopListening = voice.subscribe((v) => {
    chosen = v;
    if (loaded < 0 || oneVoice) return;
    if (audio.playing) start(audio.current);
    else loaded = -1;
  });
  onDestroy(() => {
    stopListening();
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame); // this also runs on the server, which has no frames
  });

  const round = 'grid h-11 w-11 place-items-center rounded-full disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-40';
</script>

<!-- Headphones and media keys also play and pause. -->
<audio
  bind:this={player}
  crossorigin={$savedHere ? 'anonymous' : undefined}
  onplay={() => (loaded === audio.current ? (audio.playing = true) : resume())}
  onpause={() => player.paused && !player.ended && loaded === audio.current && (audio.playing = false)}
  onplaying={follow}
  ontimeupdate={follow}
  onended={done}
  onerror={fail}
></audio>

{#snippet choice(label: string, options: { text: string; name?: string; on: boolean; choose: () => void }[])}
  <div role="group" aria-label={label} class="flex rounded-md border border-action-line text-xs font-semibold">
    {#each options as { text, name, on, choose }}
      <button
        type="button"
        class="min-h-11 min-w-11 px-2 text-text-muted hover:bg-action-tint aria-pressed:bg-action aria-pressed:text-on-action"
        disabled={!ready}
        aria-pressed={on}
        aria-label={name}
        title={name}
        onclick={choose}>{text}</button
      >
    {/each}
  </div>
{/snippet}

<!-- First in the reading order, so that the keyboard reaches it before the story. -->
<section
  aria-label="Listen to the story"
  data-story-player
  class="fixed inset-x-0 bottom-[calc(3.5rem+1px)] z-10 border-t border-line bg-card md:bottom-0"
>
  <div class="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2 md:px-8">
    <div class="flex items-center gap-1 text-action">
      <button type="button" class="{round} hover:bg-action-tint" disabled={!ready} aria-disabled={previous < 0} aria-label="Previous sentence" title="Previous sentence" onclick={() => step(previous)}>
        <PlayIcon name="previous" />
      </button>
      <button
        type="button"
        class="{round} bg-action text-on-action hover:bg-action-hover"
        disabled={!ready}
        aria-label={audio.playing ? 'Pause' : 'Play the story'}
        title={audio.playing ? 'Pause' : 'Play the story'}
        onclick={() => (audio.playing ? pause() : resume())}
      >
        <PlayIcon name={audio.playing ? 'pause' : 'play'} />
      </button>
      <button type="button" class="{round} hover:bg-action-tint" disabled={!ready} aria-disabled={next < 0} aria-label="Next sentence" title="Next sentence" onclick={() => step(next)}>
        <PlayIcon name="next" />
      </button>
    </div>
    {@render choice('Speed', SPEEDS.map((n) => ({ text: `${n}×`, on: speed === n, choose: () => (speed = player.playbackRate = n) })))}
    <!-- The header's switch again. A component for both would be one more file for every page to load. -->
    {#if !oneVoice}{@render choice('Speaker voice', VOICES.map(([v, text]) => ({ text, name: `${text} voice`, on: $voice === v, choose: () => voice.set(v) })))}
    {:else}<p class="text-xs text-text-muted">In a dialogue each speaker keeps their own voice.</p>{/if}
  </div>
  <!-- Names the sentence only while paused: at each one that plays it would talk over the story. -->
  <p role="status" class="sr-only">{audio.playing ? 'Playing' : audio.current >= 0 ? `Sentence ${audio.current + 1} of ${sentences.length}, paused` : ''}</p>
</section>
