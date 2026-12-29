<script lang="ts">
  import ExamNotice from '#lib/exams/ExamNotice.svelte';
  import { EXAM_NOTES, STATUS_LABELS } from '#lib/exams/labels.ts';
  import { TRACKS } from '#lib/exams/tracks.ts';
  import QuizQuestion from '#lib/exams/QuizQuestion.svelte';
  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();
  const topic = $derived(data.topic);
  const track = $derived(TRACKS[data.track]);
  // The page stays when only the topic changes, or the account does in another tab. What was answered on it must not.
  const sitting = $derived(`${topic.id} ${data.user?.id}`);
  let now = $derived.by<string[]>(() => { void sitting; return []; }); // answered right in this sitting
  const right = $derived(new Set([...data.right, ...now]).size);
  // The mocks use the second half of every topic (docs/content-authoring.md, "Exam topics").
  const FRESH = 10;
</script>

<Meta
  title="{topic.title.en}: practice quiz · Magyarul"
  description="{data.questions.length} practice questions in Hungarian about {topic.title.en.toLowerCase()}, for the {track.name}, each explained and with its source."
  path="/exams/{data.track}/{topic.id}/quiz"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams/{data.track}/{topic.id}" class="text-sm text-action hover:underline">&larr; {topic.title.en}</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Practice quiz <span lang="hu" class="font-normal">· {topic.title.hu}</span></h1>
  <p class="mt-1"><span class="rounded-full bg-info-tint px-2 py-0.5 text-xs text-info-strong">{STATUS_LABELS[topic.status]}</span></p>
  <p class="mt-2">
    {data.questions.length} questions in plain Hungarian. Answer, check, and read why. Tap “In English” when you need it: the exam itself is only in Hungarian.
  </p>
  <p class="mt-2 text-sm text-text-muted">{EXAM_NOTES[track.exam]}</p>
  <p class="mt-2 text-sm" data-testid="quiz-progress">
    {#if data.user}{right} of {data.questions.length} answered right so far.{:else}<a href="/login" class="font-semibold text-action underline">Sign in</a> to keep a count of what you got right.{/if}
  </p>

  {#key sitting}
    <div class="mt-6 space-y-4">
      {#each data.questions as question, i (question.id)}
        {#if i === FRESH}
          <h2 class="pt-4 text-lg font-semibold text-text-strong">Questions that are also in the mock exams</h2>
          <p class="text-sm text-text-muted">Leave these for later if you want the mock exams to be new to you.</p>
        {/if}
        <QuizQuestion exam={track.exam} {question} number={i + 1} accountId={data.user?.id} onright={() => (now = [...now, question.id])} />
      {/each}
    </div>
  {/key}

  <ExamNotice kinds={[track.exam]} />
</main>
