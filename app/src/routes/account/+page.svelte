<script lang="ts">
  import { isSwitchedOff } from '$lib/features';
  import { ACCOUNT_COOKIE } from '$lib/account-marker';
  import Meta from '$lib/seo/Meta.svelte';
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { invalidateAll } from '$app/navigation';
  import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
  import { onMount, tick } from 'svelte';
  import { addPasskey, passkeyProblem, usePasskey } from '$lib/passkeys';
  let { data, form } = $props();
  let ready = $state(false);

  let supported = $state(true);
  let name = $state('');
  let busy = $state(false);
  let problem = $state('');
  onMount(() => {
    supported = browserSupportsWebAuthn();
    ready = true;
  });

  async function add(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    problem = '';
    try {
      await addPasskey(name);
      name = '';
      await invalidateAll();
    } catch (err) {
      problem = passkeyProblem(err);
      await invalidateAll(); // shows the confirm step again if it has run out
    }
    busy = false;
  }

  let confirmProblem = $state('');
  let confirmedNote: HTMLElement | undefined = $state();
  /** The step disappears when it succeeds, and the focus with it. */
  const focusNote = async () => {
    await tick();
    confirmedNote?.focus();
  };
  async function confirmWithPasskey() {
    busy = true;
    confirmProblem = '';
    try {
      await usePasskey('confirm');
      await invalidateAll();
      await focusNote();
    } catch (err) {
      confirmProblem = passkeyProblem(err);
    }
    busy = false;
  }
  // Also after a refusal, which `enhance` alone does not do: the confirm step may have run out.
  const reload: SubmitFunction = () => async ({ update }) => {
    confirmProblem = '';
    await update();
    await invalidateAll();
  };

  // Kept here because the next form on this page replaces `form`, and these cannot be shown again.
  let created: string[] | undefined = $state();
  const codes = $derived(form?.codes ?? created);
  $effect(() => {
    if (form?.codes) created = form.codes;
  });

  const day = (d: Date) => d.toLocaleDateString();
  const asFile = (codes: string[]) =>
    `data:text/plain;charset=utf-8,${encodeURIComponent(
      `Magyarul recovery codes for ${data.user.email}\nEach code works once. Creating new codes stops these.\n\n${codes.join('\n')}\n`
    )}`;
</script>

<Meta title="Your account · Magyarul" description="Your Magyarul account and data." path="/account" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/" class="text-sm text-action hover:underline">&larr; Back</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Your account</h1>

  <dl class="mt-6 space-y-2 rounded-xl bg-card p-6 shadow-md">
    <div>
      <dt class="text-sm font-semibold text-text-muted">Email</dt>
      <dd class="text-text">{data.user.email}</dd>
    </div>
    <div>
      <dt class="text-sm font-semibold text-text-muted">Member since</dt>
      <dd class="text-text">{new Date(data.user.createdAt).toLocaleDateString()}</dd>
    </div>
  </dl>
  {#if !isSwitchedOff('/classes')}
    <div class="mt-3 flex flex-wrap gap-x-6 font-semibold text-action underline">
      <a class="py-3" href="/classes#join">Join a class</a>
      <a class="py-3" href="/classes#teach">Teach a class</a>
    </div>
  {/if}

  <section class="mt-8 rounded-xl bg-card p-6 shadow-md" data-testid="review-cap">
    <h2 class="text-lg font-semibold text-text">Daily reviews</h2>
    <p class="mt-1 text-sm text-text-muted">
      The most review cards you are asked in one day. The longest overdue come first, and the rest wait.
    </p>
    <form method="POST" action="?/reviewCap" use:enhance={() => ({ update }) => update({ reset: false })} class="mt-4 flex flex-wrap items-end gap-3">
      <label class="block text-sm font-semibold text-text">
        Reviews a day
        <input
          name="cap"
          type="number"
          min="0"
          max="500"
          step="1"
          required
          defaultValue={data.reviewCap}
          class="mt-1 block w-32 rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
        />
      </label>
      <button class="min-h-11 rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover">Save</button>
    </form>
    {#if form?.capSaved !== undefined}<p role="status" class="mt-2 text-sm text-success-strong">Saved: {form.capSaved} a day.</p>{/if}
    {#if form?.capError}<p role="alert" class="mt-2 text-sm text-error">{form.capError}</p>{/if}
  </section>

  {#if data.confirmed}
    <p bind:this={confirmedNote} tabindex="-1" role="status" class="mt-8 rounded-md bg-success-tint px-4 py-3 text-sm text-success-strong">
      Confirmed. You can change your passkeys and recovery codes for the next 10 minutes.
    </p>
  {:else}
    <section class="mt-8 rounded-xl bg-card p-6 shadow-md" data-testid="confirm">
      <h2 class="text-lg font-semibold text-text">Confirm it is you</h2>
      <p class="mt-1 text-sm text-text-muted">
        {data.hasPassword || data.passkeys.length
          ? 'Do this before you change your passkeys or recovery codes, so that nobody else can on a device you left signed in.'
          : 'This account has no password yet, so its passkeys and recovery codes cannot be changed. Sign out and use “Forgot your password?” to ask for one.'}
      </p>
      {#if data.hasPassword}
        <form
          method="POST"
          action="?/confirm"
          use:enhance={() => async ({ update }) => {
            confirmProblem = '';
            await update();
            await focusNote();
          }}
          class="mt-4 flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="username" autocomplete="username" value={data.user.email} />
          <label class="block min-w-0 flex-auto text-sm font-semibold text-text">
            Current password
            <input
              name="password"
              type="password"
              required
              autocomplete="current-password"
              class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
            />
          </label>
          <button class="min-h-11 rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover">Confirm</button>
        </form>
      {/if}
      {#if data.passkeys.length && supported}
        <button
          type="button"
          onclick={confirmWithPasskey}
          disabled={busy}
          class="mt-3 min-h-11 rounded-md border border-action-line px-4 text-sm font-semibold text-action hover:bg-action-tint disabled:opacity-60"
          >Use a passkey</button
        >
      {/if}
      {#if confirmProblem || form?.confirmError}
        <p role="alert" class="mt-3 text-sm text-error">{confirmProblem || form?.confirmError}</p>
      {/if}
    </section>
  {/if}

  <section class="mt-8 rounded-xl bg-card p-6 shadow-md" data-testid="passkeys">
    <h2 class="text-lg font-semibold text-text">Passkeys</h2>
    <p class="mt-1 text-sm text-text-muted">
      Sign in with your fingerprint, face or screen lock. There is nothing to remember, and your other ways to sign in
      keep working.
    </p>
    {#if data.passkeys.length}
      <ul class="mt-4 divide-y divide-line border-y border-line">
        {#each data.passkeys as p (p.id)}
          <li class="flex items-center justify-between gap-3 py-3">
            <span class="min-w-0 break-words text-text">
              {p.name}
              <span class="block text-sm text-text-muted"
                >Added {day(p.createdAt)} · {p.lastUsedAt ? `last used ${day(p.lastUsedAt)}` : 'not used yet'}</span
              >
            </span>
            {#if data.confirmed}
              <form method="POST" action="?/removePasskey" use:enhance={reload}>
                <input type="hidden" name="id" value={p.id} />
                <button
                  aria-label="Remove {p.name}"
                  class="min-h-11 rounded-md border border-red-300 px-3 text-sm font-semibold text-error hover:bg-error-tint"
                  >Remove</button
                >
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if form?.passkeyError}<p role="alert" class="mt-3 text-sm text-error">{form.passkeyError}</p>{/if}
    {#if supported && data.confirmed}
      <form onsubmit={add} class="mt-4 flex flex-wrap items-end gap-3">
        <label class="block min-w-0 flex-auto text-sm font-semibold text-text">
          Name this device
          <input
            bind:value={name}
            required
            maxlength="60"
            autocomplete="off"
            placeholder="For example, My phone"
            class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
          />
        </label>
        <button
          disabled={busy || !ready}
          class="min-h-11 rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-60"
          >Add a passkey</button
        >
      </form>
      {#if problem}<p role="alert" class="mt-3 text-sm text-error">{problem}</p>{/if}
    {:else if !supported}
      <p class="mt-4 text-sm text-text-muted">This browser does not support passkeys.</p>
    {/if}
  </section>

  <section class="mt-8 rounded-xl bg-card p-6 shadow-md" data-testid="recovery-codes">
    <h2 class="text-lg font-semibold text-text">Recovery codes</h2>
    <p class="mt-1 text-sm text-text-muted">
      For the day you forget your password or lose your device. Each code signs you in once and lets you choose a new password.
    </p>
    {#if codes}
      <div role="status" class="mt-4 rounded-md bg-warning-tint p-4 text-warning-strong">
        <p class="text-sm font-semibold">Save these now. They are not shown again.</p>
        <ul class="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 font-mono text-base sm:grid-cols-2">
          {#each codes as code}<li>{code}</li>{/each}
        </ul>
      </div>
      <a
        href={asFile(codes)}
        download="magyarul-recovery-codes.txt"
        class="mt-4 inline-flex min-h-11 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover"
        >Download as text</a
      >
    {:else}
      <p class="mt-3 text-sm text-text">
        {data.codesLeft ? `You have ${data.codesLeft} unused ${data.codesLeft === 1 ? 'code' : 'codes'}. Creating new ones stops the old ones.` : 'You have no codes yet.'}
      </p>
      {#if data.confirmed}
        <form method="POST" action="?/recoveryCodes" use:enhance={reload} class="mt-4">
          <button class="min-h-11 rounded-md border border-action-line px-4 text-sm font-semibold text-action hover:bg-action-tint"
            >Create recovery codes</button
          >
        </form>
      {/if}
    {/if}
    {#if form?.codesError}<p role="alert" class="mt-3 text-sm text-error">{form.codesError}</p>{/if}
  </section>

  <section id="habit" class="mt-8 scroll-mt-4 rounded-xl bg-card p-6 shadow-md" data-testid="habit">
    <h2 class="text-lg font-semibold text-text">Daily goal and reminder</h2>
    <p class="mt-1 text-sm text-text-muted">
      The Today page shows your minutes against the goal. <a href="/progress" class="text-action underline">Your progress</a>
    </p>
    <form method="POST" action="?/goal" use:enhance={() => async ({ update }) => update({ reset: false })} class="mt-4 flex flex-wrap items-end gap-3">
      <label class="block text-sm font-semibold text-text">
        Minutes a day
        <select name="minutes" value={data.goal} class="mt-1 block min-h-11 rounded-md border border-line bg-card px-3 text-base font-normal">
          {#each data.goals as minutes (minutes)}<option value={minutes} selected={minutes === data.goal}>{minutes}</option>{/each}
        </select>
      </label>
      <button class="min-h-11 rounded-md border border-action-line px-4 text-sm font-semibold text-action hover:bg-action-tint">Save the goal</button>
    </form>
    <p role="status" class="mt-2 text-sm text-success-strong">{form?.goalSaved ? `Saved: ${form.goalSaved} minutes a day.` : ''}</p>

    <form method="GET" action="/account/reminder" data-sveltekit-reload class="mt-4 flex flex-wrap items-end gap-3">
      <label class="block text-sm font-semibold text-text">
        Time of day
        <input type="time" name="time" value="18:00" required class="mt-1 block min-h-11 rounded-md border border-line px-3 text-base font-normal" />
      </label>
      <button class="min-h-11 rounded-md border border-action-line px-4 text-sm font-semibold text-action hover:bg-action-tint"
        >Add a daily study reminder to my calendar</button
      >
    </form>
    <p class="mt-2 text-sm text-text-muted">
      This downloads a calendar file. Open it with your calendar, which then reminds you: we send nothing.
    </p>
  </section>

  <section class="mt-8 rounded-xl bg-card p-6 shadow-md">
    <h2 class="text-lg font-semibold text-text">Your data</h2>
    <p class="mt-1 text-sm text-text-muted">
      Download everything we store about you, or delete your account. What you delete can remain in <a href="/about#backups" class="text-teal-700 underline">backup copies</a> for longer.
    </p>
    <div class="mt-4 flex flex-wrap items-start gap-3">
      <a
        href="/account/export"
        class="inline-flex min-h-11 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover"
        >Export my data</a
      >
      <!-- A native disclosure, so that the second step also works without scripts. -->
      <details class="group">
        <summary
          class="flex min-h-11 w-fit cursor-pointer list-none items-center rounded-md border border-red-300 px-4 text-sm font-semibold text-error hover:bg-error-tint [&::-webkit-details-marker]:hidden"
        >
          <span class="group-open:hidden">Delete my account</span>
          <span class="hidden group-open:inline">Cancel</span>
        </summary>
        <form method="POST" action="?/delete" class="mt-3">
          <!-- Without scripts AccountCheck cannot say whose page this is, and this one cannot be undone. -->
          <input type="hidden" name={ACCOUNT_COOKIE} value={data.accountMarker} />
          <button class="min-h-11 rounded-md bg-error px-4 text-sm font-semibold text-on-action hover:opacity-90"
            >Really delete — this cannot be undone</button
          >
        </form>
      </details>
    </div>
  </section>
</main>
