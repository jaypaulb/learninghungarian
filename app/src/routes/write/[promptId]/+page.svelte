<script lang="ts">
  import { tick } from 'svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import { newAnswerEvent } from '#lib/engine/send-answer.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import { countWords, MAX_CHARS } from '#lib/writing.ts';

  let { data } = $props();
  let text = $state('');
  let busy = $state(false);
  let errorText = $state('');
  let box = $state<HTMLTextAreaElement>();
  const words = $derived(countWords(text));
  const prompt = $derived(data.prompt);

  async function insert(letter: string) {
    if (!box) return;
    const { selectionStart: start, selectionEnd: end } = box;
    if (text.length - (end - start) >= MAX_CHARS) return;
    box.setRangeText(letter, start, end, 'end');
    text = box.value;
    await tick();
    box.focus();
  }

  // One id per text, so that pressing Send again after a lost connection saves it once.
  let event: { text: string; made: ReturnType<typeof newAnswerEvent> } | undefined;

  async function send() {
    if (busy || !text.trim()) return;
    busy = true;
    errorText = '';
    if (event?.text !== text) event = { text, made: newAnswerEvent(data.user?.id) };
    try {
      const res = await fetch('/api/writing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `ai`: what this page said would happen to the text.
        body: JSON.stringify({ promptId: prompt.id, text, ai: data.aiAvailable, ...event.made })
      });
      const body = await res.json().catch(() => null);
      if (res.ok) return await goto(`/write/${prompt.id}/${body.id}`);
      errorText = body?.message ?? 'It could not be sent. Your text is still here.';
      if (res.status === 409) await invalidateAll();
    } catch {
      errorText = 'No connection. Your text is still here; try again.';
    } finally {
      busy = false;
    }
  }
</script>

<Meta title="{prompt.prompt.en} · Writing · Magyarul" description="A Hungarian writing task." path="/write/{prompt.id}" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/write" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; All writing tasks</a>
  <h1 class="text-2xl font-bold text-action">{prompt.prompt.en}</h1>
  <p class="mt-1 text-lg" lang="hu">{prompt.prompt.hu}</p>
  <p class="mt-1 text-sm text-text-muted">
    Level {prompt.level}{prompt.kind === 'exam' ? ' · exam-style task' : ''} · {prompt.minWords} to {prompt.maxWords} words
  </p>

  <h2 class="mt-4 font-semibold text-text-strong">Cover these points</h2>
  <ul class="mt-1 list-disc pl-5">
    {#each prompt.points as point}
      <li>{point.en} <span class="text-text-muted" lang="hu">({point.hu})</span></li>
    {/each}
  </ul>

  {#if !data.aiAvailable}
    <p class="mt-4 rounded-md bg-info-tint px-3 py-2 text-sm text-info-strong" data-testid="writing-ai-off">
      AI feedback is switched off at the moment. You can still write and save: you get a checklist and a
      model answer, and a spelling check when the spelling service is running.
    </p>
  {/if}

  <form
    class="mt-4"
    onsubmit={(e) => {
      e.preventDefault();
      send();
    }}
  >
    <label for="writing" class="font-semibold text-text-strong">Your text in Hungarian</label>
    <div class="mt-2 flex flex-wrap gap-1" role="group" aria-label="Hungarian letters">
      {#each 'áéíóöőúüű' as letter}
        <button type="button" lang="hu" disabled={busy} onclick={() => insert(letter)} class="min-h-11 min-w-11 rounded-md border border-line bg-card text-lg hover:bg-action-tint disabled:opacity-40">{letter}</button>
      {/each}
    </div>
    <textarea
      id="writing"
      bind:this={box}
      bind:value={text}
      readonly={busy}
      lang="hu"
      rows="10"
      maxlength={MAX_CHARS}
      spellcheck="false"
      autocomplete="off"
      class="mt-2 w-full rounded-md border border-line bg-card p-3 leading-relaxed"
    ></textarea>
    <p class="mt-1 flex flex-wrap justify-between gap-x-4 text-sm text-text-muted">
      <span data-testid="word-count">
        {words} {words === 1 ? 'word' : 'words'} ·
        {words < prompt.minWords ? `${prompt.minWords - words} more to reach the target` : words > prompt.maxWords ? `${words - prompt.maxWords} over the target` : 'within the target'}
      </span>
      <span>{text.length} of {MAX_CHARS} characters</span>
    </p>
    {#if errorText}<p class="mt-2 text-sm text-error" role="alert">{errorText}</p>{/if}
    <div class="mt-3 flex flex-wrap items-center gap-3">
      <button type="submit" disabled={busy || !text.trim() || data.left === 0} class="min-h-11 rounded-md bg-action px-5 font-semibold text-on-action hover:bg-action-hover disabled:opacity-40">
        {busy ? 'Checking…' : 'Submit'}
      </button>
      <span class="text-sm text-text-muted">
        {data.left === 0 ? 'No texts left today. Come back tomorrow.' : `${data.left} of your texts left today`}
      </span>
    </div>
    {#if data.aiAvailable}
      <p class="mt-2 text-sm text-text-muted">
        Your text is sent to an AI provider to be marked, so leave out anything private. See
        <a href="/about" class="text-action underline">privacy</a>.
      </p>
    {/if}
  </form>
</main>
