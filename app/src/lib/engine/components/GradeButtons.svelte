<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import type { SelfGrade } from '#lib/engine/scheduler.ts';

  let { onGrade }: { onGrade: (result: AnswerClass, selfGraded?: SelfGrade) => void } = $props();
  const button = 'min-h-11 rounded-md border px-3 py-2 text-sm';
</script>

<div lang={$t.own} class="flex flex-wrap justify-center gap-2">
  <button onclick={() => onGrade('wrong')} class="{button} border-error-line text-error hover:bg-error-tint">{$t('Didn\'t know')}</button>
  <button onclick={() => onGrade('correct', 'hard')} class="{button} border-warning-border text-warning-strong hover:bg-warning-soft">{$t('Hard')}</button>
  <button onclick={() => onGrade('correct')} class="{button} border-success-line text-success hover:bg-success-soft">{$t('Knew it')}</button>
  <button onclick={() => onGrade('correct', 'easy')} class="{button} border-action-border text-action hover:bg-action-tint">{$t('Easy')}</button>
</div>
