<!-- The credit a Tatoeba sentence and its translation need wherever either is shown (docs/licences.md). -->
<script lang="ts">
  import type { examplesFor } from '#lib/server/dict/examples.ts';

  type Example = Awaited<ReturnType<typeof examplesFor>>[number];
  let {
    example,
    note = ''
  }: {
    example: Pick<Example, 'author' | 'sourceUrl' | 'licence' | 'licenceUrl' | 'enAuthor' | 'enSourceUrl' | 'enLicence' | 'enLicenceUrl'>;
    note?: string;
  } = $props();
</script>

{#snippet credit(what: string, author: string, source: string, licence: string, licenceUrl: string)}
  {what} by <a href={source} class="text-action underline">{author}</a>,
  <a href={licenceUrl} rel="license" class="whitespace-nowrap text-action underline">{licence}</a>
{/snippet}

<p class="mt-1 text-xs text-text-muted" data-testid="sentence-credit">
  {@render credit('Sentence', example.author, example.sourceUrl, example.licence, example.licenceUrl)} ·
  {@render credit('translation', example.enAuthor, example.enSourceUrl, example.enLicence, example.enLicenceUrl)}{note && ` · ${note}`}
</p>
