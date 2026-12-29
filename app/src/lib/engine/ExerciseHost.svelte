<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { page } from '$app/state';
  import InEnglish from '#lib/content/InEnglish.svelte';
  import { textLangs } from '../../../scripts/i18n.mjs';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import { newAnswerEvent, type AnswerEvent } from './send-answer';
  import FillBlank from './components/FillBlank.svelte';
  import Mcq from './components/Mcq.svelte';
  import Dropdown from './components/Dropdown.svelte';
  import CardFlip from './components/CardFlip.svelte';
  import SentenceBuild from './components/SentenceBuild.svelte';
  import Transform from './components/Transform.svelte';
  import Dialogue from './components/Dialogue.svelte';
  import Listening from './components/Listening.svelte';
  import Speaking from './components/Speaking.svelte';
  import ExplainThis from './ExplainThis.svelte';

  let {
    exercise,
    done = false,
    explain = false,
    onResult,
    onAudioFail
  }: {
    /** `textLang`: what it is translated into, if it is. */
    exercise: { id: string; type: string; payload: unknown; textLang?: string };
    done?: boolean;
    /** Offer "Explain this" after a mistake: signed in, and the model for it is available. */
    explain?: boolean;
    /** What it returns settles when the answer is stored. */
    onResult?: (exerciseId: string, r: AnswerClass, event: AnswerEvent) => unknown;
    /** The clip of a listening exercise would not play. */
    onAudioFail?: () => void;
  } = $props();

  let mistake = $state<{ answer: string; result: 'wrong' | 'accent'; saved: Promise<unknown> } | null>(null);

  const components: Record<string, unknown> = {
    fill_blank: FillBlank,
    mcq: Mcq,
    dropdown: Dropdown,
    card_flip: CardFlip,
    sentence_build: SentenceBuild,
    transform: Transform,
    dialogue: Dialogue,
    listening: Listening
  };
  // Speaking is special-cased: it posts to /api/speech itself, so it needs
  // the exercise id. It reports the event it sent there, so the same answer
  // arriving again at /api/attempts is not counted twice.

  // $derived: must track the prop, not capture its initial value —
  // positional reuse across navigations otherwise pairs an old component
  // type with a new payload.
  const Component = $derived(components[exercise.type] as typeof Listening | undefined);
  const langs = $derived(textLangs(exercise));
  const help = $derived($t.of(exercise.textLang));
  // `answer` is what the learner gave. A flashcard has none, so it is never explained.
  function report(r: AnswerClass, event = newAnswerEvent(page.data.user?.id), answer?: string) {
    const saved = Promise.resolve(onResult?.(exercise.id, r, event));
    mistake = r === 'correct' || answer === undefined ? null : { answer, result: r, saved };
  }
</script>

<!-- The controls are in the learner's language, on a page in English too. -->
<div lang={$t.own} class="rounded-lg border border-panel-muted p-4" data-exercise-id={exercise.id} data-exercise-type={exercise.type}>
  {#if done}<p class="mb-2 text-xs font-semibold text-success-strong" data-testid="done">✓ {$t('Done on this device')}</p>{/if}
  <InEnglish textLang={exercise.textLang} />
  {#if exercise.type === 'speaking'}
    <Speaking payload={exercise.payload as never} exerciseId={exercise.id} {help} onResult={report} />
  {:else if Component}
    <Component payload={exercise.payload as never} {langs} {help} onResult={report} {onAudioFail} />
  {:else}
    <!-- Future types (listening/speaking, SP3) render a placeholder, never crash. -->
    <p class="text-sm text-text-muted">This exercise type ({exercise.type}) isn't available yet.</p>
  {/if}
  {#if explain && mistake}
    {#key mistake}<ExplainThis exerciseId={exercise.id} {...mistake} />{/key}
  {/if}
</div>
