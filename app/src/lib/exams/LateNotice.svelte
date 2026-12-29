<script lang="ts">
  // Shown after a hand-in whose answers arrived too late to count.
  import { page } from '$app/stores';
  import { RUN_TEXT } from './run-text';

  let { text = RUN_TEXT.en } = $props();
</script>

{#if $page.url.searchParams.has('late')}
  <p class="mt-4 rounded-lg bg-warning-tint p-4 text-warning-strong" role="alert">
    {text.late}
  </p>
{/if}
