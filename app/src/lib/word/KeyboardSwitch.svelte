<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { keyboardWords, restoreKeyboardWords, setKeyboardWords } from './keyboard';

  // `always`: the page's words have help of their own, without a dictionary too.
  let { always = false }: { always?: boolean } = $props();

  // Off until the page's scripts run: a tick before that would be lost without a word.
  let ready = $state(false);
  onMount(() => {
    restoreKeyboardWords();
    ready = true;
  });
</script>

{#if page.data.dictionary || always}
  <label lang={$t.own} class="flex min-h-11 w-fit cursor-pointer has-[:disabled]:cursor-default has-[:disabled]:opacity-60 items-center gap-2 text-sm text-text-muted">
    <input
      type="checkbox"
      role="switch"
      class="h-4 w-4 accent-action"
      checked={$keyboardWords}
      disabled={!ready}
      onchange={(e) => setKeyboardWords(e.currentTarget.checked)}
    />
    {$t('Look up words with the keyboard')}
  </label>
{/if}
