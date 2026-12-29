<script lang="ts">
  import { t } from '$lib/i18n';
  import Meta from '$lib/seo/Meta.svelte';
  import KeyboardSwitch from '$lib/word/KeyboardSwitch.svelte';
  import ExerciseHost from '$lib/engine/ExerciseHost.svelte';
  import type { AnswerClass } from '$lib/engine/validate';
  import { sendAnswer, type AnswerEvent } from '$lib/engine/send-answer';
  import { addGuestEvent } from '$lib/guest-progress';

  let { data } = $props();

  // First result per exercise counts — assessment scoring is first-attempt.
  let results = $state<Record<string, AnswerClass>>({});

  function record(exerciseId: string, result: AnswerClass, event: AnswerEvent) {
    if (!(exerciseId in results)) results[exerciseId] = result;
    if (data.user) return sendAnswer('/api/attempts', { exerciseId, result, ...event });
    addGuestEvent({ exerciseId, result, ...event });
  }

  const answered = $derived(Object.keys(results).length);
  const correct = $derived(Object.values(results).filter((r) => r === 'correct').length);
  const done = $derived(answered >= data.exercises.length);
  const passed = $derived(correct / Math.max(1, data.exercises.length) >= 0.8);
</script>

<Meta
  title="{data.assessment.title} · Magyarul"
  description={data.assessment.description ?? $t('{title}: a free Hungarian checkpoint.', { title: data.assessment.title })}
  path="/assess/{data.assessment.id}"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/learn" class="text-sm text-teal-700 hover:underline">&larr; {$t('Curriculum')}</a>
  <h1 lang={data.textLang} class="mt-2 text-2xl font-bold text-teal-700">{data.assessment.title}</h1>
  {#if data.assessment.description}<p lang={data.textLang} class="mt-1 text-slate-600">{data.assessment.description}</p>{/if}
  <p class="mt-2 text-sm text-text-muted">{$t('{n}/{total} answered. First attempt counts.', { n: answered, total: data.exercises.length })}</p>
  <KeyboardSwitch />

  <div class="mt-6 space-y-4">
    {#each data.exercises as exercise (exercise.id)}
      <ExerciseHost {exercise} explain={data.explain} onResult={record} />
    {/each}
  </div>

  {#if done}
    <div class="mt-8 rounded-xl p-6 shadow-md {passed ? 'celebrate bg-emerald-50' : 'bg-amber-50'}" data-testid="assessment-result">
      {#if passed}
        <div aria-hidden="true" class="text-xl">
          <span class="spark">✨</span><span class="spark">🎉</span><span class="spark">✨</span>
        </div>
      {/if}
      <h2 class="text-lg font-bold {passed ? 'text-emerald-800' : 'text-amber-800'}">
        {passed ? $t('🎉 Passed!') : $t('Not yet. Keep practising!')}
      </h2>
      <p class="mt-1 text-sm text-slate-700">
        {passed
          ? $t('{n}/{total} correct on first attempt. Szép munka! The {level} level has stuck.', { n: correct, total: data.exercises.length, level: data.assessment.tier })
          : $t('{n}/{total} correct on first attempt. Revisit the lessons and try again (80% to pass).', { n: correct, total: data.exercises.length })}
      </p>
    </div>
  {/if}
</main>
