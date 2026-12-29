/** The day the facts of docs/exams/claims.md were checked. Change it only after checking the sources again. */
export const CHECKED = '2026-12-29';
export const CHECKED_NAME = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(Date.parse(CHECKED));

export const CULTURAL_EXAM_LINK: [string, string] = [
  'Official page: the cultural knowledge exam (in Hungarian)',
  'https://oif.gov.hu/tajekoztatok-magyar-kulturalis-ismereti-vizsga'
];

export const EXAM_NAMES = { cultural: 'Cultural knowledge exam', citizenship: 'Citizenship exam', ecl: 'ECL-format practice' } as const;

/** What a learner should know before trusting a mock of each kind (docs/exams/). */
export const EXAM_NOTES = {
  cultural:
    'The official exam has 12 questions in 60 minutes, 30 points in all, and 16 points pass it. Its question types and points per question are not published, so the ones here are our own.',
  citizenship:
    'The official exam has a written part of one hour and an oral part. How the written part is built, its points and its pass mark are not published, so the questions, the points and the pass mark here are our own.',
  ecl: 'Our own texts and questions in the style of the ECL exam. Magyarul is not connected to ECL.'
} as const;

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  reviewed: 'AI-drafted, provisional',
  community_verified: 'Community-verified'
};

export const STAGES = {
  introduction: { name: 'Warm-up', task: 'A short chat to settle in. It is not marked.' },
  conversation: { name: 'Guided conversation', task: 'Talk with the other candidate about the topic. The examiner starts and helps.' },
  picture: { name: 'Individual talk', task: 'Speak alone about the topic the four pictures show. The examiner may ask a question.' }
} as const;

export const SPEAKERS = { examiner: 'Examiner', partner: 'Other candidate', learner: 'You' } as const;
