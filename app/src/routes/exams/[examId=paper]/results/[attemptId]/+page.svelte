<script lang="ts">
  import Explanation from '#lib/exams/Explanation.svelte';
  import ExamNotice from '#lib/exams/ExamNotice.svelte';
  import LateNotice from '#lib/exams/LateNotice.svelte';
  import SpeakingResult from '#lib/exams/SpeakingResult.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import { invalidateAll } from '$app/navigation';
  import { onMount } from 'svelte';
  import { itemsOf, points, tasksOf } from '#lib/engine/exam-rules.ts';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import WritingReview from '#lib/WritingReview.svelte';
  import { countWords } from '#lib/writing.ts';

  let { data, form } = $props();
  const share = (got: number, max: number) => Math.round((got / max) * 100);
  const questionLang = $derived(data.paper.exam === 'cultural' ? 'hu' : undefined);
  const writing = $derived(data.paper.sections.filter((s) => s.kind === 'writing'));
  const aiKinds = $derived(new Set(data.paper.sections.filter((s) => s.kind === 'writing' || s.kind === 'speaking').map((s) => s.id)));
  const notScored = $derived(data.scores.sections.filter((s) => s.notScored).map((s) => s.title));
  const estimated = $derived(data.scores.sections.filter((s) => aiKinds.has(s.id) && s.available));
  /** The AI's estimates a pass rule counts: those of the sections it names, or all of them. */
  function estimatesIn(rule: string) {
    const only = data.paper.passRules.find((r) => r.id === rule)?.sections;
    return estimated.filter((s) => !only || only.includes(s.id));
  }

  const WHY_NOT = {
    off: 'AI marking is switched off, so your writing was not scored.',
    untold: 'These texts were not sent to an AI model, so your writing was not scored.',
    limit: 'The AI has reached its daily limit, so your writing was not scored.',
    failed: 'The AI could not score your writing. Your texts are saved.'
  };
  let asking = $state(false);
  let lost = $state(false);

  // Scoring costs money, so it is asked for by the page, never done by opening its address.
  async function mark(retry = false) {
    asking = true;
    lost = false;
    try {
      for (;;) {
        const res = await fetch(`${location.pathname}/mark`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ retry })
        });
        if (!res.ok) throw new Error(String(res.status));
        if (!(await res.json()).busy) break;
        await new Promise((resolve) => setTimeout(resolve, 3000)); // another tab is at it
      }
      await invalidateAll();
    } catch {
      lost = true;
    }
    asking = false;
  }
  onMount(() => {
    if (data.marking === 'pending') mark();
  });
  const numbered = $derived(
    data.paper.sections
      .filter((s) => itemsOf(s).length)
      .map((s) => {
        let n = 0;
        return { ...s, parts: s.payload.parts!.map((p) => ({ ...p, items: p.items.map((item) => ({ ...item, n: ++n })) })) };
      })
  );
</script>

<Meta title="Result: {data.paper.title} · Magyarul" description="Your mock exam result." path="/exams/{data.paper.id}" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams/{data.paper.id}" class="text-sm text-action hover:underline">&larr; About this exam</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Your result</h1>
  <p class="mt-1">{data.paper.title}</p>
  <p class="mt-1 text-sm text-text-muted">A practice result, to show you where you stand. It is not a certificate or proof of anything.</p>

  <LateNotice />

  {#if data.marking === 'pending'}
    <div class="mt-4 rounded-lg bg-info-tint p-4 text-info-strong" role="status" data-testid="marking">
      {#if lost}
        <p>Your writing could not be sent to be scored. Your texts are saved.</p>
        <button type="button" onclick={() => mark()} class="mt-2 min-h-11 font-semibold underline">Try again</button>
      {:else}
        <p>Your writing is being scored. This can take a minute; the result below is without it until then.</p>
      {/if}
    </div>
  {:else if data.marking && data.marking !== 'marked'}
    <div class="mt-4 rounded-lg bg-info-tint p-4 text-info-strong" data-testid="not-marked">
      <p>{WHY_NOT[data.marking]}</p>
      {#if data.marking === 'failed' || data.marking === 'limit'}
        <button type="button" onclick={() => mark(true)} disabled={asking} class="mt-2 min-h-11 font-semibold underline disabled:opacity-60">
          {asking ? 'Scoring…' : 'Try again'}
        </button>
      {/if}
    </div>
  {/if}
  {#if notScored.length}
    <p class="mt-4" data-testid="left-out">{notScored.join(' and ')} {notScored.length > 1 ? 'were' : 'was'} not scored, so the pass rules are applied to the scored sections only.</p>
  {/if}

  <ul class="mt-4 space-y-3" data-testid="verdicts">
    {#each data.scores.verdicts as v}
      {const ai = $derived(estimatesIn(v.id))}
      {const spoken = $derived(ai.some((s) => data.speaking[s.id]?.marks))}
      <li class="rounded-lg p-4 {v.passed ? 'bg-success-tint text-success-strong' : 'bg-warning-tint text-warning-strong'}" data-verdict={v.id}>
        <!-- An AI's estimate never says "passed". -->
        <p class="font-bold">{spoken ? (v.passed ? 'Estimate: at or above this mark' : 'Estimate: below this mark') : v.passed ? 'Passed' : 'Not passed yet'}</p>
        <p class="text-sm">{v.label}</p>
        {#if v.leftOut.length}<p class="text-sm">Counted without: {v.leftOut.join(', ')}.</p>{/if}
        {#if ai.length}<p class="text-sm">Includes an AI model’s estimate for {ai.map((s) => s.title).join(', ')}.</p>{/if}
        {#if spoken}<p class="text-sm">Speaking is judged without pronunciation and fluency. Not an official mark.</p>{/if}
      </li>
    {/each}
  </ul>

  <h2 class="mt-6 text-lg font-semibold text-text-strong">Points by section</h2>
  <ul class="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
    {#each data.scores.sections as s (s.id)}
      <li class="flex flex-wrap justify-between gap-2 px-4 py-3" data-section={s.id} aria-live={writing.some((section) => section.id === s.id) ? 'polite' : undefined} aria-atomic="true">
        <span class="font-semibold">{s.title}<span class="sr-only">: </span></span>
        <span>
          {s.available
            ? `${points(s.got)} of ${points(s.max)} points (${share(s.got, s.max)}%)`
            : 'Not scored'}
        </span>
      </li>
    {/each}
  </ul>

  {#each numbered as section}
    <h2 class="mt-8 text-lg font-semibold text-text-strong">{section.title}</h2>
    {#each section.parts as part}
      {#if part.text}<p class="mt-3 whitespace-pre-line rounded-lg bg-card p-4" lang="hu">{part.text}</p>{/if}
      {#if part.audioText}<p class="mt-3 text-sm">The recording said: <q class="whitespace-pre-line" lang="hu">{part.audioText}</q></p>{/if}
      {#each part.items as item}
        {const score = $derived(data.scores.items[item.id])}
        <article class="mt-3 rounded-lg border border-line bg-card p-4" data-review={item.id}>
          <p class="text-sm font-semibold {score.result === 'correct' ? 'text-success' : 'text-error'}">
            Question {item.n}: {score.result === 'correct' ? 'right' : score.result === 'accent' ? 'check the accents' : score.got ? 'partly right' : 'not right'}
            ({points(score.got)} of {points(item.points)})
          </p>
          <p class="mt-1" lang={questionLang}>{item.payload.prompt}</p>
          <dl class="mt-2 text-sm">
            <dt class="font-semibold">Your answer</dt>
            <dd lang={score.given ? questionLang : undefined}>{score.given || 'No answer'}</dd>
            <dt class="mt-1 font-semibold">Right answer</dt>
            <dd lang={questionLang}>{score.right}</dd>
          </dl>
          <p class="mt-2 text-sm text-text-muted"><Explanation text={item.explanation} /></p>
        </article>
      {/each}
    {/each}
  {/each}

  {#each data.paper.sections.filter((s) => s.kind === 'speaking') as section}
    <SpeakingResult {section} talk={data.speaking[section.id]} canMark={data.canMark} problem={form?.message} />
  {/each}
  {#each writing as section}
    <h2 class="mt-8 text-lg font-semibold text-text-strong">{section.title}</h2>
    {#if data.scores.writing}
      <p class="mt-2 rounded-lg bg-warning-tint p-3 text-sm text-warning-strong" data-testid="ai-label">
        Scored by an AI model against the exam's published criteria. A human examiner may score differently.
        This is not an official mark, and the corrections can be wrong.
      </p>
    {/if}
    {#each tasksOf(section) as task, t}
      {const { text, spelling } = $derived(data.texts[task.id])}
      {const mark = $derived(data.scores.writing?.[task.id])}
      <article class="mt-6" data-task={task.id}>
        <h3 class="text-lg font-semibold text-text-strong">Task {t + 1}: {task.prompt.en}</h3>
        <p lang="hu">{task.prompt.hu}</p>
        <p class="text-sm text-text-muted">
          {countWords(text)} words · target {task.words[0]} to {task.words[1]}
          {#if mark}· {Object.values(mark.scores).reduce((n, c) => n + c.score, 0)} of 25{/if}
        </p>
        <WritingReview
          {text}
          feedback={{ spelling, marking: mark ?? null }}
          scores={mark?.scores ?? null}
          prompt={{ kind: 'exam', points: task.points, minWords: task.words[0], maxWords: task.words[1], model: task.model }}
          heading="h4"
        >
          {#snippet scoresNote()}An AI's estimate from 0 to 5, not an examiner's mark.{/snippet}
        </WritingReview>
      </article>
    {/each}
  {/each}
  {#if data.scores.writing}
    <FeedbackForm context="[exam {data.paper.id}, writing] " />
  {/if}

  <ExamNotice kinds={[data.paper.exam]} />
</main>
