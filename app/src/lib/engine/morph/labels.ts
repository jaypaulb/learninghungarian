import { CASES } from './tags.ts';

/**
 * What each grammar tag (docs/word-engine/tags.md) means, for a learner: a short label without
 * grammar terms, and an explanation that names the term. Shown for every reading, whether or not
 * the word can be divided (suffixes.ts).
 */
export interface Label {
  /** The tags this label stands for. */
  tags: string[];
  label: string;
  explanation: string;
}

type Text = [label: string, explanation: string];

const TAGS: Record<string, Text> = {
  sg: ['one', 'Singular: one of them. It has no ending.'],
  pl: ['plural', 'Plural: more than one.'],

  nominative: ['basic form', 'Nominative: the subject of the sentence, who or what does it. It has no ending.'],
  accusative: ['object marker', 'Accusative: the direct object, the thing that is seen, bought, read and so on.'],
  dative: ['to, for', 'Dative: the person something is given to or done for. It can also mark an owner ("of").'],
  instrumental: ['with', 'Instrumental: with someone, or by means of something. The v changes to match a consonant before it.'],
  'causal-final': ['for', 'Causal-final: for the sake of, because of, or in exchange for.'],
  translative: ['into (becoming)', 'Translative: what something turns into. The v changes to match a consonant before it.'],
  terminative: ['as far as, until', 'Terminative: up to a place or a time.'],
  'essive-formal': ['as', 'Essive-formal: in the role of.'],
  'essive-modal': ['as, by way of', 'Essive-modal: in what way or as what. With languages it means "in": in Hungarian.'],
  inessive: ['in', 'Inessive: inside something.'],
  superessive: ['on', 'Superessive: on the surface of something. Many towns, and Hungary itself, take it where English says "in".'],
  adessive: ['at', 'Adessive: at or near something, or at someone\'s place.'],
  illative: ['into', 'Illative: movement to the inside.'],
  sublative: ['onto', 'Sublative: movement onto a surface.'],
  allative: ['to, towards', 'Allative: movement to somebody or something, without going in.'],
  elative: ['out of', 'Elative: movement from the inside.'],
  delative: ['off, about', 'Delative: movement off a surface. Also "about" a topic.'],
  ablative: ['from', 'Ablative: movement away from somebody or something.'],
  temporal: ['at (a time)', 'Temporal: at that time, as in "at six" or "at Christmas". The ending -kor has one form.'],

  'poss-1sg': ['my', 'Possessive, first person singular: it belongs to me.'],
  'poss-2sg': ['your', 'Possessive, second person singular: it belongs to you, one person you know well.'],
  'poss-3sg': ['his, her, its', 'Possessive, third person singular: it belongs to him, her or it, to the owner named before it, or to a formal "you".'],
  'poss-1pl': ['our', 'Possessive, first person plural: it belongs to us.'],
  'poss-2pl': ['your (several people)', 'Possessive, second person plural: it belongs to you, several people.'],
  'poss-3pl': ['their', 'Possessive, third person plural: it belongs to them, or to several people addressed formally.'],
  'nonattributive-possessive': ['belonging to', 'The -é ending: "the one that belongs to", used instead of naming the thing.'],
  'possessed-sg': ['the one', 'One thing belongs to the owner.'],
  'possessed-pl': ['the ones', 'Several things belong to the owner.'],

  '1sg': ['I', 'First person singular: I do it.'],
  '2sg': ['you', 'Second person singular: you do it, one person you know well.'],
  '3sg': ['he, she, it', 'Third person singular: he, she or it does it. Also a formal "you".'],
  '1pl': ['we', 'First person plural: we do it.'],
  '2pl': ['you (several people)', 'Second person plural: you do it, several people.'],
  '3pl': ['they', 'Third person plural: they do it. Also a formal "you" to several people.'],
  definite: ['… it', 'Definite: the object is a particular thing, such as "the book" or "it".'],
  indefinite: ['no particular object', 'Indefinite: there is no object, or it is not a particular one ("a book"). Also used with "me" and "us".'],
  'object-2nd': ['… you', 'The object is "you".'],

  present: ['now', 'Present tense: it happens now, or regularly.'],
  past: ['past', 'Past tense: it happened.'],
  future: ['will', 'Future: it will happen.'],
  conditional: ['would', 'Conditional: it would happen.'],
  subjunctive: ['do it, should', 'Subjunctive, also the imperative: a request, a command or a wish.'],
  potential: ['can, may', 'Potential: it is possible or allowed.'],
  causative: ['have it done', 'Causative: to make or let somebody do it, or have it done.'],
  negative: ['not', 'Negative.'],

  infinitive: ['to (do)', 'Infinitive: the "to do" form of the verb.'],
  participle: ['describing word', 'Participle: a verb used to describe something.'],
  'present-participle': ['doing', 'Present participle: the one that does it, like "a sleeping child".'],
  'past-participle': ['done', 'Past participle: it has happened to it, like "a written letter".'],
  'future-participle': ['to be done', 'Future participle: something that is to be done.'],
  'adverbial-participle': ['by doing, while doing', 'Adverbial participle: how, or in what state, something happens.'],
  'verbal-noun': ['the doing', 'Verbal noun: the name of the action, like "reading" in "reading is fun".'],

  comparative: ['more', 'Comparative: more, like "-er" in "bigger".'],
  superlative: ['most', 'Superlative: the most, like "-est" in "biggest".'],

  formal: ['formal', 'Used in formal speech or writing.'],
  informal: ['informal', 'Used in everyday speech.'],
  archaic: ['old-fashioned', 'Archaic: found in old texts, not used today.'],
  dated: ['dated', 'An older form, uncommon today.'],
  dialectal: ['regional', 'Dialectal: used in some regions only.'],
  rare: ['rare', 'Correct, but seldom used.'],
  literary: ['literary', 'Used in literature.'],
  alternative: ['another form', 'A different spelling or form of the same word.']
};

/** Tags that mean one thing together. The first match whose tags are all there wins. */
const TOGETHER: [tags: string[], ...Text][] = [
  [['nominative', 'sg'], 'basic form', 'Nominative singular: the form in the dictionary, with no ending. It is the subject of the sentence.'],
  [['negative', 'potential', 'present-participle'], 'cannot be done', 'Negative potential participle: like "un-…-able" in "unreadable".'],
  [['potential', 'present-participle'], 'can be done', 'Potential participle: like "-able" in "readable".'],
  [['nonattributive-possessive', 'possessed-sg'], 'the one belonging to', 'The -é ending: "the one that belongs to", used instead of naming the thing.'],
  [['nonattributive-possessive', 'possessed-pl'], 'the ones belonging to', 'The -éi ending: "the ones that belong to", used instead of naming the things.'],
  ...(
    [
      ['1sg', 'I', 'me', ''],
      ['2sg', 'you', 'you', ', or it is "me" or "us"'],
      ['3sg', 'he, she, it', 'him, her, it', ', or it is "me", "us" or "you"'],
      ['1pl', 'we', 'us', ', or it is "you"'],
      ['2pl', 'you (several people)', 'you (several people)', ', or it is "me" or "us"'],
      ['3pl', 'they', 'them', ', or it is "me", "us" or "you"']
    ] as const
  ).flatMap(([person, subject, object, people]): [string[], ...Text][] => [
    [['infinitive', person], `for ${object} to (do)`, `Infinitive with a person: it says who is to do it, as in "it is good for ${object} to do it".`],
    [[person, 'definite'], `${subject} … it`, `${TAGS[person][1]} The object is a particular thing, such as "the book" or "it" (the definite endings).`],
    [[person, 'object-2nd'], `${subject} … you`, 'I do it to you: one ending says both "I" and "you".'],
    [[person, 'indefinite'], subject, `${TAGS[person][1]} There is no object, or not a particular one${people} (the indefinite endings).`]
  ])
];

/** Pronouns, postpositions and adverbs with a personal ending: nekik (to them), szerintem (in my opinion). */
const PERSONAL = ['pron', 'postp', 'adv'];
const PERSONAL_TEXT: Record<string, Text> = {
  sg: ['one person', 'It has an ending for one person, such as "me" or "you".'],
  pl: ['several people', 'It has an ending for several people, such as "us" or "you".'],
  '3sg': ['him, her, it', 'It has the ending for "him", "her" or "it". Also a formal "you".'],
  '3pl': ['them', 'It has the ending for "them". Also a formal "you" to several people.']
};
/** With a number the "owner" is the whole that is counted: kettőnk (two of us). */
const COUNTED: Record<string, Text> = {
  'poss-3sg': ['of it, of them', 'Possessive ending on a number: so many of something, as in "two of the books".'],
  'poss-1pl': ['of us', 'Possessive ending on a number: "two of us".'],
  'poss-2pl': ['of you', 'Possessive ending on a number: "two of you".'],
  'poss-3pl': ['of them', 'Possessive ending on a number: "two of them".']
};
/** Pronouns and adjectives go either way: egyikünk (one of us), sajátunk (our own). */
const EITHER: Record<string, Text> = {
  'poss-3sg': ['his, her, its, of', 'Possessive, third person singular: his, her or its. After "one", "each" and the like: "one of the books".'],
  'poss-1pl': ['our, of us', 'Possessive, first person plural: our. After "one", "each" and the like: "one of us".'],
  'poss-2pl': ['your, of you', 'Possessive, second person plural: your. After "one", "each" and the like: "one of you".'],
  'poss-3pl': ['their, of them', 'Possessive, third person plural: their. After "one", "each" and the like: "one of them".']
};

const textOf = (tag: string, pos: string, personal: boolean): Text | undefined =>
  (personal && PERSONAL_TEXT[tag]) ||
  (pos === 'num' && COUNTED[tag]) ||
  (['pron', 'adj'].includes(pos) && EITHER[tag]) ||
  TAGS[tag];

/** The order of the endings in a word: nouns first, then verbs, then remarks on use. */
const ORDER = [
  'superlative', 'comparative', 'pl', 'sg',
  'poss-1sg', 'poss-2sg', 'poss-3sg', 'poss-1pl', 'poss-2pl', 'poss-3pl', 'nonattributive-possessive',
  'causative', 'potential', 'negative', 'infinitive', 'present-participle', 'past-participle', 'future-participle',
  'adverbial-participle', 'verbal-noun', 'participle',
  'past', 'present', 'future', 'conditional', 'subjunctive',
  '1sg', '2sg', '3sg', '1pl', '2pl', '3pl', 'definite', 'indefinite', 'object-2nd'
];
const REMARKS = ['formal', 'informal', 'archaic', 'dated', 'dialectal', 'rare', 'literary', 'alternative'];
const place = (tag: string) =>
  REMARKS.includes(tag) ? 200 : ORDER.includes(tag) ? ORDER.indexOf(tag) : 100; // a case ending comes last

/**
 * The meaning of a reading, one label per ending, in the order of the endings. The unmarked values
 * are left out where something else is there to say: `sg`, `nominative`, and `present` in a mood.
 * Empty for a reading without tags.
 */
export function explainTags(pos: string, tags: string[]): Label[] {
  const left = new Set(tags);
  const personal = PERSONAL.includes(pos) && !tags.some((t) => CASES.includes(t) || t.includes('poss'));
  const verbal = left.has('conditional') || left.has('subjunctive');
  if (verbal) left.delete('present');
  if ([...left].some((t) => t !== 'sg' && t !== 'nominative')) {
    left.delete('sg');
    left.delete('nominative');
  }
  const labels: Label[] = [];
  for (const [together, label, explanation] of TOGETHER) {
    if (!together.every((t) => left.has(t))) continue;
    together.forEach((t) => left.delete(t));
    labels.push({ tags: together, label, explanation });
  }
  for (const tag of left) {
    const text = textOf(tag, pos, personal);
    if (text) labels.push({ tags: [tag], label: text[0], explanation: text[1] });
  }
  const first = (l: Label) => Math.min(...l.tags.map(place));
  return labels.sort((a, b) => first(a) - first(b));
}
