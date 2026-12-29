<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  let { data, form } = $props();
</script>

<Meta title="Password resets · Magyarul" description="Administration." path="/admin/resets" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/admin/feedback" class="text-sm text-action hover:underline">&larr; Feedback</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Password resets</h1>
  <p class="text-sm text-text-muted">
    "New password" sets a random one and shows it here once. It also signs that account out everywhere and removes its passkeys and recovery codes, so nobody who had got in can come back. Email it to the
    address below; do not send it anywhere else.
  </p>

  {#if form?.password}
    <div class="mt-4 rounded-xl border border-warning-border bg-warning-soft p-4" role="status" data-testid="reset-result">
      New password for <strong>{form.email}</strong>: <code class="rounded bg-card px-2 py-1 font-mono text-base" data-testid="reset-password">{form.password}</code>
      <p class="mt-1 text-xs text-text-muted">Shown once. Reloading this page hides it. Its passkeys and recovery codes were removed: tell the learner to add new ones.</p>
    </div>
  {:else if form?.none}
    <p class="mt-4 rounded-xl bg-panel-muted p-4 text-sm text-text" role="status">
      No account exists for {form.email}. Marked as handled; nothing to send.
    </p>
  {/if}

  <div class="mt-6 space-y-3">
    {#each data.rows as row}
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card p-4 shadow-md" data-testid="reset-row">
        <span class="text-sm text-text">
          {row.email}
          <span class="block text-xs text-text-muted">{new Date(row.createdAt).toLocaleString()}</span>
        </span>
        {#if row.handled}
          <span class="rounded-full bg-panel-line px-2 py-0.5 text-xs text-text-muted">handled</span>
        {:else}
          <form method="POST" class="flex gap-2">
            <input type="hidden" name="id" value={row.id} />
            <button formaction="?/reset" class="rounded-md bg-action px-3 py-1 text-sm font-semibold text-on-action hover:bg-action-hover">New password</button>
            <button formaction="?/dismiss" class="rounded-md border border-field-line px-3 py-1 text-sm text-text-muted hover:bg-panel">Dismiss</button>
          </form>
        {/if}
      </div>
    {:else}
      <p class="text-text-muted">No requests.</p>
    {/each}
  </div>
</main>
