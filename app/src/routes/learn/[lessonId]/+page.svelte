<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import Meta from '#lib/seo/Meta.svelte';
  import ExerciseHost from '#lib/engine/ExerciseHost.svelte';
  import StatusBadge from '#lib/content/StatusBadge.svelte';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import PrintButton from '#lib/content/PrintButton.svelte';
  import Worksheet from '#lib/content/Worksheet.svelte';
  import Blocks from '#lib/content/Blocks.svelte';
  import InEnglish from '#lib/content/InEnglish.svelte';
  import Endings from '#lib/content/Endings.svelte';
  import type { AnswerClass } from '#lib/engine/validate.ts';
  import KeyboardSwitch from '#lib/word/KeyboardSwitch.svelte';
  import { lessonCounter } from '#lib/analytics.ts';
  import SaveOffline from '#lib/offline/SaveOffline.svelte';
  import { sendAnswer, type AnswerEvent } from '#lib/engine/send-answer.ts';
  import { addGuestEvent, guestEvents } from '#lib/guest-progress.ts';

  let { data } = $props();
  const description = $derived(
    data.lesson.objectives[0] ?? $t('{title}: a free {level} Hungarian lesson.', { title: data.lesson.title, level: data.module.tier })
  );

  // Derived, so moving to another lesson starts a new count.
  const count = $derived(lessonCounter(data.lesson.id, data.exercises.length));

  // What a visitor has answered on this device. Signed-in progress lives on the server.
  let done = $state(new Set<string>());
  let invite = $state(false);
  const INVITED = 'lh.guest.invited';
  $effect(() => {
    data.lesson.id; // another lesson starts without the invitation
    before = done = new Set(data.user ? [] : guestEvents().map((e) => e.exerciseId));
    invite = false;
  });

  // Where to go on: the first exercise not answered when the page was opened, in a lesson begun but not
  // finished. It stays where it is while the learner answers.
  let before = $state.raw(new Set<string>());
  const resume = $derived.by(() => {
    const answered = data.user ? new Set(data.answered) : before;
    const next = data.exercises.findIndex((e) => !answered.has(e.id));
    return next >= 0 && data.exercises.some((e) => answered.has(e.id)) ? next : -1;
  });
  // `?from=next` goes straight there. Not on the way back, nor for a link to a part of the page.
  afterNavigate(async ({ type, to }) => {
    if (type === 'popstate' || to?.url.hash || to?.url.searchParams.get('from') !== 'next') return;
    await tick(); // a visitor's answers are read after the page is there
    document.getElementById('continue')?.focus();
    document.getElementById('continue')?.scrollIntoView();
  });

  // Fire-and-forget attempt recording; the UI never blocks on it.
  function record(exerciseId: string, result: AnswerClass, event: AnswerEvent) {
    count(exerciseId);
    if (data.user) return sendAnswer('/api/attempts', { exerciseId, result, ...event });
    addGuestEvent({ exerciseId, result, ...event });
    done = new Set([...done, exerciseId]);
    // speaking needs an account, so it cannot be what keeps a visitor from finishing
    const complete = data.exercises.every((e) => e.type === 'speaking' || done.has(e.id));
    if (complete) inviteOnce();
  }

  function inviteOnce() {
    try {
      if (sessionStorage.getItem(INVITED)) return;
      sessionStorage.setItem(INVITED, '1');
      invite = true;
    } catch {
      // storage is blocked: no progress is kept either, so there is nothing to invite for
    }
  }
</script>

<Meta
  title="{data.lesson.title} · Magyarul"
  {description}
  path="/learn/{data.lesson.id}"
  jsonLd={{
    '@type': 'LearningResource',
    name: data.lesson.title,
    description,
    educationalLevel: data.module.tier,
    timeRequired: data.lesson.minutes ? `PT${data.lesson.minutes}M` : undefined,
    inLanguage: $t.own && data.translated ? $t.lang : 'en',
    isAccessibleForFree: true
  }}
/>

<main class="worksheet mx-auto max-w-3xl px-4 py-8 md:px-8">
  <nav aria-label={$t('Breadcrumb')} class="text-sm text-text-muted">
    <ol class="flex flex-wrap items-center gap-x-2">
      <li><a href="/learn" class="text-action hover:underline">{$t('Curriculum')}</a></li>
      <li><span aria-hidden="true" class="mr-2">/</span><a href="/learn#{data.module.tier}" class="text-action hover:underline">{data.module.tier}</a></li>
      <li><span aria-hidden="true" class="mr-2">/</span><span lang={$t.of(data.module.titleLang)}>{data.module.title}</span></li>
    </ol>
  </nav>
  <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
    <h1 class="text-2xl font-bold text-action"><Endings text={data.lesson.title} lang={$t.of(data.lesson.titleLang)} /></h1>
    <PrintButton />
    <StatusBadge status={data.lesson.status} />
    {#if data.lesson.minutes}<span class="text-sm text-text-muted">{$t('about {n} min', { n: data.lesson.minutes })}</span>{/if}
  </div>

  {#if data.lesson.status === 'native_verified'}
    <p class="mt-2 text-sm text-text-muted" data-testid="covers">
      {$t('Covers every Hungarian sentence and exercise on this page; single words quoted in the explanations are not included.')}
      <a href="/about#verified" class="text-action underline">{$t('What this means')}</a>
    </p>
  {/if}

  {#if !data.user}
    <p class="print:hidden mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-heading ring-1 ring-warning-line">
      {$t('You are not signed in, so your answers are kept on this device only.')}
      <a href="/signup" class="font-semibold underline">{$t('Create a free account')}</a> {$t('or')}
      <a href="/login" class="font-semibold underline">{$t('sign in')}</a>.
    </p>
  {/if}

  <InEnglish textLang={data.lesson.objectives.length ? data.lesson.titleLang && data.lesson.objectivesLang : data.lesson.titleLang} />
  {#if data.lesson.objectives.length > 0}
    <ul lang={$t.of(data.lesson.objectivesLang)} class="mt-2 list-inside list-disc text-sm text-text-muted">
      {#each data.lesson.objectives as objective}<li><Endings text={objective} /></li>{/each}
    </ul>
  {/if}

  {#key data.lesson.id}
    <SaveOffline path="/learn/{data.lesson.id}" title={data.lesson.title} titleLang={data.lesson.titleLang} {...data.offline} />
  {/key}

  {#if data.grammar.length > 0}
    <p class="print:hidden mt-3 flex flex-wrap items-center gap-x-4 text-sm" data-testid="grammar-links">
      <span class="text-text-muted">{$t('Grammar:')}</span>
      {#each data.grammar as topic (topic.id)}
        <a href="/grammar/{topic.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline"><Endings text={topic.title} lang={$t.of()} /></a>
      {/each}
    </p>
  {/if}

  {#if resume >= 0}
    <p class="print:hidden mt-3">
      <a href="#continue" class="inline-flex min-h-11 items-center text-sm font-semibold text-action underline" data-testid="resume"
        >{$t('Continue from exercise {n} of {total}', { n: resume + 1, total: data.exercises.length })}</a
      >
    </p>
  {/if}

  <div class="mt-4 print:hidden"><KeyboardSwitch /></div>

  <div class="mt-2 space-y-4 rounded-xl bg-card p-4 shadow-md md:p-6">
    <Blocks blocks={data.blocks} />
  </div>

  {#if data.exercises.length > 0}
    <h2 class="print:hidden mt-8 text-lg font-semibold text-text">{$t('Practice')}</h2>
    <div class="print:hidden mt-3 space-y-4">
      <!-- keyed by id: exercises must be destroyed/recreated across client-side
           navigations, or stale component instances crash on the next lesson's
           payloads (found via prev/next navigation, 2026-07-05) -->
      {#each data.exercises as exercise, i (exercise.id)}
        {#if i === resume}
          <p id="continue" tabindex="-1" class="flex scroll-mt-4 flex-wrap items-center gap-x-4 text-sm font-semibold text-text-strong">
            {$t('Continue from exercise {n} of {total}', { n: i + 1, total: data.exercises.length })}
            <a href="#main" class="inline-flex min-h-11 items-center text-action underline">{$t('To the top of the lesson')}</a>
          </p>
        {/if}
        <div id={exercise.id} class="scroll-mt-4">
          <ExerciseHost {exercise} done={done.has(exercise.id)} explain={data.explain} onResult={record} />
        </div>
      {/each}
    </div>
  {/if}

  <!-- always in the page, so that screen readers hear the line when it appears -->
  <div class="print:hidden" role="status">
    {#if invite && !data.user}
      <p class="mt-4 flex items-center justify-between gap-3 rounded-md border border-action-line bg-action-tint px-4 py-2 text-sm text-text-strong" data-testid="invite">
        <a href="/signup" class="font-semibold text-action-hover underline">{$t('Create a free account to keep your progress on every device.')}</a>
        <button onclick={() => (invite = false)} aria-label={$t('Dismiss')} class="min-h-11 min-w-11 shrink-0 rounded-md text-lg text-text-muted hover:bg-card">×</button>
      </p>
    {/if}
  </div>

  {#if data.keepGoing.length > 0}
    <section aria-labelledby="keep-going" class="print:hidden mt-8" data-testid="keep-going">
      <h2 id="keep-going" class="text-lg font-semibold text-text-strong">{$t('Keep going')}</h2>
      <ul class="mt-3 grid gap-4 sm:grid-cols-2">
        {#each data.keepGoing as card (card.title)}
          <li class="rounded-xl bg-card p-4 shadow-md">
            <h3 class="font-semibold text-text-strong">{$t(card.title)}</h3>
            <p class="mt-1 text-sm text-text-muted">{$t(card.about)}</p>
            <ul class="mt-1">
              {#each card.items as item (item.href)}
                <li>
                  <a href={item.href} class="inline-flex min-h-11 flex-wrap items-center gap-x-2 py-1 font-semibold text-action underline">
                    {#if item.titleEn}
                      <span lang="hu">{item.title}</span> <span lang="en" class="text-sm font-normal text-text-muted">{item.titleEn}</span>
                    {:else}<Endings text={item.title} lang={$t.of()} />{/if}
                  </a>
                </li>
              {/each}
            </ul>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <nav aria-label={$t('Lessons')} class="mt-8 flex items-center justify-between gap-4">
    {#if data.prev}
      <a href="/learn/{data.prev.id}" class="rounded-md border border-field-line px-4 py-2 text-sm text-text-muted hover:bg-panel" data-testid="prev-lesson"
        >&larr; <span lang={$t.of(data.prev.titleLang)}>{data.prev.title}</span></a
      >
    {:else}<span></span>{/if}
    {#if data.next}
      <a href="/learn/{data.next.id}" class="rounded-md bg-action px-4 py-2 text-sm font-semibold text-on-action hover:bg-action-hover" data-testid="next-lesson"
        ><span lang={$t.of(data.next.titleLang)}>{data.next.title}</span> &rarr;</a
      >
    {:else}
      <a href="/learn" class="rounded-md bg-action px-4 py-2 text-sm font-semibold text-on-action hover:bg-action-hover" data-testid="next-lesson"
        >{$t('Back to curriculum')} &rarr;</a
      >
    {/if}
  </nav>

  <div class="print:hidden"><FeedbackForm lessonId={data.lesson.id} /></div>

  {#if data.lesson.sources.length > 0}
    <footer class="mt-8 border-t border-panel-line pt-4">
      <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">{$t('Sources')}</h3>
      <ul lang={$t.of()} class="mt-1 text-xs text-text-muted">
        {#each data.lesson.sources as source}<li>{source}</li>{/each}
      </ul>
    </footer>
  {/if}
  <Worksheet path="/learn/{data.lesson.id}" exercises={data.exercises} />
</main>
