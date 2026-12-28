export const EXAM_NAMES = { cultural: 'Cultural knowledge exam', ecl: 'ECL-format practice' } as const;

/** What a learner should know before trusting a mock of each kind (docs/exams/). */
export const EXAM_NOTES = {
  cultural:
    'The official exam has 12 questions in 60 minutes, 30 points in all, and 16 points pass it. Its question types and points per question are not published, so the ones here are our own.',
  ecl: 'Our own texts and questions in the style of the ECL exam. Magyarul is not connected to ECL.'
} as const;

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  reviewed: 'AI-drafted, provisional',
  community_verified: 'Community-verified'
};
