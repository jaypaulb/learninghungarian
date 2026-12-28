<script lang="ts">
  import ExamNotice from '$lib/exams/ExamNotice.svelte';
  import LateNotice from '$lib/exams/LateNotice.svelte';
  import SpeakingResult from '$lib/exams/SpeakingResult.svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import { itemsOf, points } from '$lib/engine/exam-rules';

  let { data, form } = $props();
  const estimated = $derived(Object.values(data.speaking).some((t) => t.marks));
  const share = (got: number, max: number) => Math.round((got / max) * 100);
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

  <ul class="mt-4 space-y-3" data-testid="verdicts">
    {#each data.scores.verdicts as v}
      <li class="rounded-lg p-4 {v.passed ? 'bg-success-tint text-success-strong' : 'bg-warning-tint text-warning-strong'}" data-verdict={v.id}>
        <!-- An AI's estimate never says "passed". -->
        <p class="font-bold">{estimated ? (v.passed ? 'Estimate: at or above this mark' : 'Estimate: below this mark') : v.passed ? 'Passed' : 'Not passed yet'}</p>
        <p class="text-sm">{v.label}</p>
        {#if v.leftOut.length}<p class="text-sm">Counted without: {v.leftOut.join(', ')}.</p>{/if}
        {#if estimated}
          <p class="text-sm">Includes an AI's estimate of your speaking, without pronunciation and fluency. Not an official mark.</p>
        {/if}
      </li>
    {/each}
  </ul>

  <h2 class="mt-6 text-lg font-semibold text-text-strong">Points by section</h2>
  <ul class="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
    {#each data.scores.sections as s}
      <li class="flex flex-wrap justify-between gap-2 px-4 py-3" data-section={s.id}>
        <span class="font-semibold">{s.title}</span>
        <span>{s.available ? `${points(s.got)} of ${points(s.max)} points (${share(s.got, s.max)}%)` : s.unmarked ? 'Not marked' : 'This part is not available yet'}</span>
      </li>
    {/each}
  </ul>

  {#each numbered as section}
    <h2 class="mt-8 text-lg font-semibold text-text-strong">{section.title}</h2>
    {#each section.parts as part}
      {#if part.text}<p class="mt-3 whitespace-pre-line rounded-lg bg-card p-4" lang="hu">{part.text}</p>{/if}
      {#if part.audioText}<p class="mt-3 text-sm">The recording said: <q lang="hu">{part.audioText}</q></p>{/if}
      {#each part.items as item}
        {@const score = data.scores.items[item.id]}
        <article class="mt-3 rounded-lg border border-line bg-card p-4" data-review={item.id}>
          <p class="text-sm font-semibold {score.result === 'correct' ? 'text-success' : 'text-error'}">
            Question {item.n}: {score.result === 'correct' ? 'right' : score.result === 'accent' ? 'check the accents' : score.got ? 'partly right' : 'not right'}
            ({points(score.got)} of {points(item.points)})
          </p>
          <p class="mt-1">{item.payload.prompt}</p>
          <dl class="mt-2 text-sm">
            <dt class="font-semibold">Your answer</dt>
            <dd>{score.given || 'No answer'}</dd>
            <dt class="mt-1 font-semibold">Right answer</dt>
            <dd>{score.right}</dd>
          </dl>
          <p class="mt-2 text-sm text-text-muted">{item.explanation}</p>
        </article>
      {/each}
    {/each}
  {/each}

  {#each data.paper.sections.filter((s) => s.kind === 'speaking') as section}
    <SpeakingResult {section} talk={data.speaking[section.id]} canMark={data.canMark} problem={form?.message} />
  {/each}

  <ExamNotice kinds={[data.paper.exam]} />
</main>
