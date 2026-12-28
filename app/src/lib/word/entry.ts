/** The address of a word's page. */
export const entryPath = (lemma: string) => `/dictionary/${encodeURIComponent(lemma)}`;

/** Parts of speech whose name in the dictionary is not plain English. */
const PARTS_OF_SPEECH: Record<string, string> = {
  adj: 'adjective', adv: 'adverb', character: 'letter', conj: 'conjunction', det: 'determiner', interfix: 'linking letter',
  intj: 'interjection', num: 'number', postp: 'postposition', prep: 'preposition', pron: 'pronoun', punct: 'punctuation mark'
};

export const partOfSpeech = (pos: string) => PARTS_OF_SPEECH[pos] ?? pos;
