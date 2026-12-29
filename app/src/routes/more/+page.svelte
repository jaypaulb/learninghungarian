<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  import { MENU, MORE, OFFLINE } from '$lib/features';
  let { data } = $props();

  const row = 'flex min-h-14 items-center justify-between gap-4 px-5 py-3 font-semibold hover:bg-action-tint hover:text-action-hover';
</script>

<Meta title="More · Magyarul" description="The other parts of Magyarul." path="/more" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">{MORE.label} <span lang="hu" class="font-normal text-text-muted">{MORE.hu}</span></h1>

  <ul class="mt-6 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">
    {#each MENU.overflow as d}
      {#if d.id === 'classes' && data.user}
        <li><a href="/classes#join" class={row}>Join a class</a></li>
        <li><a href="/classes#teach" class={row}>Teach a class</a></li>
      {:else}
        <li><a href={d.href} class={row}>{d.label} {#if d.hu}<span lang="hu" class="font-normal text-text-muted">{d.hu}</span>{/if}</a></li>
      {/if}
    {/each}
    {#if data.user}
      <li><a href="/account" class={row}><span class="whitespace-nowrap">Your account</span> <span class="min-w-0 truncate font-normal text-text-muted">{data.user.email}</span></a></li>
    {:else}
      <li><a href="/login" class={row}>Sign in</a></li>
      <li><a href="/signup" class={row}>Create a free account</a></li>
    {/if}
    {#if data.user?.reviewer}
      <li><a href="/review-queue" class={row}>Review queue <span lang="hu" class="font-normal text-text-muted">Ellenőrzés</span></a></li>
    {/if}
    {#if OFFLINE}<li><a href="/offline" class={row}>Saved for offline</a></li>{/if}
    <li><a href="/about" class={row}>About, privacy and data</a></li>
    {#if data.user}
      <li>
        <form method="POST" action="/logout"><button class="{row} w-full">Sign out</button></form>
      </li>
    {/if}
  </ul>
</main>
