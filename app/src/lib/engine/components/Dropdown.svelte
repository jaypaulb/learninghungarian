<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import Verdict from './Verdict.svelte';
  import Marked from '#lib/content/Marked.svelte';
  import { onMount } from 'svelte';
  import type { AnswerClass } from '#lib/engine/validate.ts';

  let { payload, langs = {}, help, onResult }: { payload: { prompt: string; options: string[]; correct: string; translation?: string }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  let result = $state<AnswerClass | null>(null);
  let ready = $state(false); // a choice made before the scripts run would be neither marked nor saved
  onMount(() => void (ready = true));

  function onChange(e: Event) {
    const v = (e.target as HTMLSelectElement).value;
    if (!v) return;
    result = v === payload.correct ? 'correct' : 'wrong';
    onResult?.(result, undefined, v);
  }
</script>

<div>
  <p class="text-text">
    {#each payload.prompt.split('___') as part, i}
      <Marked text={part} lang={langs.prompt} {help} />{#if i < payload.prompt.split('___').length - 1}<select
          onchange={onChange}
          disabled={!ready}
          class="mx-1 max-w-[calc(100%-0.5rem)] rounded-md border border-field-line bg-card px-2 py-1 disabled:opacity-60"
          aria-label={$t('choose')}
        >
          <option value="">…</option>
          {#each payload.options as option}<option value={option} lang={langs.options === 'hu' ? 'hu' : help}>{option}</option>{/each}
        </select>{/if}
    {/each}
  </p>
  {#if payload.translation}<p lang={help} class="mt-1 text-sm italic text-text-muted">{payload.translation}</p>{/if}
  <Verdict {result} class="block mt-2" />
</div>
