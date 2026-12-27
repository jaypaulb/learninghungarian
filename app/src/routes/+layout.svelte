<script lang="ts">
  import '../app.css';
  import { page } from '$app/stores';
  import { onMount } from 'svelte';
  import { startAnalytics, reportSignup } from '$lib/analytics';
  import { voice, restoreVoice, type Voice } from '$lib/voice';
  onMount(restoreVoice);
  let { children, data } = $props();
  onMount(() => {
    startAnalytics();
    reportSignup(!!data.user);
  });
  const links = [
    { href: '/learn', label: 'Curriculum' },
    { href: '/review', label: 'Review' },
    { href: '/tutor', label: 'Tutor' }
  ];
</script>

<svelte:head>
  <meta name="description" content="Free Hungarian course from zero to B2: structured lessons, spaced repetition, audio on every example, speaking practice and an AI tutor." />
  <meta property="og:site_name" content="Magyarul" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Magyarul: learn Hungarian, free, zero to B2" />
  <meta property="og:description" content="Four skills, spaced repetition, audio everywhere. Honest labels on every lesson." />
</svelte:head>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-teal-800">Skip to content</a>

<header class="border-b border-stone-200 bg-white/80">
  <div class="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 md:px-8 md:py-3">
    <a href="/" class="text-lg font-bold tracking-tight text-teal-700">magyarul</a>
    <nav aria-label="Main" class="flex flex-wrap items-center gap-1 text-sm font-semibold">
      {#each links as l}
        <a
          href={l.href}
          aria-current={$page.url.pathname.startsWith(l.href) ? 'page' : undefined}
          class="rounded-md px-2.5 py-2 text-slate-600 hover:bg-teal-50 hover:text-teal-800 aria-[current=page]:bg-teal-50 aria-[current=page]:text-teal-800"
          >{l.label}</a
        >
      {/each}
      <div role="group" aria-label="Speaker voice" class="ml-1 flex overflow-hidden rounded-md border border-teal-200 text-xs">
        {#each [['f', 'Female'], ['m', 'Male']] as [v, label]}
          <button
            type="button"
            onclick={() => voice.set(v as Voice)}
            aria-pressed={$voice === v}
            aria-label="{label} voice"
            title="{label} voice"
            class="whitespace-nowrap px-2 py-2 text-slate-600 hover:bg-teal-50 aria-pressed:bg-teal-700 aria-pressed:text-white"
            >{label}</button
          >
        {/each}
      </div>
      {#if data?.user}
        <a href="/account" class="rounded-md px-2.5 py-2 text-slate-600 hover:bg-teal-50 hover:text-teal-800">Account</a>
        <form method="POST" action="/logout">
          <button class="rounded-md px-2.5 py-2 text-slate-600 hover:bg-teal-50 hover:text-teal-800">Sign out</button>
        </form>
      {:else}
        <a href="/login" class="rounded-md px-2.5 py-2 text-slate-600 hover:bg-teal-50 hover:text-teal-800">Sign in</a>
        <a href="/signup" class="rounded-md bg-teal-700 px-3 py-2 text-white hover:bg-teal-800">Create account</a>
      {/if}
    </nav>
  </div>
</header>

<div id="main">
  {@render children()}
</div>

<footer class="mx-auto mt-12 max-w-3xl border-t border-stone-200 px-4 py-6 text-xs text-slate-600 md:px-8">
  <p>
    Lessons are drafted by AI and cross-checked by a second model. A native speaker has not yet
    reviewed them, so expect the odd slip. Found one? Use “Suggest a correction” on the lesson.
  </p>
  <p class="mt-2 space-x-3">
    <a href="/about" class="text-teal-700 hover:underline">About, privacy and data</a>
    <a href="/credits" class="text-teal-700 hover:underline">Credits</a>
    <a href="https://github.com/jaypaulb/learninghungarian" class="text-teal-700 hover:underline">Source code</a>
  </p>
</footer>
