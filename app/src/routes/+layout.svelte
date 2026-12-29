<script lang="ts">
  import '../app.css';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/stores';
  import { onMount } from 'svelte';
  import { startAnalytics, reportSignup } from '$lib/analytics';
  import { voice, restoreVoice, type Voice } from '$lib/voice';
  import { MENU, MORE, isCurrent } from '$lib/features';
  import AccountCheck from '$lib/AccountCheck.svelte';
  import GuestMerge from '$lib/GuestMerge.svelte';
  import Offline from '$lib/offline/Offline.svelte';
  import { offline } from '$lib/offline/status';
  onMount(restoreVoice);
  let theme = $state('device');
  onMount(() => {
    theme = document.documentElement.dataset.theme ?? 'device';
  });

  function chooseTheme(value: string) {
    theme = value;
    const root = document.documentElement;
    if (value === 'device') delete root.dataset.theme;
    else root.dataset.theme = value;
    try {
      if (value === 'device') localStorage.removeItem('theme');
      else localStorage.setItem('theme', value);
    } catch {
      // The choice still works for this page when storage is disabled.
    }
  }
  let { children, data } = $props();
  onMount(() => {
    startAnalytics();
    reportSignup(!!data.user);
  });

  const path = $derived($page.url.pathname);
  const inSession = $derived($page.url.searchParams.has('session'));
  const overflowing = $derived(MENU.overflow.some((d) => isCurrent(d.href, path)));
  // On a phone the account and About are reached through More as well.
  const underMore = $derived(overflowing || ['/more', '/account', '/about', '/offline'].includes(path));

  let more: HTMLDetailsElement | undefined = $state();
  const closeMore = () => more?.removeAttribute('open');
  afterNavigate(closeMore);

  const quiet = 'rounded-md px-2.5 py-2 text-text-muted hover:bg-action-tint hover:text-action-hover';
  const topItem = `${quiet} block leading-tight aria-[current=page]:bg-action-tint aria-[current=page]:text-action-hover`;
  const barItem =
    'flex min-h-14 flex-auto flex-col items-center justify-center border-t-2 border-transparent px-1 text-[0.8125rem] font-semibold leading-tight text-text-muted aria-[current=page]:border-action aria-[current=page]:text-action-hover';
</script>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-action-hover">Skip to content</a>

<svelte:window
  onclick={(e) => !more?.contains(e.target as Node) && closeMore()}
  onkeydown={(e) => {
    if (e.key !== 'Escape' || !more?.open) return;
    closeMore();
    more.querySelector('summary')?.focus();
  }}
/>

{#snippet names(d: { label: string; hu: string })}
  {d.label} <span lang="hu" class="block text-sm font-normal leading-tight">{d.hu}</span>
{/snippet}

<header class="border-b border-line bg-card/80">
  <div class="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2 text-sm lg:max-w-4xl font-semibold md:px-8">
    <div class="flex items-center gap-2">
      <a href="/" class="text-lg font-bold tracking-tight text-action">magyarul</a>
      <span aria-live="polite">{#if $offline}<span class="rounded-full bg-warning-tint px-2 py-0.5 text-xs text-warning-strong" data-testid="offline-mark">Offline</span>{/if}</span>
    </div>
    <nav aria-label="Main" class="order-last hidden w-full items-center gap-0.5 md:-mx-2.5 md:flex lg:order-none lg:mx-0 lg:w-auto">
      {#each MENU.primary as d}
        <a href={d.href} aria-current={isCurrent(d.href, path) ? 'page' : undefined} class={topItem}>{@render names(d)}</a>
      {/each}
      {#if MENU.overflow.length}
        <details
          bind:this={more}
          class="relative"
          onfocusout={(e) => e.relatedTarget && !more?.contains(e.relatedTarget as Node) && closeMore()}
        >
          <summary class="{topItem} cursor-pointer list-none [&::-webkit-details-marker]:hidden {overflowing ? 'bg-action-tint text-action-hover' : ''}">
            {MORE.label} <span aria-hidden="true">▾</span> <span lang="hu" class="block text-sm font-normal leading-tight">{MORE.hu}</span>
          </summary>
          <ul class="absolute right-0 z-20 mt-1 w-56 rounded-md border border-line bg-card p-1 shadow-md">
            {#each MENU.overflow as d}
              <li>
                <a href={d.href} aria-current={isCurrent(d.href, path) ? 'page' : undefined} class="{topItem} flex min-h-11 items-center justify-between">
                  {d.label} <span lang="hu" class="font-normal">{d.hu}</span>
                </a>
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    </nav>
    <div class="flex items-center gap-0.5">
      <div role="group" aria-label="Speaker voice" class="flex rounded-md border border-action-line text-xs">
        {#each [['f', 'Female'], ['m', 'Male']] as [v, label]}
          <button
            type="button"
            onclick={() => voice.set(v as Voice)}
            aria-pressed={$voice === v}
            aria-label="{label} voice"
            title="{label} voice"
            class="first:rounded-l-md last:rounded-r-md whitespace-nowrap px-2 py-2 text-text-muted hover:bg-action-tint aria-pressed:bg-action aria-pressed:text-on-action"
            >{label}</button
          >
        {/each}
      </div>
      {#if data?.user}
        <a href="/account" class="{quiet} hidden md:block">Account</a>
        <form method="POST" action="/logout" class="hidden md:block">
          <button class="{quiet} whitespace-nowrap">Sign out</button>
        </form>
      {:else}
        <a href="/login" class="{quiet} whitespace-nowrap">Sign in</a>
        <a href="/signup" class="hidden whitespace-nowrap rounded-md bg-action px-3 py-2 text-on-action hover:bg-action-hover md:block">Create account</a>
      {/if}
    </div>
  </div>
</header>

<div id="main">
  <AccountCheck marker={data.accountMarker} email={data.user?.email} />
  <Offline marker={data.accountMarker} userId={data.user?.id} />
  <GuestMerge userId={data.user?.id} />
  {@render children()}
  {#if data.user && inSession}
    <!-- Loaded only here: other pages do without it. -->
    {#await import('$lib/session/SessionBar.svelte') then { default: SessionBar }}<SessionBar userId={data.user.id} />{/await}
  {/if}
</div>

<footer class="mx-auto mt-12 max-w-3xl border-t border-line px-4 pb-24 pt-6 text-xs text-text-muted md:px-8 md:pb-6">
  <p>
    Lessons are drafted by AI and cross-checked by a second model. Unless a page says that a native
    speaker has verified it, expect the odd slip. Found one? Use “Suggest a correction” on the lesson.
  </p>
  <p class="mt-2 space-x-3">
    <a href="/help" class="text-action hover:underline">Help</a>
    <a href="/about" class="text-action hover:underline">About, privacy and data</a>
    <a href="/data" class="text-action hover:underline">Downloads</a>
    <a href="/credits" class="text-action hover:underline">Credits</a>
    <a href="/changelog" class="text-action hover:underline">Changelog</a>
    <a href="https://github.com/jaypaulb/learninghungarian" class="text-action hover:underline">Source code</a>
  </p>
  <label class="mt-4 flex flex-wrap items-center gap-3 text-sm font-semibold">
    Theme
    <select class="min-h-11 rounded-md border border-field-strong bg-card px-3 text-text"
      value={theme} onchange={(event) => chooseTheme(event.currentTarget.value)}>
      <option value="device">Follow the device</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
  </label>
</footer>

<nav aria-label="Main" class="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-card md:hidden">
  {#each MENU.primary as d}
    <a href={d.href} aria-current={isCurrent(d.href, path) ? 'page' : undefined} class={barItem}>{@render names(d)}</a>
  {/each}
  <a href={MORE.href} aria-current={underMore ? 'page' : undefined} class={barItem}>{@render names(MORE)}</a>
</nav>
