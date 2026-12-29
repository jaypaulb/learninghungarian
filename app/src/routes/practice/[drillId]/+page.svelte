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

  {#if !data.drill.sounds}<KeyboardSwitch />{/if}

  {#if data.items.length > 0}
    {#key data.items}
      <DrillRound drillId={data.drill.id} items={data.items} SayIt={data.SayIt} onAgain={() => invalidate('drill:round')} />
    {/key}
  {:else if data.drill.sounds}
    <div class="mt-6 rounded-xl bg-card p-5 shadow-md" data-testid="checking">
      <h2 class="text-lg font-semibold text-text-strong">Being checked by native speakers</h2>
      <p class="mt-2 leading-relaxed">
        Here you will hear words that differ in one sound, in several voices, and say which one you heard. A clip that
        blurs the difference would teach you the wrong thing, so a native listener confirms every clip first. Until
        then there is nothing to play.
      </p>
      <a href="/practice" class="mt-2 inline-flex min-h-11 items-center font-semibold text-action underline">Try another drill</a>
    </div>
  {:else}
    <p class="mt-6">This drill has nothing to ask at the moment. Please try another one.</p>
  {/if}
</main>
