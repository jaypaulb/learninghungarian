<script lang="ts">
  import { t } from '$lib/i18n';
  import Verdict from './Verdict.svelte';
  import { classifyAnswer, normalize, type AnswerClass } from '$lib/engine/validate';

  let { payload, langs = {}, help, onResult }: { payload: { prompt: string; instruction: string; answer: string; translation?: string }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  let value = $state('');
  let result = $state<AnswerClass | null>(null);
  let revealed = $state(false);

  function check() {
    result = classifyAnswer(value, payload.answer);
    onResult?.(result, undefined, value);
  }
</script>

<div>
  <p lang={help} class="text-sm font-semibold text-slate-600">{payload.instruction}</p>
  <p lang="hu" class="mt-1 text-text">{payload.prompt}</p>
  {#if payload.translation}<p lang={help} class="mt-1 text-sm italic text-slate-600">{payload.translation}</p>{/if}
  <div class="mt-2 flex flex-wrap items-center gap-3">
    <input
      lang="hu"
      bind:value
      onkeydown={(e) => e.key === 'Enter' && check()}
      class="w-72 min-w-0 rounded-md border border-slate-300 px-3 py-1"
      aria-label={$t('transformed sentence')}
    />
    <button onclick={check} class="rounded-md bg-teal-700 px-3 py-1 text-sm font-semibold text-white hover:bg-teal-800">{$t('Check')}</button>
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
</div>
