<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';

  let { data } = $props();
  const levels = $derived(
    (['A1', 'A2', 'B1', 'B2'] as const)
      .map((level) => ({ level, prompts: data.prompts.filter((p) => p.level === level) }))
      .filter((l) => l.prompts.length)
  );
  const day = (d: Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
</script>

<Meta title="Writing · Magyarul" description="Write short texts in Hungarian and get them checked." path="/write" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Writing <span lang="hu" class="font-normal">· Írás</span></h1>
  <p class="mt-2">Pick a task, write a short text in Hungarian and send it to be checked.</p>

  {#if data.submissions.length}
    <section class="mt-8" data-testid="my-writing">
      <h2 class="text-lg font-semibold text-text-strong">What you have written</h2>
      <ul class="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
        {#each data.submissions as s}
          <li>
            <a href="/write/{s.promptId}/{s.id}" class="flex min-h-11 flex-wrap items-center justify-between gap-x-3 px-4 py-2 hover:underline">
              <span class="text-action">{s.title}</span><span class="text-sm text-text-muted">{day(s.createdAt)}</span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#each levels as { level, prompts }}
    <section class="mt-8">
      <h2 class="text-lg font-semibold text-text-strong">Level {level}</h2>
      <ul class="mt-2 space-y-2">
        {#each prompts as p}
          <li>
            <a href="/write/{p.id}" class="flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-lg border border-line bg-card px-4 py-3 hover:underline">
              <span class="text-action">{p.title}</span>
              {#if p.kind === 'exam'}<span class="rounded-full bg-info-tint px-2 py-0.5 text-xs text-info-strong">Exam-style</span>{/if}
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <p class="mt-8">No writing tasks yet.</p>
  {/each}
</main>
