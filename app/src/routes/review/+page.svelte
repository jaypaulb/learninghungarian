<script lang="ts">
  import { onMount } from 'svelte';
  import { OFFLINE_REVIEWS } from '#lib/features.ts';
  import SaveOffline from '#lib/offline/SaveOffline.svelte';
  import { waiting } from '#lib/offline/queue.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import SentenceCredit from '#lib/dictionary/SentenceCredit.svelte';
  import AudioButton from '#lib/engine/components/AudioButton.svelte';
  import GradeButtons from '#lib/engine/components/GradeButtons.svelte';
  import { classifyAnswer, FEEDBACK, type AnswerClass } from '#lib/engine/validate.ts';
  import type { SelfGrade } from '#lib/engine/scheduler.ts';
  import { newAnswerEvent, sendAnswer } from '#lib/engine/send-answer.ts';
  import { offline } from '#lib/offline/status.ts';
  import { track, EVENTS } from '#lib/analytics.ts';
  import { entryPath } from '#lib/word/entry.ts';

  let { data } = $props();
  let index = $state(0);
  let flipped = $state(false);
  let typed = $state('');
  /** How a typed or chosen answer went: shown until the learner moves on. */
  let result = $state<AnswerClass | null>(null);
  let chosen = $state('');

  // The sitting: it loses the other cards of a word that an answer set aside.
  let queue = $derived(data.due);
  const blocked = $derived($offline && !OFFLINE_REVIEWS);
  let scheduler: typeof import('#lib/engine/offline-reviews.ts') | undefined;
  let restoring = $state(OFFLINE_REVIEWS);
  let localSchedule = $state('');
  onMount(async () => {
    if (!OFFLINE_REVIEWS || !data.user) return;
    try {
      scheduler = await import('#lib/engine/offline-reviews.ts');
      const pending = await waiting(data.user.id).catch(() => []);
      if (pending.length) queue = scheduler.dueOffline(data.due, pending, new Date(), data.remaining);
    } finally {
      restoring = false;
    }
  });
  const current = $derived(queue[index] ?? null);
  const hear = $derived(current?.srsItemId.startsWith('phrase:') ? 'Hear the phrase' : 'Hear the word');
  const NO_CONNECTION = 'You are offline. You can answer this card when you are connected again, because your answer decides when it comes back.';

  function send(answer: AnswerClass, selfGraded?: SelfGrade) {
    const { srsItemId, skill, modality, direction, state } = current!;
    const event = newAnswerEvent(data.user?.id);
    if (index === 0) track(EVENTS.reviewSession);
    function setAside() {
      // Kept: what is behind the learner, and an answered card that is still being looked at.
      const kept = queue.filter((c, i) => i < index || (i === index && result) || c.srsItemId !== srsItemId);
      if (kept[index] !== current) reset();
      queue = kept;
    }
    sendAnswer('/api/review', { srsItemId, skill, modality, direction, result: answer, selfGraded, ...event }, async (res) => {
      if (OFFLINE_REVIEWS) window.dispatchEvent(new Event('review-saved'));
      if ((await res.json().catch(() => null))?.setAside) setAside();
    });
    if (scheduler && state && $offline) {
      const { card, setAside } = scheduler.gradeOffline(state, answer, selfGraded, new Date(event.occurredAt));
      localSchedule = card.intervalDays
        ? `Next review in ${card.intervalDays} ${card.intervalDays === 1 ? 'day' : 'days'} on this device.`
        : 'Due again when you reopen Review.';
      // Leave this card in place until next() has moved past it.
      if (setAside) {
        localSchedule = 'Word set aside until you bring it back online.';
        queue = queue.filter((c, i) => i <= index || c.srsItemId !== srsItemId);
      }
    }
  }

  function reset() {
    flipped = false;
    typed = chosen = '';
    result = null;
  }

  function next() {
    reset();
    index += 1;
  }

  function grade(answer: AnswerClass, selfGraded?: SelfGrade) {
    send(answer, selfGraded);
    next();
  }

  /** Sent at once, so that leaving the page does not lose it. */
  function answer(given: AnswerClass) {
    if (result || blocked) return;
    result = given;
    send(given);
  }

  function check(e: SubmitEvent) {
    e.preventDefault();
    if (!typed.trim() || !current) return;
    answer(classifyAnswer(typed, current.type === 'gap' ? current.gap.answer : current.payload.front));
  }

  const focus = (el: HTMLElement) => el.focus();
</script>

<Meta title="Review · Magyarul" description="Your Hungarian words that are due for review." path="/review" noindex />

{#snippet typing(label: string)}
  <form onsubmit={check} class="mt-4 flex flex-wrap items-end justify-center gap-3">
    <label class="block min-w-0 flex-auto text-left text-sm font-semibold text-text">
      {label}
      <input
        bind:value={typed}
        {@attach index > 0 && focus}
        readonly={!!result}
        lang="hu"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        class="mt-1 block w-full rounded-md border border-divider px-3 py-2 text-base font-normal"
      />
    </label>
    {#if !result}
      <button disabled={blocked} class="min-h-11 rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-60">Check</button>
    {/if}
  </form>
{/snippet}

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/" class="text-sm text-action hover:underline">&larr; Home</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Review</h1>

  {#if OFFLINE_REVIEWS}
    <SaveOffline path="/review" title="Review" version={1} bytes={{ f: null, m: null }} />
    {#if $offline}
      <p role="status" class="mt-3 text-sm text-text-muted">{localSchedule} Your answers will be sent when you reconnect. Open Review online to see the updated schedule.</p>
    {/if}
  {/if}
  {#if data.waiting}
    <p class="mt-1 text-sm text-text-muted" data-testid="review-cap-note">
      {data.today} today, {data.waiting} more waiting. <a href="/account" class="text-action underline">Change the daily limit</a>
    </p>
  {/if}

  {#if restoring}
    <p role="status" class="mt-6 text-text-muted">Checking saved answers…</p>
  {:else if !current}
    <p class="mt-6 text-text-muted" tabindex="-1" {@attach index > 0 && focus} data-testid="review-done">
      {queue.length ? 'That’s all for now.' : data.waiting ? 'That’s all for today.' : 'Nothing due.'} <span lang="hu">Szép munka</span> (nice work), come back later! 🎉
    </p>
  {:else}
    <p class="mt-1 text-sm text-text-muted">
      {queue.length - index} {data.due.length < data.today ? 'in this session' : 'due'}.{current.type === 'flip' ? ' Recall each word, then tap the card to check yourself.' : ''}
    </p>
    {#key current}
      {#if current.type === 'flip'}
        <button
          {@attach index > 0 && focus}
          aria-live="polite"
          onclick={() => (flipped = !flipped)}
          class="mt-6 w-full rounded-xl border border-panel-line bg-card p-10 text-center text-xl font-semibold text-text shadow-md hover:bg-panel"
        >
          <span class="sr-only">flip review card:</span>
          {#if flipped}{current.payload.back}{:else}<span lang="hu">{current.payload.front}</span>{/if}
          {#if !flipped}
            <span class="mt-1 block text-xs font-normal text-text-muted">tap to reveal</span>
          {/if}
        </button>
        {#if current.payload.audioUrl}
          <div class="mt-3 flex justify-center"><AudioButton src={current.payload.audioUrl} oneVoice={current.payload.oneVoice} label={hear} /></div>
        {/if}
        {#if flipped}
          <div class="mt-4">
            {#if blocked}
              <p role="status" class="text-center text-sm text-warning-strong" data-testid="no-grading">
                You are offline. You can grade this card when you are connected again, because your grade decides when it comes back.
              </p>
            {:else}
              <GradeButtons onGrade={grade} />
            {/if}
          </div>
        {/if}
      {:else}
        <div class="mt-6 rounded-xl border border-panel-line bg-card p-6 text-center shadow-md" data-testid="review-{current.type}">
          {#if current.type === 'gap'}
            {const gap = $derived(current.gap)}
            <p lang="hu" class="text-xl font-semibold text-text-strong" data-testid="gap-sentence">
              {gap.before}{#if result}<mark class="rounded bg-success-tint px-1">{gap.answer}</mark>{:else}<span aria-hidden="true">_____</span><span lang="en" class="sr-only">(gap)</span>{/if}{gap.after}
            </p>
            <p class="mt-1 italic text-text">{gap.en}</p>
            {@render typing('The missing word')}
          {:else}
            <p class="text-lg font-semibold text-text-strong">
              {current.type === 'choice' ? 'Listen: what does it mean?' : 'Listen, and type what you hear.'}
            </p>
            <div class="mt-3 flex justify-center"><AudioButton src={current.payload.audioUrl!} oneVoice={current.payload.oneVoice} label={hear} /></div>
            {#if current.type === 'choice'}
              <div class="mt-4 grid gap-2">
                {#each current.options as option, i (option)}
                  <button
                    onclick={() => ((chosen = option), answer(option === current.payload.back ? 'correct' : 'wrong'))}
                    disabled={!!result || blocked}
                    {@attach index > 0 && i === 0 && focus}
                    aria-pressed={chosen === option}
                    class="min-h-11 rounded-md border px-3 py-2 text-base {result && option === current.payload.back
                      ? 'border-success-border bg-success-tint font-semibold'
                      : chosen === option
                        ? 'border-error-border'
                        : 'border-field-line hover:bg-panel'}">{option}</button
                  >
                {/each}
              </div>
            {:else}
              {@render typing('What you heard')}
            {/if}
          {/if}

          {#if blocked && !result}
            <p role="status" class="mt-3 text-sm text-warning-strong" data-testid="no-grading">{NO_CONNECTION}</p>
          {/if}
          <div role="status" aria-atomic="true">
            {#if result}
              {const message = $derived(FEEDBACK[result])}
              <p class="mt-3 text-sm font-semibold" data-testid="feedback">
                {#if message.hu}<span lang="hu">{message.hu}</span>{' '}{/if}{message.en.replace(': try again', '')}
              </p>
              <p class="mt-1 text-text"><span lang="hu" class="font-semibold">{current.payload.front}</span> = {current.payload.back}</p>
            {/if}
          </div>
          {#if result}
            <button onclick={next} {@attach focus} class="mt-3 min-h-11 rounded-md bg-action px-6 text-sm font-semibold text-on-action hover:bg-action-hover">Next</button>
          {/if}
        </div>
        {#if current.type === 'gap'}
          <SentenceCredit example={current.gap} note="one word left out" />
        {/if}
      {/if}
    {/key}
  {/if}

  {#if data.setAside.length}
    <section class="mt-10" data-testid="set-aside" aria-labelledby="set-aside">
      <h2 id="set-aside" class="text-lg font-semibold text-text">Words that keep slipping</h2>
      <p class="mt-1 text-sm text-text-muted">These are left out of your reviews. Look at each one again, then try it.</p>
      <ul class="mt-3 space-y-3">
        {#each data.setAside as item (item.srsItemId)}
          <li class="rounded-xl bg-card p-4 shadow-md">
            <p class="text-text"><span lang="hu" class="font-semibold text-text-strong">{item.front}</span> = {item.back}</p>
            {#if item.example}
              <p lang="hu" class="mt-2 text-text">{item.example.hu}</p>
              <p class="italic text-text">{item.example.en}</p>
              <SentenceCredit example={item.example} />
            {/if}
            <div class="mt-3 flex flex-wrap items-center gap-4">
              <form method="POST" action="?/retry">
                <input type="hidden" name="id" value={item.srsItemId} />
                <button disabled={OFFLINE_REVIEWS && $offline} class="min-h-11 rounded-md border border-action-line disabled:opacity-60 px-4 text-sm font-semibold text-action hover:bg-action-tint">Try again</button>
              </form>
              {#if item.lemma && data.dictionary}
                <a href={entryPath(item.lemma)} class="text-sm text-action underline">In the dictionary</a>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</main>
