<script lang="ts">
  import { page } from '$app/stores';
  import type { AnswerClass } from '$lib/engine/validate';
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

  let { exercise, done = false, onResult }: { exercise: { id: string; type: string; payload: unknown }; done?: boolean; onResult?: (exerciseId: string, r: AnswerClass, event: AnswerEvent) => void } = $props();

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
  const Component = $derived(components[exercise.type] as typeof FillBlank | undefined);
  const report = (r: AnswerClass, event = newAnswerEvent($page.data.user?.id)) => onResult?.(exercise.id, r, event);
</script>

<div class="rounded-lg border border-slate-100 p-4" data-exercise-id={exercise.id} data-exercise-type={exercise.type}>
  {#if done}<p class="mb-2 text-xs font-semibold text-success-strong" data-testid="done">✓ Done on this device</p>{/if}
  {#if exercise.type === 'speaking'}
    <Speaking payload={exercise.payload as never} exerciseId={exercise.id} onResult={report} />
  {:else if Component}
    <Component payload={exercise.payload as never} onResult={report} />
  {:else}
    <!-- Future types (listening/speaking, SP3) render a placeholder, never crash. -->
    <p class="text-sm text-slate-600">This exercise type ({exercise.type}) isn't available yet.</p>
  {/if}
</div>
