<script lang="ts">
  import { english, t } from '$lib/i18n';
  import Verdict from './Verdict.svelte';
  import Marked from '$lib/content/Marked.svelte';
  import { classifyQuantity, type QuantityKind } from '$lib/engine/numbers-hu';
  import { classifyAnswer, normalize, type AnswerClass } from '$lib/engine/validate';
  import AudioButton from './AudioButton.svelte';

  type Payload = {
    audioUrl?: string;
    /** A second clip, to compare with the first. */
    secondUrl?: string;
    /** Play these very files: the visitor's choice of voice does not apply. */
    oneVoice?: boolean;
    optionsLang?: 'hu';
    mode: 'transcribe' | 'meaning';
    answer?: string;
    options?: string[];
    correctIndex?: number;
    translation?: string;
    hint?: string;
    /** A number, price, time or date: judged by its value, however it is written. */
    quantity?: { of: QuantityKind; value: string; said: string };
    /** What to do, instead of "type exactly what you hear" or "what does it mean?". */
    instruction?: string;
  };
  let { payload, langs = {}, help, onResult, onAudioFail }: { payload: Payload; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void; onAudioFail?: () => void } = $props();

  let value = $state('');
  let picked = $state<number | null>(null);
  let result = $state<AnswerClass | null>(null);
  let revealed = $state(false);

  const say = $derived(payload.instruction ? english : $t);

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
  <div class="flex flex-wrap items-center gap-3">
    {#if payload.audioUrl}
      <AudioButton src={payload.audioUrl} oneVoice={payload.oneVoice} label={payload.secondUrl ? $t('Play the first word') : $t('Play the Hungarian')} onFail={onAudioFail} />
    {/if}
    {#if payload.secondUrl}
      <AudioButton src={payload.secondUrl} oneVoice={payload.oneVoice} label={$t('Play the second word')} onFail={onAudioFail} />
    {/if}
    <!-- An instruction of its own is English, and so is the sentence around it. -->
    <p lang={payload.instruction && help} class="text-sm font-semibold text-slate-600">
      🎧 {payload.mode === 'transcribe' ? say(/* i18n */ 'Listen, then {task}.', { task: payload.instruction ?? $t('type exactly what you hear') }) : say(/* i18n */ 'Listen: {task}', { task: payload.instruction ?? $t('what does it mean?') })}
    </p>
  </div>
  {#if payload.hint}<p lang={help} class="mt-1 text-xs italic text-slate-600">{payload.hint}</p>{/if}

  {#if payload.mode === 'transcribe'}
    <div class="mt-2 flex flex-wrap items-center gap-3">
      <input
        lang="hu"
        bind:value
        onkeydown={(e) => e.key === 'Enter' && checkTranscribe()}
        class="w-64 min-w-0 rounded-md border border-slate-300 px-3 py-1"
        aria-label={$t('what you heard')}
      />
      <button onclick={checkTranscribe} class="rounded-md bg-teal-700 px-3 py-1 text-sm font-semibold text-white hover:bg-teal-800">{$t('Check')}</button>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-3">
      <Verdict {result} />
      {#if result && result !== 'correct'}
        <button onclick={() => (revealed = true)} class="text-sm text-slate-600 hover:underline">{$t('Show answer')}</button>
      {/if}
      <span lang="hu" aria-live="polite" class="font-semibold text-action">{#if revealed}{payload.answer}{/if}</span>
      <!-- Right but for punctuation: show how it is written. -->
      {#if result === 'correct' && normalize(value) !== normalize(payload.answer ?? '')}<span lang="hu" class="font-semibold text-action">{payload.answer}</span>{/if}
    </div>
  {:else}
    <div class="mt-2 flex flex-wrap gap-2">
      {#each payload.options ?? [] as option, i}
        <button
          onclick={() => choose(i)}
          class="{payload.oneVoice ? 'min-h-11 min-w-20 font-semibold ' : ''}rounded-md border px-3 py-1 text-sm {picked === i
            ? result === 'correct'
              ? 'border-emerald-500 bg-emerald-50'
              : 'border-red-400 bg-red-50'
            : 'border-slate-300 hover:bg-slate-50'}"><Marked text={option} lang={langs.options} {help} /></button
        >
      {/each}
    </div>
    <Verdict {result} class="block mt-2" />
  {/if}
  {#if result && payload.translation}<p lang={help} class="mt-1 text-sm italic text-slate-600">{payload.translation}</p>{/if}
</div>
