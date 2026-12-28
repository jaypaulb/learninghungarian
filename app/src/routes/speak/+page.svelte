<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';

  let { data } = $props();
  const byLevel = <T extends { level: string }>(rows: T[]) =>
    [...new Set(rows.map((r) => r.level))].map((level) => ({ level, rows: rows.filter((r) => r.level === level) }));
</script>

<Meta
  title="Speak · Magyarul"
  description="Practise real-life Hungarian conversations, such as ordering a coffee or seeing a doctor, by typing or speaking."
  path="/speak"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Speak</h1>
  {#if data.aiAvailable}
    <p class="mt-2 leading-relaxed">
      Pick a situation and talk it through in Hungarian, by typing or speaking. The other person is played by an
      AI, and you get feedback at the end.
    </p>
  {:else}
    <div class="mt-3 rounded-xl border border-line bg-card p-4" data-testid="speak-unavailable">
      <p class="font-semibold text-text-strong">Conversation practice is switched off at the moment.</p>
      <p class="mt-1 text-sm">
        You can still open each situation to study its goals and useful phrases, and practise with the written
        dialogues below.
      </p>
    </div>
  {/if}

  {#each byLevel(data.scenarios) as group}
    <section aria-labelledby="level-{group.level}" class="mt-6">
      <h2 id="level-{group.level}" class="text-lg font-semibold text-text-strong">{group.level}</h2>
      <ul class="mt-2 space-y-3">
        {#each group.rows as s}
          <li class="rounded-xl border border-line bg-card p-4 shadow-md">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h3 class="font-semibold"><a href="/speak/{s.id}" class="text-action underline">{s.title}</a></h3>
              {#if data.done.includes(s.id)}<span class="text-sm font-semibold text-action" data-testid="done-{s.id}">✓ Done</span>{/if}
            </div>
            <p class="mt-1 text-sm">{s.setting}</p>
            <ul class="mt-2 list-disc pl-5 text-sm text-text-muted">
              {#each s.goals as goal}<li>{goal}</li>{/each}
            </ul>
          </li>
        {/each}
      </ul>
    </section>
  {/each}

  {#if data.dialogues.length}
    <section aria-labelledby="dialogues" class="mt-8">
      <h2 id="dialogues" class="text-lg font-semibold text-text-strong">Written dialogues</h2>
      <p class="mt-1 text-sm">Each of these lessons has a conversation where you fill in the missing lines.</p>
      {#each byLevel(data.dialogues) as group}
        <h3 class="mt-3 font-semibold">{group.level}</h3>
        <ul class="grid gap-x-6 sm:grid-cols-2">
          {#each group.rows as lesson}
            <li><a href="/learn/{lesson.id}" class="inline-flex min-h-11 items-center text-action underline">{lesson.title}</a></li>
          {/each}
        </ul>
      {/each}
    </section>
  {/if}
</main>
