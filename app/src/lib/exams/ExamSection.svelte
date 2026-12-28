<script lang="ts">
  // The section being sat: its clock, its questions and the way out of it.
  import { onMount } from 'svelte';
  import type { Answer, Answers, publicSection } from '$lib/engine/exam-rules';
  import ExamItem from './ExamItem.svelte';
  import ExamRecording from './ExamRecording.svelte';

  let {
    examId,
    attemptId,
    accountId,
    section,
    remainingMs,
    answers: saved,
    plays
  }: {
    examId: string;
    attemptId: string;
    accountId: string;
    section: ReturnType<typeof publicSection>;
    remainingMs: number;
    answers: Answers;
    plays: number[];
  } = $props();

  // svelte-ignore state_referenced_locally
  let answers = $state<Answers>({ ...saved });
  // svelte-ignore state_referenced_locally
  let remaining = $state(remainingMs);
  let confirming = $state(false);
  let unsaved = $state(false);
  let form: HTMLFormElement;
  let answersField: HTMLInputElement;

  const numbers = $derived(new Map(section.parts.flatMap((p) => p.items).map((item, i) => [item.id, i + 1])));
  const seconds = $derived(Math.ceil(remaining / 1000));
  const clock = $derived(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
  // Read out twice, not every second.
  const warning = $derived(seconds <= 60 ? 'One minute left.' : seconds <= 300 ? 'Five minutes left.' : '');

  // The time left comes from the server and is counted down on a clock the learner cannot set.
  onMount(() => {
    // From when the server's answer arrived, not from now: loading the scripts takes time off the clock too.
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const end = (nav?.name === location.href ? nav.responseStart : performance.now()) + remainingMs;
    let sent = false;
    const tick = () => {
      remaining = Math.max(0, end - performance.now());
      if (remaining === 0 && !sent) {
        sent = true;
        form.requestSubmit();
      }
    };
    const timer = setInterval(tick, 250);
    tick();
    return () => clearInterval(timer);
  });

  // Saved as they are given: one request at a time, so that an older one cannot overwrite a newer one.
  // Only answers this page changed and the server has not confirmed are ever sent again, so that a
  // second tab left open cannot put its old answers back.
  const unconfirmed = new Set<string>();
  let sending = false;

  const post = (ids: string[]) =>
    fetch(`/exams/${examId}/run/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, accountId, sectionId: section.id, answers: pick(ids) }),
      keepalive: true
    }).catch(() => null);
  const pick = (ids: Iterable<string>) => Object.fromEntries([...ids].map((id) => [id, answers[id] ?? null]));

  async function save() {
    if (sending) return;
    sending = true;
    while (unconfirmed.size) {
      const id = unconfirmed.values().next().value!;
      const value = JSON.stringify(answers[id]);
      const res = await post([id]);
      if (res?.status === 409) return location.reload(); // closed, or another account
      unsaved = !res?.ok;
      if (!res || res.status >= 500) await new Promise((resolve) => setTimeout(resolve, 1000));
      else if (JSON.stringify(answers[id]) === value) unconfirmed.delete(id);
    }
    sending = false;
  }

  function answer(id: string, value: Answer) {
    answers[id] = value;
    unconfirmed.add(id);
    save();
  }

  // Leaving the page drops the queue, so what it still holds goes in one last request.
  const flush = () => void (unconfirmed.size && post([...unconfirmed]));
</script>

<svelte:window onpagehide={flush} />

<div class="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
  <h2 class="text-lg font-semibold text-text-strong">{section.title}</h2>
  <p class="text-lg font-bold tabular-nums {seconds <= 60 ? 'text-error' : 'text-text-strong'}" role="timer" aria-label="Time left" data-testid="clock">
    {clock}
  </p>
</div>
<p class="sr-only" role="status">{warning}</p>

<div class="mt-4 space-y-6">
  {#each section.parts as part, p}
    <div class="space-y-3">
      {#if part.text}<p class="whitespace-pre-line rounded-lg bg-card p-4 leading-relaxed" lang="hu">{part.text}</p>{/if}
      {#if part.plays}
        <ExamRecording url="/exams/{examId}/run/play" body={{ attemptId, sectionId: section.id, part: p }} plays={part.plays} used={plays[p]} />
      {/if}
      {#each part.items as item (item.id)}
        <ExamItem {item} number={numbers.get(item.id)!} value={answers[item.id]} onanswer={(v) => answer(item.id, v)} />
      {/each}
    </div>
  {/each}
</div>

{#if unsaved}
  <p class="mt-4 text-sm text-warning-strong" role="alert">Your last answer is not saved yet. Check your connection.</p>
{/if}

<form method="POST" action="?/finish" class="mt-6" bind:this={form} onsubmit={() => (answersField.value = JSON.stringify(pick(unconfirmed)))}>
  <input type="hidden" name="attemptId" value={attemptId} />
  <input type="hidden" name="accountId" value={accountId} />
  <input type="hidden" name="sectionId" value={section.id} />
  <input type="hidden" name="answers" bind:this={answersField} />
  {#if confirming}
    <p class="mb-2 text-sm">A finished section cannot be opened again.</p>
    <div class="flex flex-wrap gap-3">
      <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">Yes, finish this section</button>
      <button type="button" onclick={() => (confirming = false)} class="min-h-11 rounded-md border border-action px-4 font-semibold text-action hover:bg-action-tint">
        Keep working
      </button>
    </div>
  {:else}
    <button type="button" onclick={() => (confirming = true)} class="min-h-11 rounded-md border border-action px-4 font-semibold text-action hover:bg-action-tint">
      Finish section
    </button>
  {/if}
</form>
