# Licences: what may and must not be used

Check this before you add data, text, audio, images or a model from outside. A source on neither list needs its licence checked and added here first. Every source in use also gets a row in [NOTICE.md](../NOTICE.md) and on the `/credits` page (`app/src/routes/credits/+page.svelte`).

## May be used

| Source | Licence | Conditions |
|---|---|---|
| Wiktionary via kaikki.org | CC BY-SA and GFDL | Credit it. Data derived from it is shared under the same licence. |
| HuSpaCy model | CC BY-SA 4.0 | Credit it. Anything adapted from the model is shared under the same licence. Language service only. |
| hunspell-hu | GPL, LGPL or MPL | Spelling checks. Keep its licence files with any copy we distribute. |
| FrequencyWords (OpenSubtitles) | CC BY-SA 4.0 | Frequency ranks. Credit it. Derived data is shared under the same licence. |
| Tatoeba | Text CC BY 2.0 FR; audio per contributor | Credit each author. Store source id and author per sentence. Use audio only where its licence allows it. Per-item rule below. |
| Wikimedia Commons recordings | Per file | Use only files whose licence allows it. Per-item rule below. |
| Piper voices (anna, berta, imre) | CC0 (model cards) | None. anna and berta were fine-tuned from an English model trained on Hi-Fi TTS, imre from a CC0 Flemish one. |
| Piper engine (`piper-tts`) | GPL-3.0-or-later | Used unchanged, inside its own service (`services/tts`). Do not copy its code into the app. If we ever hand out the service image, offer its source with it. |
| ts-fsrs | MIT | Keep its copyright and licence notice in copies. |
| Plots of works by Benedek Elek and Móra Ferenc | Public domain | Retell in new words. Copy no file. |
| ElevenLabs output | Plan terms | Serve it on the site. Do not put it in open-licence bundles until the terms have been checked. |

## Must not be used

| Source | Why |
|---|---|
| Hungarian Electronic Library (MEK) files | Own use only. |
| ECL and Origó papers | Copyright. Link to them; copy nothing. |
| Exam textbooks | Copyright. Link to them; copy nothing. |
| emMorph database | Non-commercial. |
| ARASAAC symbols | Non-commercial. |
| XTTS, F5 and MMS speech models | Non-commercial. |

## Per-item credit

Any data taken item by item from Tatoeba or Wikimedia Commons must:

1. store, for each item, the source id or address, the author and the licence;
2. show them where the item is shown;
3. carry them into every export.
