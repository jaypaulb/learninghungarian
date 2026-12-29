<!-- Said at a part of a translated page that is in English, because it has no usable translation. A page that is all in English says so once, at its top (TranslationNote). -->
<script lang="ts">
  import { page } from '$app/stores';
  import { isTranslated, t } from '$lib/i18n';

  let { textLang }: { textLang?: string } = $props();
</script>

{#if $t.own && !textLang && isTranslated($page) && $page.data.translated !== false}
  <p lang={$t.own} class="text-xs text-warning-strong" data-testid="in-english">{$t('Not translated yet: in English.')} <span lang="en">(Not translated yet: in English.)</span></p>
{/if}
