<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
  import { onMount } from 'svelte';
  import { passkeyProblem, signInWithPasskey } from '$lib/passkeys';
  let { form } = $props();

  let supported = $state(false);
  let busy = $state(false);
  let passkeyError = $state('');
  onMount(() => void (supported = browserSupportsWebAuthn()));

  async function usePasskey() {
    busy = true;
    passkeyError = '';
    try {
      await signInWithPasskey();
      location.assign('/learn'); // a full load, like the form's
    } catch (e) {
      passkeyError = passkeyProblem(e);
      busy = false;
    }
  }
</script>

<Meta title="Sign in · Magyarul" description="Sign in to Magyarul to keep your Hungarian lesson progress and review words." path="/login" />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-action">Sign in</h1>
  <p class="mt-2 text-sm text-text-muted">Welcome back.</p>
  <form method="POST" class="mt-6 space-y-4">
    <label class="block text-sm font-semibold text-text">
      Email
      <input
        name="email"
        type="email"
        required
        autocomplete="email"
        defaultValue={form?.email ?? ''}
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
      />
    </label>
    <label class="block text-sm font-semibold text-text">
      Password
      <input
        name="password"
        type="password"
        required
        autocomplete="current-password"
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
      />
    </label>
    {#if form?.error && !passkeyError}<p role="alert" class="text-sm text-error">{form.error}</p>{/if}
    <button class="w-full rounded-md bg-action px-4 py-2.5 font-semibold text-on-action hover:bg-action-hover">Sign in</button>
  </form>
  {#if supported}
    <button
      type="button"
      onclick={usePasskey}
      disabled={busy}
      class="mt-3 w-full rounded-md border border-action-line px-4 py-2.5 font-semibold text-action hover:bg-action-tint disabled:opacity-60"
      >Use a passkey</button
    >
    {#if passkeyError}<p role="alert" class="mt-2 text-sm text-error">{passkeyError}</p>{/if}
  {/if}
  <p class="mt-4 text-sm text-text-muted"><a href="/forgot" class="text-action underline">Forgot your password?</a></p>
  <p class="mt-2 text-sm text-text-muted">Have recovery codes? <a href="/login/recovery" class="text-action underline">Use a recovery code</a></p>
  <p class="mt-2 text-sm text-text-muted">New here? <a href="/signup" class="text-action underline">Create an account</a></p>
</main>
