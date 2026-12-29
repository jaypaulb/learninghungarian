<script lang="ts">
  import { t } from '$lib/i18n';
  import type { AnswerClass } from '$lib/engine/validate';
  import type { SelfGrade } from '$lib/engine/scheduler';

  let { onGrade }: { onGrade: (result: AnswerClass, selfGraded?: SelfGrade) => void } = $props();
  const button = 'min-h-11 rounded-md border px-3 py-2 text-sm';
</script>

<div lang={$t.own} class="flex flex-wrap justify-center gap-2">
  <button onclick={() => onGrade('wrong')} class="{button} border-red-300 text-red-700 hover:bg-red-50">{$t('Didn\'t know')}</button>
  <button onclick={() => onGrade('correct', 'hard')} class="{button} border-amber-300 text-amber-800 hover:bg-amber-50">{$t('Hard')}</button>
  <button onclick={() => onGrade('correct')} class="{button} border-emerald-300 text-emerald-700 hover:bg-emerald-50">{$t('Knew it')}</button>
  <button onclick={() => onGrade('correct', 'easy')} class="{button} border-teal-300 text-teal-700 hover:bg-teal-50">{$t('Easy')}</button>
</div>
