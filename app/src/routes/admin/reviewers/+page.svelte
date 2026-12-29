<script lang="ts">
  import { enhance } from '$app/forms';
  import Meta from '#lib/seo/Meta.svelte';
  let { data, form } = $props();
</script>

<Meta title="Reviewers · Magyarul" description="Administration." path="/admin/reviewers" noindex />

<main class="mx-auto max-w-2xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Reviewers</h1>
  <p class="text-sm"><a href="/admin/reviews" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Review coverage &rarr;</a></p>
  <p class="mt-2 text-sm text-text-muted">
    A reviewer can confirm and correct Hungarian sentences. Addresses are not checked at sign-up, so give the role
    only after the person has told you that they made the account.
  </p>

  <div role="status">
    {#if form?.done}<p class="mt-4 rounded-md bg-action-tint p-3">{form.done}</p>{/if}
    {#if form?.error}<p class="mt-4 rounded-md bg-warning-tint p-3 text-warning-strong">{form.error}</p>{/if}
  </div>

  <form method="POST" action="?/grant" {@attach enhance()} class="mt-4 flex flex-wrap items-end gap-2">
    <label class="grow text-sm font-semibold">
      Email address of the account
      <input type="email" name="email" required autocomplete="off" value={form?.email ?? ''} class="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 text-base font-normal" />
    </label>
    <button class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">Make reviewer</button>
  </form>

  <ul class="mt-6 divide-y divide-line rounded-xl bg-card shadow-md">
    {#each data.reviewers as email (email)}
      <li class="flex flex-wrap items-center justify-between gap-2 px-4 py-2" data-testid="reviewer">
        <span class="break-all">{email}</span>
        <form method="POST" action="?/remove" {@attach enhance()}>
          <input type="hidden" name="email" value={email} />
          <button class="min-h-11 rounded-md border border-line px-3 text-sm" aria-label="Remove {email}">Remove</button>
        </form>
      </li>
    {:else}
      <li class="px-4 py-3 text-text-muted">No reviewers yet.</li>
    {/each}
  </ul>
</main>
