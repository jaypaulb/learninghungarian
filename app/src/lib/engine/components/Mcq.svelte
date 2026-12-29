<script lang="ts">
  import { t } from '$lib/i18n';
  import Verdict from './Verdict.svelte';
  import Marked from '$lib/content/Marked.svelte';
  import type { AnswerClass } from '$lib/engine/validate';

  let { payload, langs = {}, help, onResult }: { payload: { prompt: string; options: string[]; correctIndex: number; translation?: string }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  let picked = $state<number | null>(null);
  let result = $state<AnswerClass | null>(null);

  function choose(i: number) {
    picked = i;
    result = i === payload.correctIndex ? 'correct' : 'wrong';
    onResult?.(result, undefined, payload.options[i]);
  }
</script>

<div>
  <p class="text-slate-700"><Marked text={payload.prompt} lang={langs.prompt} {help} /></p>
  {#if payload.translation}<p lang={help} class="mt-1 text-sm italic text-slate-600">{payload.translation}</p>{/if}
  <div class="mt-2 flex flex-wrap gap-2">
    {#each payload.options as option, i}
      <button
        onclick={() => choose(i)}
        class="rounded-md border px-3 py-1 text-sm {picked === i
          ? result === 'correct'
            ? 'border-emerald-500 bg-emerald-50'
            : 'border-red-400 bg-red-50'
          : 'border-slate-300 hover:bg-slate-50'}"><Marked text={option} lang={langs.options} {help} /></button
      >
    {/each}
  </div>
  <Verdict {result} class="block mt-2" />
</div>
