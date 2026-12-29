<!-- A learner's own text, in the reader's tap mode. The text lives in this component and nowhere else. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { PASTE_MAX, TOO_LONG, type Analysed, type PasteToken } from '#lib/read/paste.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import HuText from '#lib/word/HuText.svelte';
  import { remember } from '#lib/word/WordActions.svelte';
  import KeyboardSwitch from '#lib/word/KeyboardSwitch.svelte';
  import type { Answer } from '#lib/word/WordPopover.svelte';

  let { data } = $props();

  let text = $state('');
  let ready = $state(false);
  let busy = $state(false);
  let failure = $state('');
  let result = $state.raw<{ lines: { at: number; text: string }[]; analysed: Analysed } | null>(null);
  let number = $state(0); // of the reading: a new one starts its words afresh
  onMount(() => void (ready = true));

  async function read() {
    if (busy) return;
    failure = '';
    const sent = text.normalize('NFC');
    if (!sent.trim()) return void (failure = 'Paste some Hungarian text first.');
    if (sent.length > PASTE_MAX) return void (failure = TOO_LONG);
    busy = true;
    try {
      const res = await fetch('/api/read/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sent }),
        signal: AbortSignal.timeout(60_000)
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message);
      let at = 0;
      const lines = sent.split('\n').map((line) => ({ text: line, at: (at += line.length + 1) - line.length - 1 }));
      const analysed: Analysed = await res.json();
      // Once per reading: a later tap must not put back what the learner has since pressed.
      remember(analysed.learner);
      result = { lines: lines.filter((l) => l.text.trim()), analysed };
      number++;
    } catch (e) {
      const why = e instanceof Error && e.name === 'Error' && e.message;
      failure = why || 'Couldn’t reach the site. Your text is still in the box: check your connection and try again.';
    }
    busy = false;
  }

  /** What the popover shows for the word from `from` to `to` of the whole text. */
  function answer(tokens: PasteToken[], from: number, to: number): Answer {
    const token = tokens.find((t) => t.start < to && t.end > from);
    if (!token?.reading) return { found: false };
    const { source, accentInsensitive, reading } = token;
    return {
      ...reading,
      found: true,
      certain: false,
      chosenByModel: false,
      source,
      accentInsensitive,
      candidates: source === 'auto' ? [] : [{ ...reading, entryId: reading.entryId! }]
    };
  }
  const tokens = $derived(result?.analysed.sentences.flatMap((s) => s.tokens) ?? []);
  const count = (n: number) => n.toLocaleString('en');
</script>

<Meta title="Read your own text · Magyarul" description="Paste any Hungarian text and tap its words for help." path="/read/paste" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/read" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Stories</a>
  <h1 class="mt-1 text-2xl font-bold text-action">Read your own text</h1>
  <p class="mt-2 leading-relaxed">
    Paste something in Hungarian that you want to read, such as a letter or a news article, and tap its words for help.
  </p>

  {#if !data.available}
    <p class="mt-4 rounded-xl bg-info-tint p-4 text-info-strong">Reading your own text is not switched on just now.</p>
  {:else if !data.user}
    <div class="mt-4 rounded-xl bg-card p-5 shadow-md" data-testid="invitation">
      <p>This needs a free account.</p>
      <p class="mt-3 flex flex-wrap items-center gap-4">
        <a href="/signup" class="inline-flex min-h-11 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover">Create an account</a>
        <a href="/login" class="inline-flex min-h-11 items-center text-sm font-semibold text-action underline">Sign in</a>
      </p>
    </div>
  {:else}
    <p id="promise" class="mt-2 text-sm text-text-muted">
      Your text is analysed by this site’s own language service on this site’s own server. It is not sent to any outside company or AI provider, not stored and not logged.
    </p>
    <label for="own" class="mt-4 block text-sm font-semibold">Your Hungarian text</label>
    <!-- No name, so no form can send it. No spelling check: some browsers send the text away for it. -->
    <textarea
      id="own"
      lang="hu"
      rows="8"
      spellcheck="false"
      autocomplete="off"
      aria-describedby="promise length"
      class="mt-1 block w-full rounded-lg border border-line bg-card p-3 text-base leading-relaxed"
      bind:value={text}
    ></textarea>
    <p id="length" class="mt-1 text-sm {text.length > PASTE_MAX ? 'font-semibold text-error' : 'text-text-muted'}">
      {count(text.length)} of {count(PASTE_MAX)} characters
    </p>
    <button
      type="button"
      class="mt-2 min-h-11 rounded-md bg-action px-6 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-60"
      disabled={!ready}
      aria-disabled={busy}
      onclick={read}>Read</button
    >
    <p class="mt-2 text-sm text-text-muted" role="status">{busy ? 'Reading your text…' : ''}</p>
    {#if failure}<p role="alert" class="mt-2 text-sm text-error">{failure}</p>{/if}

    {#if result}
      {const summary = $derived(result.analysed.summary)}
      <section class="mt-6 rounded-xl bg-info-tint p-4 text-sm text-info-strong" aria-labelledby="summary" data-testid="summary">
        <h2 id="summary" class="font-semibold">{count(summary.words)} {summary.words === 1 ? 'word' : 'words'}</h2>
        <p class="mt-1">You know {summary.known}% of them.</p>
        <ul class="mt-1 flex flex-wrap gap-x-4">
          {#each summary.levels as { level, share } (level)}
            <li>{level ? `Level ${level}` : 'No level'}: {share}%</li>
          {/each}
        </ul>
        <p class="mt-1">Levels are our own estimate.</p>
      </section>

      <p class="mt-4 text-sm text-text-muted">Tap a word to see what it may mean. A computer worked the meanings out.</p>
      <KeyboardSwitch always />
      {#key number}
        <div lang="hu" class="mt-4 space-y-4 break-words rounded-xl bg-card p-4 text-xl leading-loose text-text-strong shadow-md md:p-6" data-testid="tap">
          {#each result.lines as line (line.at)}
            <p><HuText text={line.text} known={(from, to) => answer(tokens, line.at + from, line.at + to)} /></p>
          {/each}
        </div>
      {/key}
    {/if}
  {/if}
</main>
