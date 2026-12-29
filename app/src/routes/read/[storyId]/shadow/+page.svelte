<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import SentenceAudio from '#lib/read/SentenceAudio.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import { startRecording, type Recording } from '#lib/speech/record.ts';

  let { data } = $props();
  const story = $derived(data.story);

  let index = $state(0);
  let speed = $state(1);
  let phase = $state<'idle' | 'starting' | 'recording'>('idle');
  let mine = $state<string | null>(null); // an address in this browser's memory; the recording is never sent
  let failure = $state('');
  let ready = $state(false);
  let audio = $state<SentenceAudio>();
  let recording: Recording | null = null;
  let turn = 0; // goes up when a recording still to come is no longer wanted

  const sentence = $derived(story.sentences[index]);
  const total = $derived(story.sentences.length);
  onMount(() => (ready = true));

  function drop() {
    turn++;
    recording?.cancel();
    recording = null;
    if (mine) URL.revokeObjectURL(mine);
    mine = null;
    phase = 'idle';
    failure = '';
  }
  onDestroy(() => ready && drop());

  function go(to: number) {
    drop();
    index = to;
  }

  async function record() {
    drop();
    audio?.stop(); // or the microphone would hear the model
    const mineTurn = turn;
    phase = 'starting';
    try {
      const started = await startRecording(
        30,
        (blob) => {
          if (mineTurn !== turn) return;
          mine = URL.createObjectURL(blob);
          recording = null;
          phase = 'idle';
        },
        () => mineTurn === turn
      );
      if (!started) return;
      recording = started;
      phase = 'recording';
    } catch (e) {
      if (mineTurn !== turn) return;
      phase = 'idle';
      failure = `${(e as Error).message} You can still listen and say the sentence aloud.`;
    }
  }

  const nav = 'min-h-11 rounded-md px-3 text-sm font-semibold text-action hover:bg-action-tint disabled:opacity-40';
</script>

<Meta title="Shadowing: {story.title} · Magyarul" description="Listen, say it, and hear yourself against the model." path="/read/{story.id}/shadow" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/read/{story.id}" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; <span lang="hu" class="ml-1">{story.title}</span></a>
  <h1 class="mt-1 text-2xl font-bold text-action">Shadowing</h1>
  <p class="mt-1 text-sm text-text-muted">Listen to the sentence, record yourself saying it the same way, then play both one after the other. Nothing is scored.</p>
  <p class="mt-2 text-sm text-text-muted">
    When you press Record, your browser may ask to use the microphone. Your recording stays in this browser: it is never
    uploaded, and it is gone when you move to another sentence or leave the page.
  </p>

  {#if !total}
    <p class="mt-4 rounded-lg border border-line bg-card p-4">This story has no audio yet, so there is nothing to shadow.</p>
  {:else}
    <section class="mt-4 rounded-lg border border-line bg-card p-4">
      <h2 class="text-lg font-semibold text-text-strong">Sentence {index + 1} of {total}</h2>
      <p class="mt-2 text-xl" lang="hu">{sentence.hu}</p>
      <p class="mb-3 text-sm italic text-text-muted">{sentence.en}</p>
      {#key sentence.sid}
        <SentenceAudio bind:this={audio} src={sentence.audioUrl} oneVoice={story.series === 'real-life'} own={mine} bind:speed />
      {/key}

      <div class="mt-3 flex flex-wrap items-center gap-3">
        {#if phase === 'recording'}
          <button type="button" class="min-h-11 rounded-md bg-error px-4 text-sm font-semibold text-on-action motion-safe:animate-pulse" onclick={() => recording?.stop()}>■ Stop recording</button>
        {:else}
          <button type="button" class="min-h-11 rounded-md border border-action-line bg-card px-4 text-sm font-semibold text-action hover:bg-action-tint disabled:opacity-40" disabled={!ready || phase === 'starting'} onclick={record}>
            {phase === 'starting' ? 'Waiting for the microphone…' : mine ? '● Record again' : '● Record'}
          </button>
        {/if}
        <span role="status" class="text-sm text-text-muted">{phase === 'recording' ? 'Recording (30 seconds at most)' : mine ? 'Recorded' : ''}</span>
      </div>
      {#if failure}<p class="mt-2 text-sm text-warning-strong" role="alert">{failure}</p>{/if}

      <div class="mt-4 flex justify-between gap-2 border-t border-line pt-2">
        <button type="button" class={nav} disabled={!ready || index === 0} onclick={() => go(index - 1)}>&larr; Previous sentence</button>
        <button type="button" class={nav} disabled={!ready || index + 1 === total} onclick={() => go(index + 1)}>Next sentence &rarr;</button>
      </div>
    </section>
  {/if}
</main>
