# Licences: what may and must not be used

Check this before you add data, text, audio, images or a model from outside. A source on neither list needs its licence checked and added here first. Every source in use also gets a row in [NOTICE.md](../NOTICE.md) and on the `/credits` page (`app/src/routes/credits/+page.svelte`).

## May be used

| Source | Licence | Conditions |
|---|---|---|
| Wiktionary via kaikki.org | CC BY-SA and GFDL | Credit it. Data derived from it stays CC BY-SA: the dictionary tables, `app/scripts/dict/sample-hu.jsonl` and every export or bundle of them. See [word-engine](word-engine/README.md). |
| HuSpaCy model | CC BY-SA 4.0 | Credit it. Anything adapted from the model is shared under the same licence. Language service only. |
| hunspell-hu | GPL, LGPL or MPL | Spelling checks. Keep its licence files with any copy we distribute. |
| FrequencyWords (OpenSubtitles) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Frequency ranks. Credit it. Derived data is shared under the same licence: `app/content/wordlists/levels.tsv`, `usual-forms.tsv` beside it, and the ranks and levels in the dictionary tables. |
| Tatoeba | Text [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/), some sentences [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); audio per contributor | Credit each author and link the sentence's page and the licence text. A translation is a sentence of its own, with its own author. Say if the text was changed. Store source id and author per sentence. Use audio only where its licence allows it. Per-item rule below. |
| Wikimedia Commons recordings | Per file | Use only files whose licence allows it: `audio:commons` takes CC0, public domain, CC BY and CC BY-SA. We convert them to MP3 and add a short silence, and say so on `/credits`. Per-item rule below. |
| Mozilla Common Voice 17.0, Hungarian | CC0 | Speech recognition test and pronunciation research. Only transcripts and clip ids are committed (`tools/stt-bench/clips.json`), no audio. Do not try to identify speakers. |
| FLEURS, Hungarian (Google) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Pronunciation research only (`tools/pron-lab`), not on the site. Credit it. No audio is committed. |
| wav2vec2 models `jonatasgrosman/wav2vec2-large-xlsr-53-hungarian` and `facebook/wav2vec2-xlsr-53-espeak-cv-ft` | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) | The pronunciation service (`services/pron`) and its research (`tools/pron-lab`). Used unchanged. Keep the licence with any copy we distribute. |
| ts-fsrs | MIT | Keep its copyright and licence notice in copies. |
| Plots of works by Benedek Elek and Móra Ferenc | Public domain | Retell in new words. Copy no file. |
| Inter typeface | SIL Open Font Licence 1.1 | Keep its licence file (`app/src/fonts/OFL.txt`) with the font files. The Credits page links to it. Do not sell the font on its own. |
| OpenAI image output, made through Codex | OpenAI terms | Default for illustrations. The terms of use (effective 2026-01-01, read 2026-12-28) assign the output to us: "you ... own the Output". Do not present it as made by a person, and do not train a competing model with it. In `image-manifest.json` the generator and CLI version are recorded and its `seed` is 0: a seed cannot remake it. |
| ElevenLabs output, spoken replies included | Plan terms | Serve it on the site. No open-licence or public bundles. See [ElevenLabs terms](#elevenlabs-terms). |

## Must not be used

| Source | Why |
|---|---|
| Hungarian Electronic Library (MEK) files | Own use only. |
| ECL and Origó papers | Copyright. Link to them; copy nothing. |
| Exam textbooks | Copyright. Link to them; copy nothing. |
| emMorph database | Non-commercial. |
| ARASAAC symbols | Non-commercial. |
| XTTS, F5 and MMS speech models | Non-commercial. |
| FLUX and other local image models | Must not be used: the owner's decision, and the workstation's graphics card is not for this project. |

## Per-item credit

Any data taken item by item from Tatoeba or Wikimedia Commons must:

1. store, for each item, the source id or address, the author and the licence;
2. show them where the item is shown;
3. carry them into every export.

## ElevenLabs terms

Read on **2026-12-28**. The account is on a paid plan. Both pages say "Last Updated: 09 October 2026".

- Terms of Service (EEA), which apply to an owner resident in the EEA: https://elevenlabs.io/terms-of-use-eu
- Prohibited Use Policy: https://elevenlabs.io/use-policy

What they say about generated audio ("Output"):

- **Ownership.** "Except as expressly set forth herein, as between you and ElevenLabs, you retain all rights in and to your Output."
- **Use outside ElevenLabs.** Where downloading is enabled, "you are permitted to use such Output outside of the Services but always subject to these Terms and our Prohibited Use Policy."
- **Commercial use.** A paid user "may use the Services for commercial purposes"; a free user only for non-commercial ones.
- **Passing it on.** The policy forbids "Making our Services or Output available to your own end users or other third parties on terms more permissive than those that apply to you".
- **Training.** It forbids using Output "to develop, train, fine-tune, or improve any AI model or service, or including Output in a dataset used for any of those purposes, except as expressly permitted under the applicable terms".
- **Public repositories** and downloadable copies are not mentioned: neither expressly allowed nor forbidden. Nor is what happens to past Output after the plan is cancelled.

Voices in use, all from the ElevenLabs voice library, with the ids in `app/scripts/voices.mjs`. The terms above cover them all: Vica (`f`, `n`) and Miklós (`m`), and for the sound pairs also Noémi (`f2`, `3w3wekuD5gl2p2VY6XPZ`), Csaba (`m2`, `TCjj4QxGBFJeq0ODYm1f`), Zsófia (`f3`, `LHd1o0sXDSOHnsdcjLbM`) and Attila (`m3`, `3DRcczmb3qwp5aVD9M9E`).

Reading (ours, not legal advice): serving the clips on the site is covered. Publishing them under an open licence is not safe, because the licence would give others more than we have (they could, for example, train a model on them). That touches this repository: it is public, its [LICENSE](../LICENSE) is MIT, and the 998 clips of bundle `in-git` are committed in it.

**Jaypaul chose option 1 on 2026-12-28.** [NOTICE.md](../NOTICE.md) and [CONTENT-LICENSE.md](../CONTENT-LICENSE.md) exclude generated audio from MIT, reserve all rights and prohibit model training. The committed clips stay in place. New audio stays out of git, in the private repository `jaypaulb/learninghungarian-assets`.

### Podcast feed

Read both pages again on **2026-12-29**. The [EEA terms](https://elevenlabs.io/terms-of-use-eu) §4(a) permit downloaded clips to be used “outside of the Services but always subject to these Terms and our Prohibited Use Policy”. Under §1(c) paid users “may use the Services for commercial purposes”. The [policy](https://elevenlabs.io/use-policy) §12 forbids “Making our Services or Output available to your own end users or other third parties on terms more permissive than those that apply to you”.

Reading (ours, not legal advice) — a public feed for listening appears covered for these paid-plan downloads. Keep the stories and audio all rights reserved, identify the synthetic voices and forbid redistribution and model training in the channel copyright and each episode description. Neither page specifically addresses podcasts or whether a notice suffices when an app caches or republishes files. Check any directory’s terms separately. Publication needs the owner’s approval.

### Options for the committed clips

1. Say in `LICENSE` or `NOTICE.md` that the audio is not covered by MIT: ElevenLabs output, all rights reserved, no model training. The smallest step.
2. Also ask ElevenLabs in writing whether publishing the files in a public repository is allowed.
3. Also move the clips out of the repository. Removing them from history means rewriting it, which the project's rules forbid, so only new commits would be without them.
