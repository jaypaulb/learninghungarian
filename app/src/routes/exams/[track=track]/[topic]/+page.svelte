<script lang="ts">
  import ExamNotice from '#lib/exams/ExamNotice.svelte';
  import { STATUS_LABELS } from '#lib/exams/labels.ts';
  import { TRACKS } from '#lib/exams/tracks.ts';
  import Readers from '#lib/exams/Readers.svelte';
  import Meta from '#lib/seo/Meta.svelte';
  import KeyboardSwitch from '#lib/word/KeyboardSwitch.svelte';
  import WordList from '#lib/word/WordList.svelte';

  let { data } = $props();
  const topic = $derived(data.topic);
  const track = $derived(TRACKS[data.track]);
</script>

<Meta
  title="{topic.title.en}: {track.name} · Magyarul"
  description="{topic.title.en}, one of the {track.count} topics of the Hungarian {track.name}: easy readers, {data.words.length} words with their meaning and a practice quiz."
  path="/exams/{data.track}/{topic.id}"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/exams/{data.track}" class="text-sm text-action hover:underline">&larr; The {track.name}</a>
  <h1 class="mt-2 text-2xl font-bold text-action">{topic.title.en} <span lang="hu" class="font-normal">· {topic.title.hu}</span></h1>
  <p class="mt-1"><span class="rounded-full bg-info-tint px-2 py-0.5 text-xs text-info-strong">{STATUS_LABELS[topic.status]}</span></p>

  {#if data.readers.length}
    <section aria-labelledby="readers" class="mt-8">
      <h2 id="readers" class="text-lg font-semibold text-text-strong">Read about it</h2>
      <Readers readers={data.readers} />
    </section>
  {/if}

  <section aria-labelledby="words" class="mt-8" data-testid="topic-words">
    <h2 id="words" class="text-lg font-semibold text-text-strong">{data.words.length} words for this topic</h2>
    <KeyboardSwitch />
    {#key topic.id}
      <WordList groups={[{ items: data.words }]} url="/exams/{data.track}/{topic.id}/review" accountId={data.user?.id} tap />
    {/key}
  </section>

  <section aria-labelledby="quiz" class="mt-8">
    <h2 id="quiz" class="text-lg font-semibold text-text-strong">Test yourself</h2>
    <a href="/exams/{data.track}/{topic.id}/quiz" class="mt-2 inline-flex min-h-11 items-center rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover">Practice quiz: 20 questions</a>
  </section>

  <ExamNotice kinds={[track.exam]} />
</main>
