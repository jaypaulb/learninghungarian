// The story format as types. The one definition is `storySchema` in scripts/content-schema.mjs;
// what each field means is in docs/story-authoring.md.
import type { z } from 'zod';
import type { grammarLevelsSchema, illustrationSchema, storySchema } from '../../../scripts/content-schema.mjs';

export type Story = z.infer<typeof storySchema>;
export type StorySeries = Story['series'];
export type ExamTopic = NonNullable<Story['examTopic']>;
export type StoryNote = NonNullable<Story['notes']>[number];
export type StoryPhrase = NonNullable<Story['phrases']>[number];
export type StorySentence = Story['sentences'][number];
/** One word of a sentence, as stored in `story_sentences.tokens`. */
export type StoryToken = StorySentence['tokens'][number];
export type Illustration = z.infer<typeof illustrationSchema>;
/** What the reader needs of a sentence's picture. */
export type StoryPicture = Pick<Illustration, 'file' | 'alt'>;
export type GrammarLevels = z.infer<typeof grammarLevelsSchema>;
