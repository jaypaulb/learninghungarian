<script lang="ts">
  import { invalidate } from '$app/navigation';
  import Meta from '$lib/seo/Meta.svelte';
  import DrillRound from '$lib/drills/DrillRound.svelte';
  import KeyboardSwitch from '$lib/word/KeyboardSwitch.svelte';
  let { data } = $props();
</script>

<Meta
  title="{data.drill.title} · Practice · Magyarul"
  description="{data.drill.title}. A free {data.drill.level} Hungarian drill with real sentences, checked at once. Trains: {data.drill.skillName}."
  path="/practice/{data.drill.id}"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/practice" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Practice</a>
  <h1 class="mt-1 text-2xl font-bold text-action">{data.drill.title}</h1>
  <p class="mt-1 text-sm text-text-muted">
    {data.drill.level} · {data.drill.status === 'community_verified' ? 'community-verified' : data.drill.status === 'reviewed' ? 'AI-drafted, provisional' : 'draft'}
    {#if !data.user}· You are not signed in, so your answers are not kept.{/if}
  </p>

  <KeyboardSwitch />

  {#if data.items.length > 0}
    {#key data.items}
      <DrillRound drillId={data.drill.id} items={data.items} onAgain={() => invalidate('drill:round')} />
    {/key}
  {:else}
    <p class="mt-6">This drill has nothing to ask at the moment. Please try another one.</p>
  {/if}
</main>
