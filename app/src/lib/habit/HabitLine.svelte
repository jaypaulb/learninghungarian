<!-- What was done lately, in words. Nothing is said about days without. -->
<script lang="ts">
  import { t } from '#lib/i18n.ts';
  let { lastSeven, run }: { lastSeven: number; run: number } = $props();
</script>

{#if lastSeven}
  <p lang={$t.own} class="text-sm text-text" data-testid="habit-line">
    {$t('Active {n} of the last 7 days', { n: lastSeven })}{#if run > 1}<span class="text-text-muted">{' '}· {$t('a run of {n} active days', { n: run })}</span>{/if}
  </p>
{/if}
