<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import KeyboardSwitch from '#lib/word/KeyboardSwitch.svelte';
  import InEnglish from '#lib/content/InEnglish.svelte';
  import ExerciseHost from '#lib/engine/ExerciseHost.svelte';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import { sendAnswer, type AnswerEvent } from '#lib/engine/send-answer.ts';
  import { addGuestEvent } from '#lib/guest-progress.ts';

  let { data } = $props();

  const title = $derived(data.assessment.title);
  const about = $derived(data.assessment.description);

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
  title="{title.text} · Magyarul"
  description={about?.text ?? $t('{title}: a free Hungarian checkpoint.', { title: title.text })}
  path="/assess/{data.assessment.id}"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/learn" class="text-sm text-action hover:underline">&larr; {$t('Curriculum')}</a>
  <h1 lang={$t.of(title.textLang)} class="mt-2 text-2xl font-bold text-action">{title.text}</h1>
  {#if about}<p lang={$t.of(about.textLang)} class="mt-1 text-text-muted">{about.text}</p>{/if}
  <InEnglish textLang={about ? title.textLang && about.textLang : title.textLang} />
  <p class="mt-2 text-sm text-text-muted">{$t('{n}/{total} answered. First attempt counts.', { n: answered, total: data.exercises.length })}</p>
  <KeyboardSwitch />

  <div class="mt-6 space-y-4">
    {#each data.exercises as exercise (exercise.id)}
      <ExerciseHost {exercise} explain={data.explain} onResult={record} />
    {/each}
  </div>

  <div aria-live="polite">
    {#if done}
      <div class="mt-8 rounded-xl p-6 shadow-md {passed ? 'celebrate bg-success-soft' : 'bg-warning-soft'}" data-testid="assessment-result">
        {#if passed}
          <div aria-hidden="true" class="text-xl">
            <span class="spark">✨</span><span class="spark">🎉</span><span class="spark">✨</span>
          </div>
        {/if}
        <h2 class="text-lg font-bold {passed ? 'text-success-strong' : 'text-warning-strong'}">
          {passed ? $t('🎉 Passed!') : $t('Not yet. Keep practising!')}
        </h2>
        <p class="mt-1 text-sm text-text">
          {$t('{n}/{total} correct on first attempt.', { n: correct, total: data.exercises.length })}
          {#if passed}<span lang="hu">Szép munka!</span> {$t('The {level} level has stuck.', { level: data.assessment.tier })}
          {:else}{$t('Revisit the lessons and try again (80% to pass).')}{/if}
        </p>
      </div>
    {/if}
  </div>
</main>
