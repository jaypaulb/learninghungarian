<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { page } from '$app/state';
  import InEnglish from '#lib/content/InEnglish.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  let { data } = $props();
  const statusLabel: Record<string, { text: string; cls: string }> = {
    draft: { text: /* i18n */ 'draft', cls: 'bg-warning-tint text-warning-strong' },
    reviewed: { text: /* i18n */ 'AI-drafted, provisional', cls: 'bg-info-tint text-info-strong' },
    community_verified: { text: /* i18n */ 'community-verified', cls: 'bg-success-tint text-success-strong' },
    native_verified: { text: /* i18n */ 'verified by a native speaker', cls: 'bg-success-tint text-success-strong' }
  };
</script>

<Meta
  title="{$t('Curriculum')} · Magyarul"
  description={$t('Every lesson of the free Hungarian course, with a checkpoint for each level from A1 to B2.')}
  path="/learn"
  jsonLd={{
    '@type': 'Course',
    name: 'Magyarul: Hungarian from zero to B2',
    description: 'A free Hungarian course from the alphabet to B2: short lessons, audio, exercises and spaced repetition.',
    inLanguage: 'en',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR', category: 'Free' },
    provider: { '@type': 'Organization', name: 'Magyarul', url: page.url.origin }
  }}
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">{$t('Curriculum')}</h1>
  <p class="mt-1 text-text-muted">{$t('Zero to B2, one tier at a time.')} <span lang="hu">Kezdjük!</span> ({$t("Let's begin!")})</p>
  <p class="mt-2 text-sm text-text-muted">
    {$t(
      'Lessons are AI-drafted and cross-checked by a second model. Only lessons that differ from that, for example because a native speaker has verified them, are flagged below.'
    )}
  </p>

  <p class="mt-3 text-sm text-text">
    {$t('Not starting from zero?')}
    {#if data.placement}<a href="/placement" class="font-semibold text-action underline">{$t('Take the placement test')}</a>{$t(', or see')}{:else}{$t('See')}{/if}
    <a href="/can-do" class="font-semibold text-action underline">{$t('what you can do at each level')}</a>.
  </p>

  {#each data.tiers as tier}
    {const all = $derived(tier.modules.flatMap((m) => m.lessons))}
    {const done = $derived(all.filter((l) => l.progress === 'completed').length)}
    <section class="mt-8 scroll-mt-4" id={tier.tier}>
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold text-text">{tier.tier}</h2>
        {#if tier.assessmentId}
          <a href="/assess/{tier.assessmentId}" class="rounded-md border border-action px-3 py-1 text-sm font-semibold text-action hover:bg-action-tint">{$t('{level} checkpoint', { level: tier.tier })}</a>
        {/if}
      </div>
      {#if data.user}
        <div class="mt-2 flex items-center gap-3 text-sm text-text-muted">
          <progress
            class="h-2 flex-1 appearance-none overflow-hidden rounded-full border-0 bg-line [&::-moz-progress-bar]:bg-action [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-action"
            value={done}
            max={all.length}
            aria-label={$t('{level} lessons completed', { level: tier.tier })}
          ></progress>
          <span>{$t('{done}/{total} lessons done', { done, total: all.length })}</span>
        </div>
      {/if}
      {#each tier.modules as mod}
        <div class="mt-4 rounded-xl bg-card p-6 shadow-md">
          <h3 lang={$t.of(mod.textLang)} class="text-lg font-semibold text-text">{mod.title}</h3>
          {#if !mod.textLang || (mod.description && !mod.description.textLang) || mod.lessons.some((l) => !l.textLang)}<InEnglish />{/if}
          {#if mod.description}<p lang={$t.of(mod.description.textLang)} class="mt-1 text-sm text-text-muted">{mod.description.text}</p>{/if}
          <ul class="mt-3 divide-y divide-panel-muted">
            {#each mod.lessons as lesson}
              <li class="flex items-center justify-between gap-3 py-3">
                <span>
                  <a href="/learn/{lesson.id}" lang={$t.of(lesson.textLang)} class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action hover:underline">{lesson.title}</a>
                  {#if lesson.progress === 'completed'}<span class="ml-1 text-success" title={$t('completed')}>✓<span class="sr-only">{$t('completed')}</span></span>
                  {:else if lesson.progress === 'in_progress'}<span class="ml-1 text-warning-strong" title={$t('in progress')}>…<span class="sr-only">{$t('in progress')}</span></span>{/if}
                </span>
                <span class="flex shrink-0 items-center gap-2 text-xs text-text-muted">
                  {#if lesson.status !== 'reviewed'}
                    <span class="rounded-full px-2 py-0.5 {statusLabel[lesson.status].cls}"
                      >{$t(statusLabel[lesson.status].text)}</span
                    >
                  {/if}
                  {#if lesson.estimatedMinutes}<span>{$t('{n} min', { n: lesson.estimatedMinutes })}</span>{/if}
                </span>
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </section>
  {:else}
    <p class="mt-8 text-text-muted">{$t('No content imported yet.')}</p>
  {/each}
</main>
