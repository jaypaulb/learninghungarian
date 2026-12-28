<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { data, form } = $props();
</script>

<Meta title="Choose a new password · Magyarul" description="Choose a new Magyarul password." path="/account/password" noindex />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-action">Choose a new password</h1>
  <p class="mt-2 text-sm text-text-muted">
    You are signed in, and that recovery code is now used up. Setting a password signs you out on every other device.
  </p>
  <form method="POST" class="mt-6 space-y-4">
    <input type="hidden" name="username" autocomplete="username" value={data.email} />
    <label class="block text-sm font-semibold text-text">
      New password
      <input
        name="password"
        type="password"
        required
        minlength="8"
        maxlength="128"
        autocomplete="new-password"
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
      />
    </label>
    {#if form?.error}<p role="alert" class="text-sm text-error">{form.error}</p>{/if}
    <button class="w-full rounded-md bg-action px-4 py-2.5 font-semibold text-on-action hover:bg-action-hover">Save new password</button>
  </form>
  <p class="mt-4 text-sm text-text-muted">
    Lost a device? Remove its passkey on <a href="/account" class="text-action underline">your account page</a>.
  </p>
</main>
