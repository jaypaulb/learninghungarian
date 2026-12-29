<script lang="ts">
  import { t } from '#lib/i18n.ts';
  // The teaching blocks of a lesson or a grammar page. The caller spaces them.
  import AudioButton from '#lib/engine/components/AudioButton.svelte';
  import HuText from '#lib/word/HuText.svelte';
  import Endings from './Endings.svelte';
  import InEnglish from './InEnglish.svelte';
  import Marked from './Marked.svelte';
  import { cardsWhen } from './table-width';

  const hear = (word: string) => $t('Hear {word}', { word });
  let { blocks }: { /** `textLang`: what a block is translated into, if it is. */ blocks: { type: string; payload: unknown; textLang?: string }[] } = $props();
</script>

{#each blocks as block}
  {const help = $derived($t.of(block.textLang))}
  <InEnglish textLang={block.textLang} />
  {#if block.type === 'prose'}
    <p class="text-base leading-relaxed text-text"><Endings text={(block.payload as { text: string }).text} lang={help} /></p>
  {:else if block.type === 'example'}
    {const ex = $derived(block.payload as { hungarian: string; english: string; audioUrl?: string })}
    <div class="flex items-start gap-3 rounded-md bg-panel p-3">
      {#if ex.audioUrl}<AudioButton src={ex.audioUrl} label={$t('Hear it spoken')} />{/if}
      <div>
        <p class="font-semibold text-text" lang="hu"><HuText text={ex.hungarian} /></p>
        <p class="text-sm italic text-text-muted"><Endings text={ex.english} lang={help} /></p>
      </div>
    </div>
  {:else if block.type === 'callout'}
    <div class="rounded-lg bg-action-tint p-4 text-sm leading-relaxed text-heading ring-1 ring-action-line">
      <Endings text={(block.payload as { text: string }).text} lang={help} />
    </div>
  {:else if block.type === 'table'}
    {const t = $derived(block.payload as { headers: string[]; rows: string[][]; audio?: (string | null)[][]; audioColumns?: number[]; lang?: string[] })}
    {const cards = $derived(cardsWhen(t))}
    <!-- In a card, the columns before the first one with audio are its heading, one or two of them. -->
    {const lead = $derived(t.audioColumns?.length ? Math.min(2, Math.max(1, Math.min(...t.audioColumns))) : 1)}
    <div class="overflow-x-auto {cards ? `cards-${cards}` : ''}">
      <!-- The roles are written out because a browser forgets them when `display` changes. -->
      <!-- svelte-ignore a11y_no_redundant_roles -->
      <table role="table" class="w-full text-sm cards:block">
        <thead role="rowgroup" class="cards:hidden"><tr role="row">{#each t.headers as h}<th role="columnheader" class="border-b border-panel-line p-2 text-left font-semibold text-text-muted"><Endings text={h} lang={help} /></th>{/each}</tr></thead>
        <tbody role="rowgroup" class="cards:block cards:space-y-3">
          {#each t.rows as row, r}<tr role="row" class="cards:grid cards:grid-cols-2 cards:gap-x-2 cards:gap-y-1 cards:rounded-md cards:border cards:border-panel-line cards:p-3 cards:md:grid-cols-3">{#each row as cell, c}{const src = $derived(t.audio?.[r][c])}<td role="cell" class="border-b border-panel-muted p-2 text-text cards:border-0 cards:p-1 {c < lead ? 'cards:font-semibold' : ''} {c === lead - 1 ? (lead === 1 ? 'cards:col-span-full' : 'cards:col-start-2 cards:col-end-[-1]') : ''}">{#if cards}<span class="hidden text-xs font-normal text-text-muted {c < lead ? 'cards:sr-only' : 'cards:block'}"><Endings text={t.headers[c]} lang={help} />{' '}</span>{/if}{#if src}<span class="flex items-center gap-2"><AudioButton {src} label={hear(cell)} compact /><span lang="hu"><HuText text={cell} /></span></span>{:else if t.audioColumns?.includes(c)}<span lang="hu"><HuText text={cell} /></span>{:else}<Marked text={cell} lang={t.lang?.[c]} {help} />{/if}</td>{/each}</tr>{/each}
        </tbody>
      </table>
    </div>
  {/if}
{/each}
