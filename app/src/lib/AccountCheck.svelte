<script lang="ts">
  import { t } from '#lib/i18n.ts';
  // Keeps a page from acting for an account that is no longer the one signed in, because someone
  // signed out or in in another tab. A loaded document belongs to one account until it is unloaded:
  // everything it sends says which, the server refuses it for any other (hooks.server.ts), and a
  // change of account is a full page load, which also ends whatever the old page had queued.
  // In the root layout, so no page needs its own check.
  import { onMount, untrack } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { ACCOUNT_COOKIE, ACCOUNT_HEADER, CHANGES_ACCOUNT, NOBODY, readCookie } from '#lib/account-marker.ts';

  /** `marker` and `email`: the account the data is for. */
  let { marker, email }: { marker: string | null; email?: string } = $props();

  const mine = untrack(() => marker);
  // The answer that made this page has just put the cookie right. If it differs even so, this browser
  // hides or keeps it, and loading again would not help: go by what the server says.
  const unusable = readCookie(ACCOUNT_COOKIE) !== mine;

  const LEFT = 'lh.account.left'; // what the page before this one leaves for the notice
  let notice = $state('');
  let held = $state(false); // stale, but not loaded again yet: the learner has something here to copy
  let lost = false; // something was refused because of this
  let refused = false; // the server says the account is another one
  let leaving = false;

  const stale = () => refused || (!unusable && readCookie(ACCOUNT_COOKIE) !== mine);

  const what = (before: string | null, now: string | null) =>
    before === now
      ? $t('The account that is signed in has changed.')
      : !now
        ? $t('You are signed out now.')
        : before
          ? $t('Another account is signed in now.')
          : $t('You are signed in now.');
  const changed = () => what(mine, unusable ? mine : readCookie(ACCOUNT_COOKIE));

  /** What loading the page again would throw away: typed text, and what a page marks as unsaved. */
  const unsaved = () =>
    !!document.querySelector('#main [data-unsaved]') ||
    [...document.querySelectorAll<HTMLInputElement>('#main textarea, #main input:not([type=checkbox], [type=radio])')].some(
      (field) => field.value !== field.defaultValue
    );

  /** Only ever after something the learner or the server did, so it cannot go round. */
  function check() {
    if (!stale()) {
      if (held) held = !(notice = '');
    } else if (unsaved()) {
      held = true;
      notice = `${changed()} ${$t('This page is from before that. Copy anything you want to keep, then load it again.')}`;
    } else reload();
  }

  function reload() {
    if (leaving) return;
    leaving = true;
    try {
      sessionStorage.setItem(LEFT, JSON.stringify({ marker: mine, lost }));
    } catch {
      // storage is blocked: the page changes without a notice
    }
    // Not `reload()`, which would send a form again, and without the #part, which would not load at all.
    location.replace(location.pathname + location.search);
  }

  // Something else loaded the data again, such as a page whose answer the server refused.
  $effect(() => {
    if (marker !== mine) reload();
  });

  function showWhatHappened() {
    try {
      const left = JSON.parse(sessionStorage.getItem(LEFT) ?? 'null');
      sessionStorage.removeItem(LEFT);
      if (!left || left.marker === mine) return;
      notice = `${what(left.marker, mine)} ${email ? $t('This page was loaded again for {email}.', { email }) : $t('This page was loaded again.')}${left.lost ? ` ${$t('Your last change was not saved.')}` : ''}`;
    } catch {
      // storage is blocked
    }
  }

  afterNavigate(({ type }) => {
    if (type === 'enter') return showWhatHappened();
    notice = '';
    held = lost = false;
    check();
  });

  onMount(() => {
    const send = window.fetch;
    window.fetch = async (input, init) => {
      const request = input instanceof Request ? input : null;
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const url = new URL(request?.url ?? String(input), location.href);
      if (url.origin !== location.origin || method === 'GET' || method === 'HEAD') return send(input, init);
      if (stale() && !CHANGES_ACCOUNT.includes(url.pathname)) {
        lost = true;
        const message = `${changed()} ${$t('This was not saved.')}`;
        check();
        // Not the server's 409, after which a page loads its data again itself, whatever is typed there.
        return new Response(JSON.stringify({ message }), { status: 412, headers: { 'Content-Type': 'application/json' } });
      }
      const headers = new Headers(init?.headers ?? request?.headers);
      headers.set(ACCOUNT_HEADER, mine ?? NOBODY);
      const res = await send(input, { ...init, headers });
      // The cookie had not told: the session ended elsewhere, or a slow answer put an old marker back.
      if (res.status === 409 && (await res.clone().json().catch(() => null))?.code === 'wrong_account') {
        refused = lost = true;
        check();
      }
      return res;
    };
    // Fires for every way of sending a form, `form.submit()` too.
    const stamp = (e: FormDataEvent) => {
      if ((e.target as HTMLFormElement).method === 'post') e.formData.set(ACCOUNT_COOKIE, mine ?? NOBODY);
    };
    window.addEventListener('formdata', stamp);
    return () => {
      window.fetch = send;
      window.removeEventListener('formdata', stamp);
    };
  });

  function guardForm(e: SubmitEvent) {
    const form = e.target as HTMLFormElement;
    if (form.method !== 'post' || CHANGES_ACCOUNT.includes(new URL(form.action).pathname) || !stale()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    lost = true;
    check();
  }
</script>

<svelte:window onfocus={check} onpageshow={check} onsubmitcapture={guardForm} />
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && check()} />

{#if notice}
  <div class="sticky top-0 z-20 mx-auto max-w-3xl px-4 pt-4 md:px-8" role="alert" data-testid="account-notice">
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning-tint p-4 text-sm text-warning-strong shadow-md">
      <p class="min-w-0 flex-1 basis-60 break-words">{notice}</p>
      <button
        type="button"
        onclick={() => (held ? reload() : (notice = ''))}
        class="min-h-11 rounded-md border border-warning-strong px-4 font-semibold">{held ? $t('Load the page again') : 'OK'}</button
      >
    </div>
  </div>
{/if}
