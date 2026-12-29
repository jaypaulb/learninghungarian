<script lang="ts">
  import { t } from '$lib/i18n';
  import { classifyAnswer, FEEDBACK, normalize, type AnswerClass } from '$lib/engine/validate';

  let { payload, onResult }: { payload: { prompt: string; instruction: string; answer: string; translation?: string }; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  let value = $state('');
  let result = $state<AnswerClass | null>(null);
  let revealed = $state(false);

  function check() {
    result = classifyAnswer(value, payload.answer);
    onResult?.(result, undefined, value);
  }
</script>

<div>
  <p class="text-sm font-semibold text-slate-600">{payload.instruction}</p>
  <p class="mt-1 text-slate-700">{payload.prompt}</p>
  {#if payload.translation}<p class="mt-1 text-sm italic text-slate-600">{payload.translation}</p>{/if}
  <div class="mt-2 flex items-center gap-3">
    <input
      bind:value
      onkeydown={(e) => e.key === 'Enter' && check()}
      class="w-72 min-w-0 rounded-md border border-slate-300 px-3 py-1"
      aria-label={$t('transformed sentence')}
    />
    <button onclick={check} class="rounded-md bg-teal-700 px-3 py-1 text-sm font-semibold text-white hover:bg-teal-800">{$t('Check')}</button>
  </div>
  <div class="mt-2 flex items-center gap-3">
    {#if result}<span class="text-sm" role="status" data-testid="feedback">{$t(FEEDBACK[result])}</span>{/if}
    {#if result && result !== 'correct'}
      <button onclick={() => (revealed = true)} class="text-sm text-slate-600 hover:underline">{$t('Show answer')}</button>
    {/if}
    {#if revealed}<span class="text-sm font-semibold text-teal-700">{payload.answer}</span>{/if}
    <!-- Right but for punctuation: show how it is written. -->
    {#if result === 'correct' && normalize(value) !== normalize(payload.answer ?? '')}<span class="text-sm font-semibold text-teal-700">{payload.answer}</span>{/if}
  </div>
</div>
