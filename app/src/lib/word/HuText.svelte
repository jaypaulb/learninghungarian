<!--
  Hungarian text whose words can be tapped to see what they are. Without a dictionary it is plain
  text. Never use it on anything that would give away the answer to an unanswered exercise.
-->
<script module lang="ts">
  // One popover on the page at a time: the key of the word it belongs to.
  let openKey = $state<string | null>(null);
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { page } from '$app/stores';
  import { contextFor, runs, type Piece } from './split';

  let { text }: { text: string } = $props();
  const id = $props.id();

  let anchor = $state<HTMLElement>();
  // Loaded at the first tap, so that a page nobody taps on does not carry it.
  const popover = () => import('./WordPopover.svelte');

  function tap(e: MouseEvent, piece: Piece) {
    const key = `${id}:${piece.at}`;
    anchor = e.currentTarget as HTMLElement;
    openKey = openKey === key ? null : key;
  }
  function close(refocus: boolean) {
    openKey = null;
    if (refocus) anchor?.focus({ preventScroll: true });
  }
  onDestroy(() => {
    if (openKey?.startsWith(`${id}:`)) openKey = null;
  });
</script>

<!-- No white space between the tags: the text shown must be exactly the text given. -->
{#if !$page.data.dictionary}{text}{:else}{#each runs(text) as run}{#if typeof run === 'string'}{run}{:else}<span
        class="whitespace-nowrap"
        >{#each run as piece}{#if piece.word}<button
              type="button"
              class="cursor-pointer underline decoration-text-muted/40 decoration-dotted underline-offset-4 hover:bg-action-tint aria-expanded:bg-action-tint"
              aria-haspopup="dialog"
              aria-expanded={openKey === `${id}:${piece.at}`}
              onclick={(e) => tap(e, piece)}>{piece.text}</button
            >{#if openKey === `${id}:${piece.at}` && anchor}{#await popover() then { default: WordPopover }}<WordPopover
                  word={piece.text}
                  {...contextFor(text, piece.at)}
                  {anchor}
                  onclose={close}
                />{:catch}<span role="alert" class="whitespace-normal text-sm text-error">Couldn’t open. Reload the page.</span
                >{/await}{/if}{:else}{piece.text}{/if}{/each}</span
      >{/if}{/each}{/if}
