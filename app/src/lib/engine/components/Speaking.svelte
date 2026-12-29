<script lang="ts">
  import Verdict from './Verdict.svelte';
  import { page } from '$app/stores';
  import { invalidateAll } from '$app/navigation';
  import type { AnswerClass } from '$lib/engine/validate';
  import { newAnswerEvent, type AnswerEvent } from '$lib/engine/send-answer';
  import { NEEDS_CONNECTION, offline } from '$lib/offline/status';
  import FeedbackForm from '$lib/engine/FeedbackForm.svelte';
  import type { SentenceRemark } from '$lib/server/pron/client';
  import AudioButton from './AudioButton.svelte';

  type Payload = { promptText: string; expected: string; audioUrl?: string; translation?: string };
  let {
    payload,
    exerciseId,
    onResult
  }: { payload: Payload; exerciseId: string; onResult?: (r: AnswerClass, event: AnswerEvent, answer?: string) => void } = $props();

  let phase = $state<'idle' | 'starting' | 'recording' | 'uploading' | 'done' | 'unsupported' | 'denied' | 'signin' | 'unavailable' | 'error'>('idle');
  let unavailable = $state('');
  let transcript = $state('');
  let result = $state<AnswerClass | null>(null);
  let recorder: MediaRecorder | null = null;
  let chunks: BlobPart[] = [];
  // A hint on one sound, beside the result and never part of it. It may come later, or not at all.
  let remark = $state<SentenceRemark | null>(null);
  let attempt = 0;

  async function start() {
    if (!['idle', 'done', 'unavailable', 'error'].includes(phase)) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      phase = 'unsupported';
      return;
    }
    // A visitor's voice stays on the device. The server is asked, because this page may still think
    // someone is signed in who has signed out in another tab.
    if (!$page.data.user) return void (phase = 'signin');
    phase = 'starting';
    remark = null;
    attempt++;
    const session = await fetch('/api/progress/merge').catch(() => null);
    if (session?.status === 401) return void (phase = 'signin');
    if (!session?.ok) return void (phase = 'error');
    const { accountId } = await session.json();
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        stream!.getTracks().forEach((t) => t.stop());
        await upload(new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }), accountId);
      };
      recorder.start();
      phase = 'recording';
    } catch {
      stream?.getTracks().forEach((t) => t.stop()); // the recorder can fail after access was given
      phase = 'denied';
    }
  }

  function stop() {
    recorder?.stop();
    phase = 'uploading';
  }

  async function askForRemark(blob: Blob) {
    const mine = attempt;
    const form = new FormData();
    form.append('audio', blob, 'speech.webm');
    form.append('exerciseId', exerciseId);
    const res = await fetch('/api/pronounce', { method: 'POST', body: form }).catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    if (mine === attempt) remark = body?.remark ?? null;
  }

  async function upload(blob: Blob, accountId: string) {
    if ($page.data.pronunciation) void askForRemark(blob);
    try {
      // /api/speech records the answer; reporting it with the same event keeps it counted once.
      const event = newAnswerEvent(accountId); // the account it was recorded in
      const form = new FormData();
      form.append('audio', blob, 'speech.webm');
      form.append('exerciseId', exerciseId);
      form.append('eventId', event.eventId);
      form.append('occurredAt', event.occurredAt);
      form.append('accountId', accountId);
      const res = await fetch('/api/speech', { method: 'POST', body: form });
      if (res.status === 401) return void (phase = 'signin');
      if (res.status === 429 || res.status === 503) {
        unavailable = (await res.json().catch(() => null))?.message ?? 'Speech checking is unavailable right now.';
        return void (phase = 'unavailable');
      }
      if (res.status === 409) await invalidateAll(); // another account is signed in now
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      transcript = data.transcript;
      result = data.result;
      phase = 'done';
      onResult?.(data.result, event, data.transcript);
    } catch {
      phase = 'error';
    }
  }
</script>

<div>
  <div class="flex flex-wrap items-center gap-3">
    {#if payload.audioUrl}<AudioButton src={payload.audioUrl} label="Hear the model pronunciation" />{/if}
    <p class="text-sm font-semibold text-slate-600">🎤 Say it out loud:</p>
  </div>
  <p class="mt-1 text-lg font-semibold text-slate-700" lang="hu">{payload.promptText}</p>
  {#if payload.translation}<p class="text-sm italic text-slate-600">{payload.translation}</p>{/if}

  <div class="mt-2 flex flex-wrap items-center gap-3">
    {#if phase !== 'unsupported' && phase !== 'denied' && phase !== 'signin'}
      <button
        onclick={() => phase === 'recording' ? stop() : start()}
        aria-disabled={phase === 'uploading' || phase === 'starting'}
        class="rounded-md px-3 py-1 text-sm font-semibold text-on-action {phase === 'recording' ? 'bg-error' : 'bg-action hover:bg-action-hover'}"
        data-testid={phase === 'recording' ? 'stop' : 'record'}
      >
        {phase === 'recording' ? '■ Stop' : phase === 'starting' ? 'Starting…' : phase === 'uploading' ? 'Checking…' : phase === 'idle' ? '● Record' : '● Try again'}
      </button>
    {/if}
    <Verdict result={phase === 'done' ? result : null} />
  </div>

  <div aria-live="polite">
    {#if phase === 'done' && transcript}
      <p class="mt-2 text-sm text-slate-600">I heard: <span lang="hu" class="font-semibold text-text">{transcript}</span></p>
    {:else if phase === 'unsupported'}
      <p class="mt-2 text-sm text-warning-strong">Your browser doesn't support recording here.</p>
    {:else if phase === 'denied'}
      <p class="mt-2 text-sm text-warning-strong">Microphone permission was blocked. Allow it in the address bar and try again.</p>
    {:else if phase === 'signin'}
      <p class="mt-2 text-sm text-amber-800" role="status">Speaking is checked for signed-in learners. <a href="/signup" class="font-semibold underline">Create a free account</a>.</p>
    {:else if phase === 'unavailable'}
      <p class="mt-2 text-sm text-warning-strong">{unavailable}</p>
    {:else if phase === 'error'}
      <p class="mt-2 text-sm text-error">{$offline ? NEEDS_CONNECTION : "Couldn't check that. Try again!"}</p>
    {/if}
    {#if phase === 'done' && remark}
      <div class="mt-3" data-testid="sound-hint">
        <p>
          In <span lang="hu" class="font-semibold">{remark.word}</span>, the <span lang="hu" class="font-semibold">{remark.sound}</span>
          sounded like <span lang="hu" class="font-semibold">{remark.heard}</span>. {payload.audioUrl ? 'Listen to the model again and compare.' : ''}
        </p>
        {#if payload.audioUrl}<div class="mt-2"><AudioButton src={payload.audioUrl} label="Compare with the model" /></div>{/if}
        <p class="mt-2 text-xs text-text-muted">Automatic feedback, may be wrong. It is not a mark: only one sound was checked.</p>
      </div>
    {/if}
  </div>
  {#if phase === 'done' && remark}
    <FeedbackForm small label="Report this hint" context="Pronunciation hint in {exerciseId}: “{remark.sound}” in “{remark.word}” was heard as “{remark.heard}”. " />
  {/if}
</div>
