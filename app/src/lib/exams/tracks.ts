// The exams with a study track, /exams/<slug>. Its page on /exams/about has the same slug, and its topics
// are the files of content/<exam>/ (src/lib/server/exams/cultural.ts).

export const TRACKS = {
  'cultural-knowledge': {
    exam: 'cultural',
    name: 'cultural knowledge exam',
    hu: 'Kulturális ismereti vizsga',
    count: 'six',
    description:
      'The six topics of the Hungarian cultural knowledge exam for residence cards: easy readers in Hungarian, the words you need and a practice quiz each.',
    mocks:
      'Each has 12 questions, two on each topic, in Hungarian only: 60 minutes, 30 points, and 16 points pass. The official question types and points per question are not published, so the ones here are our own.',
    mockHu: 'Kulturális ismereti próbavizsga'
  },
  citizenship: {
    exam: 'citizenship',
    name: 'citizenship exam',
    hu: 'Alkotmányos alapismeretek vizsga',
    count: 'nine',
    description:
      'The nine topics of the Hungarian citizenship exam in basic constitutional knowledge: easy readers in Hungarian, the words you need and a practice quiz each.',
    mocks:
      'Each has 18 questions, two on each topic, in Hungarian only. The 60 minutes are the official length of the written part. How that part is built and marked is not published, so the questions, the points and the pass mark here (27 of 45) are our own.',
    mockHu: 'Alkotmányos alapismeretek próbavizsga'
  }
} as const;

export type TrackSlug = keyof typeof TRACKS;
export type TrackExam = (typeof TRACKS)[TrackSlug]['exam'];
export const isTrack = (slug: string): slug is TrackSlug => Object.hasOwn(TRACKS, slug);
/** The track that prepares for this exam, if there is one. */
export const trackOf = (exam: string) => (Object.keys(TRACKS) as TrackSlug[]).find((slug) => TRACKS[slug].exam === exam);
