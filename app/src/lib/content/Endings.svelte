<!-- Text in which an ending such as -ban stays on one line: browsers may break a line after its hyphen.
     The characters stay as they are, so copying and searching find what was written. -->
<script lang="ts">
  let { text, lang }: { text: string; lang?: string } = $props();
</script>

<!-- No white space between the tags: the text shown must be exactly the text given. One element around
     it all, or a flex link would take each piece as an item and drop the spaces between them. -->
<span {lang}>{#each text.split(/((?<![\p{L}\p{N}])-\p{L}+-?)/u) as part, i}{#if i % 2}<span class="whitespace-nowrap">{part}</span>{:else}{part}{/if}{/each}</span>
