<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  import ExerciseHost from '$lib/engine/ExerciseHost.svelte';
  import FeedbackForm from '$lib/engine/FeedbackForm.svelte';
  import AudioButton from '$lib/engine/components/AudioButton.svelte';
  import type { AnswerClass } from '$lib/engine/validate';
  import HuText from '$lib/word/HuText.svelte';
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
    community_verified: { text: 'community-verified', cls: 'bg-emerald-100 text-emerald-800' }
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
    <h1 class="text-2xl font-bold text-teal-700">{data.lesson.title}</h1>
    <span class="rounded-full px-2 py-0.5 text-xs {statusLabel[data.lesson.status].cls}"
      >{statusLabel[data.lesson.status].text}</span
    >
    {#if data.lesson.minutes}<span class="text-sm text-slate-600">about {data.lesson.minutes} min</span>{/if}
  </div>

  {#if !data.user}
    <p class="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
      You are not signed in, so your answers are kept on this device only.
      <a href="/signup" class="font-semibold underline">Create a free account</a> or
      <a href="/login" class="font-semibold underline">sign in</a>.
    </p>
  {/if}

  {#if data.lesson.objectives.length > 0}
    <ul class="mt-2 list-inside list-disc text-sm text-slate-600">
      {#each data.lesson.objectives as objective}<li>{objective}</li>{/each}
    </ul>
  {/if}

  <div class="mt-4"><KeyboardSwitch /></div>

  <div class="mt-2 space-y-4 rounded-xl bg-white p-4 shadow-md md:p-6">
    {#each data.blocks as block}
      {#if block.type === 'prose'}
        <p class="text-base leading-relaxed text-slate-700">{(block.payload as { text: string }).text}</p>
      {:else if block.type === 'example'}
        {@const ex = block.payload as { hungarian: string; english: string; audioUrl?: string }}
        <div class="flex items-start gap-3 rounded-md bg-slate-50 p-3">
          {#if ex.audioUrl}<AudioButton src={ex.audioUrl} label="Hear it spoken" />{/if}
          <div>
            <p class="font-semibold text-slate-700" lang="hu"><HuText text={ex.hungarian} /></p>
            <p class="text-sm italic text-slate-600">{ex.english}</p>
          </div>
        </div>
      {:else if block.type === 'callout'}
        <div class="rounded-lg bg-teal-50 p-4 text-sm leading-relaxed text-slate-800 ring-1 ring-teal-200">
          {(block.payload as { text: string }).text}
        </div>
      {:else if block.type === 'table'}
        {@const t = block.payload as { headers: string[]; rows: string[][]; audio?: (string | null)[][]; audioColumns?: number[] }}
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead><tr>{#each t.headers as h}<th class="border-b border-slate-200 p-2 text-left font-semibold text-slate-600">{h}</th>{/each}</tr></thead>
            <tbody>
              {#each t.rows as row, r}<tr>{#each row as cell, c}{@const src = t.audio?.[r][c]}<td class="border-b border-slate-100 p-2 text-slate-700">{#if src}<span class="flex items-center gap-2"><AudioButton {src} label="Hear {cell}" compact /><span lang="hu">{#if t.audioColumns?.includes(c)}<HuText text={cell} />{:else}{cell}{/if}</span></span>{:else if t.audioColumns?.includes(c)}<span lang="hu"><HuText text={cell} /></span>{:else}{cell}{/if}</td>{/each}</tr>{/each}
            </tbody>
          </table>
        </div>
      {/if}
    {/each}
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
