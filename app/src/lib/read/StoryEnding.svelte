<!--
  What follows a story: a few questions, and its new words and phrases to put in the review.
  Use it inside {#key storyId}, as the reader.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import ExerciseHost from '#lib/engine/ExerciseHost.svelte';
  import { sendAnswer, type AnswerEvent } from '#lib/engine/send-answer.ts';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import { addGuestEvent, guestEvents } from '#lib/guest-progress.ts';
  import type { StoryEnding } from '#lib/server/stories/ending.ts';
  import WordList from '#lib/word/WordList.svelte';

  let { storyId, ending, accountId }: { storyId: string; ending: StoryEnding; accountId?: string } = $props();

  // What a visitor has answered on this device.
  let done = $state(new Set<string>());
  onMount(() => {
    if (!accountId) done = new Set(guestEvents().map((e) => e.exerciseId));
  });

  function record(exerciseId: string, result: AnswerClass, event: AnswerEvent) {
    if (accountId) return sendAnswer('/api/attempts', { exerciseId, result, ...event });
    addGuestEvent({ exerciseId, result, ...event });
    done = new Set([...done, exerciseId]);
  }
</script>

{#if ending.questions.length}
  <section aria-labelledby="questions" class="mt-10" data-testid="story-questions">
    <h2 id="questions" class="text-lg font-semibold text-text-strong">Check your understanding</h2>
    <div class="mt-3 space-y-4 rounded-xl bg-card p-4 shadow-md md:p-6">
      {#each ending.questions as exercise (exercise.id)}
        <ExerciseHost {exercise} done={done.has(exercise.id)} onResult={record} />
      {/each}
    </div>
  </section>
{/if}

{#if ending.words.length || ending.phrases.length}
  <section aria-labelledby="story-words" class="mt-10" data-testid="story-words">
    <h2 id="story-words" class="text-lg font-semibold text-text-strong">{ending.words.length ? 'Words from this story' : 'Useful phrases'}</h2>
    <WordList
      groups={[{ items: ending.words }, { heading: 'Useful phrases', items: ending.phrases }].filter((g) => g.items.length)}
      url="/read/{storyId}/review"
      {accountId}
    />
  </section>
{/if}
