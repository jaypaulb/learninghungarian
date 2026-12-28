<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import Meta from '$lib/seo/Meta.svelte';

  let { data } = $props();

  let ticks = $state(new Set(untrack(() => data.ticks)));
  let failed = $state(false);
  let ready = $state(false); // a tick made before the scripts run would not be saved
  onMount(() => void (ready = true));
  let queue: Promise<unknown> = Promise.resolve();

  function setTick(id: string, done: boolean) {
    const change = (on: boolean) => {
      const next = new Set(ticks);
      if (on) next.add(id);
      else next.delete(id);
      ticks = next;
    };
    change(done);
    // One at a time: the server reads the list before it writes it.
    queue = queue.then(async () => {
      const res = await fetch('/api/can-do', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, done })
      }).catch(() => null);
      failed = !res?.ok;
      if (failed) change(!done);
    });
  }
</script>

<Meta
  title="What you can do, level by level · Magyarul"
  description="What you can do in Hungarian at A1, A2, B1 and B2, with the lessons that practise each skill."
  path="/can-do"
/>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <a href="/learn" class="text-sm text-action hover:underline">&larr; Curriculum</a>
  <h1 class="mt-2 text-2xl font-bold text-action">What you can do</h1>
  <p class="mt-2 text-text">
    A checklist for each level, from A1 to B2.
    {#if data.user}
      Tick what you can already do. It is your own judgement, and it changes no lesson.
    {:else}
      <a href="/login" class="text-action underline">Sign in</a> to tick off what you can do.
    {/if}
  </p>
  {#if data.placement}
    <p class="mt-2 text-sm">
      Not sure of your level? <a href="/placement" class="text-action underline">Take the placement test</a>.
    </p>
  {/if}
  {#if failed}
    <p class="mt-3 text-sm text-error" role="alert">That tick could not be saved. Please try again.</p>
  {/if}

  {#each data.levels as { level, statements } (level)}
    <section class="mt-8" aria-labelledby="level-{level}">
      <div class="flex items-baseline justify-between gap-3">
        <h2 id="level-{level}" class="text-xl font-bold text-text-strong">{level}</h2>
        {#if data.user}
          <span class="text-sm text-text-muted">{statements.filter((s) => ticks.has(s.id)).length}/{statements.length} ticked</span>
        {/if}
      </div>
      <ul class="mt-3 divide-y divide-line rounded-xl bg-card px-4 shadow-md">
        {#each statements as s (s.id)}
          <li class="py-3">
            {#if data.user}
              <label class="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  class="h-5 w-5 shrink-0 accent-action"
                  checked={ticks.has(s.id)}
                  disabled={!ready}
                  onchange={(e) => setTick(s.id, e.currentTarget.checked)}
                />
                <span class="text-text-strong">{s.text}</span>
              </label>
            {:else}
              <p class="text-text-strong">{s.text}</p>
            {/if}
            <p class="mt-1 text-sm text-text-muted {data.user ? 'pl-8' : ''}">
              Practise:
              {#each s.lessons as lesson, i (lesson.id)}
                <a href="/learn/{lesson.id}" class="text-action underline">{lesson.title}</a>{i < s.lessons.length - 1 ? ' · ' : ''}
              {/each}
            </p>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</main>
