<!-- Today's minutes against the learner's goal and, at the start of a week, last week in numbers. -->
<script lang="ts">
  import { around, t } from '#lib/i18n.ts';
  import HabitLine from './HabitLine.svelte';
  import type { PageData } from '../../routes/$types';

  let { habit }: { habit: NonNullable<PageData['habit']> } = $props();
  const week = $derived(habit.week);
</script>

{#snippet practise({ text, textLang }: { text: string; textLang?: string })}
  {const [before, after] = $derived(around($t, /* i18n */ 'practise {skill}', 'skill'))}
  <!-- In the middle of a sentence English names are written small; German nouns are not. -->
  {before}<span lang={$t.of(textLang)}>{textLang ? text : text.toLowerCase()}</span>{after}
{/snippet}

<section class="mt-6 rounded-xl bg-card p-6 shadow-md" aria-label={$t('Daily goal')} data-testid="goal">
  <label for="goal-bar" class="block font-semibold tabular-nums text-text-strong">
    {$t('Today: {done} of {goal} minutes', { done: habit.minutes, goal: habit.goal })}
  </label>
  <progress id="goal-bar" max={habit.goal} value={Math.min(habit.minutes, habit.goal)} class="mt-2 block h-3 w-full appearance-none overflow-hidden rounded-full border-0 bg-line [&::-moz-progress-bar]:bg-action [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-action"
  ></progress>
  <div class="mt-2"><HabitLine lastSeven={habit.lastSeven} run={habit.run} /></div>
  <p class="mt-2 flex flex-wrap gap-x-4 text-sm font-semibold">
    <a href="/progress" class="inline-block py-2 text-action underline">{$t('Your progress')}</a>
    <a href="/account#habit" class="inline-block py-2 text-action underline">{$t('Change the goal')}</a>
  </p>
</section>

{#if week}
  <section class="mt-6 rounded-xl bg-card p-6 shadow-md" aria-labelledby="week-title" data-testid="week-card">
    <h2 id="week-title" class="text-lg font-semibold text-text-strong">{$t('Last week')}</h2>
    <dl class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {#each [[$t('Days active'), week.days], [$t('Minutes'), week.minutes], [$t('New words'), week.words], [$t('Stories'), week.stories]] as const as [label, value] (label)}
        <div>
          <dt class="text-sm text-text-muted">{label}</dt>
          <dd class="text-xl font-bold tabular-nums text-text-strong">{value}</dd>
        </div>
      {/each}
    </dl>
    {#if week.suggestion}
      <p class="mt-3 text-text">
        {$t('For this week:')}
        {#if week.suggestion.href}<a href={week.suggestion.href} class="font-semibold text-action underline">{@render practise(week.suggestion)}</a>.
        {:else}{@render practise(week.suggestion)}.{/if}
      </p>
    {/if}
  </section>
{/if}
