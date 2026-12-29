<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import Verdict from './Verdict.svelte';
  import Marked from '#lib/content/Marked.svelte';
  import { classifyQuantity, type QuantityKind } from '#lib/engine/numbers-hu.ts';
  import { classifyAny, normalize, type AnswerClass } from '#lib/engine/validate.ts';

  let { payload, langs = {}, help, onResult }: { payload: { prompt: string; answer: string; accept?: string[]; translation?: string; hint?: string; quantity?: { of: QuantityKind; value: string; said: string; wordsOnly: boolean }; wide?: boolean }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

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
  <p class="text-text">
    {#each payload.prompt.split('___') as part, i}
      <Marked text={part} lang={langs.prompt} {help} />{#if i < payload.prompt.split('___').length - 1}<input
          lang="hu"
          bind:value
          onkeydown={(e) => e.key === 'Enter' && check()}
          class="mx-1 {payload.wide ? 'w-[calc(100%-0.5rem)] max-w-sm' : 'w-32'} rounded-md border border-field-line px-3 py-1 text-center"
          aria-label={$t('answer')}
        />{/if}
    {/each}
  </p>
  {#if payload.translation}<p lang={help} class="mt-1 text-sm italic text-text-muted">{payload.translation}</p>{/if}
  {#if payload.hint}<p lang={help} class="mt-1 text-xs italic text-text-muted">{payload.hint}</p>{/if}
  <div class="mt-2 flex flex-wrap items-center gap-3">
    <button onclick={check} class="rounded-md bg-action px-3 py-1 text-sm font-semibold text-on-action hover:bg-action-hover">{$t('Check')}</button>
    <Verdict {result} />
    {#if result && result !== 'correct'}
      <button onclick={() => (revealed = true)} class="text-sm text-text-muted hover:underline">{$t('Show answer')}</button>
    {/if}
    <span lang="hu" aria-live="polite" class="font-semibold text-action">{#if revealed}{right.join(' / ')}{/if}</span>
    <!-- Right but for punctuation: show how it is written. -->
    {#if result === 'correct' && !right.some((r) => normalize(value) === normalize(r))}<span lang="hu" class="font-semibold text-action">{payload.answer}</span>{/if}
  </div>
</div>
