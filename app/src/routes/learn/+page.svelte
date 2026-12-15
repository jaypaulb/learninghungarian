<script lang="ts">
  let { data } = $props();
  const statusLabel: Record<string, { text: string; cls: string }> = {
    draft: { text: 'draft', cls: 'bg-amber-100 text-amber-800' },
    reviewed: { text: 'AI-drafted, provisional', cls: 'bg-sky-100 text-sky-800' },
    community_verified: { text: 'community-verified', cls: 'bg-emerald-100 text-emerald-800' }
  };
</script>

<svelte:head><title>Curriculum · Magyarul</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-teal-700">Curriculum</h1>
  <p class="mt-1 text-slate-600">Zero to B2, one tier at a time. Kezdjük! (Let's begin!)</p>
  <p class="mt-2 text-sm text-slate-600">
    Lessons are AI-drafted and cross-checked by a second model, not yet by a native speaker. Only
    lessons that differ from that are flagged below.
  </p>

  {#each data.tiers as tier}
    <section class="mt-8">
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold text-slate-700">{tier.tier}</h2>
        {#if tier.assessmentId}
          <a href="/assess/{tier.assessmentId}" class="rounded-md border border-teal-700 px-3 py-1 text-sm font-semibold text-teal-700 hover:bg-teal-50">{tier.tier} checkpoint</a>
        {/if}
      </div>
      {#each tier.modules as mod}
        <div class="mt-4 rounded-xl bg-white p-6 shadow-md">
          <h3 class="text-lg font-semibold text-slate-700">{mod.title}</h3>
          {#if mod.description}<p class="mt-1 text-sm text-slate-600">{mod.description}</p>{/if}
          <ul class="mt-3 divide-y divide-slate-100">
            {#each mod.lessons as lesson}
              <li class="flex items-center justify-between gap-3 py-3">
                <span>
                  <a href="/learn/{lesson.id}" class="text-teal-700 hover:underline">{lesson.title}</a>
                  {#if lesson.progress === 'completed'}<span class="ml-1 text-emerald-600" title="completed">✓<span class="sr-only">completed</span></span>
                  {:else if lesson.progress === 'in_progress'}<span class="ml-1 text-amber-500" title="in progress">…<span class="sr-only">in progress</span></span>{/if}
                </span>
                {#if lesson.status !== 'reviewed'}
                  <span class="rounded-full px-2 py-0.5 text-xs {statusLabel[lesson.status].cls}"
                    >{statusLabel[lesson.status].text}</span
                  >
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </section>
  {:else}
    <p class="mt-8 text-slate-500">No content imported yet.</p>
  {/each}
</main>
