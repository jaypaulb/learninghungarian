<script lang="ts">
  import StatusBadge from '#lib/content/StatusBadge.svelte';
  import FeedbackForm from '#lib/engine/FeedbackForm.svelte';
  import SaveOffline from '#lib/offline/SaveOffline.svelte';
  import Reader from '#lib/read/Reader.svelte';
  import StoryEnding from '#lib/read/StoryEnding.svelte';
  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();
  const story = $derived(data.story);
  const modes = $derived(
    story.sentences.some((s) => s.audioUrl) ? [[`/read/${story.id}/dictation`, 'Dictation'], [`/read/${story.id}/shadow`, 'Shadowing']] : []
  );
  const description = $derived(
    `“${story.titleEn}”: a short Hungarian story at level ${story.level}, about ${story.minutes} min, with English help for every word. Free.`
  );
</script>

<Meta
  title="{story.title} ({story.titleEn}) · Hungarian story · Magyarul"
  {description}
  path="/read/{story.id}"
  noindex={story.status === 'draft'}
  jsonLd={{
    '@type': 'LearningResource',
    name: story.title,
    alternateName: story.titleEn,
    description,
    learningResourceType: 'Reading',
    educationalLevel: story.level,
    timeRequired: `PT${story.minutes}M`,
    inLanguage: 'hu',
    isAccessibleForFree: true
  }}
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/read" class="inline-flex min-h-11 items-center text-sm text-action hover:underline">&larr; Stories</a>
  <h1 class="mt-1 text-2xl font-bold text-action"><span lang="hu">{story.title}</span> <span class="block text-lg font-normal text-text-muted">{story.titleEn}</span></h1>
  <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-text-muted">
    <span>{story.level}</span> <span>about {story.minutes} min</span> <StatusBadge status={story.status} />
    {#if data.progress?.status === 'finished'}<span class="text-success-strong">✓ You have read this story</span>{/if}
  </p>
  {#if !data.user}
    <p class="mt-2 text-sm text-text-muted">You are not signed in: how often you have met each word, and your answers, are kept in this browser only.</p>
  {/if}

  {#if modes.length}
    <p class="mt-3 flex flex-wrap gap-2">
      {#each modes as [path, name]}
        <a href={path} class="inline-flex min-h-11 items-center rounded-md border border-action-line bg-card px-4 text-sm font-semibold text-action hover:bg-action-tint">{name}</a>
      {/each}
    </p>
  {/if}

  {#key story.id}
    <SaveOffline path="/read/{story.id}" also={modes.map(([path]) => path)} title={story.title} titleEn={story.titleEn} oneVoice={story.series === 'real-life'} {...data.offline} />
    <Reader {story} words={data.words} progress={data.progress} signedIn={!!data.user} />
    {#if data.ending}<StoryEnding storyId={story.id} ending={data.ending} accountId={data.user?.id} />{/if}
    {#if data.user}
      <FeedbackForm context="About the story /read/{story.id}: " />
    {:else}
      <p class="mt-8 text-sm text-text-muted">
        Found a mistake? <a href="/login" class="font-semibold text-action underline">Sign in</a> to suggest a correction.
      </p>
    {/if}
  {/key}
</main>
