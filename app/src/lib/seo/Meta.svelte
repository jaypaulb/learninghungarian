<script lang="ts">
  // The one place a page's title, description and social tags are written. Exactly one per page.
  import { page } from '$app/stores';

  let {
    title,
    description,
    path,
    image = '/og-default.png',
    noindex = false,
    jsonLd
  }: {
    title: string;
    description: string;
    path: string;
    image?: string;
    noindex?: boolean;
    /** Structured data (schema.org), without "@context". */
    jsonLd?: Record<string, unknown>;
  } = $props();

  const url = $derived(new URL(path, $page.url.origin).href);
  const imageUrl = $derived(new URL(image, $page.url.origin).href);
  // "<" is escaped so that no value can close the script element.
  const json = $derived(
    jsonLd && JSON.stringify({ '@context': 'https://schema.org', ...jsonLd }).replace(/</g, '\\u003c')
  );
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  {#if noindex}
    <meta name="robots" content="noindex" />
  {:else}
    <link rel="canonical" href={url} />
  {/if}
  <meta property="og:site_name" content="Magyarul" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={url} />
  <meta property="og:image" content={imageUrl} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={description} />
  <meta name="twitter:image" content={imageUrl} />
  {#if json}{@html `<script type="application/ld+json">${json}</` + `script>`}{/if}
</svelte:head>
