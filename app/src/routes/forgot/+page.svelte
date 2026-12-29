<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { form } = $props();
  // Bound, so that an error page keeps the address without scripts, and one typed before they load is kept.
  // svelte-ignore state_referenced_locally
  let email = $state(form?.email ?? '');
</script>

<Meta title="Forgot your password? · Magyarul" description="Ask for a new Magyarul password." path="/forgot" noindex />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-action">Forgot your password?</h1>
  {#if form?.sent}
    <p role="status" class="mt-4 text-sm text-text" data-testid="forgot-sent">
      Thanks. If an account exists for <strong>{form.email}</strong>, a new password will be sent to that address
      by email, usually within a day or two. This is a free, hand-run site, so please be patient.
    </p>
    <p class="mt-4 text-sm"><a href="/login" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">Back to sign in</a></p>
  {:else}
    <p class="mt-2 text-sm text-text">
      Saved some recovery codes? <a href="/login/recovery" class="font-semibold text-action underline">Use a recovery code</a>
      to sign in now and choose a new password yourself.
    </p>
    <p class="mt-4 text-sm text-text-muted">
      No codes? Enter the email you signed up with. The site owner will set a new password and email it to that address. That also
      removes any passkeys and recovery codes from the account.
    </p>
    <form method="POST" class="mt-6 space-y-4">
      <label class="block text-sm font-semibold text-text">
        Email
        <input
          name="email"
          type="email"
          required
          autocomplete="email"
          bind:value={email}
          class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
        />
      </label>
      {#if form?.error}<p role="alert" class="text-sm text-error">{form.error}</p>{/if}
      <button class="w-full rounded-md bg-action px-4 py-2.5 font-semibold text-on-action hover:bg-action-hover">Ask for a new password</button>
    </form>
  {/if}
</main>
