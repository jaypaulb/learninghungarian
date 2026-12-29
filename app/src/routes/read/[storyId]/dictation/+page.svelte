<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { newAnswerEvent, sendAnswer } from '#lib/engine/send-answer.ts';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import { markDictation, MAX_ANSWER_CHARS, storableAnswer, type Marked } from '#lib/read/dictation.ts';
  import SentenceAudio from '#lib/read/SentenceAudio.svelte';
  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();
  const story = $derived(data.story);

  const none = () => ({ correct: 0, accent: 0, wrong: 0 });
  let index = $state(0);
  let typed = $state('');
  let marked = $state<Marked | null>(null);
  let speed = $state(1);
  let sentences = $state(none());
  let words = $state(none());
  let skipped = $state(0);
  let ready = $state(false);
  let box = $state<HTMLTextAreaElement>();
  let next = $state<HTMLButtonElement>();
  onMount(() => (ready = true));

  const sentence = $derived(story.sentences[index]);
  const total = $derived(story.sentences.length);
  const done = $derived(index >= total);

  async function check() {
    if (marked || !typed.trim()) return;
    marked = markDictation(typed, sentence.hu);
    sentences[marked.result]++;
    for (const w of marked.words) words[w.result]++;
    // A visitor's dictation is not kept, as with the practice drills.
    if (data.user) void sendAnswer('/api/attempts', { ...newAnswerEvent(data.user.id), ref: `story:${story.id}:${sentence.sid}`, result: marked.result, ...(storableAnswer(typed) && { answer: typed }) });
    await tick();
    next?.focus();
  }

  async function advance() {
    if (!marked) skipped++;
    marked = null;
    typed = '';
    index++;
    await tick();
    box?.focus();
  }

  function again() {
    [index, typed, marked, skipped] = [0, '', null, 0];
    sentences = none();
    words = none();
  }

  async function insert(letter: string) {
    const [from, to] = [box!.selectionStart ?? typed.length, box!.selectionEnd ?? typed.length];
    typed = typed.slice(0, from) + letter + typed.slice(to);
    await tick();
    box!.focus();
    box!.setSelectionRange(from + 1, from + 1);
  }

  const MARKS: Record<AnswerClass, { note: string; colour: string }> = {
    correct: { note: '✓ correct', colour: 'bg-success-tint text-success-strong' },
    accent: { note: 'accents only', colour: 'bg-warning-tint text-warning-strong' },
    wrong: { note: '✗ wrong', colour: 'bg-error-tint text-error' }
  };
  const primary = 'min-h-11 rounded-md bg-action px-5 font-semibold text-on-action hover:bg-action-hover disabled:opacity-40';
  const quiet = 'min-h-11 rounded-md px-3 text-sm font-semibold text-action hover:bg-action-tint';
</script>

<Meta title="Dictation: {story.title} · Magyarul" description="Type what you hear, sentence by sentence." path="/read/{story.id}/dictation" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/read/{story.id}" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; <span lang="hu" class="ml-1">{story.title}</span></a>
  <h1 class="mt-1 text-2xl font-bold text-action">Dictation</h1>
  <p class="mt-1 text-sm text-text-muted">
    Listen as often as you like, type what you hear, then check. Capitals and punctuation do not matter, and a number on its own may be typed in digits.
    {data.user ? 'What you type and how it was marked are saved to your account.' : 'You are not signed in: your results are not kept.'}
  </p>

  {#if !total}
    <p class="mt-6 rounded-lg border border-line bg-card p-4">This story has no audio yet, so there is nothing to dictate.</p>
  {:else if done}
    <section class="mt-6 rounded-lg border border-line bg-card p-4" data-testid="totals">
      <h2 class="text-lg font-semibold text-text-strong">Your totals</h2>
      <dl class="mt-2 space-y-2">
        <div><dt class="font-semibold">Sentences</dt><dd>{sentences.correct} correct, {sentences.accent} accents only, {sentences.wrong} with mistakes{skipped ? `, ${skipped} skipped` : ''}</dd></div>
        <div><dt class="font-semibold">Words</dt><dd>{words.correct} correct, {words.accent} accents only, {words.wrong} wrong</dd></div>
      </dl>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" class={primary} onclick={again}>Start again</button>
        <a href="/read/{story.id}/shadow" class={quiet + ' inline-flex items-center'}>Try shadowing</a>
      </div>
    </section>
  {:else}
    <section class="mt-4 rounded-lg border border-line bg-card p-4">
      <h2 class="mb-3 text-lg font-semibold text-text-strong">Sentence {index + 1} of {total}</h2>
      {#key sentence.sid}
        <SentenceAudio src={sentence.audioUrl} oneVoice={story.series === 'real-life'} bind:speed />
      {/key}

      <form
        class="mt-4"
        onsubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <label for="heard" class="font-semibold text-text-strong">What you hear</label>
        <textarea
          id="heard"
          bind:this={box}
          bind:value={typed}
          onkeydown={(e) => {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault(); // one sentence: Enter checks it
            check();
          }}
          readonly={!!marked}
          lang="hu"
          rows="2"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          {...{ autocorrect: 'off' }}
          maxlength={MAX_ANSWER_CHARS}
          class="mt-1 w-full resize-none rounded-md border border-line bg-card p-3 text-lg"
        ></textarea>
        {#if !marked}
          <div class="mt-2 flex flex-wrap gap-1" role="group" aria-label="Hungarian letters">
            {#each 'áéíóöőúüű' as letter}
              <!-- Keeps the field focused, so that a phone's keyboard stays open. -->
              <button type="button" lang="hu" onpointerdown={(e) => e.preventDefault()} onclick={() => insert(letter)} class="min-h-11 min-w-9 rounded-md border border-line bg-card text-lg hover:bg-action-tint">{letter}</button>
            {/each}
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-3">
            <button type="submit" class={primary} disabled={!ready || !typed.trim()}>Check</button>
            <button type="button" class={quiet} disabled={!ready} onclick={advance}>Skip sentence</button>
          </div>
        {/if}
      </form>

      <!-- On the page before there is a result, or a screen reader may not announce it. -->
      <div role="status" data-testid="marked">
        {#if marked}
          <div class="mt-4">
            <ul class="flex flex-wrap gap-2" aria-label="The sentence, word by word">
              {#each marked.words as { word, result }}
                <li class="rounded-md px-2 py-1 text-center {MARKS[result].colour}" data-result={result}>
                  <span lang="hu" class="block text-lg font-semibold">{word}</span>
                  <span class="block text-xs">{MARKS[result].note}</span>
                </li>
              {/each}
            </ul>
            {#if marked.extra.length}<p class="mt-2 text-sm text-error">Not in the sentence: <span lang="hu">{marked.extra.join(' ')}</span></p>{/if}
            <p class="mt-3 text-lg" lang="hu">{sentence.hu}</p>
            <p class="text-sm italic text-text-muted">{sentence.en}</p>
          </div>
        {/if}
      </div>
      {#if marked}
        <button type="button" bind:this={next} class="{primary} mt-4" onclick={advance}>{index + 1 < total ? 'Next sentence' : 'See totals'}</button>
      {/if}
    </section>
  {/if}
</main>
