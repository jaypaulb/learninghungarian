<script lang="ts">
  import type { AnswerClass } from '$lib/engine/validate';
  import type { SelfGrade } from '$lib/engine/scheduler';

  let { onGrade }: { onGrade: (result: AnswerClass, selfGraded?: SelfGrade) => void } = $props();
  const button = 'min-h-11 rounded-md border px-3 py-2 text-sm';
</script>

<div class="flex flex-wrap justify-center gap-2">
  <button onclick={() => onGrade('wrong')} class="{button} border-error-line text-error hover:bg-error-tint">Didn't know</button>
  <button onclick={() => onGrade('correct', 'hard')} class="{button} border-warning-border text-warning-strong hover:bg-warning-soft">Hard</button>
  <button onclick={() => onGrade('correct')} class="{button} border-success-line text-success hover:bg-success-soft">Knew it</button>
  <button onclick={() => onGrade('correct', 'easy')} class="{button} border-action-border text-action hover:bg-action-tint">Easy</button>
</div>
