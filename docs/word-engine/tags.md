# Canonical grammar tags

The only values in `dict_forms.tags`. The list and the mapping are code:
`app/scripts/dict/tags.mjs` (typed re-export: `app/src/lib/engine/morph/tags.ts`).

| Group | Tags |
|---|---|
| Number (of the word; in possessives, of the thing owned; in `-é` forms, of the owner) | `sg` `pl` |
| Case | `nominative` `accusative` `dative` `instrumental` `causal-final` `translative` `terminative` `essive-formal` `essive-modal` `inessive` `superessive` `adessive` `illative` `sublative` `allative` `elative` `delative` `ablative` `temporal` (-kor; only ever composed by the look-up, never tabulated) |
| Possessor | `poss-1sg` `poss-2sg` `poss-3sg` `poss-1pl` `poss-2pl` `poss-3pl` |
| The `-é` forms ("the one of") | `nonattributive-possessive`, with `possessed-sg` (`házé`) or `possessed-pl` (`házéi`) |
| Verb person | `1sg` `2sg` `3sg` `1pl` `2pl` `3pl` |
| Verb object | `definite` `indefinite` `object-2nd` (the `-lak/-lek` form: I ... you) |
| Tense and mood | `present` `past` `future` `conditional` `subjunctive` |
| Derived verbs | `potential` (`-hat/-het`) `causative` `negative` (`-hatatlan`) |
| Non-finite | `infinitive` `participle` `present-participle` `past-participle` `future-participle` `adverbial-participle` `verbal-noun` |
| Degree | `comparative` `superlative` |
| Register | `formal` `informal` `archaic` `dated` `dialectal` `rare` `literary` `alternative` |

`rare` also comes from [usual-forms.tsv](README.md#usual-forms), not only from the source.
Conditional and subjunctive forms also carry `present`; a tense with no mood is indicative.

## Trust: `dict_forms.uncertain`

**A form with `uncertain = true` must never be shown to a learner as fact**, and never be used to mark
an answer. Filter on the column (`WHERE NOT uncertain`), not on `raw_tags`. It is set when a source
tag could not be mapped (the tag is kept in `raw_tags` and counted), for bare-ending variants in the
archaic past (`evék / ők`), and for known source errors (`SOURCE_ERRORS` in the mapper), and for the forms of an inflected form's page that shares its entry
with a word (`számat`, my mouth, in the entry of `szám`, number).

## Where the analyses come from

- **Verbs** are read from the arguments of the `hu-conj` templates, which number every cell of the
  printed table (`6` is the first person singular present, `13` to `18` the definite present). The
  tags the extract puts on the printed table are shifted by a column and are not used. The template's
  `intrans`, `impers` and `no-subj` flags remove cells, as on the page.
- **Irregular verbs** without a template (`van` and four others), and **nouns and adjectives**, are read
  from the extract's `forms`.
- Adverbial participles ending in `-ván` or `-vén` carry `dated`, including potential forms.
  Lookup labels them, while the unmarked cell keeps `-va` or `-ve`. The grammar list uses the
  same level rule as `archaic` unless it supplies a separate rule. In the gold verbs, `*` marks a dated form.
- The second spelling of the definite conditional 1pl (`olvasnók` beside `olvasnánk`) is tagged `archaic`.
- The causative is read only where the template declares one (`caus` or `fullcaus`).
- One spelling can carry several analyses (`kérjük` is both indicative and subjunctive): one row each.
- Periphrastic forms (`olvasott volna`) are not forms of one word and are left out.

## How this is checked

`app/src/lib/server/dict/gold-verbs.txt` and `gold-nouns.txt` are paradigms of 18 verbs and 10 nouns
written from grammar and checked by a second model. `gold.test.ts` requires the importer's certain
output for them to match exactly. `~form` marks correct Hungarian that Wiktionary does not list, so
the dictionary does not have it.
