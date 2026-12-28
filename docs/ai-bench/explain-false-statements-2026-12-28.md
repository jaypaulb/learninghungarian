# False statements in the "explain" replies, 2026-12-28

The benchmark's explain score only checks that required facts are present. So Codex (OpenAI) read the replies of five runs and noted, for each, the worst materially false statement about Hungarian. It was told to ignore simplifications and omissions. The verdicts are one model's opinion and are strict: the author read four of the `gemma4-26b` replies in full and agreed with three. In the fourth, `ek`, the reply first says the noun is singular and then corrects itself. No native speaker has checked them.

| Question | gemma4-31b | gemma4-26b thinking | gemma4-26b | gemma4-12b | qwen3.8-27b |
|---|---|---|---|---|---|
| definite-verb | ok | ok | ok | Accusative suffix depends on definiteness | Definite articles usually trigger indefinite conjugation |
| no-van | Present-tense identity still requires first- and second-person copulas | ok | Copula omission depends on person, not profession | ok | Hungarian never uses present-tense “to be” |
| ba-ban | Szobában (in the room) has back vowels | ok | ok | ok | ok |
| ban-ben | Words cannot contain mixed vowels | ok | ok | Both school practice options miss the required á | Incorrect front and back vowel groups |
| singular-number | ok | ok | ok | könyv (book) is inherently plural | ok |
| prefix-question | Mikor hazajössz? is a valid contrastive when-question | Mikor hazajössz? as an ordinary habitual question | Unseparated prefix indicates habitual timing | Joined prefix is standard after mikor (when) | Both word orders are standard direct questions |
| have | Hungarian lacks a verb meaning possess | ok | Back vowels classified as front vowels | Possessive -m depends on vowel harmony | “Van egy autó” expresses personal possession |
| nincs | Nem van is the standard existential negative | Van never changes for plural subjects | Nem van is ordinary existential negation | Invented negative possessive forms | “Nem van” expresses existential negation |
| city-endings | Surface suffixes are limited to a few major cities | Budapest is a special exception | Most cities freely accept both suffixes | Vowel harmony determines the locative case | Vowel harmony determines the locative case |
| szeretlek | Second-person objects require definite conjugation | Kávát instead of kávét | ok | -át means him | Second-person objects always trigger definite conjugation |
| formal | The consonant-only suffix -sz undergoes vowel harmony | Tanultsz instead of tanulsz | ok | Singular formal address requires plural verbs | Formal singular verbs usually end in -ik |
| szeretnek-akarok | ok | ok | Object definiteness does not affect conjugation | ok | Accusative -t marks definite conjugation |
| accusative-vowel | Á is neutral and kávé (coffee) requires front harmony | ok | Ház ends in á | -at usually marks a different case | Bare -t is a front-vowel ending |
| val-vel | ok | Pétervel instead of Péterrel | R-insertion instead of consonant assimilation | People preferentially take -sal/-sel | The instrumental suffix ignores vowel harmony |
| kell | -nem is a necessitative suffix | ok | Personal infinitive endings are always mandatory | kell (must) separates stem from personal ending | “Menekem kell” means “I must go” |
| tud-ismer | ok | ok | Byen means city in Hungarian | Ismerem magyarul means familiarity with Hungarian | “Ismerem” can take indefinite objects |
| azt-hiszem | ok | Hiszem requires an anticipatory azt | Hiszem has the ending -om | Demonstrative choice depends on vowel harmony | “Azt” is mandatory before subordinate clauses |
| focus | Házimunka means homework instead of housework | The focus is the action instead of Péter | Second sentence emphasizes action instead of Péter | Second sentence emphasizes completion instead of Péter | Prefix separation emphasizes completion here |
| ek | Associative -ék is ordinary plural -ek | Annaék instead of Annáék | Péterék is grammatically singular | Associative plural denotes people sharing a name | Associative plurals require singular verbs |
| wait-for | Accusative objects always require definite conjugation | ok | Várom valamit is grammatical | Back vowels determine bare accusative -t | Indefinite conjugation uses -od and -ja |
| comparative | Nagyobb, hogy Péter means bigger than Péter | ok | Mint Péter means than Péter’s | y is a back vowel | Definite articles cannot precede adjectives |
| **No false statement** | **6 of 21** | **12 of 21** | **6 of 21** | **3 of 21** | **2 of 21** |
