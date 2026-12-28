<script lang="ts">
  import { page } from '$app/stores';
  import { invalidateAll } from '$app/navigation';
  import { FEEDBACK, type AnswerClass } from '$lib/engine/validate';
  import { newAnswerEvent, type AnswerEvent } from '$lib/engine/send-answer';
  import { NEEDS_CONNECTION, offline } from '$lib/offline/status';
  import AudioButton from './AudioButton.svelte';

  type Payload = { promptText: string; expected: string; audioUrl?: string; translation?: string };
  let {
    payload,
    exerciseId,
    onResult
  }: { payload: Payload; exerciseId: string; onResult?: (r: AnswerClass, event: AnswerEvent, answer?: string) => void } = $props();

  let phase = $state<'idle' | 'starting' | 'recording' | 'uploading' | 'done' | 'unsupported' | 'denied' | 'signin' | 'error'>('idle');
  let transcript = $state('');
  let result = $state<AnswerClass | null>(null);
  let recorder: MediaRecorder | null = null;
  let chunks: BlobPart[] = [];

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      phase = 'unsupported';
      return;
    }
    // A visitor's voice stays on the device. The server is asked, because this page may still think
    // someone is signed in who has signed out in another tab.
    if (!$page.data.user) return void (phase = 'signin');
    phase = 'starting';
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

  async function upload(blob: Blob, accountId: string) {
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
  <div class="flex items-center gap-3">
    {#if payload.audioUrl}<AudioButton src={payload.audioUrl} label="Hear the model pronunciation" />{/if}
    <p class="text-sm font-semibold text-text-muted">🎤 Say it out loud:</p>
  </div>
  <p class="mt-1 text-lg font-semibold text-text" lang="hu">{payload.promptText}</p>
  {#if payload.translation}<p class="text-sm italic text-text-muted">{payload.translation}</p>{/if}

  <div class="mt-2 flex items-center gap-3">
    {#if phase === 'idle' || phase === 'done' || phase === 'error'}
      <button onclick={start} class="rounded-md bg-action px-3 py-1 text-sm font-semibold text-on-action hover:bg-action-hover" data-testid="record">
        {phase === 'idle' ? '● Record' : '● Try again'}
      </button>
    {:else if phase === 'recording'}
      <button onclick={stop} class="animate-pulse rounded-md bg-error-emphasis px-3 py-1 text-sm font-semibold text-on-action" data-testid="stop">
        ■ Stop
      </button>
    {:else if phase === 'uploading'}
      <span class="text-sm text-text-muted">checking your pronunciation…</span>
    {/if}
    {#if result && phase === 'done'}<span class="text-sm" role="status" data-testid="feedback">{FEEDBACK[result]}</span>{/if}
  </div>

  {#if phase === 'done' && transcript}
    <p class="mt-2 text-sm text-text-muted">I heard: <span class="font-semibold text-text">{transcript}</span></p>
  {:else if phase === 'unsupported'}
    <p class="mt-2 text-sm text-warning">Your browser doesn't support recording here.</p>
  {:else if phase === 'denied'}
    <p class="mt-2 text-sm text-warning">Microphone permission was blocked. Allow it in the address bar and try again.</p>
  {:else if phase === 'signin'}
    <p class="mt-2 text-sm text-warning-strong" role="status">Speaking is checked for signed-in learners. <a href="/signup" class="font-semibold underline">Create a free account</a>.</p>
  {:else if phase === 'error'}
    <p class="mt-2 text-sm text-error-emphasis">{$offline ? NEEDS_CONNECTION : "Couldn't check that. Try again!"}</p>
  {/if}
</div>
