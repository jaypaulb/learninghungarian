<script lang="ts">
  import { enhance } from '$app/forms';
  import { dayName, KINDS, LEVELS, named, PLAN_EXAMS, type Week } from '#lib/exams/plan.ts';
  import Meta from '#lib/seo/Meta.svelte';

  let { data, form } = $props();
  const values = $derived(form?.values ?? data.plan ?? { exam: 'ecl', level: 'B2', date: '' });
  const listed = $derived(
    values.exam === 'ecl' && data.eclDates.some((d) => d.date === values.date && (d.levels as string[]).includes(values.level))
  );
  const items = (week: Week) => KINDS.filter((k) => week.counts[k]).map((k) => named(week.counts[k], k));
  const field = 'mt-1 block w-full rounded-md border border-line bg-card px-3 py-2';
</script>

<Meta title="Study plan · Magyarul" description="Turn your exam date into a week-by-week plan." path="/exams/plan" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Study plan</h1>
  <p class="mt-2">
    Give a date, and what is left for your goal is spread over the weeks until then.
    <a href="/exams/about/which-exam" class="text-action underline">Which exam do I need?</a>
  </p>

  {#if data.plan && data.counts}
    <section class="mt-6 rounded-xl bg-card p-6 shadow-md" aria-labelledby="goal" data-testid="plan">
      <h2 id="goal" class="text-lg font-semibold text-text-strong">
        {PLAN_EXAMS[data.plan.exam].name}, course level {data.plan.level}, {dayName(data.plan.date, data.now)}
      </h2>
      {#if data.pace}<p class="mt-2" data-testid="pace">{data.pace}</p>{/if}
      <ul class="mt-3 text-sm">
        {#each KINDS as kind}
          {#if data.counts[kind].total}
            <li>{data.counts[kind].done} of {named(data.counts[kind].total, kind)} done</li>
          {/if}
        {/each}
      </ul>
      {#if !data.counts.mocks.total}<p class="mt-2 text-sm text-text-muted">We have no mock paper for this goal yet.</p>{/if}

      {#if data.ahead}
        <p class="mt-4 font-semibold">About {data.ahead.perDay} {data.ahead.perDay === 1 ? 'minute' : 'minutes'} a day.</p>
        {#if data.ahead.tight}
          <p class="mt-1" data-testid="tight">
            This date is tight. At an hour a day, you would need a date of {dayName(data.ahead.earliest, data.now)} or later.
          </p>
        {/if}
        <h3 class="mt-4 font-semibold text-text-strong">Week by week</h3>
        <ol class="mt-2 divide-y divide-line text-sm" data-testid="weeks">
          {#each data.ahead.weeks as week}
            <li class="flex flex-col py-2 sm:flex-row sm:gap-4">
              <span class="w-40 shrink-0 text-text-muted">From {dayName(week.from, data.now)}</span>
              <span>{items(week).join(', ') || 'Review and catch up'}</span>
            </li>
          {/each}
        </ol>
        <p class="mt-3 text-sm text-text-muted">
          The last two weeks are kept for mock exams when there is time. A grammar page counts as done once you have
          answered its practice drill.
        </p>
      {:else}
        <p class="mt-4">That date has passed. Choose a new one below, or remove the plan.</p>
      {/if}
      <form method="POST" action="?/remove" {@attach enhance()} class="mt-4">
        <button class="text-sm text-action underline">Remove the plan</button>
      </form>
    </section>
  {/if}

  <form method="POST" action="?/save" {@attach enhance(() => ({ update }) => update({ reset: false }))} class="mt-8 max-w-sm space-y-4">
    <h2 class="text-lg font-semibold text-text-strong">{data.plan ? 'Change the plan' : 'Make a plan'}</h2>
    <div>
      <label for="exam">Exam</label>
      <select id="exam" name="exam" class={field} value={values.exam}>
        {#each Object.entries(PLAN_EXAMS) as [id, exam]}<option value={id}>{exam.name}</option>{/each}
      </select>
    </div>
    <div>
      <label for="level">Course level to reach</label>
      <select id="level" name="level" class={field} value={values.level}>
        {#each LEVELS as level}<option>{level}</option>{/each}
      </select>
      <span class="mt-1 block text-sm text-text-muted">
        ECL: A2 to B2. Origó: B1 or B2. The residence and citizenship rules we read name no language level.
      </span>
    </div>
    <div>
      <label for="eclDate">ECL exam date</label>
      <select id="eclDate" name="eclDate" class={field} value={listed ? values.date : ''}>
        <option value="">Another date (below)</option>
        {#each data.eclDates as d}<option value={d.date}>{dayName(d.date, data.now)} ({d.levels.join(', ')})</option>{/each}
      </select>
    </div>
    <div>
      <label for="date">Any date</label>
      <input type="date" id="date" name="date" class={field} min={data.now} value={listed ? '' : values.date} />
    </div>
    {#if form?.message}<p role="alert" class="text-sm">{form.message}</p>{/if}
    <button class="rounded-md bg-action px-5 py-3 font-semibold text-on-action hover:bg-action-hover">Save the plan</button>
  </form>
</main>
