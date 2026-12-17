<script lang="ts">
  let { data } = $props();
  const m = $derived(data.momentum);
</script>

<svelte:head><title>Magyarul: learn Hungarian, free, zero to B2</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8 md:py-12">
  {#if m}
    <h1 class="text-3xl font-bold tracking-tight text-teal-700">Szia! Welcome back.</h1>
    <section class="mt-6 rounded-xl bg-white p-6 shadow-md" data-testid="momentum">
      {#if m.next}
        <p class="text-sm font-semibold text-slate-600">
          {m.started ? 'Continue where you left off' : 'Kezdjük! (Let’s begin!)'}
        </p>
        <a
          href="/learn/{m.next.id}"
          class="mt-2 inline-block rounded-md bg-teal-700 px-5 py-3 text-base font-semibold text-white hover:bg-teal-800"
          data-testid="continue"
          >{m.next.title} &rarr;</a
        >
      {:else}
        <p class="text-base font-semibold text-emerald-700">
          Every published lesson completed. Szép munka! 🎉
        </p>
      {/if}
      <div class="mt-4 flex flex-wrap gap-2 text-sm">
        <span class="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800"
          >{m.completed}/{m.total} lessons done</span
        >
        {#if m.due > 0}
          <a href="/review" class="rounded-full bg-amber-100 px-3 py-1 text-amber-800 hover:bg-amber-200"
            >{m.due} word{m.due === 1 ? '' : 's'} due for review</a
          >
        {:else}
          <span class="rounded-full bg-stone-200 px-3 py-1 text-slate-600">review queue clear</span>
        {/if}
      </div>
    </section>
  {:else}
    <h1 class="max-w-xl text-4xl font-bold leading-tight tracking-tight text-teal-700 md:text-5xl">
      Hungarian, from zero to B2. Free.
    </h1>
    <p class="mt-4 max-w-xl text-lg text-slate-700">
      A complete course you can finish in your evenings: short lessons, a word you can hear on every
      line, spaced repetition that brings words back just before you forget them, and a tutor for
      the questions lessons don’t answer.
    </p>
    <p class="mt-6">
      <a
        href="/signup"
        class="inline-block rounded-md bg-teal-700 px-6 py-3 text-base font-semibold text-white hover:bg-teal-800"
        >Create a free account &rarr;</a
      >
      <a href="/learn" class="ml-3 text-sm font-semibold text-teal-700 hover:underline">or look around first</a>
    </p>
    <ul class="mt-10 max-w-xl space-y-4 text-slate-700">
      <li><strong class="text-slate-900">All four skills.</strong> Reading, writing, listening and speaking, with feedback that tells you why an answer missed (“right word, check the accents”).</li>
      <li><strong class="text-slate-900">Honest labels.</strong> Every lesson says how it was checked. Today that means drafted by AI and cross-checked by a second model, not yet by a native speaker.</li>
      <li><strong class="text-slate-900">Built for the B2 exam.</strong> The path runs from the alphabet to the level the Hungarian residency exam asks for.</li>
    </ul>
  {/if}
</main>
