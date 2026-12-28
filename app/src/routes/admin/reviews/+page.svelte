<script lang="ts">
  import { enhance } from '$app/forms';
  import Meta from '$lib/seo/Meta.svelte';
  let { data } = $props();

  const columns = ['items', 'confirmed', 'flagged', 'remaining'] as const;
  const time = $derived(
    data.minutesLeft === null
      ? 'No estimate yet: it needs a few answers in a row.'
      : data.minutesLeft < 90
        ? `About ${data.minutesLeft} minutes of reviewing left, at the pace so far.`
        : `About ${Math.round(data.minutesLeft / 60)} hours of reviewing left, at the pace so far.`
  );
</script>

<Meta title="Review coverage · Magyarul" description="Administration." path="/admin/reviews" noindex />

<main class="mx-auto max-w-4xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Review coverage</h1>
  <p class="space-x-3 text-sm">
    <a href="/admin/reviewers" class="text-action underline">Reviewers &rarr;</a>
    <a href="/review-queue" class="text-action underline">Review queue &rarr;</a>
  </p>
  <p class="mt-3 text-text-muted" data-testid="estimate">{time}</p>

  <div class="mt-4 rounded-xl bg-card shadow-md">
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
      </tfoot>
    </table>
  </div>

  <h2 class="mt-8 text-lg font-semibold">Corrections proposed ({data.flagged.length})</h2>
  <p class="text-sm text-text-muted">
    Nothing here has changed the site. To apply one, edit the YAML file (docs/content-authoring.md, “Native review”).
  </p>
  <ul class="mt-3 space-y-3">
    {#each data.flagged as f (f.id)}
      <li class="rounded-xl bg-card p-4 shadow-md" data-testid="flagged">
        <p><span class="text-xs font-semibold uppercase text-text-muted">Now</span> <span lang="hu" class="break-words">{f.hu}</span></p>
        {#if f.correction}<p><span class="text-xs font-semibold uppercase text-text-muted">Proposed</span> <span lang="hu" class="whitespace-pre-line break-words font-semibold">{f.correction}</span></p>{/if}
        {#if f.note}<p><span class="text-xs font-semibold uppercase text-text-muted">Note</span> <span class="whitespace-pre-line break-words">{f.note}</span></p>{/if}
        <ul class="mt-2 text-sm">
          {#each f.places as p}
            <li class="break-all">
              {#if p.href}<a href={p.href} class="text-action underline">{p.ownerId}</a>{:else}{p.ownerId}{/if}
              <span class="text-text-muted">content/{p.file} · {p.ref}</span>
            </li>
          {/each}
        </ul>
        <form method="POST" action="?/again" use:enhance class="mt-2">
          <input type="hidden" name="id" value={f.id} />
          <button class="min-h-11 rounded-md border border-line px-3 text-sm">Ask again (set this answer aside)</button>
        </form>
      </li>
    {:else}
      <li class="text-text-muted">None.</li>
    {/each}
  </ul>
</main>
