<!-- A titled list of links to other parts of the course; nothing when it is empty. -->
<script lang="ts">
  import Endings from '#lib/content/Endings.svelte';
  let { id, title, links }: { id: string; title: string; links: { href: string; text: string }[] } = $props();
</script>

{#if links.length}
  <section aria-labelledby={id} class="mt-5">
    <h3 {id} class="font-semibold text-text-strong">{title}</h3>
    <ul>
      {#each links as link (link.href)}
        <li><a href={link.href} class="inline-flex min-h-11 items-center font-semibold text-action underline"><Endings text={link.text} /></a></li>
      {/each}
    </ul>
  </section>
{/if}
