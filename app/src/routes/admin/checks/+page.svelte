<script lang="ts">
  import { enhance, type SubmitFunction } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import Meta from '#lib/seo/Meta.svelte';
  let { data } = $props();
  const all = $derived(data.sections.flatMap((s) => s.checks));
  const answered = $derived(all.filter((c) => c.answer).length);
  /** The row whose answer did not arrive. */
  let failed = $state<string | null>(null);

  // Not the usual `update()`: after every answer it moves the focus to the top of the page, and for one that
  // failed it shows the error page, which loses the notes typed in the other rows.
  const save = (id: string): SubmitFunction => () => async ({ result }) => {
    failed = result.type === 'success' ? null : id;
    if (result.type === 'success') await invalidateAll();
  };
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
          <h3 id="q-{check.id}" class="break-words font-semibold text-text-strong">{check.question}</h3>
          {#if check.detail}<p class="mt-1 whitespace-pre-line break-words text-sm text-text">{check.detail}</p>{/if}
          {#if check.link}
            <p class="mt-1 text-sm">
              <a href={check.link} target="_blank" rel="noopener" aria-describedby="q-{check.id}" class="inline-flex min-h-11 items-center text-action underline">Open it in a new tab</a>
            </p>
          {/if}
          <form method="POST" action="?/answer" {@attach enhance(save(check.id))} class="mt-2">
            <input type="hidden" name="id" value={check.id} />
            <!-- Enter in the note presses a form's first button. This one saves the note and leaves the answer alone. -->
            <button name="answer" value="" hidden>Save the note</button>
            <div role="group" aria-labelledby="q-{check.id}" class="flex flex-wrap items-end gap-2">
              <label class="grow text-sm font-semibold">
                Note (optional)
                <!-- `defaultValue`, not `value`: what is being typed is never replaced, whichever row is saved meanwhile. -->
                <input name="note" defaultValue={check.note} maxlength={data.maxNote} autocomplete="off" class="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 text-base font-normal" />
              </label>
              <button name="answer" value="y" aria-pressed={check.answer === 'y'} class={choice}>Yes</button>
              <button name="answer" value="n" aria-pressed={check.answer === 'n'} class={choice}>No</button>
            </div>
          </form>
          <!-- In words too: the pressed button alone is told apart by colour. Always there, so that a change is read out. -->
          <p role="status" class="mt-2 text-sm text-text-muted" data-testid="check-answer">
            {check.answer ? `You answered ${check.answer === 'y' ? 'Yes' : 'No'}.` : ''}
          </p>
          {#if failed === check.id}
            <p role="alert" class="mt-1 text-sm font-semibold text-warning-strong">Not saved. Check the connection, then press the button again.</p>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="mt-6 text-text-muted">Nothing to check.</p>
  {/each}
</main>
