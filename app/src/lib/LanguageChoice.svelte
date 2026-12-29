<!-- The language of the explanations and the interface. A plain form, so that it works without scripts and loads the whole page again. -->
<script lang="ts">
  import { page } from '$app/stores';
  import { t } from '$lib/i18n';

  /** Where it is: a page can have it twice. */
  let { at }: { at: string } = $props();
  const languages = $derived($page.data.languages ?? []);
</script>

{#if languages.length > 1}
  <form method="POST" action="/language" class="mb-4 flex flex-wrap items-center gap-2 text-sm" data-testid="language">
    <input type="hidden" name="back" value={$page.url.pathname + $page.url.search} />
    <span id="language-{at}" class="font-semibold">{$t('Language of the explanations')} <span aria-hidden="true">🌐</span></span>
    <span role="group" aria-labelledby="language-{at}" class="flex flex-wrap gap-2">
      {#each languages as { id, name } (id)}
        <button
          name="lang"
          value={id}
          lang={id}
          aria-pressed={id === $t.lang}
          class="min-h-11 rounded-md border border-action px-3 font-semibold text-action hover:bg-action-tint aria-pressed:bg-action-tint aria-pressed:text-action-hover aria-pressed:ring-2 aria-pressed:ring-action"
          >{name}</button
        >
      {/each}
    </span>
  </form>
{/if}
