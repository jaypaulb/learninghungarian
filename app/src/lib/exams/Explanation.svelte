<!-- An English explanation in which `…` marks quoted Hungarian. The check of the marks is in
     scripts/content-schema.mjs; an explanation saved before them has none and comes out as it was. -->
<script lang="ts">
  let { text }: { text: string } = $props();
</script>

<!-- No white space between the tags: the text shown must be exactly the text given, less the marks. -->
{#each text.split('`') as part, i}{#if i % 2}<span lang="hu">{part}</span>{:else}{part}{/if}{/each}
