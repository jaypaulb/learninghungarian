<script lang="ts">
  import { invalidate } from '$app/navigation';
  import PrintButton from '$lib/content/PrintButton.svelte';
  import Worksheet from '$lib/content/Worksheet.svelte';
  import Blocks from '$lib/content/Blocks.svelte';
  import Endings from '$lib/content/Endings.svelte';
  import DrillRound from '$lib/drills/DrillRound.svelte';
  import FeedbackForm from '$lib/engine/FeedbackForm.svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import KeyboardSwitch from '$lib/word/KeyboardSwitch.svelte';

  let { data } = $props();
  const topic = $derived(data.topic);
  const status = $derived(
    topic.verified
      ? 'verified by a native speaker'
      : { draft: 'draft', reviewed: 'AI-drafted, provisional', community_verified: 'community-verified' }[topic.status]
  );
  const link = 'inline-flex min-h-11 items-center font-semibold text-action underline';
</script>

<Meta
  title="{topic.title} · Hungarian grammar · Magyarul"
  description={topic.summary}
  path="/grammar/{topic.id}"
  noindex={topic.status === 'draft'}
  jsonLd={{
    '@type': 'LearningResource',
    name: topic.title,
    description: topic.summary,
    educationalLevel: topic.level,
    inLanguage: 'en',
    isAccessibleForFree: true
  }}
/>

<main class="worksheet mx-auto max-w-3xl px-4 py-8 md:px-8">
  <div class="flex items-center justify-between print:hidden">
    <a href="/grammar" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Grammar</a>
    <PrintButton />
  </div>
  <h1 class="mt-1 text-2xl font-bold text-action"><Endings text={topic.title} /></h1>
  <p class="mt-1 text-sm text-text-muted">{topic.level} · {status}</p>
  {#if topic.verified}
    <p class="mt-1 text-sm text-text-muted">
      Covers every Hungarian sentence on this page; single words quoted in the explanations and the practice round are not included.
      <a href="/about#verified" class="text-action underline">What this means</a>
    </p>
  {/if}
  <p class="mt-3 leading-relaxed"><Endings text={topic.summary} /></p>

  <!-- the pages are separate: nothing of one topic's blocks or round may carry over to the next -->
  <div class="mt-4 print:hidden"><KeyboardSwitch /></div>
  {#key topic.id}
    <div class="mt-2 space-y-4 rounded-xl bg-card p-4 shadow-md md:p-6">
      <Blocks blocks={topic.blocks} />
    </div>
  {/key}

  {#if data.words.length > 0}
    <section aria-labelledby="table-words" class="mt-6 print:hidden">
      <h2 id="table-words" class="text-lg font-semibold text-text-strong">Words in the tables</h2>
      <p class="mt-1 text-sm text-text-muted">Their pages in the dictionary:</p>
      <ul class="flex flex-wrap gap-x-5">
        {#each data.words as word (word.lemma)}<li><a href={word.path} lang="hu" class={link}>{word.lemma}</a></li>{/each}
      </ul>
    </section>
  {/if}

  {#if data.items.length > 0}
    <section aria-labelledby="practise" class="mt-8 print:hidden">
      <h2 id="practise" class="text-lg font-semibold text-text-strong">Practise this</h2>
      {#if !data.user}<p class="mt-1 text-sm text-text-muted">You are not signed in, so your answers are not kept.</p>{/if}
      {#key data.items}
        <DrillRound drillId={topic.drillId} items={data.items} SayIt={data.SayIt} onAgain={() => invalidate('drill:round')} />
      {/key}
    </section>
  {/if}

  {#if topic.taughtIn.length > 0}
    <section aria-labelledby="taught-in" class="mt-8 print:hidden">
      <h2 id="taught-in" class="text-lg font-semibold text-text-strong">Taught in</h2>
      <ul class="mt-1">
        {#each topic.taughtIn as lesson (lesson.id)}<li><a href="/learn/{lesson.id}" class={link}>{lesson.title}</a></li>{/each}
      </ul>
    </section>
  {/if}

  {#if topic.relatedTopics.length > 0}
    <section aria-labelledby="related" class="mt-8 print:hidden">
      <h2 id="related" class="text-lg font-semibold text-text-strong">Related</h2>
      <ul class="mt-1">
        {#each topic.relatedTopics as other (other.id)}<li><a href="/grammar/{other.id}" class={link}><Endings text={other.title} /></a></li>{/each}
      </ul>
    </section>
  {/if}

  <div class="print:hidden">
    {#if data.user}
      {#key topic.id}<FeedbackForm context="About the grammar page /grammar/{topic.id}: " />{/key}
    {:else}
      <p class="mt-8 text-sm text-text-muted">
        Found a mistake? <a href="/login" class="font-semibold text-action underline">Sign in</a> to suggest a correction.
      </p>
    {/if}
  </div>

  {#if topic.sources.length > 0}
    <footer class="mt-8 border-t border-line pt-4">
      <h2 class="text-xs font-semibold uppercase tracking-wide text-text-muted">Sources</h2>
      <ul class="mt-1 text-xs text-text-muted">
        {#each topic.sources as source}<li>{source}</li>{/each}
      </ul>
    </footer>
  {/if}
  <Worksheet path="/grammar/{topic.id}" exercises={data.items.map(({ exercise, sentence, translation }) =>
    exercise.type === 'listening' ? { type: 'card_flip', payload: { front: sentence, back: translation } } : exercise
  )} />
</main>
