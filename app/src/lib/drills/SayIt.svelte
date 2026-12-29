<script lang="ts">
  // After a sound pair: the learner says the word, and may get one hint. No mark, and nothing is kept.
  import { onDestroy } from 'svelte';
  import { page } from '$app/stores';
  import AudioButton from '$lib/engine/components/AudioButton.svelte';
  import FeedbackForm from '$lib/engine/FeedbackForm.svelte';
  import { startRecording, type Recording } from '$lib/speech/record';
  import type { DrillItem } from './types';

  let { word, other }: NonNullable<DrillItem['say']> = $props();

  const SECONDS = 4;
  let phase = $state<'idle' | 'starting' | 'recording' | 'checking' | 'done'>('idle');
  let saidOther = $state(false);
  let problem = $state('');
  let recording: Recording | null = null;
  let gone = false;
  onDestroy(() => {
    gone = true;
    recording?.cancel();
  });

  async function press() {
    if (phase === 'recording') return recording?.stop();
    if (phase === 'starting' || phase === 'checking') return;
    problem = '';
    phase = 'starting';
    try {
      recording = await startRecording(SECONDS, check, () => !gone);
      if (recording) phase = 'recording';
    } catch (e) {
      problem = (e as Error).message;
      phase = 'idle';
    }
  }

  async function check(audio: Blob) {
    phase = 'checking';
    const form = new FormData();
    form.append('audio', audio, 'speech.webm');
    form.append('word', word.hu);
    form.append('other', other.hu);
    const res = await fetch('/api/pronounce', { method: 'POST', body: form }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (res?.status === 429) problem = body?.message ?? 'Wait a minute and try again.';
    // Without an answer there is simply no remark: the learner can still compare by ear.
    saidOther = body?.other === true;
    phase = problem ? 'idle' : 'done';
  }
</script>

{#snippet clip(w: typeof word)}
  <span class="inline-flex items-center gap-2"><AudioButton src={w.url} label={w.hu} oneVoice /> <span><span lang="hu" class="font-semibold">{w.hu}</span> ({w.en})</span></span>
{/snippet}

<section aria-label="Say it" class="mt-4 rounded-lg border border-line p-4" data-testid="say-it">
  <p class="font-semibold text-text-strong">Now say it: <span lang="hu">{word.hu}</span></p>
  {#if !$page.data.user}
    <p class="mt-2 text-sm">A hint on how you said it needs an account. <a href="/signup" class="font-semibold text-action underline">Create a free account</a>.</p>
  {:else}
    <div class="mt-2 flex flex-wrap items-center gap-3">
      <AudioButton src={word.url} label={word.hu} oneVoice />
      <button
        onclick={press}
        aria-disabled={phase === 'starting' || phase === 'checking'}
        class="min-h-11 rounded-md px-4 py-2 text-sm font-semibold text-on-action {phase === 'recording' ? 'bg-error' : 'bg-action hover:bg-action-hover'}"
      >
        {phase === 'recording' ? '■ Stop' : phase === 'starting' ? 'Starting…' : phase === 'checking' ? 'Listening…' : phase === 'done' ? '● Say it again' : '● Record'}
      </button>
    </div>
    <div aria-live="polite">
      {#if problem}<p class="mt-2 text-sm text-warning-strong">{problem}</p>{/if}
      {#if phase === 'done'}
        <div data-testid="say-it-hint">
          {#if saidOther}
            <p class="mt-3">This sounded like <span lang="hu" class="font-semibold">{other.hu}</span> ({other.en}). Compare the two:</p>
            <p class="mt-2 flex flex-wrap gap-x-6 gap-y-2">{@render clip(word)} {@render clip(other)}</p>
          {:else}
            <p class="mt-3">No remark. Play the word again and compare it with how you said it.</p>
          {/if}
          <p class="mt-2 text-xs text-text-muted">Automatic feedback, may be wrong. It is not a mark, and your recording is not kept.</p>
        </div>
      {/if}
    </div>
    {#if phase === 'done' && saidOther}
      <FeedbackForm small label="Report this hint" context="Pronunciation hint: “{word.hu}” was heard as “{other.hu}”. " />
    {/if}
  {/if}
</section>
