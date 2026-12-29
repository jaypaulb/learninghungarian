<script lang="ts">
  import { enhance } from '$app/forms';
  import Meta from '#lib/seo/Meta.svelte';
  let { data, form } = $props();

  const columns = ['items', 'confirmed', 'flagged', 'remaining'] as const;
  const time = $derived(
    data.minutesLeft === null
      ? 'No estimate yet: it needs a few answers to sentences in a row.'
      : data.minutesLeft < 90
        ? `About ${data.minutesLeft} minutes of sentences left to review, at the pace so far.`
        : `About ${Math.round(data.minutesLeft / 60)} hours of sentences left to review, at the pace so far.`
  );
</script>

<Meta title="Review coverage · Magyarul" description="Administration." path="/admin/reviews" noindex />

<main class="mx-auto max-w-4xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Review coverage</h1>
  <p class="space-x-3 text-sm">
    <a href="/admin/reviewers" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Reviewers &rarr;</a>
    <a href="/review-queue" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Review queue &rarr;</a>
  </p>
  {#if form?.error}<p role="alert" class="mt-3 rounded-md border border-line bg-card p-3 font-semibold">{form.error}</p>{/if}
  <p class="mt-3 text-text-muted" data-testid="estimate">{time}</p>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex: Arrow keys scroll the table on narrow screens. -->
  <div class="mt-4 overflow-x-auto rounded-xl bg-card shadow-md" role="region" aria-label="Review coverage" tabindex="0">
    <table class="w-full text-xs sm:text-sm">
      <thead>
        <tr class="border-b border-line text-left">
          <th scope="col" class="px-1 sm:px-2 py-2">Kind</th>
          <th scope="col" class="px-1 sm:px-2 py-2">Level</th>
          {#each columns as c}<th scope="col" class="px-1 sm:px-2 py-2 text-right capitalize">{c}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each data.groups as row (`${row.kind} ${row.level}`)}
          <tr class="border-b border-line" data-testid="coverage-row">
            <th scope="row" class="px-1 sm:px-2 py-1 text-left font-normal">{row.kind}</th>
            <td class="px-1 sm:px-2 py-1">{row.level ?? '—'}</td>
            {#each columns as c}<td class="px-1 sm:px-2 py-1 text-right tabular-nums">{row[c]}</td>{/each}
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr class="font-bold" data-testid="coverage-total">
          <th scope="row" colspan="2" class="px-1 sm:px-2 py-2 text-left">All, each sentence once</th>
          {#each columns as c}<td class="px-1 sm:px-2 py-2 text-right tabular-nums">{data.total[c]}</td>{/each}
        </tr>
        <tr class="border-t border-line" data-testid="coverage-audio">
          <th scope="row" colspan="2" class="px-1 sm:px-2 py-2 text-left font-normal">Sound clips, each once (not in the numbers above)</th>
          {#each columns as c}<td class="px-1 sm:px-2 py-2 text-right tabular-nums">{data.audio[c]}</td>{/each}
        </tr>
        <tr class="border-t border-line">
          <th scope="row" colspan="2" class="px-1 sm:px-2 py-2 text-left font-normal">Usual forms</th>
          {#each columns as c}<td class="px-1 sm:px-2 py-2 text-right tabular-nums">{data.usual[c]}</td>{/each}
        </tr>
      </tfoot>
    </table>
  </div>

  <h2 class="mt-8 text-lg font-semibold">Corrections proposed ({data.flagged.length})</h2>
  <p class="text-sm text-text-muted">
    For usual forms, export the verdicts as described in docs/word-engine/README.md. Nothing here has changed the site. For a sentence, edit the YAML file; for a clip, make a new one (docs/content-authoring.md, “Native review”).
  </p>
  <ul class="mt-3 space-y-3">
    {#each data.flagged as f (f.id)}
      <li class="rounded-xl bg-card p-4 shadow-md" data-testid="flagged">
        <p><span class="text-xs font-semibold uppercase text-text-muted">{f.places.some((p) => p.kind === 'audio') ? 'Clip refused' : 'Now'}</span> <span lang="hu" class="break-words">{f.hu}</span></p>
        {#if f.correction}<p><span class="text-xs font-semibold uppercase text-text-muted">Proposed</span> <span lang={f.places.some((p) => p.kind === 'usual') ? 'en' : 'hu'} class="whitespace-pre-line break-words font-semibold">{f.correction}</span></p>{/if}
        {#if f.note}<p><span class="text-xs font-semibold uppercase text-text-muted">Note</span> <span class="whitespace-pre-line break-words">{f.note}</span></p>{/if}
        <ul class="mt-2 text-sm">
          {#each f.places as p}
            <li class="break-all">
              {#if p.href}<a href={p.href} class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{p.ownerId}</a>{:else}{p.ownerId}{/if}
              <span class="text-text-muted">content/{p.file} · {p.ref}</span>
            </li>
          {/each}
        </ul>
        {#if f.places.length === 0}<p class="mt-2 text-sm text-text-muted">The content no longer has this sentence.</p>{/if}
        <div class="mt-2 flex flex-wrap gap-2">
          <form method="POST" action="?/settle" {@attach enhance()}>
            <input type="hidden" name="id" value={f.id} />
            <button class="min-h-11 rounded-md border border-line px-3 text-sm">Settled (take off this list)</button>
          </form>
          {#if f.places.length}
            <form method="POST" action="?/again" {@attach enhance()}>
              <input type="hidden" name="hash" value={f.hash} />
              <input type="hidden" name="state" value={f.state} />
              <button class="min-h-11 rounded-md border border-line px-3 text-sm">Ask again (set the answers aside)</button>
            </form>
          {/if}
        </div>
      </li>
    {:else}
      <li class="text-text-muted">None.</li>
    {/each}
  </ul>

  <h2 class="mt-8 text-lg font-semibold">Answered items</h2>
  <p class="text-sm text-text-muted">To undo a mistake, ask again: the sentence returns to the queue.</p>
  <form method="GET" class="mt-2 flex flex-wrap items-end gap-2">
    <label class="grow text-sm font-semibold">
      Part of the text
      <input type="search" name="q" lang="hu" value={data.search} maxlength="200" class="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 text-base font-normal" />
    </label>
    <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action">Search</button>
  </form>
  <ul class="mt-3 space-y-2">
    {#each data.answered as a (a.hash)}
      <li class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card px-4 py-2 shadow-md" data-testid="answered">
        <span class="min-w-0 break-words">
          <span lang="hu">{a.hu}</span>
          {#if a.en}<span class="block whitespace-pre-line text-sm text-text-muted">{a.en}</span>{/if}
          {#if a.audioUrl}<span class="block break-all text-sm text-text-muted">clip {a.audioUrl}</span>{/if}
          <span class="text-xs font-semibold uppercase text-text-muted">{a.verdict === 'ok' ? 'confirmed' : 'flagged'}</span>
        </span>
        <form method="POST" action="?/again" {@attach enhance()}>
          <input type="hidden" name="hash" value={a.hash} />
          <input type="hidden" name="state" value={a.state} />
          <button class="min-h-11 rounded-md border border-line px-3 text-sm">Ask again</button>
        </form>
      </li>
    {:else}
      <li class="text-text-muted">None.</li>
    {/each}
  </ul>
</main>
