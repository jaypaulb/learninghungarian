<!--
  A story in its two modes. Interlinear: the English under every word, which hides once the learner has
  met the word often enough. Tap: plain paragraphs, with help for the word that is tapped.
  Use it inside {#key story.id}: nothing of one story may carry over to the next.

  Counts go up when a sentence is first on the screen in interlinear mode. A visitor's are kept at once,
  in the browser; a learner's are sent when they finish, and a look at a hidden meaning straight away.
-->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { page } from '$app/state';
  import { SvelteSet } from 'svelte/reactivity';
  import { EVENTS, track } from '#lib/analytics.ts';
  import { blocksOf, defaultMode, paragraphsOf, repeatedDash, senseKey, wordKey, type Mode } from '#lib/engine/reader.ts';
  import type { StoryWords } from '#lib/server/stories/stories.ts';
  import type { Times } from '#lib/server/stories/timings.ts';
  import type { StoryNote, StoryPicture, StorySeries, StoryToken } from '#lib/engine/story.ts';
  import HuText from '#lib/word/HuText.svelte';
  import { keep } from '#lib/offline/queue.ts';
  import { offline } from '#lib/offline/status.ts';
  import KeyboardSwitch from '#lib/word/KeyboardSwitch.svelte';
  import AudioFailed from '#lib/engine/components/AudioFailed.svelte';
  import PlayIcon from './PlayIcon.svelte';
  import ReadingAloud from './ReadingAloud.svelte';
  import StoryPlayer, { silent } from './StoryPlayer.svelte';
  import { stretchOf } from './timings';
  import { changeVisitorCounts, HIDE_DEFAULT, hideAfter, setHideAfter, visitorCounts, type Counts } from './visitor';

  type Story = {
    id: string;
    title: string;
    level: string;
    series: StorySeries;
    notes: StoryNote[];
    sentences: { sid: string; hu: string; en: string; speaker: 'a' | 'b' | null; paragraph: boolean; tokens: StoryToken[]; audioUrl: string | null; image: StoryPicture | null; times?: Times }[];
    next: { id: string; title: string; titleEn: string } | null;
  };
  let {
    story,
    words,
    progress,
    signedIn
  }: { story: Story; words: StoryWords; progress: { status: string; lastPosition: number } | null; signedIn: boolean } = $props();

  // The story never changes while this component lives: see above.
  // Each word with its key and which meeting in this story it is.
  const nth: Counts = {};
  // svelte-ignore state_referenced_locally
  const sentences = story.sentences.map((s, index) => ({
    ...s,
    index,
    blocks: blocksOf(s.hu, s.tokens).map((b) => {
      const key = wordKey(b.token);
      return { ...b, key, meeting: key ? (nth[key] = (nth[key] ?? 0) + 1) : 0 };
    })
  }));

  // svelte-ignore state_referenced_locally
  let mode = $state<Mode>(defaultMode(story.level));
  // Until the page's scripts run, all the English shows and the controls are off.
  let ready = $state(false);
  let threshold = $state(HIDE_DEFAULT);
  let before = $state.raw<Counts>({}); // how often each word was met before this reading
  let all = $state<'shown' | 'hidden' | null>(null); // "Show all English" or "Hide all English" was pressed
  let revealed = $state<Record<string, true>>({});
  let finished = $state(false);
  let later = $state(false); // finished without a connection: the server does not know yet
  let busy = $state(false);
  let failure = $state('');
  let ending = $state<HTMLElement>();

  // ---- listening ----

  let player = $state<StoryPlayer>();
  let audio = $state(silent());
  let listenFirst = $state(false);
  let aloud = $state(false);
  let aloudAt = $state(0); // kept while the page is open, so that closing by mistake loses nothing
  const hasAudio = sentences.some((s) => s.audioUrl);
  /** The token of this sentence that is being said, or -1. */
  const spoken = (index: number) => (audio.current === index ? audio.word : -1);
  /** The same as a stretch of its text, for the plain view. */
  // `skip`: how much of the sentence's start the shown text leaves out.
  const spokenStretch = (index: number, skip = 0) => stretchOf(sentences[index].blocks[spoken(index)], skip);

  /** Listen first: the text waits until its clip has been heard. */
  const covered = (index: number) => listenFirst && !!sentences[index].audioUrl && !audio.heard[index];
  // Sentences that were on the screen while covered: their words are met once the text shows.
  const waiting = new SvelteSet<number>();
  $effect(() => {
    if (mode !== 'interlinear') return;
    for (const index of waiting) {
      if (covered(index)) continue;
      waiting.delete(index);
      meet(index);
    }
  });

  onMount(() => {
    before = signedIn ? Object.fromEntries(Object.entries(words).map(([key, w]) => [key, w.exposures])) : visitorCounts();
    threshold = hideAfter();
    ready = true;
    track(EVENTS.storyOpen, { story: story.id });
    return () => {
      observer?.disconnect();
      clearTimeout(placeTimer);
    };
  });

  function hides({ key, meeting }: { key: string | null; meeting: number }) {
    if (!ready || !key || revealed[key] || all === 'shown') return false;
    return all === 'hidden' || (threshold > 0 && (before[key] ?? 0) + meeting > threshold);
  }

  // ---- counting, and keeping the place ----

  const met = new Set<number>(); // sentences
  const counts: Counts = {}; // a learner's, since the last look at each word's meaning
  // From the saved place on, so that a story opened again does not put it back to the first sentences.
  // svelte-ignore state_referenced_locally
  let reached = progress?.lastPosition ?? -1;
  // Goes with the finish, so that one sent again, after its answer was lost, counts once.
  const readingId = crypto.randomUUID();
  let placeTimer: ReturnType<typeof setTimeout> | undefined;
  let observer: IntersectionObserver | undefined;

  const post = (path: string, body: unknown) =>
    fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  function meet(index: number) {
    if (met.has(index)) return;
    met.add(index);
    const keys = sentences[index].blocks.flatMap((b) => b.key ?? []);
    const add = (to: Counts) => keys.forEach((key) => (to[key] = (to[key] ?? 0) + 1));
    if (signedIn) add(counts);
    else changeVisitorCounts(add);
  }

  function arrive(index: number) {
    if (mode === 'interlinear') {
      if (covered(index)) waiting.add(index);
      else meet(index);
    }
    keepPlace(index);
  }

  function keepPlace(index: number) {
    if (index <= reached) return;
    reached = index;
    if (!signedIn || finished) return;
    clearTimeout(placeTimer);
    // Only a bookmark: if it is lost, the next one or the end puts it right.
    placeTimer = setTimeout(() => post(`/read/${story.id}/progress`, { position: reached }).catch(() => {}), 1500);
  }

  function watch(node: HTMLElement, index: number) {
    observer ??= new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && arrive(Number((e.target as HTMLElement).dataset.sentence))),
      { threshold: 0.5 }
    );
    node.dataset.sentence = String(index);
    observer.observe(node);
    return () => observer?.unobserve(node);
  }

  // ---- looking at a hidden meaning ----

  const unsent: { entryId: number; senseKey: string; eventId: string }[] = [];
  let sending: Promise<boolean> = Promise.resolve(true);

  /** Sends the looks in order, one queue at a time; false if one could not be saved and is kept for later. */
  const sendLooks = () =>
    (sending = sending.then(async () => {
      while (unsent.length) {
        const res = await post('/api/words/reveal', unsent[0]).catch(() => null);
        // A refusal is for good (the word has left the dictionary); a failure is not.
        if (!res || res.status >= 500) return false;
        unsent.shift();
      }
      return true;
    }));

  async function reveal(key: string, token: StoryToken, id: string, index: number) {
    // Meetings up to here end with this look, also in a sentence that scrolled by too fast to be seen, but not in one still covered.
    for (let i = 0; i <= index; i++) if (!covered(i)) meet(i);
    revealed[key] = true;
    if (!signedIn) changeVisitorCounts((stored) => delete stored[key]);
    else {
      delete counts[key];
      if (Object.hasOwn(words, key)) unsent.push({ entryId: words[key].entryId, senseKey: senseKey(token.g), eventId: crypto.randomUUID() });
      sendLooks();
    }
    // The button is gone: keep the keyboard where it was, on the word, which now reads with its meaning.
    await tick();
    document.getElementById(id)?.focus({ preventScroll: true });
  }

  // ---- the end ----

  /** The looks first, as they would have been sent. Throws if this browser keeps nothing. */
  async function keepForLater(end: Record<string, unknown>) {
    const accountId = page.data.user!.id;
    let at = Date.now();
    for (const body of unsent) await keep({ eventId: body.eventId, accountId, url: '/api/words/reveal', body, at: at++ });
    unsent.length = 0;
    await keep({ eventId: readingId, accountId, url: `/read/${story.id}/progress`, body: end, at });
    later = true;
  }

  async function finish() {
    if (busy) return;
    busy = true;
    failure = '';
    clearTimeout(placeTimer);
    // Whoever says they have finished has met every sentence, also one that scrolled by or was only heard.
    if (mode === 'interlinear') sentences.forEach((s) => meet(s.index));
    try {
      if (signedIn) {
        const end = { position: sentences.length - 1, met: counts, readingId, finishedAt: new Date().toISOString() };
        if ($offline) await keepForLater(end);
        else {
          if (!(await sendLooks())) throw new Error();
          const res = await post(`/read/${story.id}/progress`, end);
          if (!res.ok) throw new Error((await res.json().catch(() => null))?.message);
        }
      }
      finished = true;
      track(EVENTS.storyComplete, { story: story.id });
      await showEnding();
    } catch (e) {
      const why = e instanceof Error && !(e instanceof TypeError) && e.message;
      failure = why || 'Couldn’t save that you finished. Check your connection and try again.';
    }
    busy = false;
  }

  async function showEnding() {
    aloud = false; // the page under an open dialog takes no focus
    aloudAt = 0;
    await tick();
    ending?.focus();
  }

  // ---- reading aloud ----

  const pause = () => audio.playing && player?.toggle(audio.current);

  /** Back to the page, at the sentence that was on the screen. */
  async function closeAloud() {
    pause();
    aloud = false;
    await tick();
    const sentence = document.getElementById(sentences[aloudAt].sid);
    sentence?.scrollIntoView({ block: 'center' });
    sentence?.focus({ preventScroll: true });
  }

  const button =
    'min-h-11 rounded-md border border-action px-3 text-sm font-semibold text-action hover:bg-action-tint disabled:opacity-60 aria-pressed:bg-action aria-pressed:text-on-action';
  const solid = 'inline-flex min-h-11 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover';
</script>

{#snippet speaker(who: 'a' | 'b' | null)}
  {#if who}<span class="mr-2 text-sm font-semibold uppercase text-text-muted"><span class="sr-only">Speaker </span>{who}<span class="sr-only">: </span></span>{/if}
{/snippet}

{#snippet picture(image: StoryPicture | null)}
  <!-- The manifest's pictures are 800 px wide. Its room is kept, so that nothing moves when it arrives. -->
  {#if image}<img src="/img/{image.file}" alt={image.alt} width="800" height="600" loading="lazy" class="mb-3 aspect-[4/3] h-auto w-full max-w-md rounded-lg bg-action-tint object-cover" />{/if}
{/snippet}

{#snippet hungarian(block: (typeof sentences)[number]['blocks'][number], speaking: boolean)}
  <span
    lang="hu"
    data-speaking={speaking || undefined}
    class="whitespace-nowrap rounded text-xl leading-snug text-text-strong data-[speaking]:bg-card data-[speaking]:outline data-[speaking]:outline-2 data-[speaking]:outline-action"
    >{block.before}{#each block.token.parts ?? [block.token.t] as part, i}{#if i}<span class="font-semibold text-action">{part}</span>{:else}{part}{/if}{/each}{block.after}</span
  >
{/snippet}

{#snippet listen(index: number, inText = false)}
  {#if sentences[index].audioUrl}
    {const playing = $derived(audio.playing && audio.current === index)}
    <button
      type="button"
      class="{inText ? 'absolute -top-1 left-0' : 'relative mr-2'} grid h-8 w-8 place-items-center rounded-full bg-action-tint text-action after:absolute after:-inset-1.5 after:content-[''] hover:bg-action-line disabled:opacity-60"
      disabled={!ready}
      aria-label="{playing ? 'Pause' : 'Play'} sentence {index + 1}"
      onclick={() => player?.toggle(index)}><PlayIcon name={playing ? 'pause' : 'play'} size={16} /></button
    >
    {#if audio.failed[index]}<AudioFailed />{/if}
    <!-- Under the words the hint stands where “Show sentence” will be. -->
    {#if covered(index)}<span class={inText ? 'sr-only' : 'absolute bottom-7 left-4 text-sm text-text-muted md:left-6'}>Listen to see the text.</span>{/if}
  {/if}
{/snippet}

<div class="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="How to read">
  <button type="button" class={button} disabled={!ready} aria-pressed={mode === 'interlinear'} onclick={() => (mode = 'interlinear')}>English under words</button>
  <button type="button" class={button} disabled={!ready} aria-pressed={mode === 'tap'} onclick={() => (mode = 'tap')}>Tap for help</button>
  {#if hasAudio}
    <button
      type="button"
      class={button}
      disabled={!ready}
      aria-pressed={listenFirst}
      onclick={() => {
        audio.heard = {};
        listenFirst = !listenFirst;
      }}>Listen first</button
    >
  {/if}
  {#if story.series === 'bedtime'}
    <button
      type="button"
      class={button}
      disabled={!ready}
      aria-haspopup="dialog"
      onclick={() => {
        pause();
        aloud = true;
      }}>Reading aloud</button
    >
  {/if}
</div>

{#if aloud}
  <ReadingAloud
    title={story.title}
    {sentences}
    bind:at={aloudAt}
    playing={audio.playing && audio.current === aloudAt}
    word={spoken(aloudAt)}
    onshow={(index) => {
      meet(index); // its English is under every word
      keepPlace(index);
    }}
    onplay={(index) => player?.toggle(index)}
    {failure}
    onclose={closeAloud}
    onfinish={() => {
      pause();
      if (finished) showEnding();
      else finish(); // stays open if that fails
    }}
  />
{/if}

{#if listenFirst}
  <p class="mt-3 text-sm text-text-muted">Each sentence shows once you have listened to it.</p>
{/if}
{#if hasAudio}
  <StoryPlayer bind:this={player} bind:audio {sentences} {ready} oneVoice={story.series === 'real-life'} />
{/if}

{#if mode === 'interlinear'}
  <p class="mt-3 max-w-prose text-sm text-text-muted">
    <span class="font-semibold text-action">Coloured</span> parts are endings, joined on to a word. Once you have met a word
    a few times its English hides: guess, then tap the word with a <span class="font-semibold">?</span> to check.
  </p>
  <div class="mt-3 flex flex-wrap items-center gap-2">
    <button type="button" class={button} disabled={!ready} onclick={() => (all = 'shown')}>Show all English</button>
    <button
      type="button"
      class={button}
      disabled={!ready}
      onclick={() => {
        all = 'hidden';
        revealed = {};
      }}>Hide all English</button
    >
    <label class="flex min-h-11 flex-wrap items-center gap-2 text-sm">
      Hide a word’s English
      <select
        class="min-h-11 rounded-md border border-line bg-card px-2"
        disabled={!ready}
        value={threshold}
        onchange={(e) => {
          threshold = Number(e.currentTarget.value);
          all = null;
          setHideAfter(threshold);
        }}
      >
        <option value={0}>never</option>
        <option value={3}>after 3 times</option>
        <option value={8}>after 8 times</option>
      </select>
    </label>
  </div>
{:else}
  <p class="mt-3 text-sm text-text-muted">Tap a word to see what it means here.</p>
  <KeyboardSwitch always />
{/if}

{#if progress?.status === 'started' && progress.lastPosition > 0 && !finished && sentences[progress.lastPosition]}
  <p class="mt-3">
    <a href="#{sentences[progress.lastPosition].sid}" class="inline-flex min-h-11 items-center text-sm font-semibold text-action underline"
      >Go on from where you stopped</a
    >
  </p>
{/if}

{#if mode === 'interlinear'}
  <ol class="mt-4 divide-y divide-line rounded-xl bg-card px-4 shadow-md md:px-6" data-testid="interlinear">
    {#each sentences as sentence (sentence.sid)}
      <li
        id={sentence.sid}
        tabindex="-1"
        {@attach (node) => watch(node, sentence.index)}
        aria-current={audio.current === sentence.index || undefined}
        class="relative -mx-4 scroll-mb-8 scroll-mt-4 px-4 py-4 first:rounded-t-xl last:rounded-b-xl aria-[current]:bg-action-line/50 md:-mx-6 md:px-6"
      >
        {@render picture(sentence.image)}
        <div class="flex flex-wrap items-start gap-x-1 gap-y-3 {covered(sentence.index) ? '[&>[data-word]]:invisible' : ''}">
          {@render listen(sentence.index)}
          {#if sentence.speaker}<span class="pt-1">{@render speaker(sentence.speaker)}</span>{/if}
          {#each sentence.blocks as block, n}
            {const id = $derived(`${sentence.sid}-w${n}`)}
            {const g = $derived(block.token.g)}
            {#if hides(block)}
              <button
                type="button"
                data-word
                class="flex min-w-11 flex-col items-center rounded border-b-2 border-dotted border-text-muted px-1.5 hover:bg-action-tint"
                onclick={() => reveal(block.key!, block.token, id, sentence.index)}
              >
                {@render hungarian(block, spoken(sentence.index) === n)}
                <!-- The hidden English keeps its room, so that nothing moves when it comes back. -->
                <span class="relative text-[0.8125rem] leading-5"
                  ><span class="invisible" aria-hidden="true">{g}</span><span class="absolute inset-0 text-center font-semibold text-action" aria-hidden="true">?</span
                  ></span
                ><span class="sr-only">, tap to check</span>
              </button>
            {:else}
              <!-- svelte-ignore a11y_no_noninteractive_tabindex: it only receives the focus of the button it replaces -->
              <span {id} data-word tabindex={block.key && revealed[block.key] ? -1 : undefined} class="flex min-w-11 flex-col items-center border-b-2 border-transparent px-1.5">
                {@render hungarian(block, spoken(sentence.index) === n)}<span class="sr-only">: </span><span class="text-[0.8125rem] leading-5 text-text-muted" data-gloss>{g}</span
                ><span class="sr-only">; </span>
              </span>
            {/if}
          {/each}
        </div>
        <details class="mt-1 text-sm {covered(sentence.index) ? 'invisible' : ''}">
          <summary class="inline-flex min-h-11 cursor-pointer items-center font-semibold text-action"
            >Show sentence<span class="sr-only"> {sentence.index + 1} in English</span></summary
          >
          <p class="pb-1 text-base">{sentence.en}</p>
        </details>
      </li>
    {/each}
  </ol>
{:else}
  <!-- A sentence's button stands in its padding, which never parts from its first word at the end of a line. -->
  <div class="mt-4 space-y-4 rounded-xl bg-card p-4 text-xl leading-loose text-text-strong shadow-md md:p-6" data-testid="tap">
    {#each paragraphsOf(sentences) as paragraph (paragraph[0].sid)}
      {@render picture(paragraph[0].image)}
      <p>
        {#each paragraph as sentence, i (sentence.sid)}{const skip = $derived(repeatedDash(sentence, paragraph[i - 1]))}{#if sentence.speaker !== paragraph[i - 1]?.speaker}{@render speaker(sentence.speaker)}{/if}<span class={sentence.audioUrl ? 'relative pl-10' : ''}>{@render listen(sentence.index, true)}<span
            id={sentence.sid}
            tabindex="-1"
            lang="hu"
            {@attach (node) => watch(node, sentence.index)}
            aria-current={audio.current === sentence.index || undefined}
            class="scroll-mb-8 scroll-mt-4 rounded aria-[current]:bg-action-line/50 {covered(sentence.index) ? 'bg-line [&>*]:invisible' : ''}"
            ><HuText text={sentence.hu.slice(skip)} gloss={(at) => sentence.blocks.findLast((b) => b.at <= at + skip)?.token.g} spoken={spokenStretch(sentence.index, skip)} /></span></span
          >{' '}{/each}
      </p>
    {/each}
  </div>
{/if}

{#if story.notes.length}
  <aside aria-label="Story notes" class="mt-4 space-y-2 break-words border-l-4 border-action-line px-4 text-text-muted">
    {#each story.notes as note}
      <p><strong lang="hu" class="font-semibold text-text-strong">{note.hu}</strong> — {note.en}</p>
    {/each}
  </aside>
{/if}

<div class="mt-6">
  {#if finished}
    <section aria-labelledby="ending" class="rounded-xl bg-success-tint p-4 md:p-6" data-testid="finished">
      <h2 id="ending" bind:this={ending} tabindex="-1" class="text-lg font-semibold text-success-strong"><span lang="hu">Szép munka!</span> (Nice work!) You finished the story.</h2>
      {#if later}<p class="mt-2 text-sm">This is kept on this device and will be sent when you are connected.</p>{/if}
      {#if story.next}
        <p class="mt-3">
          <a href="/read/{story.next.id}" class={solid}>Next story:&nbsp;<span lang="hu">{story.next.title}</span></a>
          <span class="mt-1 block text-sm">{story.next.titleEn}</span>
        </p>
      {/if}
      <p class="mt-2"><a href="/read" class={story.next ? 'inline-flex min-h-11 items-center font-semibold text-action underline' : solid}>Back to the stories</a></p>
    </section>
  {:else}
    <button type="button" class="{solid} disabled:opacity-60" disabled={!ready} aria-disabled={busy} onclick={finish}>I have finished the story</button>
    {#if failure}<p role="alert" class="mt-2 text-sm text-error">{failure}</p>{/if}
  {/if}
</div>
