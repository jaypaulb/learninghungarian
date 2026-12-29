<!-- The tables of a word's forms; for a verb, first the rule for choosing between its two conjugations. -->
<script lang="ts">
  import type { WordSection } from '#lib/server/dict/page.ts';
  import ConjugationRule from './ConjugationRule.svelte';
  import InflectionTable from './InflectionTable.svelte';

  let { section }: { section: WordSection } = $props();
  const CHANGES = ['noun', 'verb', 'adj', 'pron', 'num', 'name'];
  const cells = $derived(section.tables.flatMap((t) => t.rows.flatMap((r) => r.cells)));
</script>

<!-- The page of an inflected form has no forms of its own: its section links to the word. -->
{#if section.tables.length || (CHANGES.includes(section.pos) && !section.formOf)}
  <section aria-labelledby="{section.pos}-forms" class="mt-5" data-testid="forms">
    <h3 id="{section.pos}-forms" class="scroll-mt-4 font-semibold text-text-strong">Forms</h3>
    {#if section.tables.length}
      {#if section.pos === 'verb'}<ConjugationRule />{/if}
      {#each section.tables as table (table.caption)}<InflectionTable {table} />{/each}
      <div class="mt-3 space-y-1 text-sm text-text-muted">
        {#if cells.some((c) => !c.length)}<p>– means that our dictionary has no such form.</p>{/if}
        {#if cells.some((c) => c.some((f) => f.later))}
          <p>Where a cell has more than one form, the more usual one comes first.</p>
        {/if}
        {#if cells.some((c) => c.some((f) => f.other))}
          <p>* A form of a less common word that is also spelled <span lang="hu">{section.lemma}</span>. The more common word has it rarely or not at all. The meanings above are of both.</p>
        {/if}
      </div>
    {:else}
      <p class="mt-1 text-sm text-text-muted">No table for this word yet</p>
    {/if}
  </section>
{/if}
