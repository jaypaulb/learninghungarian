<!-- For a learner who chose another language: who translated this page, or that nobody has yet. In the root layout. -->
<script lang="ts">
  import { page } from '$app/stores';
  import { isTranslated, t } from '$lib/i18n';

  const done = $derived(isTranslated($page) && $page.data.translated !== false);
  const said = $derived(
    done
      ? /* i18n */ 'Machine-translated, not yet checked by a native speaker.'
      : $page.data.translated === false
        ? /* i18n */ 'This part of the course is not translated yet. Its explanations are in English.'
        : /* i18n */ 'This page is not translated yet.'
  );
</script>

{#if $t.lang !== 'en'}
  <aside class="mx-auto mt-4 max-w-3xl px-4 text-sm md:px-8" aria-label={$t('About this translation')} data-testid="translation-note">
    <p class="rounded-lg bg-warning-tint px-4 py-2 text-warning-strong">{$t(said)} <span lang="en">({said})</span></p>
  </aside>
{/if}
