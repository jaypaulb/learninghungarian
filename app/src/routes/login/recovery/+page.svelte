<script lang="ts">
  import { t } from '$lib/i18n';
  import Meta from '$lib/seo/Meta.svelte';
  let { form } = $props();
  // Bound, so that an error page keeps the address without scripts, and one typed before they load is kept.
  // svelte-ignore state_referenced_locally
  let email = $state(form?.email ?? '');
</script>

<Meta title="{$t('Use a recovery code')} · Magyarul" description={$t('Sign in to Magyarul with a recovery code.')} path="/login/recovery" noindex />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-action">{$t('Use a recovery code')}</h1>
  <p class="mt-2 text-sm text-text-muted">
    {$t('Enter one of the codes you saved from your account page. Each works once. You then choose a new password.')}
  </p>
  <form method="POST" class="mt-6 space-y-4">
    <label class="block text-sm font-semibold text-text">
      {$t('Email')}
      <input
        name="email"
        type="email"
        required
        autocomplete="email"
        bind:value={email}
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
      />
    </label>
    <label class="block text-sm font-semibold text-text">
      {$t('Recovery code')}
      <input
        name="code"
        required
        maxlength="20"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-mono font-normal tracking-wide"
      />
    </label>
    {#if form?.error}<p role="alert" class="text-sm text-error">{$t(form.error)}</p>{/if}
    <button class="w-full rounded-md bg-action px-4 py-2.5 font-semibold text-on-action hover:bg-action-hover">{$t('Continue')}</button>
  </form>
  <p class="mt-4 text-sm text-text-muted">{$t('No codes?')} <a href="/forgot" class="text-action underline">{$t('Ask for a new password')}</a></p>
  <p class="mt-2 text-sm text-text-muted"><a href="/login" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{$t('Back to sign in')}</a></p>
</main>
