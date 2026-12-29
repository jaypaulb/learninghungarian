<script lang="ts">
  import HabitToday from '$lib/habit/HabitToday.svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import TodaySession from '$lib/session/TodaySession.svelte';
  let { data } = $props();
</script>

<Meta
  title="Magyarul: learn Hungarian, free, zero to B2"
  description="Free Hungarian course from zero to B2: structured lessons, spaced repetition, audio on every example, speaking practice and an AI tutor."
  path="/"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8 md:py-12">
  {#if data.today}
    {@const { cards, steps, minutes, completed, total, doneFrom } = data.today}
    <h1 class="text-3xl font-bold tracking-tight text-action">Szia! Welcome back.</h1>
    {#if data.pace}
      <p class="mt-2 text-sm"><a href="/exams/plan" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline" data-testid="pace">{data.pace}</a></p>
    {/if}
    {#if data.latestRelease !== null}
      <p class="mt-2 text-sm"><a href="/changelog#release-{data.latestRelease}" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">What's new</a></p>
    {/if}
    {#if data.habit}<HabitToday habit={data.habit} />{/if}
    {#if data.user && steps.length}<TodaySession userId={data.user.id} {steps} {minutes} />{/if}
    <section class="mt-6 rounded-xl bg-card p-6 shadow-md" aria-label={steps.length ? 'Or do one thing' : 'Next up'} data-testid="momentum">
      {#if completed >= total}
        <p class="mb-4 text-base font-semibold text-success">
          Every published lesson completed. <span lang="hu">Szép munka!</span> (Nice work!) 🎉
        </p>
      {:else if doneFrom}
        <p class="mb-4 text-base font-semibold text-success">
          Every lesson from {doneFrom} on completed. <span lang="hu">Szép munka!</span> (Nice work!) 🎉
        </p>
      {/if}
      {#if steps.length}<h2 class="mb-4 text-lg font-semibold text-text-strong">Or do one thing</h2>{/if}
      <ol class="divide-y divide-line">
        {#each cards as card, i (card.id)}
          <li class="py-5 first:pt-0" data-testid="card-{card.id}">
            <h3 class="text-sm font-semibold text-text-muted">{card.title}</h3>
            <a
              href={card.href}
              class="mt-2 inline-block rounded-md border border-action font-semibold {i === 0 && !steps.length
                ? 'bg-action px-5 py-3 text-base text-on-action hover:bg-action-hover'
                : 'px-4 py-2.5 text-sm text-action hover:bg-action-tint'}"
              data-testid={card.id === 'lesson' ? 'continue' : undefined}>{card.action} &rarr;</a
            >
          </li>
        {/each}
      </ol>
      <div class="flex flex-wrap gap-2 text-sm">
        <span class="rounded-full bg-success-tint px-3 py-1 text-success-strong">{completed}/{total} lessons done</span>
        {#if !cards.some((card) => card.id === 'review')}
          <span class="rounded-full bg-line px-3 py-1 text-text-muted">review queue clear</span>
        {/if}
      </div>
    </section>
  {:else}
    <h1 class="max-w-xl text-4xl font-bold leading-tight tracking-tight text-action md:text-5xl">
      Hungarian, from zero to B2. Free.
    </h1>
    <p class="mt-4 max-w-xl text-lg text-text">
      A complete course you can finish in your evenings: short lessons, a word you can hear on every
      line, spaced repetition that brings words back just before you forget them, and a tutor for
      the questions lessons don’t answer.
    </p>
    <p class="mt-6">
      <a
        href="/signup"
        class="inline-block rounded-md bg-action px-6 py-3 text-base font-semibold text-on-action hover:bg-action-hover"
        >Create a free account &rarr;</a
      >
      <a href="/learn" class="max-md:inline-flex max-md:min-h-11 max-md:items-center ml-3 text-sm font-semibold text-action hover:underline">or look around first</a>
    </p>
    {#if data.placement}
      <p class="mt-3 text-sm text-text">
        Already know some Hungarian? <a href="/placement" class="font-semibold text-action underline">Take the placement test</a>.
      </p>
    {/if}
    <ul class="mt-10 max-w-xl space-y-4 text-text">
      <li><strong class="text-text-strong">All four skills.</strong> Reading, writing, listening and speaking, with feedback that tells you why an answer missed (“right word, check the accents”).</li>
      <li><strong class="text-text-strong">Honest labels.</strong> Every lesson says how it was checked. Unless it says a native speaker has verified it, that means drafted by AI and cross-checked by a second model.</li>
      <li><strong class="text-text-strong">Built to reach B2.</strong> The path runs from the alphabet to B2, one of the levels of the ECL language exam.</li>
    </ul>
  {/if}
</main>
