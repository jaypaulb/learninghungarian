<!-- For a learner who chose another language: that a machine translated what is in it, and what is still in English. In the root layout. -->
<script lang="ts">
  import { page } from '$app/stores';
  import { isTranslated, t } from '$lib/i18n';

  // The menu and the controls are translated on every page, so the first line is always true.
  const said = $derived([
    /* i18n */ 'Machine-translated, not yet checked by a native speaker.',
    ...($page.data.translated === false
      ? [/* i18n */ 'This part of the course is not translated yet. Its explanations are in English.']
      : isTranslated($page)
        ? []
        : [/* i18n */ 'This page is not translated yet.'])
  ]);
</script>

{#if $t.lang !== 'en'}
  <aside class="mx-auto mt-4 max-w-3xl px-4 text-sm md:px-8" aria-label={$t('About this translation')} data-testid="translation-note">
    <div class="space-y-1 rounded-lg bg-warning-tint px-4 py-2 text-warning-strong">
      {#each said as line}<p>{$t(line)} <span lang="en">({line})</span></p>{/each}
    </div>
  </aside>
{/if}
