/** One question of a drill, ready to show: an exercise, and what to say after it is answered. */
export type DrillItem = {
  /** `drill:<drill id>:<frame id>:<filler>`: what an answer is stored under. */
  ref: string;
  /** For ExerciseHost: one of the exercise types of the lessons. */
  exercise: { id: string; type: string; payload: unknown };
  /** The whole Hungarian sentence, with the right answer in it. */
  sentence: string;
  translation: string;
  /** Other right forms of the answer. */
  also?: string[];
  why?: string;
  /** The word that was heard, to say aloud, and the one it is easily mixed up with. Both clips are confirmed. */
  say?: Record<'word' | 'other', { hu: string; en: string; url: string }>;
  /** Whose recordings the item plays, where they are not made by a machine. */
  credits?: { author: string; licence: string; licenceUrl?: string; url: string }[];
};
