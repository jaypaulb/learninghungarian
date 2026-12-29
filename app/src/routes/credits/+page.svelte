<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  import interLicence from '../../fonts/OFL.txt?url';
  let { data } = $props();
  // A package that starts using an outside source adds a row here and in NOTICE.md (rules: docs/licences.md).
  // `hints`: only while the site gives hints on sounds.
  const sources = $derived([
    { name: 'Wiktionary, via kaikki.org', use: 'Dictionary', licence: 'CC BY-SA and GFDL', url: 'https://kaikki.org/dictionary/Hungarian/' },
    { name: 'HuSpaCy model', use: 'Language service', licence: 'CC BY-SA 4.0', url: 'https://github.com/huspacy/huspacy' },
    { name: 'hunspell-hu', use: 'Spelling checks', licence: 'GPL, LGPL or MPL', url: 'https://github.com/LibreOffice/dictionaries/tree/master/hu_HU' },
    { name: 'FrequencyWords (OpenSubtitles)', use: 'Word frequency ranks, level word lists and the order of the forms of a word (our own estimates, shared under CC BY-SA 4.0)', licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', url: 'https://github.com/hermitdave/FrequencyWords' },
    { name: 'Tatoeba', use: 'Example sentences with English translations (text unchanged; each sentence and translation credited to its author; a few are CC0), and their audio where its contributor allows it', licence: 'CC BY 2.0 FR', licenceUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', url: 'https://tatoeba.org' },
    { name: 'Wikimedia Commons recordings', use: 'Audio for single words and sound pairs, where allowed (converted to MP3; each recording is credited where it plays)', licence: 'CC0, CC BY or CC BY-SA, set per file', url: 'https://commons.wikimedia.org' },
    { name: 'Mozilla Common Voice 17.0 (Hungarian)', use: `Transcripts for testing speech recognition${data.pronunciation ? ', and recordings for testing the hints on sounds' : ''}`, licence: 'CC0', url: 'https://commonvoice.mozilla.org' },
    { hints: true, name: 'wav2vec2 letter model for Hungarian, by Jonatas Grosman', use: 'Hints on single sounds when you speak', licence: 'Apache 2.0', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0', url: 'https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-hungarian' },
    { hints: true, name: 'wav2vec2 phoneme model, by Facebook AI (Meta)', use: 'Hints on s and sz when you speak', licence: 'Apache 2.0', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0', url: 'https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft' },
    { hints: true, name: 'FLEURS, by Google (Hungarian)', use: 'Recordings for testing the hints on sounds; none is played on this site', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', url: 'https://huggingface.co/datasets/google/fleurs' },
    { name: 'ts-fsrs', use: 'Review scheduler', licence: 'MIT', url: 'https://github.com/open-spaced-repetition/ts-fsrs' },
    { name: 'Plots of works by Benedek Elek and Móra Ferenc', use: 'Stories retold in new words; no file is copied', licence: 'Public domain', url: 'https://mek.oszk.hu' },
    { name: 'Inter typeface', use: 'The lettering on this site', licence: 'SIL Open Font Licence 1.1', licenceUrl: interLicence, url: 'https://rsms.me/inter/' },
    { name: 'OpenAI image generation through Codex', use: 'Making the illustrations', licence: 'OpenAI terms of use', url: 'https://openai.com/policies/row-terms-of-use/' },
    { name: 'ElevenLabs', use: 'Spoken audio served on this site, and spoken replies in conversations, made when you ask to hear one (voices Vica, Miklós, Noémi, Csaba, Zsófia and Attila)', licence: 'ElevenLabs plan terms', url: 'https://elevenlabs.io/terms-of-use' }
  ].filter((s) => !('hints' in s) || data.pronunciation));
</script>

<Meta title="Credits · Magyarul" description="The outside sources Magyarul uses, what each is used for, and its licence." path="/credits" />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Credits</h1>
  <p class="mt-4 leading-relaxed">
    Magyarul is built on other people’s work. <span lang="hu">Köszönjük!</span> (thank you). Some of these sources are in use
    today; others are for features still being built.
  </p>

  <p class="mt-4 leading-relaxed">
    Jaypaul Barrow reserves all rights to the original course content and generated audio.
    The MIT licence covers neither, and you must not use the ElevenLabs clips to train a model.
  </p>

  <table class="mt-6 w-full border-collapse [overflow-wrap:anywhere] text-left text-xs sm:text-sm">
    <thead>
      <tr class="border-b border-divider text-heading">
        <th scope="col" class="py-2 pr-2">Source</th>
        <th scope="col" class="py-2 pr-2">Used for</th>
        <th scope="col" class="py-2 pr-2">Licence</th>
        <th scope="col" class="py-2">Link</th>
      </tr>
    </thead>
    <tbody>
      {#each sources as s}
        <tr class="border-b border-line align-top">
          <th scope="row" class="py-2 pr-2 font-semibold">{s.name}</th>
          <td class="py-2 pr-2">{s.use}</td>
          <td class="py-2 pr-2">
            {#if s.licenceUrl}<a href={s.licenceUrl} class="text-action underline">{s.licence}</a>{:else}{s.licence}{/if}
          </td>
          <td class="py-2"><a href={s.url} class="text-action underline">Visit<span class="sr-only"> {s.name}</span></a></td>
        </tr>
      {/each}
    </tbody>
  </table>

  {#if data.recordings.length}
    <h2 class="mt-8 text-lg font-semibold text-text-strong">Recordings from Wikimedia Commons</h2>
    <p class="mt-2 leading-relaxed">Single words recorded by volunteers, for the sound pairs. We converted them to MP3 and added a short silence.</p>
    <ul class="mt-3 space-y-3 text-sm">
      {#each data.recordings as r}
        <li>
          <strong>{r.author}</strong>,
          {#if r.licenceUrl}<a href={r.licenceUrl} class="text-action underline">{r.licence}</a>{:else}{r.licence}{/if}:
          {#each r.words as w, i}{i ? ', ' : ''}<a href={w.url} lang="hu" class="text-action underline">{w.hu}</a>{/each}
        </li>
      {/each}
    </ul>
  {/if}
</main>
