<script lang="ts">
  import { t } from '$lib/i18n';
  import { tick } from 'svelte';
  import { page } from '$app/stores';
  import type { AnswerClass } from '$lib/engine/validate';
  import type { SelfGrade } from '$lib/engine/scheduler';
  import { newAnswerEvent, type AnswerEvent } from '$lib/engine/send-answer';
  import AudioButton from './AudioButton.svelte';
  import Marked from '$lib/content/Marked.svelte';
  import HuText from '$lib/word/HuText.svelte';
  import GradeButtons from './GradeButtons.svelte';

  let { payload, langs = {}, help, onResult }: { payload: { front: string; back: string; audioUrl?: string }; langs?: { prompt?: string; options?: string }; help?: string; onResult?: (r: AnswerClass, event: AnswerEvent) => void } = $props();

  let flipped = $state(false);
  let graded = $state(false);

  let saved = $state<HTMLParagraphElement>();
  async function grade(result: AnswerClass, selfGraded?: SelfGrade) {
    graded = true;
    onResult?.(result, { ...newAnswerEvent($page.data.user?.id), selfGraded });
    await tick();
    saved?.focus();
  }
</script>

<div>
  <div class="flex items-center gap-2">
    {#if payload.audioUrl}<AudioButton src={payload.audioUrl} label={$t('Hear the word')} />{/if}
    <p class="text-sm font-semibold text-slate-600">
      🃏 {$t('Flashcard: do you know what this means? Recall it, then tap the card to check.')}
    </p>
  </div>
  {#if graded}
    <!-- only now can the words be tapped: before, a tap would give the meaning away -->
    <div class="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
      <span class="text-lg font-semibold text-slate-700" lang="hu"><HuText text={payload.front} /></span>
      <span class="mx-2 text-slate-600">=</span>
      <span class="text-lg text-teal-700"><Marked text={payload.back} {help} /></span>
    </div>
  {:else}
    <button
      aria-live="polite"
      onclick={() => (flipped = !flipped)}
      class="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-6 text-center hover:bg-slate-100"
    >
      <span class="sr-only">{$t('flip card:')}</span>
      {#if flipped}
        <span class="text-lg font-semibold text-slate-700"><Marked text={payload.back} {help} /></span>
      {:else}
        <span class="text-lg font-semibold text-slate-700" lang="hu">{payload.front}</span>
        <span class="mt-1 block text-xs font-normal text-slate-600">{$t('tap to reveal')}</span>
      {/if}
    </button>
  {/if}
  {#if flipped && !graded}
    <p class="mt-2 text-center text-xs text-slate-600">{$t('Be honest: this schedules when you\'ll see the word again.')}</p>
    <div class="mt-1"><GradeButtons onGrade={grade} /></div>
  {:else if graded}
    <p class="mt-2 text-center text-sm text-slate-600" bind:this={saved} tabindex="-1" role="status" data-testid="feedback">
      {$t('Saved! This word will come back for review at the right time.')}
    </p>
  {/if}
</div>
