<!--
  The way on to the next step of a Today session, at the foot of each step's page. The root layout shows
  it on every page that has `?session=` in its address, so that no page needs to know about sessions.
  It also notes when the learner is at work: that is what the minutes are counted from.
-->
<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { onMount } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { answersSent } from '#lib/engine/send-answer.ts';
  import { extend, readSession, report, retitle, saveSession, stepAt, stepHref, type Session } from './session';
  import StepName from './StepName.svelte';

  let { userId }: { userId: string } = $props();
  let session = $state.raw<Session | null>(null);
  let index = $state(-1);
  let away = true; // the next sign of work starts a new stretch
  let noted = 0;

  function note() {
    if (!session || index < 0) return;
    noted = Date.now();
    session = { ...session, segments: extend(session.segments, noted + session.offset, away) };
    away = false;
    saveSession(session);
  }
  /** Scrolling fires many times a second. A clip that starts counts too: a story can be listened to hands-free. */
  const noteNow = () => (away || Date.now() - noted > 1000) && document.visibilityState === 'visible' && note();

  async function send() {
    const { id, userId } = session!;
    const sent = await report(session!);
    // The start did not reach the server, but this did: from here on time can be counted.
    // The kept session may have moved on since, to its summary even, so only this is added to it.
    const kept = readSession(userId);
    if (!sent || kept?.id !== id || kept.start) return;
    saveSession({ ...kept, start: sent.start });
    if (session) session = { ...session, start: sent.start };
  }

  async function visibility() {
    if (document.visibilityState === 'visible') return note();
    await answersSent(); // so that the last answer falls within the time that is sent
    note();
    away = true;
    if (session && index >= 0) send();
  }

  async function arrive() {
    const kept = readSession(userId);
    session = kept && !kept.summary && kept.id === page.url.searchParams.get('session') ? kept : null;
    index = session ? stepAt(session, page.url.pathname) : -1;
    if (!session || index < 0) return;
    session = { ...session, at: index, ended: false }; // back from a summary that could not be fetched
    note();
    send();
    const steps = await retitle(session, $t.lang);
    if (session) session = { ...session, steps };
  }
  afterNavigate(() => void arrive());
  // The learner left the session by another link: what they did here is sent, and the time stops.
  onMount(() => {
    if (index < 0) void arrive(); // this is loaded late: the navigation that brought it may be over
    return () => {
      if (index < 0 || !session) return;
      note();
      send();
    };
  });
</script>

<svelte:window onpointerdown={noteNow} onkeydown={noteNow} onscroll={noteNow} onplaycapture={noteNow} />
<svelte:document onvisibilitychange={visibility} />

{#if session && index >= 0}
  {const next = $derived(session.steps[index + 1])}
  <nav aria-label={$t('Today’s session')} class="sticky bottom-14 z-10 mt-8 border-t border-action-line bg-action-tint md:bottom-0" data-session-bar data-testid="session-bar">
    <div class="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-2 md:px-8">
      <p class="min-w-0 text-sm text-text-strong">
        <span class="font-semibold">{$t('Step {n} of {total}', { n: index + 1, total: session.steps.length })}</span>
        <span class="block"><StepName step={session.steps[index]} /></span>
      </p>
      <a
        href={stepHref(session, index + 1)}
        class="inline-flex min-h-11 shrink-0 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover"
        >{next ? $t('Next') : $t('Finish')} &rarr;</a
      >
    </div>
  </nav>
{/if}
