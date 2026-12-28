<!-- What was done lately, in words. Nothing is said about days without. -->
<script lang="ts">
  let { lastSeven, run }: { lastSeven: number; run: number } = $props();
</script>

{#if lastSeven}
  <p class="text-sm text-text" data-testid="habit-line">
    Active {lastSeven} of the last 7 days{#if run > 1}<span class="text-text-muted">{' '}· a run of {run} active days</span>{/if}
  </p>
{/if}
