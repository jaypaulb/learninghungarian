<script lang="ts">
  // The teaching blocks of a lesson or a grammar page. The caller spaces them.
  import AudioButton from '$lib/engine/components/AudioButton.svelte';
  import HuText from '$lib/word/HuText.svelte';

  let { blocks }: { blocks: { type: string; payload: unknown }[] } = $props();
</script>

{#each blocks as block}
  {#if block.type === 'prose'}
    <p class="text-base leading-relaxed text-slate-700">{(block.payload as { text: string }).text}</p>
  {:else if block.type === 'example'}
    {@const ex = block.payload as { hungarian: string; english: string; audioUrl?: string }}
    <div class="flex items-start gap-3 rounded-md bg-slate-50 p-3">
      {#if ex.audioUrl}<AudioButton src={ex.audioUrl} label="Hear it spoken" />{/if}
      <div>
        <p class="font-semibold text-slate-700" lang="hu"><HuText text={ex.hungarian} /></p>
        <p class="text-sm italic text-slate-600">{ex.english}</p>
      </div>
    </div>
  {:else if block.type === 'callout'}
    <div class="rounded-lg bg-teal-50 p-4 text-sm leading-relaxed text-slate-800 ring-1 ring-teal-200">
      {(block.payload as { text: string }).text}
    </div>
  {:else if block.type === 'table'}
    {@const t = block.payload as { headers: string[]; rows: string[][]; audio?: (string | null)[][]; audioColumns?: number[]; lang?: string[] }}
    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead><tr>{#each t.headers as h}<th class="border-b border-slate-200 p-2 text-left font-semibold text-slate-600">{h}</th>{/each}</tr></thead>
        <tbody>
          {#each t.rows as row, r}<tr>{#each row as cell, c}{@const src = t.audio?.[r][c]}<td class="border-b border-slate-100 p-2 text-slate-700">{#if src}<span class="flex items-center gap-2"><AudioButton {src} label="Hear {cell}" compact /><span lang="hu">{#if t.audioColumns?.includes(c)}<HuText text={cell} />{:else}{cell}{/if}</span></span>{:else if t.audioColumns?.includes(c)}<span lang="hu"><HuText text={cell} /></span>{:else if t.lang?.[c] === 'hu'}<span lang="hu">{cell}</span>{:else}{cell}{/if}</td>{/each}</tr>{/each}
        </tbody>
      </table>
    </div>
  {/if}
{/each}
