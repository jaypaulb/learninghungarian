<script lang="ts">
  // The section being sat: its clock, its questions and the way out of it.
  import { onMount, tick } from 'svelte';
  import { GRACE_MS, type Answer, type Answers, type publicSection } from '$lib/engine/exam-rules';
  import ExamItem from './ExamItem.svelte';
  import ExamRecording from './ExamRecording.svelte';
  import WritingTask from './WritingTask.svelte';

  let {
    examId,
    attemptId,
    accountId,
    section,
    remainingMs,
    answers: saved,
    revisions: savedRevisions,
    plays
  }: {
    examId: string;
    attemptId: string;
    accountId: string;
    section: ReturnType<typeof publicSection>;
    remainingMs: number;
    answers: Answers;
    revisions: Record<string, number>;
    plays: number[];
  } = $props();

  // svelte-ignore state_referenced_locally
  let answers = $state<Answers>({ ...saved });
  // svelte-ignore state_referenced_locally
  let remaining = $state(remainingMs);
  let confirming = $state(false);
  async function confirmFinish(show: boolean) {
    confirming = show;
    await tick();
    form.querySelector('button')?.focus();
  }
  let ready = $state(false); // nothing can be saved until the scripts run, so nothing is taken before
  let unsaved = $state(false);
  let locked = $state(false); // time is up: what was typed is still being sent, nothing new is taken
  let refused = $state(''); // why an answer on this screen is not the one that counts
  let form: HTMLFormElement;
  let answersField: HTMLInputElement;
  let revisionsField: HTMLInputElement;
  // svelte-ignore state_referenced_locally
  const revisions = { ...savedRevisions };

  const numbers = $derived(new Map(section.parts.flatMap((p) => p.items).map((item, i) => [item.id, i + 1])));
  const seconds = $derived(Math.ceil(remaining / 1000));
  const clock = $derived(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
  // Read out twice, not every second.
  const warning = $derived(seconds <= 60 ? 'One minute left.' : seconds <= 300 ? 'Five minutes left.' : '');

  // The time left comes from the server and is counted down on a clock the learner cannot set.
  onMount(() => {
    restore(); // before anything can be typed or handed in
    ready = true;
    // From when the server's answer arrived, not from now: loading the scripts takes time off the clock too.
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const end = (nav?.name === location.href ? nav.responseStart : performance.now()) + remainingMs;
    let sent = false;
    const tick = () => {
      remaining = Math.max(0, end - performance.now());
      if (remaining > 0) return;
      if (!locked) lastSave();
      locked = true;
      // Hand in only when saves are no longer taken, so that another open tab's last answer is not cut off.
      if (!sent && performance.now() >= end + GRACE_MS + 250 && !unconfirmed.size && !refused) {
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

  // Also kept in the tab until the server has them: a reload can be served before the last save
  // arrives, and the new page must still show it, send it again and hand it in.
  // shortcut: seen again only by this section while it is open; reporting one that a section closed
  // on during the reload would need the server to say whether it was counted.
  // svelte-ignore state_referenced_locally
  const KEPT = `lh.exam.${attemptId}.${section.id}`;
  function keep() {
    try {
      const kept = [...unconfirmed].map((id) => [id, [answers[id] ?? null, revisions[id]]]);
      if (kept.length) sessionStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(kept)));
      else sessionStorage.removeItem(KEPT);
    } catch {
      // storage is blocked: only the request sent on leaving is left
    }
  }
  function restore() {
    try {
      const kept: Record<string, [Answer, number]> = JSON.parse(sessionStorage.getItem(KEPT) ?? '{}');
      for (const [id, [value, revision]] of Object.entries(kept)) {
        if (revision <= (revisions[id] ?? 0)) continue; // saved after all, or a newer one is
        answers[id] = value;
        revisions[id] = revision;
        unconfirmed.add(id);
      }
    } catch {
      return; // storage is blocked
    }
    keep();
    save();
  }

  const post = (ids: string[]) =>
    fetch(`/exams/${examId}/run/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, accountId, sectionId: section.id, answers: pick(ids), revisions: pickRevisions(ids) }),
      keepalive: true
    }).catch(() => null);
  const pick = (ids: Iterable<string>) => Object.fromEntries([...ids].map((id) => [id, answers[id] ?? null]));

  const pickRevisions = (ids: Iterable<string>) => Object.fromEntries([...ids].map((id) => [id, revisions[id]]));

  const NOT_COUNTED = 'This section had already closed, or you are signed in to another account, so your last answer was not counted.';

  // The one reading of the server's reply to a save, for the queue and for the last save at zero.
  async function send(ids: string[]): Promise<'taken' | 'refused' | 'failed'> {
    const sent = ids.map((id) => [id, revisions[id]] as const);
    const res = await post(ids);
    // Read before any revision is compared: the learner can change an answer during any `await`,
    // and nothing may come between comparing and taking the answer off the list.
    const reply = await res?.json().catch(() => null);
    const waiting = sent.filter(([id]) => unconfirmed.has(id));
    if (res?.status === 409 || res?.status === 412) {
      if (!waiting.length) return 'taken'; // a later request got these in
      // Closed, or another account (412: AccountCheck.svelte did not even send it). What was in hand was not taken, and the learner must hear it.
      refused = NOT_COUNTED;
      if (res.status === 409 && reply?.code !== 'wrong_account') {
        unconfirmed.clear(); // closed for good: nothing to bring back after a reload
        keep();
      }
      return 'refused';
    }
    const taken = res?.ok && reply;
    unsaved = !taken;
    if (!taken) return 'failed';
    if (refused === NOT_COUNTED) refused = ''; // signed in again: it counts after all
    for (const [id, revision] of waiting) {
      if (revisions[id] !== revision) continue; // changed since: it goes again
      if (reply.stale.includes(id)) refused = 'A newer answer from another tab is the one saved.';
      unconfirmed.delete(id);
    }
    keep();
    return 'taken';
  }

  async function save() {
    if (sending) return;
    sending = true;
    try {
      while (unconfirmed.size) {
        const outcome = await send([unconfirmed.values().next().value!]);
        if (outcome === 'refused') return; // what is still on the list goes with the next answer
        // Whatever else was not accepted is tried again, never dropped.
        if (outcome === 'failed') await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    } finally {
      sending = false;
    }
  }

  // At zero the queue may still be waiting for an older save, and what was typed since would reach the
  // server after its grace time. So it goes at once; revisions keep the two in order.
  async function lastSave() {
    if (unconfirmed.size && (await send([...unconfirmed])) === 'failed') save();
  }

  function answer(id: string, value: Answer) {
    answers[id] = value;
    // The time of the edit, so that edits made in two tabs keep their order.
    revisions[id] = Math.max(Date.now(), (revisions[id] ?? 0) + 1);
    unconfirmed.add(id);
    keep();
    save();
  }

  // Leaving the page drops the queue, so what it still holds goes in one last request.
  const flush = () => void (unconfirmed.size && post([...unconfirmed]));
</script>

<svelte:window onpagehide={flush} onkeydown={(e) => e.key === 'Escape' && confirming && confirmFinish(false)} />

<div class="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
  <h2 class="text-lg font-semibold text-text-strong">{section.title}</h2>
  <p class="text-lg font-bold tabular-nums {seconds <= 60 ? 'text-error' : 'text-text-strong'}" role="timer" aria-label="Time left" data-testid="clock">
    {clock}
  </p>
</div>
<p class="sr-only" role="status">{warning}</p>

<!-- Hidden, not removed: the questions below must not move once they can be answered. -->
<p class="mt-4 rounded-lg bg-warning-tint p-4 text-warning-strong {ready ? 'invisible' : ''}" role="status" data-testid="exam-loading">
  Loading. You can answer in a moment; the clock is already running.
  <noscript>Answering needs JavaScript: turn it on and reload the page.</noscript>
</p>

<fieldset class="mt-4 min-w-0 space-y-6 disabled:opacity-60" disabled={!ready || locked} data-unsaved={unsaved || refused ? '' : undefined}>
  {#each section.tasks as task, t (task.id)}
    <WritingTask {task} number={t + 1} value={(answers[task.id] as string | undefined) ?? ''} onanswer={(v) => answer(task.id, v)} />
  {/each}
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
</fieldset>

{#if refused}
  <div class="mt-4 rounded-lg bg-warning-tint p-4 text-warning-strong" role="alert">
    <p>{refused}</p>
    <button type="button" onclick={() => location.reload()} class="mt-2 min-h-11 font-semibold underline">Show what is saved</button>
  </div>
{:else if unsaved}
  <p class="mt-4 text-sm text-warning-strong" role="alert">Your last answer is not saved yet. Check your connection.</p>
{/if}


<form method="POST" action="?/finish" class="mt-6" bind:this={form} onsubmit={() => {
    answersField.value = JSON.stringify(pick(unconfirmed));
    revisionsField.value = JSON.stringify(pickRevisions(unconfirmed));
  }}>
  <input type="hidden" name="attemptId" value={attemptId} />
  <input type="hidden" name="accountId" value={accountId} />
  <input type="hidden" name="sectionId" value={section.id} />
  <input type="hidden" name="answers" bind:this={answersField} />
  <input type="hidden" name="revisions" bind:this={revisionsField} />
  {#if locked}
    <p role="status">Time is up. Handing in…</p>
  {:else if confirming}
    <p class="mb-2 text-sm">A finished section cannot be opened again.</p>
    <div class="flex flex-wrap gap-3">
      <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">Yes, finish this section</button>
      <button type="button" onclick={() => confirmFinish(false)} class="min-h-11 rounded-md border border-action px-4 font-semibold text-action hover:bg-action-tint">
        Keep working
      </button>
    </div>
  {:else}
    <button type="button" onclick={() => confirmFinish(true)} disabled={!ready} class="disabled:opacity-60 min-h-11 rounded-md border border-action px-4 font-semibold text-action hover:bg-action-tint">
      Finish section
    </button>
  {/if}
</form>
