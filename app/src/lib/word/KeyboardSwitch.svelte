<script lang="ts">
  import { page } from '$app/stores';
  import { onMount } from 'svelte';
  import { keyboardWords, restoreKeyboardWords, setKeyboardWords } from './keyboard';

  onMount(restoreKeyboardWords);
</script>

{#if $page.data.dictionary}
  <label class="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm text-text-muted">
    <input
      type="checkbox"
      role="switch"
      class="h-4 w-4 accent-action"
      checked={$keyboardWords}
      onchange={(e) => setKeyboardWords(e.currentTarget.checked)}
    />
    Look up words with the keyboard
  </label>
{/if}
