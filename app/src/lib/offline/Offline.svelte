<script lang="ts">
  import { t } from '$lib/i18n';
  // Everything about working without a connection that belongs to no page: the service worker, answers
  // that wait, saved pages that are out of date, and saying what is going on. In the root layout.
  import { onMount } from 'svelte';
  import { dev, version } from '$app/environment';
  import { afterNavigate, invalidateAll } from '$app/navigation';
  import { page } from '$app/stores';
  import { env } from '$env/dynamic/public';
  import { NOBODY } from '$lib/account-marker';
  import { sendWaiting } from '$lib/engine/send-answer';
  import { isCurrent, OFFLINE, OFFLINE_REVIEWS } from '$lib/features';
  import { isSaved, refreshPages } from './pages';
  import { mayWait, waiting } from './queue';
  import { guestFull, NEEDS_CONNECTION, offline, refreshed, savedHere, unsaved } from './status';

  let { marker, userId }: { marker: string | null; userId?: string } = $props();

  let update = $state.raw<ServiceWorker>();
  let notice = $state('');
  let warned = false; // about answers that signing out would remove

  /** Some systems say “offline” when they are not, so the site is asked too. */
  async function look() {
    offline.set(!navigator.onLine && !(await fetch('/health', { cache: 'no-store' }).then(() => true, () => false)) && !navigator.onLine);
  }

  async function back() {
    look();
    notice = '';
    // The page is not loaded again for it: there may be half an answer on it.
    if (userId) await sendWaiting(userId);
    if (OFFLINE) refresh(); // off: nothing is saved again, and no worker will ever be ready
  }

  const refresh = () => refreshPages(marker ?? NOBODY, version, env.PUBLIC_AUDIO_BASE_URL).catch(() => {}).then(() => refreshed.update((n) => n + 1));

  afterNavigate(async ({ type }) => {
    if (type !== 'enter') document.getElementById('saved-in')?.remove(); // it is about the page the worker showed (fallback.ts)
    notice = '';
    warned = false;
    // Asked with the switch off too: asking is what removes the pages of an account that signed out.
    isSaved(marker ?? NOBODY, location.pathname).then((is) => savedHere.set(OFFLINE && is), () => savedHere.set(false));
    if (userId && (await sendWaiting(userId))) {
      if (OFFLINE_REVIEWS) void refresh();
      await invalidateAll(); // the page was made without them
    }
  });

  async function register() {
    if (dev || !('serviceWorker' in navigator)) return;
    if (!OFFLINE) {
      // Switched off after it was on: the worker a browser still has must go, or it keeps answering for the site.
      // Only the one for the whole site, which is ours: another application under a folder keeps its own.
      await (await navigator.serviceWorker.getRegistration('/'))?.unregister();
      return;
    }
    // Undefined in the browser tests, which run without one unless they ask (playwright.config.ts).
    const worker: ServiceWorkerRegistration | undefined = await navigator.serviceWorker.register('/service-worker.js');
    if (!worker) return;
    const found = () => {
      if (worker.waiting && navigator.serviceWorker.controller) update = worker.waiting;
    };
    const watch = () => worker.installing?.addEventListener('statechange', found);
    found();
    watch();
    worker.addEventListener('updatefound', watch);
    await refresh();
  }

  onMount(() => {
    look();
    // After the page itself has everything it needs.
    const start = () => void register().catch(() => {});
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    if (OFFLINE_REVIEWS) {
      // A quick run of grades needs only one download of the remaining batch.
      let timer: ReturnType<typeof setTimeout>;
      const updateReviews = () => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 1000);
      };
      window.addEventListener('review-saved', updateReviews);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('review-saved', updateReviews);
      };
    }
  });

  function reload() {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    update?.postMessage('reload');
  }

  /** A form the browser sends itself would end in its error page, and signing out removes what waits here. */
  function submitted(e: SubmitEvent) {
    const form = e.target as HTMLFormElement;
    if (form.method !== 'post') return;
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if ($offline) {
      stop();
      notice = `${$t(NEEDS_CONNECTION)} ${$t('Nothing was sent.')}`;
    } else if (userId && !warned && (mayWait() || $unsaved) && new URL(form.action).pathname === '/logout') {
      stop();
      signOut(form, userId);
    }
  }

  async function signOut(form: HTMLFormElement, id: string) {
    warned = true;
    await Promise.race([sendWaiting(id), new Promise((resolve) => setTimeout(resolve, 5000))]);
    const left = $unsaved + (await waiting(id).catch(() => [])).length; // [] where this browser keeps nothing
    if (left) notice = $t('{n} of your answers could not be sent yet, and signing out removes them from this device. To go ahead, sign out again.', { n: left });
    else form.requestSubmit();
  }

  // With the AI off these two say so themselves: a connection would not bring it back.
  const needsServer = $derived(
    $offline &&
      !(OFFLINE_REVIEWS && $page.url.pathname === '/review') &&
      ['/classes', '/review', '/tutor', '/speak', '/write', '/exams', '/read/paste', '/placement'].some((area) => isCurrent(area, $page.url.pathname)) &&
      !(['/tutor', '/speak'].some((area) => isCurrent(area, $page.url.pathname)) && $page.data.aiAvailable === false)
  );
  const line = 'mx-auto mt-4 flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 text-sm md:px-8';
</script>

<svelte:window ononline={back} onoffline={look} onsubmitcapture={submitted} onbeforeunload={(e) => $unsaved && !warned && e.preventDefault()} />

{#if update}
  <div class={line} role="status" data-testid="update">
    <p>{$t('A new version is ready.')}</p>
    <button type="button" onclick={reload} class="min-h-11 rounded-md border border-action px-4 font-semibold text-action hover:bg-action-tint">{$t('Reload')}</button>
  </div>
{/if}
{#if needsServer}
  <div class={line} role="status" data-testid="needs-connection">
    <p class="w-full rounded-lg bg-warning-tint px-4 py-3 text-warning-strong"><span class="font-semibold">{$t('This needs a connection.')}</span> {$t('What is on this page stays here until you are online again.')}</p>
  </div>
{/if}
{#if $unsaved}
  <!-- data-unsaved: AccountCheck.svelte does not load the page again by itself. -->
  <div class={line} role="alert" data-testid="unsaved" data-unsaved>
    <p class="w-full rounded-lg bg-warning-tint px-4 py-3 text-warning-strong">
      <span class="font-semibold">{$unsaved === 1 ? $t('Your last answer is not saved.') : $t('{n} of your answers are not saved.', { n: $unsaved })}</span> {$unsaved === 1 ? $t('Keep this page open: we keep trying to send it.') : $t('Keep this page open: we keep trying to send them.')}
    </p>
  </div>
{/if}
{#if $guestFull}
  <div class={line} role="alert" data-testid="guest-full">
    <p class="w-full rounded-lg bg-warning-tint px-4 py-3 text-warning-strong">
      <span class="font-semibold">{$t('Your last answer is not saved.')}</span> {$t('This device has no room to keep the progress of someone who is not signed in.')}
    </p>
  </div>
{/if}
{#if notice}
  <div class={line} role="alert" data-testid="offline-notice"><p class="w-full rounded-lg bg-warning-tint px-4 py-3 text-warning-strong">{notice}</p></div>
{/if}
