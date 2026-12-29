<!--
  A bedtime story for reading aloud to a child: one sentence on the whole screen, in large type with its
  help under every word, and the picture over the top half. A picture stays until the next one.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { Block } from '#lib/engine/reader.ts';
  import type { StoryPicture } from '#lib/engine/story.ts';
  import PlayIcon from './PlayIcon.svelte';

  type Props = {
    title: string;
    sentences: { sid: string; hu: string; en: string; blocks: Block[]; audioUrl: string | null; image: StoryPicture | null }[];
    at: number; // the sentence on the screen
    playing: boolean; // that sentence
    word: number; // its token that is being said, or -1
    failure: string; // why the story could not be finished
    onshow: (index: number) => void;
    onplay: (index: number) => void;
    onclose: () => void;
    onfinish: () => void;
  };
  let { title, sentences, at = $bindable(), playing, word, failure, onshow, onplay, onclose, onfinish }: Props = $props();

  let dialog: HTMLDialogElement;
  let text = $state<HTMLElement>();
  const sentence = $derived(sentences[at]);
  const picture = $derived(sentences.slice(0, at + 1).findLast((s) => s.image)?.image);
  const last = $derived(at === sentences.length - 1);

  onMount(() => {
    dialog.showModal();
    onshow(at);
  });

  function go(to: number) {
    if (to < 0) return;
    if (playing) onplay(at); // pauses it
    at = to;
    text?.scrollTo(0, 0);
    onshow(to);
  }

  const button = 'min-h-12 rounded-md px-4 font-semibold';
</script>

<!-- Its close event also comes from Escape and from a phone's back gesture. -->
<dialog
  bind:this={dialog}
  aria-label="Reading aloud: {title}"
  class="m-0 h-dvh max-h-none w-full max-w-none bg-card p-0 text-text open:flex open:flex-col"
  {onclose}
>
  {#if picture}
    <!-- On an upright phone the picture fills its half and loses its sides; on a wide screen it would lose too much. -->
    <img src="/img/{picture.file}" alt={picture.alt} width="800" height="600" class="h-1/2 w-full shrink-0 bg-action-tint object-contain portrait:object-cover" />
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex: a long sentence scrolls, also with the keyboard -->
  <div bind:this={text} class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3" tabindex="0" role="region" aria-label="Sentence" data-testid="aloud">
    <div class="m-auto w-full max-w-3xl">
      <p class="flex flex-wrap justify-center gap-x-1 gap-y-3">
        {#each sentence.blocks as block, n}
          <span class="flex flex-col items-center px-1.5"
            ><span lang="hu" data-speaking={word === n || undefined} class="whitespace-nowrap rounded text-3xl leading-snug text-text-strong data-[speaking]:outline data-[speaking]:outline-2 data-[speaking]:outline-action md:text-5xl md:leading-snug">{block.before}{block.token.t}{block.after}</span
            ><span class="sr-only">: </span><span class="text-base text-text-muted md:text-lg">{block.token.g}</span><span class="sr-only">; </span></span
          >
        {/each}
      </p>
      {#key sentence.sid}
        <details class="mt-2 text-center">
          <summary class="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-action">Show sentence in English</summary>
          <p class="text-lg">{sentence.en}</p>
        </details>
      {/key}
    </div>
  </div>
  {#if failure && last}<p role="alert" class="shrink-0 px-4 py-2 text-center text-sm text-error">{failure}</p>{/if}
  <div class="flex shrink-0 items-center justify-between gap-2 border-t border-line px-4 py-2">
    <button type="button" class="{button} border border-action text-action hover:bg-action-tint aria-disabled:opacity-40" aria-disabled={at === 0} onclick={() => go(at - 1)}>&larr; Back</button>
    <div class="flex items-center gap-2">
      {#if sentence.audioUrl}
        <button type="button" class="grid h-12 w-12 place-items-center rounded-full bg-action-tint text-action hover:bg-action-line" aria-label={playing ? 'Pause' : 'Play this sentence'} onclick={() => onplay(at)}>
          <PlayIcon name={playing ? 'pause' : 'play'} />
        </button>
      {/if}
      <!-- The focus stays on Next, so the new sentence has to be read out from here. -->
      <p aria-live="polite" aria-atomic="true" class="sr-only">Sentence {at + 1} of {sentences.length}. <span lang="hu">{sentence.hu}</span> {sentence.en}</p>
      <p class="text-sm text-text-muted"><span class="sr-only">Sentence </span>{at + 1}<span aria-hidden="true"> / </span><span class="sr-only"> of </span>{sentences.length}</p>
      <button type="button" class="min-h-12 px-2 text-sm font-semibold text-action underline" onclick={() => dialog.close()}>Close</button>
    </div>
    <button type="button" class="{button} bg-action text-on-action hover:bg-action-hover" onclick={() => (last ? onfinish() : go(at + 1))}>{#if last}The end{:else}Next &rarr;{/if}</button>
  </div>
</dialog>
