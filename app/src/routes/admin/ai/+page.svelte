<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { data } = $props();
  const usd = (n: number) => `$${n.toFixed(4)}`;
</script>

<Meta title="AI spending · Magyarul" description="Administration." path="/admin/ai" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/admin/feedback" class="text-sm text-teal-700 hover:underline">&larr; Feedback</a>
  <h1 class="mt-2 text-2xl font-bold text-teal-700">AI spending</h1>
  <p class="text-sm text-text-muted">{data.budget.month} (UTC), in US dollars.</p>

  <dl class="mt-4 grid grid-cols-3 gap-3">
    {#each [['Cap', data.budget.cap], ['Reserved', data.budget.reserved], ['Spent', data.budget.spent]] as const as [label, value]}
      <div class="rounded-xl bg-white p-4 shadow-md">
        <dt class="text-xs text-text-muted">{label}</dt>
        <dd class="text-lg font-semibold text-slate-800" data-testid="ai-{label.toLowerCase()}">{usd(value)}</dd>
      </div>
    {/each}
  </dl>
  <p class="mt-3 rounded-xl bg-slate-100 p-4 text-sm text-slate-700">
    {#if !data.budget.cap}The cap is zero, so no paid model is called.{/if}
    A cap of zero does not switch off a local model that has no price. The benchmark found no local model good enough to
    correct learners unsupervised.
  </p>
  <table class="mt-6 w-full rounded-xl bg-white text-left text-sm shadow-md">
    <thead class="text-xs text-text-muted">
      <tr><th class="p-3">Job</th><th class="p-3">Model</th><th class="p-3 text-right">Answered this month</th></tr>
    </thead>
    <tbody class="text-slate-700">
      {#each data.jobs as row}
        <tr class="border-t border-slate-200" data-testid="ai-job-{row.job}">
          <th scope="row" class="p-3 font-medium">{row.job.replace('_', ' ')}</th>
          <td class="break-words p-3">{row.model ?? 'none (off)'}</td>
          <td class="p-3 text-right">{row.calls}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</main>
