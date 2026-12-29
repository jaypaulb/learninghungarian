<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import Verdict from './Verdict.svelte';
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import { newAnswerEvent, type AnswerEvent } from '#lib/engine/send-answer.ts';
  import { NEEDS_CONNECTION, offline } from '#lib/offline/status.ts';
  import { MAX_AUDIO_BYTES, TOO_LARGE } from '#lib/speech/record.ts';
  import AudioButton from './AudioButton.svelte';

  type Payload = { promptText: string; expected: string; audioUrl?: string; translation?: string };
  let {
    payload,
    exerciseId,
    help,
    onResult
  }: { payload: Payload; exerciseId: string; help?: string; onResult?: (r: AnswerClass, event: AnswerEvent, answer?: string) => void } = $props();

  let phase = $state<'idle' | 'starting' | 'recording' | 'uploading' | 'done' | 'unsupported' | 'denied' | 'signin' | 'unavailable' | 'error'>('idle');
  let unavailable = $state('');
  let transcript = $state('');
  let result = $state<AnswerClass | null>(null);
  let recorder: MediaRecorder | null = null;
  let chunks: BlobPart[] = [];
  // A hint on one sound, beside the result and never part of it. Loaded only while the site gives such hints.
  let SoundHint = $state<typeof import('./SoundHint.svelte').default>();
  let said = $state<Blob>();

  async function start() {
    if (!['idle', 'done', 'unavailable', 'error'].includes(phase)) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      phase = 'unsupported';
      return;
    }
    // A visitor's voice stays on the device. The server is asked, because this page may still think
    // someone is signed in who has signed out in another tab.
    if (!page.data.user) return void (phase = 'signin');
    phase = 'starting';
    said = undefined;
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
    if (blob.size > MAX_AUDIO_BYTES) {
      unavailable = TOO_LARGE;
      return void (phase = 'unavailable');
    }
    if (page.data.pronunciation) {
      said = blob;
      import('./SoundHint.svelte').then((m) => (SoundHint = m.default), () => {});
    }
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
        unavailable = (await res.json().catch(() => null))?.message ?? /* i18n */ 'Speech checking is unavailable right now.';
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
    {#if payload.audioUrl}<AudioButton src={payload.audioUrl} label={$t('Hear the model pronunciation')} />{/if}
    <p class="text-sm font-semibold text-text-muted">🎤 {$t('Say it out loud:')}</p>
  </div>
  <p class="mt-1 text-lg font-semibold text-text" lang="hu">{payload.promptText}</p>
  {#if payload.translation}<p lang={help} class="text-sm italic text-text-muted">{payload.translation}</p>{/if}

  <div class="mt-2 flex flex-wrap items-center gap-3">
    {#if phase !== 'unsupported' && phase !== 'denied' && phase !== 'signin'}
      <button
        onclick={() => phase === 'recording' ? stop() : start()}
        aria-disabled={phase === 'uploading' || phase === 'starting'}
        class="rounded-md px-3 py-1 text-sm font-semibold text-on-action {phase === 'recording' ? 'bg-error' : 'bg-action hover:bg-action-hover'}"
        data-testid={phase === 'recording' ? 'stop' : 'record'}
      >
        {phase === 'recording' ? `■ ${$t('Stop')}` : phase === 'starting' ? $t('Starting…') : phase === 'uploading' ? $t('Checking…') : phase === 'idle' ? `● ${$t('Record')}` : `● ${$t('Try again')}`}
      </button>
    {/if}
    <Verdict result={phase === 'done' ? result : null} />
  </div>

  <div aria-live="polite">
    {#if phase === 'done' && transcript}
      <p class="mt-2 text-sm text-text-muted">{$t('I heard:')} <span lang="hu" class="font-semibold text-text">{transcript}</span></p>
    {:else if phase === 'unsupported'}
      <p class="mt-2 text-sm text-warning-strong">{$t('Your browser doesn\'t support recording here.')}</p>
    {:else if phase === 'denied'}
      <p class="mt-2 text-sm text-warning-strong">{$t('Microphone permission was blocked. Allow it in the address bar and try again.')}</p>
    {:else if phase === 'signin'}
      <p class="mt-2 text-sm text-warning-strong" role="status">{$t('Speaking is checked for signed-in learners.')} <a href="/signup" class="font-semibold underline">{$t('Create a free account')}</a>.</p>
    {:else if phase === 'unavailable'}
      <p class="mt-2 text-sm text-warning-strong">{$t(unavailable)}</p>
    {:else if phase === 'error'}
      <p class="mt-2 text-sm text-error">{$offline ? $t(NEEDS_CONNECTION) : $t("Couldn't check that. Try again!")}</p>
    {/if}
  </div>
  {#if SoundHint && said}<SoundHint audio={said} {exerciseId} model={payload.audioUrl} shown={phase === 'done'} />{/if}
</div>
