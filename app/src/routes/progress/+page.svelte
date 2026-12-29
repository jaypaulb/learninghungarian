<script lang="ts">
  import HabitLine from '#lib/habit/HabitLine.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  let { data } = $props();
  const p = $derived(data.progress);
  const numbers = $derived([
    ['Words you know', p.words.known],
    ['Words you are learning', p.words.learning],
    ['Stories read', p.stories],
    ['Minutes this week', p.minutes.week],
    ['Minutes in total', p.minutes.total]
  ] as const);
</script>

<Meta title="Your progress · Magyarul" description="What you have learned on Magyarul." path="/progress" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Your progress</h1>
  <div class="mt-2"><HabitLine lastSeven={p.lastSeven} run={p.run} /></div>

  <dl class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
    {#each numbers as [label, value] (label)}
      <div class="rounded-xl bg-card p-4 shadow-md">
        <dt class="text-sm text-text-muted">{label}</dt>
        <dd class="text-2xl font-bold tabular-nums text-text-strong" data-testid="progress-{label.toLowerCase().replaceAll(' ', '-')}">{value}</dd>
      </div>
    {/each}
  </dl>

  <section class="mt-6 rounded-xl bg-card p-6 shadow-md" data-testid="progress-lessons">
    <h2 class="text-lg font-semibold text-text-strong">Lessons completed</h2>
    <dl class="mt-3 divide-y divide-line">
      {#each p.levels as l (l.level)}
        <div class="flex justify-between gap-4 py-2 text-text">
          <dt>{l.level}</dt>
          <dd class="tabular-nums">{l.done} of {l.of}</dd>
        </div>
      {/each}
    </dl>
  </section>

  <section class="mt-6 rounded-xl bg-card p-6 shadow-md">
    <h2 class="text-lg font-semibold text-text-strong">Grammar points</h2>
    {#if p.weakest.length}
      <h3 class="mt-3 text-sm font-semibold text-text-muted">Worth practising</h3>
      <ul class="mt-1" data-testid="weakest">
        {#each p.weakest as point (point.name)}
          <li>
            {#if point.href}<a href={point.href} class="inline-block py-2 font-semibold text-action underline">{point.name}: drill</a>
            {:else}<span class="inline-block py-2 text-text">{point.name}</span>{/if}
          </li>
        {/each}
      </ul>
      {#if p.strongest.length}
        <h3 class="mt-4 text-sm font-semibold text-text-muted">Strongest</h3>
        <ul class="mt-1 text-text" data-testid="strongest">
          {#each p.strongest as point (point.name)}<li class="py-1">{point.name}</li>{/each}
        </ul>
      {/if}
    {:else}
      <p class="mt-2 text-sm text-text-muted">A grammar point shows here once you have answered five questions on it.</p>
    {/if}
  </section>

  <section class="mt-6 rounded-xl bg-card p-6 shadow-md" data-testid="progress-can-do">
    <h2 class="text-lg font-semibold text-text-strong">What you can do</h2>
    {#each p.canDo as level (level.level)}
      <h3 class="mt-3 text-sm font-semibold text-text-muted">{level.level}</h3>
      <ul class="mt-1 list-disc space-y-1 pl-5 text-text">
        {#each level.statements as statement (statement)}<li>{statement}</li>{/each}
      </ul>
    {:else}
      <p class="mt-2 text-sm text-text-muted">You have ticked no statements yet.</p>
    {/each}
    <p class="mt-3"><a href="/can-do" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-sm font-semibold text-action underline">The list of statements</a></p>
  </section>
</main>
