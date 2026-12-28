<!-- The place of the table of forms, which W09 builds here. -->
<script lang="ts">
  let { pos }: { pos: string } = $props();
  const CHANGES = ['noun', 'verb', 'adj', 'pron', 'num', 'name'];
</script>

{#if CHANGES.includes(pos)}
  <section aria-labelledby="{pos}-forms" class="mt-5" data-testid="forms">
    <h3 id="{pos}-forms" class="font-semibold text-text-strong">Forms</h3>
    <p class="mt-1 text-sm text-text-muted">
      The table of forms is not built yet. The <a href="/dictionary" class="text-action underline">search</a> already finds this word by its forms.
    </p>
  </section>
{/if}
