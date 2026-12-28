<script lang="ts">
  import { classifyQuantity, type QuantityKind } from '$lib/engine/numbers-hu';
  import { classifyAnswer, FEEDBACK, normalize, type AnswerClass } from '$lib/engine/validate';
  import AudioButton from './AudioButton.svelte';

  type Payload = {
    audioUrl?: string;
    mode: 'transcribe' | 'meaning';
    answer?: string;
    options?: string[];
    correctIndex?: number;
    translation?: string;
    hint?: string;
    /** A number, price, time or date: judged by its value, however it is written. */
    quantity?: { of: QuantityKind; value: string; said: string };
    /** What to do, instead of "type exactly what you hear". */
    instruction?: string;
  };
  let { payload, onResult, onAudioFail }: { payload: Payload; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void; onAudioFail?: () => void } = $props();

  let value = $state('');
  let picked = $state<number | null>(null);
  let result = $state<AnswerClass | null>(null);
  let revealed = $state(false);

  function checkTranscribe() {
    const q = payload.quantity;
    result = q ? classifyQuantity(value, q.of, q.value, q.said) : classifyAnswer(value, payload.answer ?? '');
    onResult?.(result, undefined, value);
  }
  function choose(i: number) {
    picked = i;
    result = i === payload.correctIndex ? 'correct' : 'wrong';
    onResult?.(result, undefined, payload.options?.[i]);
  }
</script>

<div>
  <div class="flex items-center gap-3">
    {#if payload.audioUrl}
      <AudioButton src={payload.audioUrl} label="Play the Hungarian" onFail={onAudioFail} />
    {/if}
    <p class="text-sm font-semibold text-slate-600">
      🎧 Listen{payload.mode === 'transcribe' ? `, then ${payload.instruction ?? 'type exactly what you hear'}.` : ': what does it mean?'}
    </p>
  </div>
  {#if payload.hint}<p class="mt-1 text-xs italic text-slate-600">{payload.hint}</p>{/if}

  {#if payload.mode === 'transcribe'}
    <div class="mt-2 flex items-center gap-3">
      <input
        bind:value
        onkeydown={(e) => e.key === 'Enter' && checkTranscribe()}
        class="w-64 min-w-0 rounded-md border border-slate-300 px-3 py-1"
        aria-label="what you heard"
      />
      <button onclick={checkTranscribe} class="rounded-md bg-teal-700 px-3 py-1 text-sm font-semibold text-white hover:bg-teal-800">Check</button>
    </div>
    <div class="mt-2 flex items-center gap-3">
      {#if result}<span class="text-sm" role="status" data-testid="feedback">{FEEDBACK[result]}</span>{/if}
      {#if result && result !== 'correct'}
        <button onclick={() => (revealed = true)} class="text-sm text-slate-600 hover:underline">Show answer</button>
      {/if}
      {#if revealed}<span class="text-sm font-semibold text-teal-700">{payload.answer}</span>{/if}
    <!-- Right but for punctuation: show how it is written. -->
    {#if result === 'correct' && normalize(value) !== normalize(payload.answer ?? '')}<span class="text-sm font-semibold text-teal-700">{payload.answer}</span>{/if}
    </div>
  {:else}
    <div class="mt-2 flex flex-wrap gap-2">
      {#each payload.options ?? [] as option, i}
        <button
          onclick={() => choose(i)}
          class="rounded-md border px-3 py-1 text-sm {picked === i
            ? result === 'correct'
              ? 'border-emerald-500 bg-emerald-50'
              : 'border-red-400 bg-red-50'
            : 'border-slate-300 hover:bg-slate-50'}">{option}</button
        >
      {/each}
    </div>
    {#if result}<p class="mt-2 text-sm" role="status" data-testid="feedback">{FEEDBACK[result]}</p>{/if}
  {/if}
  {#if result && payload.translation}<p class="mt-1 text-sm italic text-slate-600">{payload.translation}</p>{/if}
</div>
