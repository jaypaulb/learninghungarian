<script lang="ts">
  import { enhance } from '$app/forms';
  import Meta from '#lib/seo/Meta.svelte';
  let { data } = $props();
  const all = $derived(data.sections.flatMap((s) => s.checks));
  const answered = $derived(all.filter((c) => c.answer).length);
  const choice = 'min-h-11 min-w-16 rounded-md border border-action-line px-4 font-semibold text-action hover:bg-action-tint aria-pressed:border-action aria-pressed:bg-action aria-pressed:text-on-action';
</script>

<Meta title="Checks · Magyarul" description="Administration." path="/admin/checks" noindex />

<main class="mx-auto max-w-2xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Things to check and decide</h1>
  <p class="mt-2 text-sm text-text-muted">
    Answer each one with Yes or No. A note is optional and is saved with the answer. You can change an answer later.
  </p>
  <p role="status" class="mt-3 font-semibold" data-testid="checks-answered">{answered} of {all.length} answered</p>

  {#each data.sections as section (section.name)}
    <h2 class="mt-8 text-lg font-bold text-text-strong">{section.name}</h2>
    <ul class="mt-3 space-y-3">
      {#each section.checks as check (check.id)}
        <li class="rounded-xl bg-card p-4 shadow-md" data-testid="check">
          <h3 class="font-semibold text-text-strong">{check.question}</h3>
          {#if check.detail}<p class="mt-1 whitespace-pre-line text-sm text-text">{check.detail}</p>{/if}
          {#if check.link}
            <p class="mt-1 text-sm">
              <a href={check.link} target="_blank" rel="noopener" class="inline-flex min-h-11 items-center text-action underline">Open it in a new tab</a>
            </p>
          {/if}
          <form method="POST" action="?/answer" {@attach enhance(() => ({ update }) => update({ reset: false }))} class="mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={check.id} />
            <label class="grow text-sm font-semibold">
              Note (optional)
              <input name="note" value={check.note} maxlength={data.maxNote} autocomplete="off" class="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 text-base font-normal" />
            </label>
            <button name="answer" value="y" aria-pressed={check.answer === 'y'} class={choice}>Yes</button>
            <button name="answer" value="n" aria-pressed={check.answer === 'n'} class={choice}>No</button>
          </form>
          <!-- In words too: the pressed button alone is told apart by colour. -->
          {#if check.answer}<p class="mt-2 text-sm text-text-muted" data-testid="check-answer">You answered {check.answer === 'y' ? 'Yes' : 'No'}.</p>{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="mt-6 text-text-muted">Nothing to check.</p>
  {/each}
</main>
