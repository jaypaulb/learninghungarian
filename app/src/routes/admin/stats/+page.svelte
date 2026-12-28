<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { data } = $props();
  const share = (back: number | null, of: number) => (back === null ? '·' : `${Math.round((back / of) * 100)}% (${back})`);
</script>

<Meta title="Statistics · Magyarul" description="Administration." path="/admin/stats" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/admin/feedback" class="text-sm text-action hover:underline">&larr; Feedback</a>
  <h1 class="mt-2 text-2xl font-bold text-action">Statistics</h1>
  <p class="mt-1 text-sm text-text-muted">Weeks start on Monday (UTC).</p>
  <!-- Focusable, so that the keyboard can scroll it on a narrow screen. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="mt-4 overflow-x-auto rounded-xl bg-card shadow-md" role="region" aria-label="Weekly statistics" tabindex="0">
    <table class="w-full text-right text-sm tabular-nums">
      <thead class="text-xs text-text-muted">
        <tr>
          <th scope="col" class="p-3 text-left">Week of</th>
          <th scope="col" class="p-3">Sign-ups</th>
          <th scope="col" class="p-3">Active again in days 7 to 13</th>
          <th scope="col" class="p-3">Active again in days 30 to 36</th>
          <th scope="col" class="p-3">Median minutes</th>
          <th scope="col" class="p-3">Lessons completed</th>
          <th scope="col" class="p-3">Stories finished</th>
          <th scope="col" class="p-3">Drill rounds</th>
        </tr>
      </thead>
      <tbody class="text-text">
        {#each data.weeks as w (w.week)}
          <tr class="border-t border-line" data-testid="week-{w.week}">
            <th scope="row" class="whitespace-nowrap p-3 text-left font-medium">{w.week}</th>
            <td class="p-3">{w.signups}</td>
            <td class="whitespace-nowrap p-3">{share(w.back[0], w.signups)}</td>
            <td class="whitespace-nowrap p-3">{share(w.back[1], w.signups)}</td>
            <td class="p-3">{w.medianMinutes ?? '·'}</td>
            <td class="p-3">{w.lessons}</td>
            <td class="p-3">{w.stories}</td>
            <td class="p-3">{w.drills}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="mt-3 text-sm text-text-muted">
    “Active again in days 7 to 13” counts the new accounts of that week that did something on any of days 7 to 13 after
    the day they signed up; “in days 30 to 36”, on any of days 30 to 36. A dot means that not all of them have got that
    far, or that there were none. Minutes are the median over each learner’s active days.
  </p>
</main>
