<!-- A text of the course with its language on it. In Hungarian text the notes in brackets are in the language of the explanations. -->
<script lang="ts">
  import { notes } from '../../../scripts/i18n.mjs';
  import Endings from './Endings.svelte';

  /** `lang`: what the text is in, 'hu' or else the language of the explanations, which is `help` (undefined where that is the page's). */
  let { text, lang, help }: { text: string; lang?: string; help?: string } = $props();
</script>

<!-- No white space between the tags: the text shown must be exactly the text given. -->
{#if lang === 'hu'}<span lang="hu">{#each notes(text) as part, i}{#if i % 2}<Endings text={part} lang={help ?? 'en'} />{:else}{part}{/if}{/each}</span>{:else}<Endings {text} lang={help} />{/if}
