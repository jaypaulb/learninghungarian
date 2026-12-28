/**
 * The language service's Universal Dependencies features as canonical tags (tags.ts).
 * Person and number depend on the word: `3sg` for a verb, `sg` for anything else.
 */

/** `Feature=Value` to tags. Register and alternative spellings mostly have no UD value. */
export const UD_TAGS: Record<string, string[]> = {
  'Case=Nom': ['nominative'],
  'Case=Acc': ['accusative'],
  'Case=Dat': ['dative'],
  // The -nak/-nek possessor: the dictionary lists it as the dative.
  'Case=Gen': ['dative'],
  'Case=Ins': ['instrumental'],
  'Case=Cau': ['causal-final'],
  'Case=Tra': ['translative'],
  'Case=Ter': ['terminative'],
  // UD has one essive for -ként and -ul/-an; `udTags` tells them apart by the ending.
  'Case=Ess': ['essive-modal'],
  'Case=Ine': ['inessive'],
  'Case=Sup': ['superessive'],
  'Case=Ade': ['adessive'],
  'Case=Ill': ['illative'],
  'Case=Sbl': ['sublative'],
  'Case=All': ['allative'],
  'Case=Ela': ['elative'],
  'Case=Del': ['delative'],
  'Case=Abl': ['ablative'],
  'Case=Tem': ['temporal'],
  'Definite=Def': ['definite'],
  'Definite=Ind': ['indefinite'],
  'Definite=2': ['object-2nd'],
  'Tense=Pres': ['present'],
  'Tense=Past': ['past'],
  'Tense=Fut': ['future'],
  'Mood=Cnd': ['conditional'],
  'Mood=Imp': ['subjunctive'],
  'Mood=Pot': ['potential'],
  'Voice=Cau': ['causative'],
  'Polarity=Neg': ['negative'],
  'VerbForm=Inf': ['infinitive'],
  'VerbForm=Part': ['participle'],
  'VerbForm=PartPres': ['present-participle'],
  'VerbForm=PartPast': ['past-participle'],
  'VerbForm=PartFut': ['future-participle'],
  'VerbForm=Conv': ['adverbial-participle'],
  'VerbForm=Vnoun': ['verbal-noun'],
  'Degree=Cmp': ['comparative'],
  'Degree=Sup': ['superlative'],
  'Polite=Form': ['formal'],
  'Polite=Infm': ['informal'],
  'Style=Arch': ['archaic'],
  'Style=Vrnc': ['dialectal'],
  'Style=Rare': ['rare'],
  'Number[psed]=Sing': ['nonattributive-possessive', 'possessed-sg'],
  'Number[psed]=Plur': ['nonattributive-possessive', 'possessed-pl']
};

const NUMBER: Record<string, 'sg' | 'pl'> = { Sing: 'sg', Plur: 'pl' };

/**
 * @param pos the UD part of speech
 * @param word the word as it stands in the text
 */
export function udTags(feats: Record<string, string>, pos: string, word = ''): string[] {
  // A value can be a list: Mood=Cnd,Pot.
  const tags = Object.entries(feats).flatMap(([name, values]) =>
    values.split(',').flatMap((value) => UD_TAGS[`${name}=${value}`] ?? [])
  );
  const essive = tags.indexOf('essive-modal');
  if (essive >= 0 && /ként$/i.test(word)) tags[essive] = 'essive-formal';
  const owner = NUMBER[feats['Number[psor]']];
  if (owner && feats['Person[psor]']) tags.push(`poss-${feats['Person[psor]']}${owner}`);
  const number = NUMBER[feats.Number];
  const verb = pos === 'VERB' || pos === 'AUX';
  if (verb && number && feats.Person) tags.push(`${feats.Person}${number}`);
  else if (number) tags.push(number);
  return tags.sort();
}
