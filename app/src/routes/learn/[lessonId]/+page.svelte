<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  import ExerciseHost from '$lib/engine/ExerciseHost.svelte';
  import FeedbackForm from '$lib/engine/FeedbackForm.svelte';
  import Blocks from '$lib/content/Blocks.svelte';
  import Endings from '$lib/content/Endings.svelte';
  import type { AnswerClass } from '$lib/engine/validate';
  import KeyboardSwitch from '$lib/word/KeyboardSwitch.svelte';
  import { lessonCounter } from '$lib/analytics';
  import { sendAnswer, type AnswerEvent } from '$lib/engine/send-answer';
  import { addGuestEvent, guestEvents } from '$lib/guest-progress';

  let { data } = $props();
  const description = $derived(
    data.lesson.objectives[0] ?? `${data.lesson.title}: a free ${data.module.tier} Hungarian lesson.`
  );

  // Derived, so moving to another lesson starts a new count.
  const count = $derived(lessonCounter(data.lesson.id, data.exercises.length));

  // What a visitor has answered on this device. Signed-in progress lives on the server.
  let done = $state(new Set<string>());
  let invite = $state(false);
  const INVITED = 'lh.guest.invited';
  $effect(() => {
    data.lesson.id; // another lesson starts without the invitation
    done = new Set(data.user ? [] : guestEvents().map((e) => e.exerciseId));
    invite = false;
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
  const statusLabel: Record<string, { text: string; cls: string }> = {
    draft: { text: 'draft', cls: 'bg-amber-100 text-amber-800' },
    reviewed: { text: 'AI-drafted, provisional', cls: 'bg-sky-100 text-sky-800' },
    community_verified: { text: 'community-verified', cls: 'bg-emerald-100 text-emerald-800' },
    native_verified: { text: 'verified by a native speaker', cls: 'bg-emerald-100 text-emerald-800' }
  };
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
    inLanguage: 'en',
    isAccessibleForFree: true
  }}
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <nav aria-label="Breadcrumb" class="text-sm text-slate-600">
    <ol class="flex flex-wrap items-center gap-x-2">
      <li><a href="/learn" class="text-teal-700 hover:underline">Curriculum</a></li>
      <li><span aria-hidden="true" class="mr-2">/</span><a href="/learn#{data.module.tier}" class="text-teal-700 hover:underline">{data.module.tier}</a></li>
      <li><span aria-hidden="true" class="mr-2">/</span>{data.module.title}</li>
    </ol>
  </nav>
  <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
    <h1 class="text-2xl font-bold text-teal-700"><Endings text={data.lesson.title} /></h1>
    <span class="rounded-full px-2 py-0.5 text-xs {statusLabel[data.lesson.status].cls}"
      >{statusLabel[data.lesson.status].text}</span
    >
    {#if data.lesson.minutes}<span class="text-sm text-slate-600">about {data.lesson.minutes} min</span>{/if}
  </div>

  {#if data.lesson.status === 'native_verified'}
    <p class="mt-2 text-sm text-slate-600" data-testid="covers">
      Covers every Hungarian sentence and exercise on this page; single words quoted in the explanations are not included.
      <a href="/about#verified" class="text-teal-700 underline">What this means</a>
    </p>
  {/if}

  {#if !data.user}
    <p class="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
      You are not signed in, so your answers are kept on this device only.
      <a href="/signup" class="font-semibold underline">Create a free account</a> or
      <a href="/login" class="font-semibold underline">sign in</a>.
    </p>
  {/if}

  {#if data.lesson.objectives.length > 0}
    <ul class="mt-2 list-inside list-disc text-sm text-slate-600">
      {#each data.lesson.objectives as objective}<li><Endings text={objective} /></li>{/each}
    </ul>
  {/if}

  {#if data.grammar.length > 0}
    <p class="mt-3 flex flex-wrap items-center gap-x-4 text-sm" data-testid="grammar-links">
      <span class="text-text-muted">Grammar:</span>
      {#each data.grammar as topic (topic.id)}
        <a href="/grammar/{topic.id}" class="inline-flex min-h-11 items-center font-semibold text-action underline"><Endings text={topic.title} /></a>
      {/each}
    </p>
  {/if}

  <div class="mt-4"><KeyboardSwitch /></div>

  <div class="mt-2 space-y-4 rounded-xl bg-white p-4 shadow-md md:p-6">
    <Blocks blocks={data.blocks} />
  </div>

  {#if data.exercises.length > 0}
    <h2 class="mt-8 text-lg font-semibold text-slate-700">Practice</h2>
    <div class="mt-3 space-y-4">
      <!-- keyed by id: exercises must be destroyed/recreated across client-side
           navigations, or stale component instances crash on the next lesson's
           payloads (found via prev/next navigation, 2026-07-05) -->
      {#each data.exercises as exercise (exercise.id)}
        <ExerciseHost {exercise} done={done.has(exercise.id)} explain={data.explain} onResult={record} />
      {/each}
    </div>
  {/if}

  <!-- always in the page, so that screen readers hear the line when it appears -->
  <div role="status">
    {#if invite && !data.user}
      <p class="mt-4 flex items-center justify-between gap-3 rounded-md border border-action-line bg-action-tint px-4 py-2 text-sm text-text-strong" data-testid="invite">
        <a href="/signup" class="font-semibold text-action-hover underline">Create a free account to keep your progress on every device.</a>
        <button onclick={() => (invite = false)} aria-label="Dismiss" class="min-h-11 min-w-11 shrink-0 rounded-md text-lg text-text-muted hover:bg-card">×</button>
      </p>
    {/if}
  </div>

  <nav aria-label="Lessons" class="mt-8 flex items-center justify-between gap-4">
    {#if data.prev}
      <a href="/learn/{data.prev.id}" class="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50" data-testid="prev-lesson"
        >&larr; {data.prev.title}</a
      >
    {:else}<span></span>{/if}
    {#if data.next}
      <a href="/learn/{data.next.id}" class="rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800" data-testid="next-lesson"
        >{data.next.title} &rarr;</a
      >
    {:else}
      <a href="/learn" class="rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800" data-testid="next-lesson"
        >Back to curriculum &rarr;</a
      >
    {/if}
  </nav>

  <FeedbackForm lessonId={data.lesson.id} />

  {#if data.lesson.sources.length > 0}
    <footer class="mt-8 border-t border-slate-200 pt-4">
      <h3 class="text-xs font-semibold uppercase tracking-wide text-slate-600">Sources</h3>
      <ul class="mt-1 text-xs text-slate-600">
        {#each data.lesson.sources as source}<li>{source}</li>{/each}
      </ul>
    </footer>
  {/if}
</main>
