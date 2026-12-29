<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { stepName, type Step } from './session';
  let { step }: { step: Step } = $props();
</script>

{#each stepName(step, $t) as { text, lang }}{#if lang}<span {lang}>{text}</span>{:else}{text}{/if}{/each}
