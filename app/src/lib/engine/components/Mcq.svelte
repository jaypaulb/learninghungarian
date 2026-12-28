<script lang="ts">
  import { FEEDBACK, type AnswerClass } from '$lib/engine/validate';

  let { payload, onResult }: { payload: { prompt: string; options: string[]; correctIndex: number; translation?: string }; onResult?: (r: AnswerClass, event?: undefined, answer?: string) => void } = $props();

  let picked = $state<number | null>(null);
  let result = $state<AnswerClass | null>(null);

  function choose(i: number) {
    picked = i;
    result = i === payload.correctIndex ? 'correct' : 'wrong';
    onResult?.(result, undefined, payload.options[i]);
  }
</script>

<div>
  <p class="text-text">{payload.prompt}</p>
  {#if payload.translation}<p class="mt-1 text-sm italic text-text-muted">{payload.translation}</p>{/if}
  <div class="mt-2 flex flex-wrap gap-2">
    {#each payload.options as option, i}
      <button
        onclick={() => choose(i)}
        class="rounded-md border px-3 py-1 text-sm {picked === i
          ? result === 'correct'
            ? 'border-success-border bg-success-soft'
            : 'border-error-border bg-error-tint'
          : 'border-field-line hover:bg-panel'}">{option}</button
      >
    {/each}
  </div>
  {#if result}<p class="mt-2 text-sm" role="status" data-testid="feedback">{FEEDBACK[result]}</p>{/if}
</div>
