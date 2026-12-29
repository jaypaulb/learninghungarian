<!--
  Hungarian text whose words can be tapped to see what they are. Without a dictionary it is plain
  text. Never use it on anything that would give away the answer to an unanswered exercise.

  A word is a plain span, so that the sentence reads and tabs as text; one listener on the container
  finds the word under a tap. With KeyboardSwitch on, the spans are buttons too. A text that brings a
  `gloss` for each word of its own can be tapped without a dictionary.

  A tap looks a word up and selecting text never does: a long press or a selection is not a tap, and
  a mouse's click waits DOUBLE_CLICK ms so that a double click can call it off. Touch, pen and
  keyboard open at once.
-->
<script module lang="ts">
  // One popover on the page at a time: the key of the word it belongs to.
  let openKey = $state<string | null>(null);

  // shortcut: a double click slower than this sends the look-up before closing it again.
  const DOUBLE_CLICK = 300;
  const LONG_PRESS = 500;
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { t } from '#lib/i18n.ts';
  import { keyboardWords } from './keyboard';
  import { lookupFor, pieces } from './split';
  import type { Answer } from './WordPopover.svelte';

  let {
    text,
    gloss,
    known,
    spoken
  }: {
    text: string;
    /** What the word at this place means here, if the text says. */
    gloss?: (at: number) => string | undefined;
    /** What is already known about the word at this place. With it, the popover asks the server nothing. */
    known?: (from: number, to: number) => Answer;
    /** The stretch of the text that a clip is saying now: its words are outlined. */
    spoken?: [number, number];
  } = $props();
  const id = $props.id();
  const mine = $derived(!!openKey?.startsWith(`${id}:`));

  let anchor = $state<HTMLElement>();
  // When the pointer went down and which it was, and how long the tap at hand waits to open.
  let down = 0;
  let pointer = '';
  let wait = 0;
  // Loaded at the first tap, so that a page nobody taps on does not carry it.
  const popover = async () => {
    const [code] = await Promise.all([import('./WordPopover.svelte'), wait && new Promise((done) => setTimeout(done, wait))]);
    return code;
  };

  const wordAt = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-at]');
  function tap(word: HTMLElement, delay: number) {
    wait = delay;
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

  // The page is listened to only while a word of this block is open.
  $effect(() => {
    if (!mine) return;
    const listening = new AbortController();
    const on = <K extends keyof WindowEventMap>(type: K, heard: (e: WindowEventMap[K]) => void) =>
      window.addEventListener(type, heard, { signal: listening.signal });
    on('keydown', (e) => e.key === 'Escape' && close(true));
    on('click', (e) => {
      // A tap on another word or control keeps the focus there.
      if (outside(e))
        close(!(e.target as Element).closest('[data-at], a, button, input, select, textarea, summary, label, [tabindex]'));
    });
    on('focusin', (e) => outside(e) && close(false));
    return () => listening.abort();
  });

  beforeNavigate(() => void (mine && close(false)));
  onDestroy(() => {
    if (mine) openKey = null;
  });
</script>

<!-- No white space between the tags: the text shown must be exactly the text given. -->
<!-- A span is focusable only when it is a button. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
{#if !page.data.dictionary && !gloss && !known}{text}{:else}<span
    onpointerdown={(e) => ((down = e.timeStamp), (pointer = e.pointerType))}
    onmousedown={(e) => {
      // The second press of a double click selects the word: call the first tap off now, as the
      // press may be held past the wait. Not in the popover, which is inside this element.
      if (e.detail > 1 && mine && wordAt(e)) close(false);
    }}
    onclick={(e) => {
      const held = down ? e.timeStamp - down : 0;
      // A keyboard's click has no count of clicks and no pointer.
      const delay = e.detail && pointer === 'mouse' ? DOUBLE_CLICK : 0;
      down = 0;
      pointer = '';
      // The second click of a double click is not a tap.
      if (e.detail > 1) return;
      const word = wordAt(e);
      // A drag that selects text ends in a click too.
      if (word && held < LONG_PRESS && (window.getSelection()?.isCollapsed ?? true))
        tap(word, delay);
    }}
    onkeydown={(e) => {
      const word = wordAt(e);
      if (!word || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      tap(word, 0);
    }}
    >{#each pieces(text) as piece}{#if piece.word}{const open = $derived(openKey === `${id}:${piece.at}`)}<span
          data-at={piece.at}
          data-open={open || undefined}
          data-speaking={(spoken && piece.at >= spoken[0] && piece.at < spoken[1]) || undefined}
          role={$keyboardWords ? 'button' : undefined}
          tabindex={$keyboardWords ? 0 : undefined}
          aria-haspopup={$keyboardWords ? 'dialog' : undefined}
          aria-expanded={$keyboardWords ? open : undefined}
          class="cursor-pointer underline decoration-text-muted/40 decoration-dotted underline-offset-4 hover:bg-action-tint data-[open]:bg-action-tint data-[speaking]:rounded data-[speaking]:bg-card data-[speaking]:outline data-[speaking]:outline-2 data-[speaking]:outline-action"
          >{piece.text}</span
        >{#if open && anchor}{#await popover() then { default: WordPopover }}<WordPopover
              {...lookupFor(text, piece)}
              gloss={gloss?.(piece.at)}
              ready={known?.(piece.at, piece.at + piece.text.length)}
              {anchor}
              onclose={close}
            />{:catch}<span role="alert" lang={$t.own} class="text-sm text-error">{$t('Couldn’t open. Reload the page.')}</span
            >{/await}{/if}{:else if spoken && /\d/.test(piece.text) && piece.at >= spoken[0] && piece.at < spoken[1]}<span
          data-speaking
          class="rounded bg-card outline outline-2 outline-action">{piece.text}</span
        >{:else}{piece.text}{/if}{/each}</span
  >{/if}
