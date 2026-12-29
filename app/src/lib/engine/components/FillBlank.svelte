<script lang="ts">
  import { t } from '$lib/i18n';
  import { classifyQuantity, type QuantityKind } from '$lib/engine/numbers-hu';
  import { classifyAny, FEEDBACK, normalize, type AnswerClass } from '$lib/engine/validate';

  let { payload, onResult }: { payload: { prompt: string; answer: string; accept?: string[]; translation?: string; hint?: string; quantity?: { of: QuantityKind; value: string; said: string; wordsOnly: boolean }; wide?: boolean }; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  let value = $state('');
  let result = $state<AnswerClass | null>(null);
  let revealed = $state(false);
  const right = $derived([payload.answer, ...(payload.accept ?? [])]);

  function check() {
    const q = payload.quantity;
    result = q ? classifyQuantity(value, q.of, q.value, q.said, q.wordsOnly) : classifyAny(value, right);
    onResult?.(result, undefined, value);
  }
</script>

<div>
  <p class="text-slate-700">
    {#each payload.prompt.split('___') as part, i}
      {part}{#if i < payload.prompt.split('___').length - 1}<input
          bind:value
          onkeydown={(e) => e.key === 'Enter' && check()}
          class="mx-1 {payload.wide ? 'w-full max-w-sm' : 'w-32'} rounded-md border border-slate-300 px-3 py-1 text-center"
          aria-label={$t('answer')}
        />{/if}
    {/each}
  </p>
  {#if payload.translation}<p class="mt-1 text-sm italic text-slate-600">{payload.translation}</p>{/if}
  {#if payload.hint}<p class="mt-1 text-xs italic text-slate-600">{payload.hint}</p>{/if}
  <div class="mt-2 flex items-center gap-3">
    <button onclick={check} class="rounded-md bg-teal-700 px-3 py-1 text-sm font-semibold text-white hover:bg-teal-800">{$t('Check')}</button>
    {#if result}<span class="text-sm" role="status" data-testid="feedback">{$t(FEEDBACK[result])}</span>{/if}
    {#if result && result !== 'correct'}
      <button onclick={() => (revealed = true)} class="text-sm text-slate-600 hover:underline">{$t('Show answer')}</button>
    {/if}
    {#if revealed}<span class="text-sm font-semibold text-teal-700">{right.join(' / ')}</span>{/if}
    <!-- Right but for punctuation: show how it is written. -->
    {#if result === 'correct' && !right.some((r) => normalize(value) === normalize(r))}<span class="text-sm font-semibold text-teal-700">{payload.answer}</span>{/if}
  </div>
</div>
