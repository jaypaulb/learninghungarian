<script lang="ts">
  // The hint on one sound of a speaking exercise. It may come later than the result, or not at all.
  import { onMount } from 'svelte';
  import { t } from '#lib/i18n.ts';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import type { SentenceHint } from '#lib/server/pron/client.ts';
  import AudioButton from './AudioButton.svelte';

  let { audio, exerciseId, model, shown }: { audio: Blob; exerciseId: string; model?: string; shown: boolean } = $props();
  let hint = $state<SentenceHint>();
  const remark = $derived(hint?.remark);
  /** The sentence in pieces: every second one is the name of a slot, filled with Hungarian. */
  const sentence = $derived($t('In {word}, the {sound} sounded like {heard}.').split(/\{(word|sound|heard)\}/) as (string | 'word' | 'sound' | 'heard')[]);

  onMount(async () => {
    const form = new FormData();
    form.append('audio', audio, 'speech.webm');
    form.append('exerciseId', exerciseId);
    const res = await fetch('/api/pronounce', { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    hint = (res?.ok ? await res.json().catch(() => null) : null) ?? { judged: false, remark: null };
  });
</script>

<div aria-live="polite">
  {#if shown && remark}
    <div class="mt-3" data-testid="sound-hint">
      <p>
        {#each sentence as piece, i}{#if i % 2}<span lang="hu" class="font-semibold">{remark[piece as 'word']}</span>{:else}{piece}{/if}{/each}
        {model ? $t('Listen to the model again and compare.') : ''}
      </p>
      {#if model}<div class="mt-2"><AudioButton src={model} label={$t('Compare with the model')} /></div>{/if}
      <p class="mt-2 text-xs text-text-muted">{$t('Automatic feedback, may be wrong. It is not a mark: only one sound was checked.')}</p>
    </div>
  {:else if shown && hint && hint.judged !== null}
    <p class="mt-3 text-sm" data-testid="sound-hint">
      {hint.judged
        ? $t('No remark on the sound we checked. Play the sentence again and compare it with how you said it.')
        : $t('We could not check a sound in this one. Play the sentence again and compare it yourself.')}
    </p>
  {/if}
</div>
{#if shown && remark}
  <FeedbackForm small label={/* i18n */ 'Report this hint'} context="Pronunciation hint in {exerciseId}: “{remark.sound}” in “{remark.word}” was heard as “{remark.heard}”. " />
{/if}
