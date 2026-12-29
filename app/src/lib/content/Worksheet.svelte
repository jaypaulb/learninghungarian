<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { flushSync } from 'svelte';
  import { t } from '#lib/i18n.ts';
  import { COURSE_NOTICE } from './notice';
  import InEnglish from './InEnglish.svelte';
  import Marked from './Marked.svelte';
  import { question, type Piece } from './question';

  let { path, exercises }: { path: string; exercises: { type: string; payload: unknown; textLang?: string }[] } = $props();
  const printing = new MediaQuery('print');
  let preview = $state(false);
</script>

<svelte:window onbeforeprint={() => flushSync(() => { preview = true; })} onafterprint={() => (preview = false)} />

{#snippet piece(p: Piece, help?: string)}{#if p.lang === 'own'}{p.text}{:else}<Marked {...p} {help} />{/if}{/snippet}

<div lang={$t.own} class="hidden print:block">
  {#if (printing.current || preview) && exercises.length}
    {const questions = $derived(exercises.map((e) => ({ ...question(e, $t), textLang: e.textLang, help: $t.of(e.textLang) })))}
    <h2 class="mt-5 text-lg font-semibold">{$t('Practice')}</h2>
    <ol class="list-decimal pl-6">
      {#each questions as q}
        <li class="mt-4 break-inside-avoid">
          <InEnglish textLang={q.textLang} />
          <p class="whitespace-pre-line">{#each q.prompt as p}{@render piece(p, q.help)}{/each}</p>
          {#if q.hint}<p lang={q.help} class="whitespace-pre-line text-sm italic">{q.hint}</p>{/if}
          {#if q.choices}<p>{#each q.choices as p, i}{i ? '  ·  ' : ''}{@render piece(p, q.help)}{/each}</p>{/if}
          <div class="h-9 border-b border-current"></div>
        </li>
      {/each}
    </ol>
    <section class="break-before-page">
      <h2 class="text-lg font-semibold">{$t('Answer key')}</h2>
      <ol class="mt-3 list-decimal space-y-2 pl-6">
        {#each questions as q}<li class="break-inside-avoid">{@render piece(q.answer, q.help)}</li>{/each}
      </ol>
    </section>
  {/if}
  <footer class="mt-6 border-t border-current pt-2 text-xs">
    <span lang="en">{COURSE_NOTICE}</span><br />https://magyarul.nyolc.cc{path}
  </footer>
</div>

<style>
  @media print {
    :global(body:has(main.worksheet)) {
      background: white;
      color: black;
    }
    :global(body:has(main.worksheet) :is(header, nav, button, form, [data-word-popover], [data-testid="save-offline"])),
    /* The page is in a wrapper of the layout, and the sheet says who translated it. */
    :global(body:has(main.worksheet) #main > :not(:has(> main), [data-testid="translation-note"])),
    :global(body:has(main.worksheet) #main > div > :not(main)),
    :global(body:has(main.worksheet) #main ~ footer) {
      display: none !important;
    }
    :global(main.worksheet) {
      padding: 0;
      max-width: none;
    }
    :global(main.worksheet [data-at]) { text-decoration: none; }
    :global(main.worksheet :is(tr, p, li, h1, h2)) { break-inside: avoid; }
    :global(main.worksheet :is(h1, h2)) { break-after: avoid; }
    :global(main.worksheet .overflow-x-auto) { overflow: visible; }
    :global(main.worksheet td) { overflow-wrap: anywhere; }
  }
</style>
