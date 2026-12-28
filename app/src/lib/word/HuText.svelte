<!--
  Hungarian text whose words can be tapped to see what they are. Without a dictionary it is plain
  text. Never use it on anything that would give away the answer to an unanswered exercise.

  A word is a plain span, so that the sentence reads and tabs as text; one listener on the container
  finds the word under a tap. With KeyboardSwitch on, the spans are buttons too.
-->
<script module lang="ts">
  // One popover on the page at a time: the key of the word it belongs to.
  let openKey = $state<string | null>(null);
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/stores';
  import { keyboardWords } from './keyboard';
  import { contextFor, pieces } from './split';

  let { text }: { text: string } = $props();
  const id = $props.id();
  const mine = () => !!openKey?.startsWith(`${id}:`);

  let anchor = $state<HTMLElement>();
  // Loaded at the first tap, so that a page nobody taps on does not carry it.
  const popover = () => import('./WordPopover.svelte');

  const wordAt = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-at]');
  function tap(word: HTMLElement) {
    const key = `${id}:${word.dataset.at}`;
    anchor = word;
    openKey = openKey === key ? null : key;
  }

  function close(refocus: boolean) {
    openKey = null;
    if (!refocus || !anchor) return;
    // A plain word takes the focus only for this: it never becomes a Tab stop.
    if (!anchor.hasAttribute('tabindex')) {
      const word = anchor;
      word.tabIndex = -1;
      word.addEventListener('blur', () => word.removeAttribute('tabindex'), { once: true });
    }
    anchor.focus({ preventScroll: true });
  }

  // Dismissal is here and not in the popover, so that it works while the popover's code is loading.
  // The path as it was at the time: "Try again" is already gone when the click arrives.
  const outside = (e: Event) =>
    !e.composedPath().some((n) => n === anchor || (n instanceof HTMLElement && 'wordPopover' in n.dataset));

  beforeNavigate(() => void (mine() && close(false)));
  onDestroy(() => {
    if (mine()) openKey = null;
  });
</script>

<svelte:window
  onkeydown={(e) => mine() && e.key === 'Escape' && close(true)}
  onclick={(e) => {
    // A tap on another control keeps the focus there.
    if (mine() && outside(e))
      close(!(e.target as Element).closest('a, button, input, select, textarea, summary, label, [tabindex]'));
  }}
  onfocusin={(e) => mine() && outside(e) && close(false)}
/>

<!-- No white space between the tags: the text shown must be exactly the text given. -->
<!-- A span is focusable only when it is a button. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
{#if !$page.data.dictionary}{text}{:else}<span
    onclick={(e) => {
      const word = wordAt(e);
      // A drag that selects text ends in a click, which is not a tap.
      if (word && (window.getSelection()?.isCollapsed ?? true)) tap(word);
    }}
    onkeydown={(e) => {
      const word = wordAt(e);
      if (!word || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      tap(word);
    }}
    >{#each pieces(text) as piece}{#if piece.word}{@const open = openKey === `${id}:${piece.at}`}<span
          data-at={piece.at}
          data-open={open || undefined}
          role={$keyboardWords ? 'button' : undefined}
          tabindex={$keyboardWords ? 0 : undefined}
          aria-haspopup={$keyboardWords ? 'dialog' : undefined}
          aria-expanded={$keyboardWords ? open : undefined}
          class="cursor-pointer underline decoration-text-muted/40 decoration-dotted underline-offset-4 hover:bg-action-tint data-[open]:bg-action-tint"
          >{piece.text}</span
        >{#if open && anchor}{#await popover() then { default: WordPopover }}<WordPopover
              word={piece.text}
              {...contextFor(text, piece.at)}
              {anchor}
              onclose={close}
            />{:catch}<span role="alert" class="text-sm text-error">Couldn’t open. Reload the page.</span
            >{/await}{/if}{:else}{piece.text}{/if}{/each}</span
  >{/if}
