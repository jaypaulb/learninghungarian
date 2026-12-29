<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import { noteSignup } from '#lib/analytics.ts';
  import { SIGNUP_MAX_MS, SIGNUP_MIN_MS } from '#lib/signup.ts';
  import { invalidateAll } from '$app/navigation';
  import { onMount } from 'svelte';
  let { data, form } = $props();
  // Bound, so that a refused form keeps the address without scripts, and one typed before they load is kept.
  // svelte-ignore state_referenced_locally
  let email = $state(form?.email ?? '');

  // The server refuses a form sent too soon after it was made, as a password manager can, or too long
  // after. So hold back a fast one, and get a new form for one that was left open.
  let shownAt = 0;
  let waiting = $state(false);
  onMount(() => void (shownAt = Date.now()));
  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    const el = e.currentTarget;
    const old = Date.now() - shownAt > SIGNUP_MAX_MS / 2;
    if (!old && Date.now() - shownAt >= SIGNUP_MIN_MS) return noteSignup();
    e.preventDefault();
    if (waiting) return;
    waiting = true;
    if (old) {
      await invalidateAll();
      shownAt = Date.now();
    }
    setTimeout(() => {
      waiting = false;
      noteSignup();
      el.submit(); // checked already, and does not come back here
    }, shownAt + SIGNUP_MIN_MS + 50 - Date.now());
  }
</script>

<Meta title="{$t('Create an account')} · Magyarul" description={$t('Create a free Magyarul account to save your Hungarian lesson progress and review words.')} path="/signup" />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-action">{$t('Create an account')}</h1>
  <p class="mt-2 text-sm text-text-muted">{$t('Free. Just an email and a password, so your progress and review words are saved. If you forget it, use "Forgot your password?" on the sign-in page and the site owner will email you a new one by hand. Once you are in, your account page can also give you a passkey and recovery codes, so you need not wait for that.')}</p>
  <form method="POST" onsubmit={submit} class="mt-6 space-y-4">
    <input type="hidden" name="shown_at" value={data.shownAt} autocomplete="off" />
    <!-- People cannot see this one. Scripts fill it in. -->
    <input name="subject" autocomplete="off" tabindex="-1" class="hidden" />
    <label class="block text-sm font-semibold text-text">
      {$t('Email')}
      <input
        name="email"
        type="email"
        required
        autocomplete="email"
        bind:value={email}
        class="mt-1 block w-full rounded-md border border-divider px-3 py-2 text-base font-normal"
      />
    </label>
    <label class="block text-sm font-semibold text-text">
      {$t('Password')}
      <input
        name="password"
        type="password"
        required
        minlength="8" maxlength="128"
        autocomplete="new-password"
        class="mt-1 block w-full rounded-md border border-divider px-3 py-2 text-base font-normal"
      />
    </label>
    {#if form?.error}<p role="alert" class="text-sm text-error">{$t(form.error)}</p>{/if}
    <button aria-busy={waiting} class="w-full rounded-md bg-action px-4 py-2.5 font-semibold text-on-action hover:bg-action-hover">{$t('Create an account')}</button>
  </form>
  <p class="mt-4 text-sm text-text-muted">{$t('Already have an account?')} <a href="/login" class="text-action underline">{$t('Sign in')}</a></p>
</main>
