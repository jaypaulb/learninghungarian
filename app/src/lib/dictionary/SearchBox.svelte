<!-- The dictionary's search box with its results. Without scripts it is a plain form that loads its page with ?q=… -->
<script lang="ts">
  import { tick, untrack, type Snippet } from 'svelte';
  import type { Result } from '#lib/server/dict/search.ts';
  import { entryPath, partOfSpeech } from '#lib/word/entry.ts';

  let {
    value = $bindable(''),
    found = null,
    verbs = false,
    children
  }: {
    value?: string;
    /** Results the server has already found for `value`. */
    found?: Result[] | null;
    /** For /conjugate: finds verbs only, and leads to the tables on their pages. */
    verbs?: boolean;
    /** Shown while the box is empty. */
    children?: Snippet;
  } = $props();

  // As the server: a longer query is refused.
  const MAX = 100;
  const PAUSE = 200;

  let box = $state<HTMLInputElement>();
  // What `results` belongs to. Null: nothing has been searched for yet.
  let searched = $state(untrack(() => (found ? value.trim() : null)));
  let results = $state<Result[]>(untrack(() => found ?? []));
  let failure = $state('');
  const asked = $derived(value.trim());

  // The one request at a time, whether the pause or Enter sent it.
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(timer);
    request?.abort();
  }

  async function look(q: string) {
    stop();
    const { signal } = (request = new AbortController());
    failure = '';
    try {
      const res = await fetch(`/api/dictionary?${new URLSearchParams({ q, ...(verbs && { pos: 'verb' }) })}`, { signal });
      if (res.status === 429) return void (failure = 'Too many searches. Try again in a minute.');
      if (!res.ok) throw new Error(String(res.status));
      const answer: { results: Result[] } = await res.json();
      if (signal.aborted) return; // for a query that is no longer in the box
      results = answer.results;
      searched = q;
    } catch {
      if (!signal.aborted) failure = 'Couldn’t search. Check your connection and press Enter to try again.';
    }
  }

  $effect(() => {
    if (!asked || asked === searched) return void (failure = '');
    const q = asked;
    timer = setTimeout(() => look(q), PAUSE);
    return stop;
  });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (asked && asked !== searched) look(asked);
  }

  async function insert(letter: string) {
    if (!box) return;
    const { selectionStart, selectionEnd } = box;
    const [start, end] = [selectionStart ?? value.length, selectionEnd ?? value.length];
    if (box.value.length - (end - start) >= MAX) return;
    box.setRangeText(letter, start, end, 'end');
    value = box.value;
    await tick();
    box.focus();
  }

  const GROUPS = $derived([
    { id: 'words', title: verbs ? 'Verbs' : 'Words', matches: ['word', 'form'] },
    { id: 'starting', title: `Starting with “${searched}”`, matches: ['prefix'] },
    { id: 'meaning', title: `With “${searched}” in the meaning`, matches: ['meaning'] }
  ]);
  const groups = $derived(
    GROUPS.map((g) => ({ ...g, results: results.filter((r) => g.matches.includes(r.match)) })).filter((g) => g.results.length)
  );
  const noun = $derived(verbs ? 'verb' : 'word');
  const status = $derived(
    !asked || searched === null || failure
      ? ''
      : results.length
        ? `${results.length} ${noun}${results.length === 1 ? '' : 's'} found for “${searched}”`
        : `${verbs ? 'No verb' : 'Nothing'} found for “${searched}”. Our dictionary does not have every ${noun}: try its basic form, or an English word.`
  );
</script>

<form action={verbs ? '/conjugate' : '/dictionary'} role="search" onsubmit={submit}>
  <label for="dictionary-search" class="block text-sm font-semibold">Search in Hungarian or English</label>
  <input
    id="dictionary-search"
    name="q"
    type="search"
    bind:this={box}
    bind:value
    maxlength={MAX}
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    enterkeyhint="search"
    class="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 text-lg text-text-strong"
  />
  <div class="mt-2 flex flex-wrap gap-1" role="group" aria-label="Hungarian letters">
    {#each 'áéíóöőúüű' as letter}
      <button type="button" lang="hu" onclick={() => insert(letter)} class="min-h-11 min-w-11 rounded-md border border-line bg-card text-lg hover:bg-action-tint">{letter}</button>
    {/each}
  </div>
</form>

<p role="status" class="mt-3 text-sm text-text-muted">{status}</p>
{#if failure}<p role="alert" class="text-sm text-error">{failure}</p>{/if}

{#if !asked}
  {@render children?.()}
{:else}
  {#each groups as group (group.id)}
    <section aria-labelledby={group.id} class="mt-4">
      <h2 id={group.id} class="text-lg font-semibold text-text-strong">{group.title}</h2>
      <ul class="mt-2 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">
        {#each group.results as r (r.entryId)}
          <li>
            <a href="{entryPath(r.lemma)}{verbs ? '#verb-forms' : ''}" class="block min-h-11 px-5 py-3 hover:bg-action-tint">
              <span lang="hu" class="text-base font-bold text-action">{r.lemma}</span>
              <span class="text-sm text-text-muted">{partOfSpeech(r.pos)}{r.level ? ` · ${r.level}` : ''}</span>
              {#if r.form}
                <span class="block text-sm text-text" data-testid="form-of">
                  <span lang="hu" class="font-semibold">{r.form.spelling}</span>
                  {r.form.doubtful ? 'may be' : 'is'} {r.form.usage.length && !r.form.otherWord ? `a form (${r.form.usage.join(', ')})` : 'a form'} of
                  {#if r.form.otherWord}another word spelled{/if}
                  <span lang="hu" class="font-semibold">{r.form.of}</span>{#if r.form.otherWord && r.form.usage.length}, and of this one ({r.form.usage.join(', ')}){/if}
                </span>
              {/if}
              <span class="line-clamp-2 text-sm text-text">{r.glosses.slice(0, 3).join('; ')}</span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
{/if}
