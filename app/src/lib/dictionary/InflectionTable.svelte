<!-- One table of a word's forms. Where it is too wide, it scrolls in its own box beside its row labels. -->
<script lang="ts">
  import type { FormTable } from '#lib/server/dict/tables.ts';

  let { table }: { table: FormTable } = $props();
  // A box that scrolls must be reachable with the keyboard; one that does not is no stop.
  let room = $state(0);
  let width = $state(0);
</script>

{#snippet content()}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="overflow-x-auto" bind:clientWidth={room} tabindex={width > room ? 0 : undefined} role="group" aria-label={table.caption}>
    <table class="w-full text-sm" bind:offsetWidth={width}>
      <caption class={table.collapsed ? 'sr-only' : 'pb-1 text-left font-semibold text-text-strong'}>{table.caption}</caption>
      <thead>
        <tr>
          <td class="sticky left-0 border-b border-line bg-card"></td>
          {#each table.columns as column}<th scope="col" class="border-b border-line p-2 text-left font-semibold text-text-muted">{column}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each table.rows as row}
          <tr>
            <th scope="row" class="sticky left-0 w-2/5 border-b border-line bg-card py-2 pr-2 text-left align-top font-normal text-text">
              {row.label}{#if row.term}{' '}<span class="text-text-muted">· {row.term}</span>{/if}
            </th>
            {#each row.cells as forms}
              <td class="border-b border-line p-2 align-top text-text-strong">
                {#each forms as { form, other }}<span class="block whitespace-nowrap {other ? 'text-text-muted' : 'font-semibold'}"><span lang="hu">{form}</span>{#if other}<span aria-hidden="true">*</span><span class="sr-only">{' '}(another word)</span>{/if}</span>{:else}<span aria-hidden="true">–</span><span class="sr-only">no form</span>{/each}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/snippet}

{#if table.collapsed}
  <details class="mt-4">
    <summary class="min-h-11 cursor-pointer py-2 font-semibold text-action">{table.caption}</summary>
    {@render content()}
  </details>
{:else}
  <div class="mt-4">{@render content()}</div>
{/if}
