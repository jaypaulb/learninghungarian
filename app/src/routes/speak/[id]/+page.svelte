<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import Meta from '#lib/seo/Meta.svelte';
  import { voice } from '#lib/voice.ts';
  import { MAX_AUDIO_BYTES, startRecording, TOO_LARGE, type Recording } from '#lib/speech/record.ts';
  import {
    HUNGARIAN_LETTERS,
    isOver,
    learnerTurns,
    MAX_LEARNER_CHARS,
    type Feedback,
    type Line
  } from '#lib/conversation.ts';

  let { data } = $props();
  const s = $derived(data.scenario);

  let sessionId = $state('');
  let lines = $state<Line[]>([]);
  let feedback = $state<Feedback | null>(null);
  let input = $state('');
  let heard = $state(''); // what speech recognition made of the last recording
  let busy = $state(false);
  let phase = $state<'idle' | 'starting' | 'recording' | 'transcribing'>('idle');
  let problem = $state('');
  let hints = $state(false);
  let autoplay = $state(false);
  let added = $state<string[]>([]);
  let box: HTMLTextAreaElement | undefined = $state();

  const over = $derived(isOver(lines, data.scenario.maxTurns));
  const turns = $derived(learnerTurns(lines));
  const active = $derived(data.aiAvailable && !!data.user);

  function reset(open: { id: string; transcript: Line[] } | null) {
    sessionId = open?.id ?? crypto.randomUUID();
    lines = open?.transcript ?? [{ role: 'ai', text: data.scenario.opening.hu }];
    feedback = null;
    input = heard = problem = '';
    added = [];
  }
  // Once: reloading the page's data must not replace a conversation on screen.
  let shown = '';
  $effect.pre(() => {
    if (shown === data.scenario.id) return;
    shown = data.scenario.id;
    reset(data.open);
  });

  // -- the other person's voice --------------------------------------------
  const player = typeof Audio === 'undefined' ? null : new Audio();
  const spoken = new Map<string, string>(); // voice and text to the address of its audio
  onMount(() => {
    autoplay = localStorage.getItem('speak-autoplay') === '1';
  });
  onDestroy(() => {
    take++;
    player?.pause();
    spoken.forEach((url) => URL.revokeObjectURL(url));
    recorder?.cancel();
  });

  async function play(text: string) {
    const speaker = $voice;
    let url = spoken.get(`${speaker}:${text}`);
    if (!url) {
      const res = await fetch('/api/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: speaker })
      }).catch(() => null);
      // A 429 says which limit it was: too fast, or today's allowance.
      if (!res?.ok) return void (problem = (res?.status === 429 && (await res.json().catch(() => null))?.message) || 'The voice is not available right now.');
      url = URL.createObjectURL(await res.blob());
      spoken.set(`${speaker}:${text}`, url);
    }
    player!.src = url;
    // A browser may refuse sound that no click asked for: the play button is still there.
    await player!.play().catch(() => {});
  }

  // -- talking ---------------------------------------------------------------
  async function post(body: Record<string, unknown>) {
    const res = await fetch('/api/conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, ...body })
    }).catch(() => null);
    if (res?.ok) return res.json();
    const failed = await res?.json().catch(() => null);
    if (failed?.error === 'ai_unavailable') await invalidateAll();
    throw new Error(failed?.message ?? 'Network error. Try again.');
  }

  async function send(e: Event) {
    e.preventDefault();
    const text = input.replace(/\s+/g, ' ').trim();
    // Not while a recording is on its way: its text would be taken for typed text.
    if (!text || busy || over || phase !== 'idle') return;
    busy = true;
    problem = '';
    const n = turns;
    const unedited = !!heard && text === heard;
    lines = [...lines, { role: 'learner', text }];
    input = '';
    try {
      const { reply, over: ended } = await post({ action: 'say', scenarioId: s.id, n, text, spoken: unedited });
      lines = [...lines, reply];
      heard = '';
      if (autoplay) void play(reply.text);
      if (ended) await end();
    } catch (err) {
      lines = lines.slice(0, -1);
      input = text;
      problem = (err as Error).message;
    } finally {
      busy = false;
      await tick();
      box?.focus();
    }
  }

  async function end() {
    busy = true;
    problem = '';
    take++;
    recorder?.cancel();
    phase = 'idle';
    try {
      feedback = (await post({ action: 'finish' })).feedback;
    } catch (err) {
      problem = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  async function add(itemId: string) {
    problem = '';
    try {
      await post({ action: 'addWord', itemId });
      added = [...added, itemId];
    } catch (err) {
      problem = (err as Error).message;
    }
  }

  async function letter(c: string) {
    if (!box) return;
    const { selectionStart: from, selectionEnd: to } = box;
    input = input.slice(0, from) + c + input.slice(to);
    await tick();
    box.focus();
    box.setSelectionRange(from + c.length, from + c.length);
  }

  // -- the microphone --------------------------------------------------------
  let recorder: Recording | null = null;
  // Raised whenever a start still waiting for the microphone is no longer wanted.
  let take = 0;

  async function record() {
    problem = '';
    phase = 'starting';
    const mine = ++take;
    // The server reads a recording only for a conversation that has been started.
    if (turns === 0) {
      try {
        await post({ action: 'start', scenarioId: s.id });
      } catch (err) {
        phase = 'idle';
        return void (problem = (err as Error).message);
      }
    }
    if (mine !== take) return;
    try {
      const started = await startRecording(20, transcribe, () => mine === take);
      if (!started) return;
      recorder = started;
      phase = 'recording';
    } catch (err) {
      if (mine !== take) return;
      phase = 'idle';
      problem = `${(err as Error).message} Type your reply instead.`;
    }
  }

  async function transcribe(audio: Blob) {
    if (audio.size > MAX_AUDIO_BYTES) {
      problem = TOO_LARGE;
      return void (phase = 'idle');
    }
    phase = 'transcribing';
    const form = new FormData();
    form.append('audio', audio, 'speech.webm');
    const res = await fetch('/api/conversation/transcribe', { method: 'POST', body: form }).catch(() => null);
    const body = await res?.json().catch(() => null);
    phase = 'idle';
    if (!res?.ok) return void (problem = body?.message ?? 'The recording could not be read. Type your reply instead.');
    const text = body.transcript.replace(/\s+/g, ' ').trim();
    // Checked first: an empty take must not strip an earlier one of its "heard" mark.
    if (!text) return void (problem = 'Nothing was heard. Try again, or type your reply.');
    input = heard = text;
    await tick();
    box?.focus();
  }

  const button = 'min-h-11 rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-40';
  const primary = `${button} bg-action text-on-action hover:bg-action-hover`;
  const secondary = `${button} border border-action-line text-action hover:bg-action-tint`;
</script>

<Meta title="{s.title} · Magyarul" description={s.setting} path="/speak/{s.id}" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/speak" class="text-sm text-action hover:underline">&larr; All situations</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{s.title}</h1>
  <p class="mt-1 text-sm text-text-muted">{s.level} · {s.register}</p>
  <p class="mt-2">{s.setting} You are {s.learnerRole}; the other person is {s.aiRole}.</p>
  <h2 class="mt-3 font-semibold text-text-strong">Your goals</h2>
  <ul class="list-disc pl-5">
    {#each s.goals as goal}<li>{goal}</li>{/each}
  </ul>

  {#if !data.aiAvailable}
    <div class="mt-4 rounded-xl border border-line bg-card p-4" data-testid="speak-unavailable">
      <p class="font-semibold text-text-strong">Conversation practice is switched off at the moment.</p>
      <p class="mt-1 text-sm">Read how it starts and learn the phrases, then try the written dialogues on <a href="/speak" class="text-action underline">the Speak page</a>.</p>
    </div>
  {:else if !data.user}
    <p class="mt-4 rounded-xl border border-line bg-card p-4" data-testid="speak-signin">
      To have this conversation, <a href="/signup" class="font-semibold text-action underline">create a free account</a>
      or <a href="/login" class="font-semibold text-action underline">sign in</a>.
    </p>
  {/if}

  {#snippet bubble(line: Line)}
    <li class="flex {line.role === 'learner' ? 'justify-end' : 'justify-start'}">
      <div class="max-w-[85%] rounded-xl px-3 py-2 {line.role === 'learner' ? 'bg-action text-on-action' : 'border border-line bg-card'}">
        <span class="sr-only">{line.role === 'learner' ? 'You: ' : 'They: '}</span><span lang="hu">{line.text}</span>
        {#if line.role === 'ai' && data.user}
          <button type="button" class="ml-1 inline-flex min-h-9 min-w-9 items-center justify-center rounded-full border border-action-line align-middle hover:bg-action-tint" aria-label="Play: {line.text}" onclick={() => play(line.text)}>🔉</button>
        {/if}
      </div>
    </li>
  {/snippet}

  <section aria-label="Conversation" class="mt-4">
    <ul class="space-y-3" data-testid="conversation" aria-live="polite">
      {#each active ? lines : [{ role: 'ai' as const, text: s.opening.hu }] as line}{@render bubble(line)}{/each}
    </ul>
    {#if !active || turns === 0}<p class="mt-1 text-sm italic text-text-muted">{s.opening.en}</p>{/if}
  </section>

  <div class="mt-4 flex flex-wrap items-center gap-3">
    {#if active}
      <button type="button" class={secondary} aria-expanded={hints} onclick={() => (hints = !hints)}>Hints</button>
      <label class="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" bind:checked={autoplay} onchange={() => localStorage.setItem('speak-autoplay', autoplay ? '1' : '0')} />
        Play replies aloud
      </label>
    {/if}
  </div>
  {#if hints || !active}
    <div class="mt-3 rounded-xl border border-line bg-card p-4" data-testid="hints">
      <h2 class="font-semibold text-text-strong">Useful phrases</h2>
      <ul class="mt-2 space-y-1">
        {#each s.phrases as p}
          <li class="flex items-center justify-between gap-2">
            <span><span lang="hu" class="font-semibold">{p.hu}</span> <span class="text-sm text-text-muted">· {p.en}</span></span>
            {#if data.user}
              <button type="button" class="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full border border-action-line hover:bg-action-tint" aria-label="Play: {p.hu}" onclick={() => play(p.hu)}>🔉</button>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if problem}<p class="mt-3 text-sm text-error" role="alert" data-testid="speak-error">{problem}</p>{/if}

  {#if active && !feedback}
    {#if !over}
      <form class="mt-4" onsubmit={send}>
        <p class="text-sm text-text-muted">Reply {turns + 1} of at most {s.maxTurns}</p>
        {#if heard}
          <p class="mt-1 rounded-md bg-action-tint px-3 py-2 text-sm" role="status" data-testid="heard">
            Heard: <span lang="hu" class="font-semibold">{heard}</span>. Speech recognition makes mistakes: check the text and correct it before you send it.
          </p>
        {/if}
        <textarea
          bind:this={box}
          bind:value={input}
          onkeydown={(e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && send(e)}
          maxlength={MAX_LEARNER_CHARS}
          rows="2"
          lang="hu"
          aria-label="Your reply in Hungarian"
          class="mt-1 w-full rounded-md border border-line bg-card px-3 py-2"
        ></textarea>
        <div class="mt-1 flex flex-wrap gap-1" role="group" aria-label="Hungarian letters">
          {#each HUNGARIAN_LETTERS as c}
            <button type="button" class="min-h-11 min-w-9 rounded-md border border-line bg-card hover:bg-action-tint" lang="hu" onclick={() => letter(c)}>{c}</button>
          {/each}
        </div>
        <div class="mt-2 flex flex-wrap gap-2">
          <button type="submit" class={primary} disabled={busy || !input.trim()}>Send</button>
          {#if phase === 'recording'}
            <button type="button" class="{button} animate-pulse bg-error text-on-action" onclick={() => recorder?.stop()}>■ Stop recording</button>
          {:else}
            <button type="button" class={secondary} disabled={busy || phase !== 'idle'} onclick={record}>
              {phase === 'transcribing' ? 'Listening to you…' : '🎤 Speak your reply'}
            </button>
          {/if}
          {#if turns > 0}
            <button type="button" class={secondary} disabled={busy} onclick={end}>Finish and get feedback</button>
          {/if}
        </div>
      </form>
    {:else}
      <div class="mt-4">
        <p>The conversation has ended.</p>
        <button type="button" class="{primary} mt-2" disabled={busy} onclick={end}>{busy ? 'Preparing feedback…' : 'Get feedback'}</button>
      </div>
    {/if}
  {/if}
  {#if busy}<p class="mt-2 text-sm text-text-muted" role="status">One moment…</p>{/if}

  {#if feedback}
    <section aria-labelledby="feedback" class="mt-6 rounded-xl border border-line bg-card p-4 shadow-md" data-testid="talk-feedback">
      <h2 id="feedback" class="text-lg font-semibold text-text-strong">Feedback</h2>
      <p class="mt-1 text-sm text-text-muted">Written by an AI, which can be wrong.</p>
      <h3 class="mt-3 font-semibold">Goals</h3>
      <ul>
        {#each feedback.goals as g}
          <li>{g.met ? '✓' : '✗'} <span class="sr-only">{g.met ? 'Met:' : 'Not met:'}</span> {g.goal}</li>
        {/each}
      </ul>
      <h3 class="mt-3 font-semibold">Corrections</h3>
      {#if feedback.corrections.length}
        <ul class="space-y-3">
          {#each feedback.corrections as c}
            <li>
              {#if c.heard}
                <p>This is what was heard: <span lang="hu">{c.said}</span></p>
                <p>One way to say it: <span lang="hu" class="font-semibold">{c.better}</span></p>
              {:else}
                <p>You said: <span lang="hu">{c.said}</span></p>
                <p>Better: <span lang="hu" class="font-semibold">{c.better}</span></p>
                <p class="text-sm text-text-muted">{c.why}</p>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p>Nothing to correct.</p>
      {/if}
      {#if feedback.words.length}
        <h3 class="mt-3 font-semibold">Words worth learning</h3>
        <ul class="space-y-2">
          {#each feedback.words as w}
            <li class="flex flex-wrap items-center justify-between gap-2">
              <span><span lang="hu" class="font-semibold">{w.hu}</span> · {w.en}</span>
              {#if w.itemId}
                <button type="button" class={secondary} disabled={added.includes(w.itemId)} onclick={() => add(w.itemId!)} aria-label="{added.includes(w.itemId) ? 'Added' : 'Add to my review'}: {w.hu}">
                  {added.includes(w.itemId) ? '✓ Added' : 'Add to my review'}
                </button>
              {:else}
                <span class="text-sm text-text-muted">not in the course or dictionary yet</span>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      <button type="button" class="{primary} mt-4" onclick={() => reset(null)}>Start again</button>
    </section>
  {/if}
</main>
