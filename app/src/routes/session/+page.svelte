<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { answersSent } from '#lib/engine/send-answer.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import { extend, readSession, report, saveSession, type Summary } from '#lib/session/session.ts';

  let { data } = $props();
  let phase = $state<'busy' | 'none' | 'failed' | 'done'>('busy');
  let summary = $state.raw<Summary | null>(null);

  async function finish() {
    phase = 'busy';
    let session = data.user && readSession(data.user.id);
    if (!session || session.id !== page.url.searchParams.get('session')) return void (phase = 'none');
    if (!session.summary) {
      if (!session.ended) {
        await answersSent();
        // Kept before it is sent: waiting to try again is not study.
        session = { ...session, ended: true, segments: extend(session.segments, Date.now() + session.offset, false) };
        saveSession(session);
      }
      const sent = await report(session);
      if (!sent) return void (phase = 'failed');
      session = { ...session, summary: sent.summary };
      saveSession(session);
    }
    summary = session.summary!;
    phase = 'done';
  }
  onMount(finish);

  const n = (count: number, one: string, many = `${one}s`) => (count ? [`${count} ${count === 1 ? one : many}`] : []);
  const lines = $derived(
    summary
      ? [
          ...n(summary.reviews, 'review'),
          ...n(summary.exercises, 'exercise'),
          ...n(summary.stories, 'story finished', 'stories finished'),
          ...n(summary.words, 'word met', 'words met')
        ]
      : []
  );
  const solid = 'inline-flex min-h-11 items-center rounded-md bg-action px-5 font-semibold text-on-action hover:bg-action-hover';
</script>

<Meta title="Your session · Magyarul" description="What you did in today’s session." path="/session" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Your session</h1>
  <div role="status">
    {#if phase === 'busy'}
      <p class="mt-6 text-text-muted">Adding up what you did…</p>
    {:else if phase === 'none'}
      <p class="mt-6">There is no session to show in this tab.</p>
    {:else if phase === 'done' && summary}
      <section class="mt-6 rounded-xl bg-card p-6 shadow-md" data-testid="session-summary">
        {#if lines.length}
          <p class="text-lg font-semibold text-success-strong"><span lang="hu">Szép munka!</span> (Nice work!)</p>
        {:else}
          <p class="text-lg font-semibold text-text-strong">No answers this time.</p>
        {/if}
        <ul class="mt-4 space-y-2 text-lg text-text-strong">
          {#each lines as line}<li>{line}</li>{/each}
          <li>{summary.minutes ? n(summary.minutes, 'minute') : 'less than a minute'} of study</li>
        </ul>
      </section>
    {/if}
  </div>
  {#if phase === 'failed'}
    <p role="alert" class="mt-6 text-error">Couldn’t add up your session. Your answers are saved. Check your connection and try again.</p>
    <p class="mt-4"><button type="button" onclick={finish} class={solid}>Try again</button></p>
  {:else if phase !== 'busy'}
    <p class="mt-6"><a href="/" class={solid}>Back to Today</a></p>
  {/if}
</main>
