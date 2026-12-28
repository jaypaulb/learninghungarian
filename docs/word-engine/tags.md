# Canonical grammar tags

The only values in `dict_forms.tags`. The list and the mapping are code:
`app/scripts/dict/tags.mjs` (typed re-export: `app/src/lib/engine/morph/tags.ts`).

| Group | Tags |
|---|---|
| Number (of the word; in possessives, of the thing owned) | `sg` `pl` |
| Case | `nominative` `accusative` `dative` `instrumental` `causal-final` `translative` `terminative` `essive-formal` `essive-modal` `inessive` `superessive` `adessive` `illative` `sublative` `allative` `elative` `delative` `ablative` |
| Possessor | `poss-1sg` `poss-2sg` `poss-3sg` `poss-1pl` `poss-2pl` `poss-3pl`; `nonattributive-possessive` (`-é`, "the one of") |
| Verb person | `1sg` `2sg` `3sg` `1pl` `2pl` `3pl` |
| Verb object | `definite` `indefinite` `object-2nd` (the `-lak/-lek` form: I ... you) |
| Tense and mood | `present` `past` `future` `conditional` `subjunctive` `indicative` |
| Derived verbs | `potential` (`-hat/-het`) `causative` |
| Non-finite | `infinitive` `participle` `present-participle` `past-participle` `future-participle` `adverbial-participle` `verbal-noun` |
| Degree | `comparative` `superlative` |
| Register | `formal` `informal` `archaic` `dialectal` `rare` `literary` `alternative` |

Conditional and subjunctive forms also carry `present`. `indicative` appears only where the source
says so (irregular verbs); elsewhere a form with a tense and no mood is indicative.

Source tags that cannot be mapped are kept in `dict_forms.raw_tags` and counted by the importer.

## Verb tables are read by position

For most verbs the extract marks the table `error-unrecognized-form`: its person tags are shifted
by a column, differently from block to block (`olvasom` is tagged second person). For those tables
only the order of cells is trusted:

- rows of six persons, indefinite, then definite, then the `-lak` form;
- blocks in order: present, past, the archaic tenses, conditional, subjunctive (told apart by the
  `past` tag and the ending of the first cell), then infinitives and participles;
- the "formal you" duplicate rows are dropped;
- cells of two or more words (`olvasott volna`) and the table's prose are not forms and are skipped;
- a row that does not have six cells gets no person, and `unaligned-table-cell` in `raw_tags`. Mostly
  verbs with several stems (`alszik`, `eszik`) and rows where the source lost a cell.
