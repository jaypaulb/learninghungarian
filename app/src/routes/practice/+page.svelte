<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { data } = $props();
</script>

<Meta
  title="Practice · Magyarul"
  description="Short Hungarian drills on one point at a time: real sentences, checked at once, from A1 to B2. Free, no account needed."
  path="/practice"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Practice <span lang="hu" class="font-normal text-text-muted">Gyakorlás</span></h1>
  <p class="mt-2 leading-relaxed">
    Short rounds of ten or twenty questions, each on one point. {#if data.user}What you get wrong comes back first in the next round.{:else}You can practise without an account, but your answers are not kept.
      <a href="/login" class="font-semibold text-action underline">Sign in</a> to see your score and get suggestions.{/if}
  </p>

  {#if data.suggested.length > 0}
    <section aria-labelledby="suggested" class="mt-6 rounded-xl border border-action-line bg-action-tint p-5" data-testid="suggested">
      <h2 id="suggested" class="text-lg font-semibold text-text-strong">Suggested for you</h2>
      <p class="mt-1 text-sm">For the points you find hardest at the moment.</p>
      <ul class="mt-2">
        {#each data.suggested as drill (drill.id)}
          <li><a href="/practice/{drill.id}" class="inline-flex min-h-11 items-center font-semibold text-action-hover underline">{drill.title}</a></li>
        {/each}
      </ul>
    </section>
  {/if}

  {#each data.levels as { level, drills } (level)}
    <section aria-labelledby={level} class="mt-8">
      <h2 id={level} class="text-lg font-semibold text-text-strong">{level}</h2>
      <ul class="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">
        {#each drills as drill (drill.id)}
          <li class="flex flex-wrap items-center justify-between gap-x-4 px-5 py-3">
            <a href="/practice/{drill.id}" class="inline-flex min-h-11 items-center font-semibold text-action hover:underline">{drill.title}</a>
            {#if drill.status === 'draft'}<span class="rounded-full bg-warning-tint px-2 py-0.5 text-xs text-warning-strong">draft</span>{/if}
            {#if drill.checking}<span class="rounded-full bg-info-tint px-2 py-0.5 text-xs text-info-strong">Being checked by native speakers</span>{/if}
            {#if data.user && !drill.checking}
              <p class="w-full text-sm text-text-muted">
                {drill.skillName}: {drill.score === null ? 'not tried yet' : `your score is ${Math.round(drill.score * 100)}%`}
              </p>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <p class="mt-8">There are no drills yet.</p>
  {/each}
</main>
