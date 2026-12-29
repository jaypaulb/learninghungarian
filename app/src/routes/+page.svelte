<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import HabitToday from '#lib/habit/HabitToday.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import TodaySession from '#lib/session/TodaySession.svelte';
  let { data } = $props();
</script>

<Meta
  title={$t('Magyarul: learn Hungarian, free, zero to B2')}
  description={$t('Free Hungarian course from zero to B2: structured lessons, spaced repetition, audio on every example, speaking practice and an AI tutor.')}
  path="/"
/>

{#snippet action({ action, course }: { action: string; course?: { text: string; lang?: string } })}
  {const at = $derived(course ? action.indexOf(course.text) : -1)}
  {#if course && at >= 0}{action.slice(0, at)}<span lang={$t.of(course.lang)}>{course.text}</span>{action.slice(at + course.text.length)}{:else}{action}{/if}
{/snippet}

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8 md:py-12">
  {#if data.today}
    {const { cards, steps, minutes, completed, total, doneFrom } = $derived(data.today)}
    <h1 class="text-3xl font-bold tracking-tight text-action"><span lang="hu">Szia!</span> {$t('Welcome back.')}</h1>
    {#if data.pace}
      <p class="mt-2 text-sm"><a href="/exams/plan" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline" data-testid="pace">{data.pace}</a></p>
    {/if}
    {#if data.latestRelease !== null}
      <p class="mt-2 text-sm"><a href="/changelog#release-{data.latestRelease}" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{$t("What's new")}</a></p>
    {/if}
    {#if data.habit}<HabitToday habit={data.habit} />{/if}
    {#if data.user && steps.length}<TodaySession userId={data.user.id} {steps} {minutes} />{/if}
    <section class="mt-6 rounded-xl bg-card p-6 shadow-md" aria-label={steps.length ? $t('Or do one thing') : $t('Next up')} data-testid="momentum">
      {#if completed >= total}
        <p class="mb-4 text-base font-semibold text-success">
          {$t('Every published lesson completed.')} <span lang="hu">Szép munka!</span> ({$t('Nice work!')}) 🎉
        </p>
      {:else if doneFrom}
        <p class="mb-4 text-base font-semibold text-success">
          {$t('Every lesson from {level} on completed.', { level: doneFrom })} <span lang="hu">Szép munka!</span> ({$t('Nice work!')}) 🎉
        </p>
      {/if}
      {#if steps.length}<h2 class="mb-4 text-lg font-semibold text-text-strong">{$t('Or do one thing')}</h2>{/if}
      <ol class="divide-y divide-line">
        {#each cards as card, i (card.id)}
          <li class="py-5 first:pt-0" data-testid="card-{card.id}">
            <h3 class="text-sm font-semibold text-text-muted">{card.title}</h3>
            <a
              href={card.href}
              class="mt-2 inline-block rounded-md border border-action font-semibold {i === 0 && !steps.length
                ? 'bg-action px-5 py-3 text-base text-on-action hover:bg-action-hover'
                : 'px-4 py-2.5 text-sm text-action hover:bg-action-tint'}"
              data-testid={card.id === 'lesson' ? 'continue' : undefined}>{@render action(card)} &rarr;</a
            >
          </li>
        {/each}
      </ol>
      <div class="flex flex-wrap gap-2 text-sm">
        <span class="rounded-full bg-success-tint px-3 py-1 text-success-strong">{$t('{done}/{total} lessons done', { done: completed, total })}</span>
        {#if !cards.some((card) => card.id === 'review')}
          <span class="rounded-full bg-line px-3 py-1 text-text-muted">{$t('review queue clear')}</span>
        {/if}
      </div>
    </section>
  {:else}
    <h1 class="max-w-xl text-4xl font-bold leading-tight tracking-tight text-action md:text-5xl">
      {$t('Hungarian, from zero to B2. Free.')}
    </h1>
    <p class="mt-4 max-w-xl text-lg text-text">
      {$t(
        'A complete course you can finish in your evenings: short lessons, a word you can hear on every line, spaced repetition that brings words back just before you forget them, and a tutor for the questions lessons don’t answer.'
      )}
    </p>
    <p class="mt-6">
      <a
        href="/signup"
        class="inline-block rounded-md bg-action px-6 py-3 text-base font-semibold text-on-action hover:bg-action-hover"
        >{$t('Create a free account')} &rarr;</a
      >
      <a href="/learn" class="max-md:inline-flex max-md:min-h-11 max-md:items-center ml-3 text-sm font-semibold text-action hover:underline">{$t('or look around first')}</a>
    </p>
    {#if data.placement}
      <p class="mt-3 text-sm text-text">
        {$t('Already know some Hungarian?')} <a href="/placement" class="font-semibold text-action underline">{$t('Take the placement test')}</a>.
      </p>
    {/if}
    <ul class="mt-10 max-w-xl space-y-4 text-text">
      <li><strong class="text-text-strong">{$t('All four skills.')}</strong> {$t('Reading, writing, listening and speaking, with feedback that tells you why an answer missed (“right word, check the accents”).')}</li>
      <li><strong class="text-text-strong">{$t('Honest labels.')}</strong> {$t('Every lesson says how it was checked. Unless it says a native speaker has verified it, that means drafted by AI and cross-checked by a second model.')}</li>
      <li><strong class="text-text-strong">{$t('Built to reach B2.')}</strong> {$t('The path runs from the alphabet to B2, one of the levels of the ECL language exam.')}</li>
    </ul>
  {/if}
</main>
