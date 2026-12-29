<!-- The plan of today's session on the home page, with one button to start it, or to go on with one that was left. -->
<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { onMount } from 'svelte';
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import { about, LENGTHS, readSession, retitle, startSession, stepHref, type Session, type Step } from './session';
  import StepName from './StepName.svelte';

  let { userId, steps, minutes }: { userId: string; steps: Step[]; minutes: number } = $props();

  let left = $state.raw<Session | null>(null); // a session begun in this tab and not finished
  let busy = $state(false);
  onMount(async () => {
    const kept = readSession(userId);
    if (!kept || kept.summary) return;
    left = kept;
    const steps = await retitle(kept, $t.lang);
    if (left) left = { ...kept, steps }; // unless a new one was asked for meanwhile
  });

  const plan = $derived(left?.steps ?? steps);
  const total = $derived(plan.reduce((sum, s) => sum + s.minutes, 0));

  // Without scripts, or in a browser that keeps nothing, the link opens the first step by itself.
  async function start(e: MouseEvent) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    const session = await startSession(userId, steps);
    await goto(session ? stepHref(session, 0) : steps[0].href);
    busy = false;
  }
  const button = 'inline-flex min-h-12 items-center rounded-md bg-action px-8 py-3 text-lg font-semibold text-on-action hover:bg-action-hover';
</script>

<section class="mt-6 rounded-xl bg-card p-6 shadow-md" aria-labelledby="session-plan" data-testid="session">
  <h2 id="session-plan" class="text-lg font-semibold text-text-strong">
    {left ? $t('You are part-way through a session') : $t('Today’s session')}
    <span class="font-normal text-text-muted">{about(total, $t)}</span>
  </h2>
  <ol class="mt-3 list-decimal space-y-2 pl-5 marker:text-text-muted">
    {#each plan as step, i}
      <li aria-current={left?.at === i ? 'step' : undefined} class="aria-[current]:font-semibold" data-testid="step-{step.kind}">
        <StepName {step} />, {about(step.minutes, $t)}{#if left?.at === i}<span class="ml-2 text-sm text-action">{$t('you are here')}</span>{/if}
      </li>
    {/each}
  </ol>
  <p class="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
    {#if left}
      <a href={stepHref(left, left.at)} class={button}>{$t('Carry on')} &rarr;</a>
      {#if steps.length}
        <button type="button" onclick={() => (left = null)} class="min-h-11 text-sm font-semibold text-action underline">{$t('Plan a new session instead')}</button>
      {/if}
    {:else}
      <a href={steps[0].href} onclick={start} aria-disabled={busy} class={button}>{$t('Start')} &rarr;</a>
    {/if}
  </p>
  {#if !left}
    <form method="POST" action="?/minutes" {@attach enhance()} class="mt-5">
      <fieldset class="flex flex-wrap items-center gap-2 text-sm">
        <legend class="mb-2 text-text-muted">{$t('Session length')}</legend>
        {#each LENGTHS as length}
          <button
            name="minutes"
            value={length}
            aria-pressed={length === minutes}
            class="min-h-11 rounded-md border border-action px-3 font-semibold text-action hover:bg-action-tint aria-pressed:bg-action-tint aria-pressed:text-action-hover aria-pressed:ring-2 aria-pressed:ring-action"
            >{$t('{n} min', { n: length })}</button
          >
        {/each}
      </fieldset>
    </form>
  {/if}
</section>
