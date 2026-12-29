<script lang="ts">
  // After a sound pair: the learner says the word, and may get one hint. No mark, and nothing is kept.
  import { onDestroy } from 'svelte';
  import { page } from '$app/state';
  import AudioButton from '#lib/engine/components/AudioButton.svelte';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import { NEEDS_CONNECTION, offline } from '#lib/offline/status.ts';
  import { MAX_AUDIO_BYTES, startRecording, TOO_LARGE, type Recording } from '#lib/speech/record.ts';
  import type { DrillItem } from './types';

  let { word, other }: NonNullable<DrillItem['say']> = $props();

  const SECONDS = 4;
  let phase = $state<'idle' | 'starting' | 'recording' | 'checking' | 'done'>('idle');
  let signedOut = $state(false);
  let saidOther = $state<boolean | null>(null); // null: it was not judged
  let notSent = $state(false);
  let problem = $state('');
  let recording: Recording | null = null;
  let gone = false;
  let heading: HTMLElement;
  /** For the page, when this step comes next. */
  export const focus = () => heading.focus();
  onDestroy(() => {
    gone = true;
    recording?.cancel();
  });

  async function press() {
    if (phase === 'recording') return recording?.stop();
    if (phase === 'starting' || phase === 'checking') return;
    problem = '';
    signedOut = false;
    phase = 'starting';
    // The server is asked, because this page may still think someone is signed in who has signed out in another tab.
    const session = await fetch('/api/progress/merge').catch(() => null);
    if (gone) return;
    if (!session?.ok) {
      if (session?.status === 401) signedOut = true;
      else problem = $offline ? NEEDS_CONNECTION : "Couldn't start. Try again!";
      return void (phase = 'idle');
    }
    try {
      recording = await startRecording(SECONDS, check, () => !gone);
      if (recording) phase = 'recording';
    } catch (e) {
      problem = (e as Error).message;
      phase = 'idle';
    }
  }

  async function check(audio: Blob) {
    if (audio.size > MAX_AUDIO_BYTES) {
      problem = TOO_LARGE;
      return void (phase = 'idle');
    }
    phase = 'checking';
    const form = new FormData();
    form.append('audio', audio, 'speech.webm');
    form.append('word', word.hu);
    form.append('other', other.hu);
    const res = await fetch('/api/pronounce', { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    notSent = !res;
    signedOut = res?.status === 401;
    if (res?.status === 429) problem = body?.message ?? 'Wait a minute and try again.';
    saidOther = (res?.ok ? body?.other : null) ?? null;
    phase = problem || signedOut ? 'idle' : 'done';
  }
</script>

{#snippet needsAccount()}
  <p class="mt-2 text-sm">A hint on how you said it needs an account. <a href="/signup" class="font-semibold text-action underline">Create a free account</a>.</p>
{/snippet}

{#snippet clip(w: typeof word)}
  <span class="inline-flex items-center gap-2"><AudioButton src={w.url} label={w.hu} oneVoice /> <span><span lang="hu" class="font-semibold">{w.hu}</span> ({w.en})</span></span>
{/snippet}

<section aria-label="Say it" class="mt-4 rounded-lg border border-line p-4" data-testid="say-it">
  <p bind:this={heading} tabindex="-1" class="font-semibold text-text-strong">Now say it: <span lang="hu">{word.hu}</span></p>
  {#if !page.data.user}
    {@render needsAccount()}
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
      {#if signedOut}{@render needsAccount()}{/if}
      {#if problem}<p class="mt-2 text-sm text-warning-strong">{problem}</p>{/if}
      {#if phase === 'done'}
        <div data-testid="say-it-hint">
          {#if saidOther}
            <p class="mt-3">This sounded like <span lang="hu" class="font-semibold">{other.hu}</span> ({other.en}). Compare the two:</p>
            <p class="mt-2 flex flex-wrap gap-x-6 gap-y-2">{@render clip(word)} {@render clip(other)}</p>
          {:else if saidOther === null}
            <p class="mt-3">{notSent && $offline ? NEEDS_CONNECTION : 'We could not check this one. Play the word again and compare it yourself.'}</p>
          {:else}
            <p class="mt-3">No remark. Play the word again and compare it with how you said it.</p>
          {/if}
          <p class="mt-2 text-xs text-text-muted">{saidOther === null ? 'Your recording is not kept.' : 'Automatic feedback, may be wrong. It is not a mark, and your recording is not kept.'}</p>
        </div>
      {/if}
    </div>
    {#if phase === 'done' && saidOther}
      <FeedbackForm small label="Report this hint" context="Pronunciation hint: “{word.hu}” was heard as “{other.hu}”. " />
    {/if}
  {/if}
</section>
