<script lang="ts">
  import { untrack } from 'svelte';
  import { t } from '#lib/i18n.ts';
  import Verdict from './Verdict.svelte';
  import HuText from '#lib/word/HuText.svelte';
  import { dialogueSentence } from '../../../../scripts/dialogue.mjs';
  import { classifyAnswer, normalize, type AnswerClass } from '#lib/engine/validate.ts';

  type Gap = { before: string; answer: string; after: string; translation?: string };
  let { payload, langs = {}, help, onResult }: { payload: { intro?: string; gaps: Gap[] }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  const initialGaps = untrack(() => payload.gaps);
  let values = $state<string[]>(initialGaps.map(() => ''));
  let results = $state<(AnswerClass | null)[]>(initialGaps.map(() => null));

  function check(i: number) {
    results[i] = classifyAnswer(values[i], payload.gaps[i].answer);
    if (results.every((r) => r !== null)) {
      const worst: AnswerClass = results.includes('wrong') ? 'wrong' : results.includes('accent') ? 'accent' : 'correct';
      onResult?.(worst, undefined, values.join(' / '));
    }
  }
</script>

<div>
  {#if payload.intro}<p lang={help} class="text-sm italic text-text-muted">{payload.intro}</p>{/if}
  <ol class="mt-2 space-y-3">
    {#each payload.gaps as gap, i}
      <li class="text-text">
        <span lang="hu">{gap.before}</span>
        <input
          lang="hu"
          bind:value={values[i]}
          oninput={() => (results[i] = null)}
          onkeydown={(e) => e.key === 'Enter' && check(i)}
          class="mx-1 w-28 rounded-md border border-field-line px-2 py-1 text-center"
          aria-label={$t('gap {n}', { n: i + 1 })}
        />
        <span lang="hu">{gap.after}</span>
        <button onclick={() => check(i)} class="ml-2 min-h-9 rounded-md bg-action px-3 py-1.5 text-xs font-semibold text-on-action hover:bg-action-hover">{$t('Check')}</button>
        <Verdict result={results[i]} id="feedback-{i}" class="ml-2" />
        {#if results[i] === 'correct' && normalize(values[i]) !== normalize(gap.answer)}<span lang="hu" class="ml-2 text-sm font-semibold text-action">{gap.answer}</span>{/if}
        <!-- The finished line, to tap its words: only once every gap is right, as a line can hold the
             answer to another gap. A gap can split a word (almá + t), so the halves are never tappable. -->
        {#if results.every((r) => r === 'correct')}
          {const [, speaker = '', said] = $derived(/^([A-Z]: )?(.*)$/s.exec(dialogueSentence(gap))!)}
          <p class="mt-1" data-testid="line">{speaker}<span lang="hu"><HuText text={said} /></span></p>
        {/if}
        {#if gap.translation}<p lang={help} class="text-xs italic text-text-muted">{gap.translation}</p>{/if}
      </li>
    {/each}
  </ol>
</div>
