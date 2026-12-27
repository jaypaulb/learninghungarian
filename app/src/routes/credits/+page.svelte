<script lang="ts">
  const sources = [
    {
      name: 'HuSpaCy (model hu_core_news_lg), SzegedAI and MILAB',
      use: 'Dictionary forms and grammar tags of Hungarian words',
      licence: 'CC BY-SA 4.0',
      link: 'https://huggingface.co/huspacy/hu_core_news_lg'
    },
    {
      name: 'hunspell-hu, László Németh and Ferenc Godó',
      use: 'Hungarian spell checking',
      licence: 'GPL 3+, LGPL 3+ or MPL 2.0+',
      link: 'https://github.com/LibreOffice/dictionaries/tree/master/hu_HU'
    }
  ];
</script>

<svelte:head>
  <title>Credits · Magyarul</title>
  <meta name="description" content="The outside sources Magyarul uses, and their licences." />
</svelte:head>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-teal-700">Credits</h1>
  <p class="mt-4 leading-relaxed">Magyarul is built on other people’s work.</p>
  <ul class="mt-6 space-y-4">
    {#each sources as s}
      <li class="leading-relaxed">
        <a href={s.link} class="font-semibold text-teal-700 underline">{s.name}</a>
        <p>{s.use}. Licence: {s.licence}.</p>
      </li>
    {/each}
  </ul>
</main>
