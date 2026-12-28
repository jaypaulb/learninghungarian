<script lang="ts">
  // Keeps a page from acting for an account that is no longer the one signed in, because someone
  // signed out or in in another tab. Compares the account the page was made for with the cookie, when
  // the tab is looked at and before anything is sent. In the root layout, so no page needs its own check.
  import { onMount, untrack } from 'svelte';
  import { afterNavigate, goto } from '$app/navigation';
  import { accountCookie } from '$lib/account-marker';

  /** `marker` and `email`: the account the page's data is for. */
  let { marker, email }: { marker: string | null; email?: string } = $props();

  let notice = $state('');
  let held = $state(false); // stale, but not loaded again yet: the learner has something here to copy
  let lost = false; // something was refused because of this
  let busy = false;
  let arrived = false;
  let ignored: string | null | undefined; // a cookie that loading the page again did not explain

  const stale = () => accountCookie() !== marker && accountCookie() !== ignored;

  const what = (before: string | null, now: string | null) =>
    !now ? 'You are signed out now.' : before ? 'Another account is signed in now.' : 'You are signed in now.';

  /** What loading the page again would throw away: typed text, and what a page marks as unsaved. */
  const unsaved = () =>
    !!document.querySelector('#main [data-unsaved]') ||
    [...document.querySelectorAll<HTMLInputElement>('#main textarea, #main input:not([type=checkbox], [type=radio])')].some(
      (field) => field.value !== field.defaultValue
    );

  function check() {
    if (busy) return;
    if (!stale()) {
      if (held) held = !(notice = '');
    } else if (unsaved()) {
      held = true;
      notice = `${what(marker, accountCookie())} This page is from before that. Copy anything you want to keep, then load it again.`;
    } else reload();
  }

  async function reload() {
    busy = true;
    arrived = false;
    const before = accountCookie();
    try {
      // `goto`, not `invalidateAll`: it also drops the answer to a form, such as recovery codes.
      await goto(location.href, { invalidateAll: true, replaceState: true, noScroll: true });
      // A browser that hides the cookie from scripts must not reload for ever, or be refused everything.
      if (arrived && accountCookie() === before && before !== marker) ignored = before;
    } finally {
      busy = false;
    }
  }

  // Also when something else loaded the data again, such as the server refusing an answer.
  let shown = untrack(() => marker);
  $effect(() => {
    if (marker === shown) return;
    notice = `${what(shown, marker)} This page was loaded again${email ? ` for ${email}` : ''}.${lost ? ' Your last change was not saved.' : ''}`;
    shown = marker;
    held = lost = false;
  });

  // Runs on the first load too: someone may have signed in between the server's answer and now.
  afterNavigate(() => {
    arrived = true;
    if (busy) return;
    notice = '';
    held = lost = false;
    check();
  });

  onMount(() => {
    const send = window.fetch;
    window.fetch = async (input, init) => {
      const request = input instanceof Request ? input : null;
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const ours = new URL(request?.url ?? String(input), location.href).origin === location.origin;
      if (!ours || method === 'GET' || method === 'HEAD') return send(input, init);
      if (stale()) {
        lost = true;
        const message = `${what(marker, accountCookie())} This was not saved.`;
        check();
        // Not the server's 409, after which a page loads its data again itself, whatever is typed there.
        return new Response(JSON.stringify({ message }), { status: 412, headers: { 'Content-Type': 'application/json' } });
      }
      const res = await send(input, init);
      // The session had ended without this browser knowing, and the server has just said so.
      if (!res.ok && marker && stale()) {
        lost = true;
        check();
      }
      return res;
    };
    return () => void (window.fetch = send);
  });

  // A visitor's forms (sign in, sign up, forgot password) say themselves which account they are for.
  function guardForm(e: SubmitEvent) {
    if (!marker || (e.target as HTMLFormElement).method !== 'post' || !stale()) return;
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
        class="min-h-11 rounded-md border border-warning-strong px-4 font-semibold">{held ? 'Load the page again' : 'OK'}</button
      >
    </div>
  </div>
{/if}
