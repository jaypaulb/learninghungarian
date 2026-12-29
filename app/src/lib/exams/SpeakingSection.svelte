<script lang="ts">
  // The speaking section being sat: three stages, each with its own clock, inside the section's.
  // With the AI on, the learner talks with an examiner and another candidate. With it off, the same
  // stages are self-practice: a recording that stays on this device, and a list to check it against.
  import { onDestroy, onMount, tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { MAX_AUDIO_BYTES, startRecording, TOO_LARGE, type Recording } from '#lib/speech/record.ts';
  import { voice as chosen } from '#lib/voice.ts';
  import { HUNGARIAN_LETTERS, MAX_LEARNER_CHARS } from '#lib/conversation.ts';
  import {
    GRACE_MS,
    ORAL_ACCURACY,
    SPEAKING_CRITERIA,
    type publicSection,
    type TalkLine
  } from '#lib/engine/exam-rules.ts';
  import { STAGES, SPEAKERS } from './labels';

  let {
    examId,
    attemptId,
    accountId,
    section,
    remainingMs,
    talk
  }: {
    examId: string;
    attemptId: string;
    accountId: string;
    section: ReturnType<typeof publicSection>;
    remainingMs: number;
    talk: { ai: boolean; stage: number; stageRemainingMs: number; lines: TalkLine[]; draft?: { text: string; spoken?: true }; samples?: string[][] };
  } = $props();

  // svelte-ignore state_referenced_locally
  let index = $state(talk.stage);
  // svelte-ignore state_referenced_locally
  let lines = $state<TalkLine[]>(talk.lines);
  // svelte-ignore state_referenced_locally
  let remaining = $state(remainingMs);
  // svelte-ignore state_referenced_locally
  let stageRemaining = $state(talk.stageRemainingMs);
  let ready = $state(false);
  // svelte-ignore state_referenced_locally
  let input = $state(talk.draft?.text ?? '');
  // svelte-ignore state_referenced_locally
  let heard = $state(talk.draft?.spoken ? talk.draft.text : '');
  let checked = $state(false); // "this is what I said": the learner vouches for an unchanged line
  let busy = $state(false);
  let phase = $state<'idle' | 'starting' | 'recording' | 'transcribing'>('idle');
  let problem = $state('');
  let confirming = $state(false);
  async function confirmFinish(show: boolean) {
    confirming = show;
    await tick();
    form.querySelector('button')?.focus();
  }
  let autoplay = $state(false);
  let takes = $state<Record<number, string>>({}); // by stage: the address of the recording, on this device only
  let box: HTMLTextAreaElement | undefined = $state();
  let form: HTMLFormElement;
  let stageHeading: HTMLHeadingElement;

  const stage = $derived(section.stages[index]);
  const last = $derived(index === section.stages.length - 1);
  const locked = $derived(remaining <= 0);
  const stageOver = $derived(stageRemaining <= 0);
  const mine = $derived(lines.filter((l) => l.role === 'learner').length);
  // The paper's first question opens each stage.
  const shown = $derived([{ stage: index, role: 'examiner' as const, text: stage.prompts[0] }, ...lines.filter((l) => l.stage === index)]);
  const mmss = (ms: number) => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;
  const warning = $derived(remaining <= 60_000 ? 'One minute left.' : remaining <= 300_000 ? 'Five minutes left.' : '');

  // Both counted on a clock the learner cannot set, from what the server said was left.
  let end = 0;
  let stageEnd = 0;
  onMount(() => {
    autoplay = localStorage.getItem('speak-autoplay') === '1';
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const from = nav?.name === location.href ? nav.responseStart : performance.now();
    end = from + remainingMs;
    stageEnd = from + talk.stageRemainingMs;
    ready = true;
    let sent = false;
    const count = () => {
      remaining = Math.max(0, end - performance.now());
      stageRemaining = Math.max(0, Math.min(stageEnd, end) - performance.now());
      if (stageRemaining <= 0) recorder?.stop();
      if (!sent && performance.now() >= end + GRACE_MS + 250 && !busy) {
        sent = true;
        form.requestSubmit();
      }
    };
    const timer = setInterval(count, 250);
    count();
    return () => clearInterval(timer);
  });

  // -- the other two voices --------------------------------------------------
  const player = typeof Audio === 'undefined' ? null : new Audio();
  const spoken = new Map<string, string>();
  async function play({ role, text }: Pick<TalkLine, 'role' | 'text'>) {
    // The examiner has the voice the learner chose, the other candidate the other one.
    const voice = (role === 'examiner') === ($chosen === 'f') ? 'f' : 'm';
    let url = spoken.get(`${voice}:${text}`);
    if (!url) {
      const res = await fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice }) }).catch(() => null);
      // A 429 says which limit it was: too fast, or today's allowance.
      if (!res?.ok) return void (problem = (res?.status === 429 && (await res.json().catch(() => null))?.message) || 'The voice is not available right now.');
      url = URL.createObjectURL(await res.blob());
      spoken.set(`${voice}:${text}`, url);
    }
    player!.src = url;
    await player!.play().catch(() => {});
  }

  onDestroy(() => {
    take++;
    player?.pause();
    recorder?.cancel();
    spoken.forEach((url) => URL.revokeObjectURL(url));
    Object.values(takes).forEach((url) => URL.revokeObjectURL(url));
  });

  async function post(body: Record<string, unknown>) {
    const res = await fetch(`/exams/${examId}/run/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, accountId, sectionId: section.id, ...body })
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
    if (!text || busy || stageOver || phase !== 'idle') return;
    busy = true;
    problem = '';
    const n = mine;
    const unedited = !!heard && text === heard && !checked;
    lines = [...lines, { stage: index, role: 'learner', text, ...(unedited && { spoken: true as const }) }];
    input = '';
    try {
      const { reply } = await post({ action: 'say', stage: index, n, text, spoken: unedited });
      lines = [...lines, reply];
      heard = '';
      checked = false;
      if (autoplay) void play(reply);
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

  async function next() {
    busy = true;
    problem = '';
    take++;
    recorder?.cancel();
    phase = 'idle';
    try {
      const moved: { stage: number; lines: TalkLine[] } = await post({ action: 'next', from: index });
      const to = moved.stage;
      lines = moved.lines;
      index = to;
      stageEnd = performance.now() + section.stages[to].minutes * 60_000;
      stageRemaining = Math.min(stageEnd, end) - performance.now();
      input = heard = '';
      await tick();
      stageHeading.focus();
    } catch (err) {
      problem = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  // -- the microphone --------------------------------------------------------
  let recorder: Recording | null = null;
  // Raised whenever a start still waiting for the microphone is no longer wanted.
  let take = 0;

  async function record() {
    if (phase === 'recording') return recorder?.stop();
    if (phase !== 'idle' || !ready || busy || stageOver) return;
    problem = '';
    phase = 'starting';
    const at = index;
    const mine = ++take;
    try {
      // What is sent is cut at 20 seconds; what stays here may run as long as the stage.
      const started = await startRecording(
        talk.ai ? 20 : stageRemaining / 1000,
        (audio) => (talk.ai ? transcribe(audio) : keep(at, audio)),
        // By the clock itself: `stageOver` follows it only every quarter second.
        () => mine === take && performance.now() < Math.min(stageEnd, end)
      );
      if (started) recorder = started;
      if (mine === take) phase = started ? 'recording' : 'idle';
    } catch (err) {
      if (mine !== take) return;
      phase = 'idle';
      problem = `${(err as Error).message}${talk.ai ? ' Type your reply instead.' : ' Say it aloud without recording.'}`;
    }
  }

  function keep(at: number, audio: Blob) {
    if (takes[at]) URL.revokeObjectURL(takes[at]);
    takes[at] = URL.createObjectURL(audio);
    phase = 'idle';
  }

  async function transcribe(audio: Blob) {
    if (audio.size > MAX_AUDIO_BYTES) {
      problem = TOO_LARGE;
      return void (phase = 'idle');
    }
    phase = 'transcribing';
    const body = new FormData();
    body.append('audio', audio, 'speech.webm');
    const res = await fetch(`/exams/${examId}/run/transcribe?${new URLSearchParams({ attemptId, sectionId: section.id })}`, { method: 'POST', body }).catch(() => null);
    const read = await res?.json().catch(() => null);
    phase = 'idle';
    if (!res?.ok) return void (problem = read?.message ?? 'The recording could not be read. Type your reply instead.');
    const text = read.transcript.replace(/\s+/g, ' ').trim();
    // Checked first: an empty take must not strip an earlier one of its "heard" mark.
    if (!text) return void (problem = 'Nothing was heard. Try again, or type your reply.');
    input = heard = text;
    checked = false;
    await tick();
    box?.focus();
  }

  async function letter(c: string) {
    if (!box) return;
    const { selectionStart: from, selectionEnd: to } = box;
    input = input.slice(0, from) + c + input.slice(to);
    await tick();
    box.focus();
    box.setSelectionRange(from + c.length, from + c.length);
  }

  const button = 'min-h-11 rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-40';
  const primary = `${button} bg-action text-on-action hover:bg-action-hover`;
  const secondary = `${button} border border-action-line text-action hover:bg-action-tint`;
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && confirming && confirmFinish(false)} />

{#snippet microphone()}
  {const recording = $derived(phase === 'recording')}
  <button
    type="button"
    class={recording ? `${button} bg-error text-on-action` : secondary}
    aria-disabled={!recording && (!ready || busy || stageOver || phase !== 'idle')}
    onclick={record}
  >
    <span aria-live="polite">
      {recording ? '■ Stop recording' : phase === 'transcribing' ? 'Listening to you…' : phase === 'starting' ? 'Waiting for the microphone…' : talk.ai ? '🎤 Speak your reply' : '🎤 Record yourself'}
    </span>
  </button>
{/snippet}

<div class="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
  <h2 class="text-lg font-semibold text-text-strong">{section.title}</h2>
  <p class="text-lg font-bold tabular-nums {remaining <= 60_000 ? 'text-error' : 'text-text-strong'}" role="timer" aria-label="Time left" data-testid="clock">
    {mmss(remaining)}
  </p>
</div>
<p class="sr-only" role="status">{warning}</p>

{#if !talk.ai}
  <p class="mt-4 rounded-lg bg-warning-tint p-4 text-warning-strong" data-testid="speaking-practice">
    <strong>This part is not scored.</strong> The AI examiner is switched off, so practise aloud on your own and check
    yourself. It is left out of your score. A recording you make here stays on this device and is gone when you leave the page.
  </p>
{/if}

<section class="mt-4" aria-labelledby="stage" data-unsaved={input.trim() ? '' : undefined}>
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h3 bind:this={stageHeading} tabindex="-1" id="stage" class="text-lg font-semibold text-text-strong">Stage {index + 1} of {section.stages.length}: {STAGES[stage.kind].name}</h3>
    <p class="font-bold tabular-nums" role="timer" aria-label="Time left in this stage" data-testid="stage-clock">{mmss(stageRemaining)}</p>
  </div>
  <p class="mt-1 text-sm">{STAGES[stage.kind].task}</p>

  {#if stage.images}
    <ul class="mt-3 grid grid-cols-2 gap-2" data-testid="montage">
      {#each stage.images as picture}
        <li><img src="/img/{picture.file}" alt={picture.alt} width="800" height="600" class="h-auto w-full rounded-lg border border-line" /></li>
      {/each}
    </ul>
  {/if}

  {#if talk.ai}
    <ul class="mt-4 space-y-3" data-testid="talk" aria-live="polite">
      {#each shown as line}
        <li class="flex {line.role === 'learner' ? 'justify-end' : 'justify-start'}" data-role={line.role}>
          <div class="max-w-[85%] rounded-xl px-3 py-2 {line.role === 'learner' ? 'bg-action text-on-action' : 'border border-line bg-card'}">
            <span class="block text-xs font-semibold {line.role === 'learner' ? '' : 'text-text-muted'}">{SPEAKERS[line.role]}<span class="sr-only">: </span></span>
            <span lang="hu">{line.text}</span>
            {#if line.role !== 'learner'}
              <button type="button" class="ml-1 inline-flex min-h-9 min-w-9 items-center justify-center rounded-full border border-action-line align-middle hover:bg-action-tint" aria-label="Play: {line.text}" onclick={() => play(line)}>🔉</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
    <label class="mt-2 flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" bind:checked={autoplay} onchange={() => localStorage.setItem('speak-autoplay', autoplay ? '1' : '0')} />
      Play replies aloud
    </label>
  {:else}
    <p class="mt-4 font-semibold">The examiner would ask:</p>
    <ul class="mt-1 list-disc space-y-1 pl-5">
      {#each stage.prompts as prompt}<li lang="hu">{prompt}</li>{/each}
    </ul>
  {/if}

  {#if problem}<p class="mt-3 text-sm text-error" role="alert" data-testid="speak-error">{problem}</p>{/if}
  {#if stageOver && !locked}
    <p class="mt-3 rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-strong" role="status">
      The time for this stage is up. {last ? 'Finish the section.' : 'Go on to the next stage.'}
    </p>
  {/if}

  {#if talk.ai}
    <form class="mt-3" onsubmit={send}>
      {#if heard}
        <p class="rounded-md bg-action-tint px-3 py-2 text-sm" role="status" data-testid="heard">
          Heard: <span lang="hu" class="font-semibold">{heard}</span>. Speech recognition makes mistakes: check the text and
          correct it before you send it. Only what you type, correct or confirm is read when your talk is marked.
        </p>
        <label class="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" bind:checked />
          I have checked it: this is what I said
        </label>
      {/if}
      <textarea
        bind:this={box}
        bind:value={input}
        onkeydown={(e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && send(e)}
        disabled={!ready || locked || stageOver}
        readonly={busy}
        maxlength={MAX_LEARNER_CHARS}
        rows="2"
        lang="hu"
        aria-label="Your reply in Hungarian"
        class="mt-1 w-full rounded-md border border-line bg-card px-3 py-2 disabled:opacity-60"
      ></textarea>
      <div class="mt-1 flex flex-wrap gap-1" role="group" aria-label="Hungarian letters">
        {#each HUNGARIAN_LETTERS as c}
          <button type="button" class="min-h-11 min-w-9 rounded-md border border-line bg-card hover:bg-action-tint" lang="hu" onclick={() => letter(c)}>{c}</button>
        {/each}
      </div>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="submit" class={primary} disabled={!ready || busy || stageOver || phase !== 'idle' || !input.trim()}>Send</button>
        {@render microphone()}
      </div>
    </form>
  {:else}
    <div class="mt-3 flex flex-wrap items-center gap-2">
      {@render microphone()}
    </div>
    {#if takes[index]}
      <audio class="mt-3 w-full" controls src={takes[index]} aria-label="Your recording" data-testid="take"></audio>
    {/if}
    {#if stage.kind !== 'introduction'}
      <details class="mt-3 rounded-lg border border-line bg-card p-4">
        <summary class="min-h-11 cursor-pointer font-semibold">Check yourself</summary>
        <ul class="list-disc space-y-1 pl-5">
          {#each [...SPEAKING_CRITERIA, ORAL_ACCURACY] as c}<li><strong>{c.name}</strong> (<span lang="hu">{c.hu}</span>): {c.ask}</li>{/each}
        </ul>
      </details>
    {/if}
    <details class="mt-3 rounded-lg border border-line bg-card p-4" data-testid="samples">
      <summary class="min-h-11 cursor-pointer font-semibold">A sample answer (after you have tried)</summary>
      {#each talk.samples?.[index] ?? [] as sample}<p class="mt-2" lang="hu">{sample}</p>{/each}
    </details>
  {/if}

  {#if !last}
    <button type="button" class="{primary} mt-4" disabled={!ready || busy || locked || phase === 'transcribing'} onclick={next}>
      Go on to stage {index + 2}: {STAGES[section.stages[index + 1].kind].name}
    </button>
  {/if}
  {#if busy}<p class="mt-2 text-sm text-text-muted" role="status">One moment…</p>{/if}
</section>

<!-- Handing the section in drops a microphone still being asked for. -->
<form method="POST" action="?/finish" class="mt-6" bind:this={form} onsubmit={() => take++}>
  <input type="hidden" name="attemptId" value={attemptId} />
  <input type="hidden" name="accountId" value={accountId} />
  <input type="hidden" name="sectionId" value={section.id} />
  <input type="hidden" name="answers" value={'{}'} />
  <input type="hidden" name="revisions" value={'{}'} />
  {#if locked}
    <p role="status">Time is up. Handing in…</p>
  {:else if confirming}
    <p class="mb-2 text-sm">A finished section cannot be opened again.</p>
    <div class="flex flex-wrap gap-3">
      <button class={primary}>Yes, finish this section</button>
      <button type="button" onclick={() => confirmFinish(false)} class={secondary}>Keep working</button>
    </div>
  {:else}
    <button type="button" onclick={() => confirmFinish(true)} disabled={!ready} class={secondary}>Finish section</button>
  {/if}
</form>
