<script lang="ts">
  // Shown after a hand-in whose answers arrived too late to count.
  import { page } from '$app/stores';
</script>

{#if $page.url.searchParams.has('late')}
  <p class="mt-4 rounded-lg bg-warning-tint p-4 text-warning-strong" role="alert">
    The section had already closed, so your last answers arrived too late and were not counted.
  </p>
{/if}
