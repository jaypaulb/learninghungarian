<script module lang="ts">
  import type { Candidate, Resolution } from '#lib/server/dict/lookup.ts';
  import type { WordState } from '#lib/server/words/state.ts';
  import type { WordMedia } from '#lib/server/dict/media.ts';
  import WordAudio from './WordAudio.svelte';
  // Not loaded on its own: a tap is one request.
  import WordActions, { remember } from './WordActions.svelte';
  import { partOfSpeech } from './entry';

  type Reading = Omit<Candidate, 'entryId'> & { entryId: number | null; entryPath: string | null };
  export type Answer =
    | { found: false }
    | (Omit<Extract<Resolution, { found: true }>, 'candidates'> & {
        entryPath: string | null;
        candidates: Reading[];
        /** A signed-in learner's state of each word. Read when it arrives, never from the cache. */
        learner?: Record<number, WordState>;
        /** The recording and first example of each word that has one. */
        media?: Record<number, WordMedia>;
      });

  // The same word of the same sentence is not asked again; the oldest answer goes first.
  const cache = new Map<string, Answer>();
  const CACHE_MAX = 200;
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { page } from '$app/state';
  import { isSwitchedOff } from '#lib/features.ts';

  let {
    word,
    context,
    offset,
    gloss,
    ready,
    anchor,
    onclose
  }: { word: string; context: string; offset: number; gloss?: string; /** The answer, where the page has it already. */ ready?: Answer; anchor: HTMLElement; onclose: (refocus: boolean) => void } = $props();

  const id = $props.id();
  let box = $state<HTMLElement>();
  let answer = $state<Answer | null>(null);
  let failure = $state('');
  let style = $state('visibility:hidden');
  let request: AbortController | undefined;
  let player: Element | null;

  async function look() {
    // A word of a learner's own text is never put into an address.
    if (ready) return void (answer = ready);
    if (!page.data.dictionary) return;
    const query = new URLSearchParams({ form: word, context, offset: String(offset) }).toString();
    // Per account, though a change of account loads the page anew.
    const key = `${page.data.user?.id ?? ''} ${query}`;
    failure = '';
    answer = cache.get(key) ?? null;
    if (answer) return;
    request = new AbortController();
    try {
      // The server's callers give up on the language service after 20 seconds.
      const res = await fetch(`/api/word?${query}`, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]) });
      if (res.status === 429) return void (failure = 'Too many look-ups. Try again in a minute.');
      if (!res.ok) throw new Error(String(res.status));
      const data: Answer = await res.json();
      cache.set(key, data);
      if (data.found && data.learner) remember(data.learner);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
      answer = data;
    } catch {
      if (!request.signal.aborted) failure = 'Couldn’t look that up. Check your connection and try again.';
    }
  }

  /** Below the word if it fits, else on the side with more room. A word scrolled away takes it along. */
  function place() {
    if (!box) return;
    const at = anchor.getBoundingClientRect();
    if (at.bottom < 0 || at.top > window.innerHeight || at.right < 0 || at.left > window.innerWidth) return onclose(true);
    const width = Math.min(320, document.documentElement.clientWidth - 16);
    const left = Math.max(8, Math.min(at.left, document.documentElement.clientWidth - width - 8));
    // Use the page's clearance for fixed bars, and measure the player in case its controls wrap.
    const inset = getComputedStyle(document.documentElement);
    const ceiling = parseFloat(inset.scrollPaddingTop) || 8;
    const floor = Math.min(
      window.innerHeight - (parseFloat(inset.scrollPaddingBottom) || 8),
      player ? player.getBoundingClientRect().top - 8 : Infinity
    );
    const below = floor - at.bottom - 4;
    const bottom = Math.min(at.top - 4, floor);
    const above = bottom - ceiling;
    const under = below >= box.scrollHeight || below >= above;
    const room = under ? below : above;
    style = `left:${left}px;width:${width}px;max-height:${room}px;${under ? `top:${at.bottom + 4}px` : `bottom:${window.innerHeight - bottom}px`}`;
  }

  onMount(() => {
    player = document.querySelector('[data-story-player]');
    look();
    place();
    // It is hidden until placed, and a hidden element cannot take the focus.
    tick().then(() => box?.focus({ preventScroll: true }));
    const resize = new ResizeObserver(place);
    resize.observe(box!.firstElementChild!);
    if (player) resize.observe(player);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      request?.abort();
      resize.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  });

  /** The readings to show, the first one opened. The guess of `auto` is not among the candidates. */
  const readings = $derived.by((): Reading[] => {
    if (!answer?.found) return [];
    if (answer.source === 'auto') return [answer, ...answer.candidates];
    return answer.certain ? answer.candidates.slice(0, 1) : answer.candidates;
  });

  const doubt = $derived.by(() => {
    if (!answer?.found || answer.certain) return '';
    if (answer.source === 'auto') return 'This is a computer’s guess, not an entry in our dictionary.';
    const start = answer.accentInsensitive ? 'We have no word spelled exactly like this; these differ in accents or capitals. ' : '';
    if (answer.chosenByModel) return `${start}Probably the first reading below, judging by the sentence. It could be wrong.`;
    if (ready) return `${start}Nobody has checked this reading, so it may be wrong.`;
    return `${start}${readings.length > 1 ? 'This spelling can be read in more than one way.' : 'This reading is not certain.'}`;
  });
</script>

{#snippet details(reading: Reading)}
  {#if reading.formOf}<p>A form of <span lang="hu">{reading.formOf.join(', ')}</span>.</p>{/if}
  {#if reading.otherWord}
    <p>A form of a less common word that is also spelled <span lang="hu">{reading.lemma}</span>. The meanings are of both words.</p>
  {/if}
  {#if reading.uncertain}<p class="text-warning-strong">We are not sure of this analysis.</p>{/if}
  <!-- A plain -kor form (hatkor) has no owner to speak of. -->
  {#if reading.composed && reading.tags.some((t) => t.startsWith('poss-') || t === 'nonattributive-possessive')}
    <p>Worked out from the form with an owner and a case ending.</p>
  {:else if reading.composed}
    <p>Worked out from the word and the ending <span lang="hu" class="whitespace-nowrap">-kor</span>.</p>
  {/if}
  {#if reading.glosses.length}
    <ul class="list-disc pl-5 text-text-strong">
      {#each reading.glosses.slice(0, 3) as gloss}<li>{gloss}</li>{/each}
    </ul>
  {:else}
    <p>We have no meaning for this reading.</p>
  {/if}
  {#if reading.parts}
    <p>
      {#if !(answer?.found && answer.certain)}Probably{/if}
      <span lang="hu" class="font-semibold text-text-strong" data-testid="parts"
        >{#each reading.parts as part, i}{#if i}<span aria-hidden="true" class="font-normal text-text-muted">·</span>{/if}<span
              class={part.stem ? '' : 'text-action'}>{part.text}</span
            >{/each}</span
      >
    </p>
  {/if}
  {#if reading.labels.length}
    <ul class="flex flex-wrap gap-1">
      {#each reading.labels as label}<li class="rounded bg-surface px-1.5 py-0.5" title={label.explanation}>{label.label}</li>{/each}
    </ul>
  {/if}
  {#if reading.entryId !== null && answer?.found && answer.media?.[reading.entryId]}
    <WordAudio word={reading.lemma} media={answer.media[reading.entryId]} />
  {/if}
  {#if reading.level}
    <p><span class="rounded-full bg-info-tint px-2 py-0.5 text-xs font-semibold text-info-strong">Level {reading.level}</span> <span class="text-xs">our estimate</span></p>
  {/if}
  {#if page.data.user && reading.entryId !== null && !reading.formOf}
    <WordActions entryId={reading.entryId} hasMeaning={reading.glosses.length > 0} />
  {/if}
  {#if reading.entryPath && !isSwitchedOff(reading.entryPath)}
    <!-- A new tab where leaving would lose the learner's text. -->
    <p><a href={reading.entryPath} target={ready ? '_blank' : undefined} class="inline-flex min-h-11 items-center font-semibold text-action underline">Dictionary page</a></p>
  {/if}
{/snippet}

{#snippet name(reading: Reading)}
  <span lang="hu" class="text-base font-bold text-text-strong">{reading.lemma}</span>
  <span class="text-text-muted">{partOfSpeech(reading.pos)}</span>
  {#each reading.usage ?? [] as usage}<span class="rounded bg-warning-tint px-1.5 text-xs font-semibold text-warning-strong">{usage}</span>{/each}
  {#if reading.otherWord}<span class="text-text-muted">(another word)</span>{/if}
{/snippet}

<span
  bind:this={box}
  role="dialog"
  aria-label="About the word {word}"
  aria-describedby={gloss ? `${id}-gloss` : undefined}
  tabindex="-1"
  lang="en"
  {style}
  class="fixed z-40 block cursor-auto overflow-y-auto whitespace-normal rounded-lg border border-line bg-card p-3 text-left text-sm font-normal not-italic leading-normal text-text shadow-md"
  data-testid="word-popover"
  data-word-popover
>
  <span class="block">
  {#if gloss}
    <span id="{id}-gloss" class="block text-base text-text-strong" data-testid="story-gloss">Here: <strong>{gloss}</strong></span>
  {/if}
  {#if page.data.dictionary || ready}
  <span class="block {gloss ? 'mt-2 border-t border-line pt-2' : ''}" aria-live="polite">
    {#if failure}
      <p class="text-error">{failure}</p>
      <button type="button" class="min-h-11 font-semibold text-action underline" onclick={() => (box?.focus(), look())}>Try again</button>
    {:else if !answer}
      <p>Looking up <span lang="hu">{word}</span>…</p>
    {:else if !answer.found}
      <p class="text-base font-bold text-text-strong"><span lang="hu">Ismeretlen szó</span> (unknown word)</p>
      <p>We have no entry for this yet.</p>
      {#if ready}<p>Worked out automatically.</p>{/if}
    {:else}
      {#if doubt}
        <p class="mb-2 rounded bg-warning-tint px-2 py-1 text-warning-strong" data-testid="doubt">Worked out automatically. {doubt}</p>
      {/if}
      {#if readings.length === 1}
        <div class="space-y-1.5">
          <p>{@render name(readings[0])}</p>
          {@render details(readings[0])}
        </div>
      {:else}
        {#each readings as reading, i}
          <details open={i === 0} class="border-t border-line first:border-0">
            <summary class="min-h-11 cursor-pointer py-2">
              {@render name(reading)}
              <span class="text-xs">{reading.labels.map((l) => l.label).join(', ')}</span>
            </summary>
            <div class="space-y-1.5 pb-2">{@render details(reading)}</div>
          </details>
        {/each}
      {/if}
    {/if}
  </span>
  {/if}
  </span>
</span>
