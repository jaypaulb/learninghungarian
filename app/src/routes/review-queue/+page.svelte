<script lang="ts">
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import Meta from '$lib/seo/Meta.svelte';
  import { env } from '$env/dynamic/public';

  let { data, form } = $props();
  let busy = $state(false);
  let lost = $state(false);

  const kind = $derived(data.kind ? `&kind=${data.kind}` : '');
  const query = $derived(`${kind}${data.skip.length ? `&skip=${data.skip.join('.')}` : ''}`);
  const start = $derived(data.kind ? `/review-queue?kind=${data.kind}` : '/review-queue');
  const isUsual = $derived(data.item?.kind === 'usual');
  const isClip = $derived(data.item?.kind === 'audio');
  // The answers of a usual-forms item: the English is what is stored, the Hungarian is what a reviewer reads first.
  const USUAL: Record<string, string> = { 'Right order': 'Jó a sorrend', 'Other order': 'Fordítva', 'Both equally usual': 'Egyformán gyakori' };
  const action = $derived(`?/review${query}`);

  const send: SubmitFunction = () => {
    busy = true;
    lost = false;
    return async ({ result, update }) => {
      // An error page would throw away what was typed.
      if (result.type === 'error') lost = true;
      else await update();
      busy = false;
    };
  };

  const big = 'min-h-16 w-full rounded-xl px-4 py-3 text-xl font-bold disabled:opacity-60';
  const field = 'mt-1 w-full rounded-md border border-line bg-card px-3 py-2 text-lg text-text-strong';
</script>

<Meta title="Ellenőrzés · Magyarul" description="The review queue for native speakers." path="/review-queue" noindex />

{#snippet label(hu: string, en: string)}
  <span lang="hu">{hu}</span> <span class="block text-sm font-normal">{en}</span>
{/snippet}

<main class="mx-auto max-w-2xl px-4 py-6 md:px-8">
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h1 class="text-xl font-bold text-action"><span lang="hu">Ellenőrzés</span> <span class="font-normal text-text-muted">Review queue</span></h1>
    <p class="text-sm text-text-muted" data-testid="today">
      <span lang="hu">ma jóváhagyva</span> (confirmed today): <strong>{data.confirmedToday}</strong>
    </p>
  </div>

  <p class="mt-1 flex flex-wrap items-center gap-x-4 text-sm">
    {#if data.kind === 'usual'}
      <span lang="hu">Csak szóalakok</span> (usual forms only).
      <a href="/review-queue" class="inline-flex min-h-11 items-center text-action underline"><span lang="hu">Minden</span>&nbsp;(everything)</a>
    {:else if data.kind === 'audio'}
      <span lang="hu">Csak hangfelvételek</span> (sound clips only).
      <a href="/review-queue" class="inline-flex min-h-11 items-center text-action underline"><span lang="hu">Minden</span>&nbsp;(everything)</a>
    {:else}
      <a href="/review-queue?kind=audio" class="inline-flex min-h-11 items-center text-action underline"><span lang="hu">Csak hangfelvételek</span>&nbsp;(sound clips only)</a>
    {/if}
    {#if !data.kind}
      <a href="/review-queue?kind=usual" class="inline-flex min-h-11 items-center text-action underline"><span lang="hu">Csak szóalakok</span>&nbsp;(usual forms only)</a>
    {/if}
  </p>

  <!-- always in the page, so that screen readers hear it -->
  <div role="alert">
    {#if lost}
      <p class="mt-4 rounded-md bg-warning-tint p-3 text-warning-strong">
        <span lang="hu">Nem sikerült elmenteni. Próbálja újra.</span> (Not saved. Try again.)
      </p>
    {:else if form?.error}
      <p class="mt-4 rounded-md bg-warning-tint p-3 text-warning-strong">
        {form.error}
        <!-- the typed text stays until the reviewer moves on -->
        {#if form.moved}
          <a href={start} data-sveltekit-reload class="mt-1 block font-semibold underline"><span lang="hu">Tovább</span> (continue)</a>
        {/if}
      </p>
    {/if}
  </div>

  {#if data.item}
    {#key data.item.id}
      <div class="mt-4 rounded-xl bg-card p-5 shadow-md" data-testid="review-item">
        {#if isUsual}
          <p class="mb-2 font-semibold text-text-muted"><span lang="hu">Melyik alak a gyakoribb?</span> (Which form is more usual?)</p>
        {/if}
        <p lang="hu" class="whitespace-pre-line break-words text-3xl font-semibold leading-snug text-text-strong" data-testid="hu">{data.item.hu}</p>
        {#if data.item.en}<p lang="en" class="mt-3 whitespace-pre-line text-lg text-text-muted">{data.item.en}</p>{/if}
        {#if data.item.audioUrl}
          <!-- the browser's own player: sharing AudioButton with this page costs the lesson pages a request -->
          <audio controls preload="none" src={(env.PUBLIC_AUDIO_BASE_URL ?? '').replace(/\/+$/, '') + data.item.audioUrl} aria-label="Meghallgatás (listen)" class="mt-4 w-full"></audio>
        {/if}
        {#if isClip}
          <p class="mt-4 font-semibold text-text-strong">{@render label('Jól hallható a különbség?', 'Can the difference be heard clearly?')}</p>
        {/if}
      </div>

      <form method="POST" {action} use:enhance={send} class="mt-4">
        <input type="hidden" name="item" value={data.item.id} />
        <input type="hidden" name="state" value={data.item.state} />
        <button name="verdict" value="ok" disabled={busy} class="{big} bg-success text-on-action hover:bg-success-strong">
          {#if isUsual}{@render label(USUAL['Right order'], 'Right order')}{:else if isClip}{@render label('Igen', 'Yes')}{:else}{@render label('Jó', 'Good')}{/if}
        </button>
        {#if isUsual}
          {#each ['Other order', 'Both equally usual'] as choice}
            <button name="verdict" value={choice} disabled={busy} class="{big} mt-3 border-2 border-action-line bg-card text-action-hover">{@render label(USUAL[choice], choice)}</button>
          {/each}
        {/if}
      </form>

      {#if isClip}
      <form method="POST" {action} use:enhance={send} class="mt-3 space-y-3">
        <input type="hidden" name="item" value={data.item.id} />
        <input type="hidden" name="state" value={data.item.state} />
        <button name="verdict" value="fix" disabled={busy} class="{big} border-2 border-action-line bg-card text-action-hover">
          {@render label('Nem', 'No')}
        </button>
        <label class="block font-semibold text-text-strong">
          {@render label('Megjegyzés (nem kötelező, magyarul vagy angolul)', 'Note (optional, in Hungarian or English), sent with “No”')}
          <textarea name="note" rows="2" maxlength="4000" class={field}></textarea>
        </label>
      </form>
      {:else if !isUsual}

      <details class="mt-3">
        <summary class="{big} cursor-pointer list-none border-2 border-action-line bg-card text-center text-action-hover">
          {@render label('Javítás kell', 'Needs a correction')}
        </summary>
        <form method="POST" {action} use:enhance={send} class="mt-3 space-y-3">
          <input type="hidden" name="item" value={data.item.id} />
          <input type="hidden" name="state" value={data.item.state} />
          <input type="hidden" name="verdict" value="fix" />
          <label class="block font-semibold text-text-strong">
            {@render label('A helyes mondat', 'The correct sentence')}
            <textarea name="correction" lang="hu" rows="3" maxlength="4000" spellcheck="false" autocapitalize="off" class={field}>{data.item.hu}</textarea>
          </label>
          <label class="block font-semibold text-text-strong">
            {@render label('Megjegyzés (nem kötelező, magyarul vagy angolul)', 'Note (optional, in Hungarian or English)')}
            <textarea name="note" rows="2" maxlength="4000" class={field}></textarea>
          </label>
          <button disabled={busy} class="{big} bg-action text-on-action hover:bg-action-hover">{@render label('Mentés', 'Save')}</button>
        </form>
      </details>
      {/if}

      <p class="mt-4 text-center">
        <a href="/review-queue?skip={[...data.skip, data.item.id].join('.')}{kind}" class="inline-flex min-h-11 items-center px-4 text-action underline">
          <span lang="hu">Kihagyom</span>&nbsp;(skip)
        </a>
      </p>
    {/key}
  {:else}
    <p class="mt-6 rounded-xl bg-card p-5 shadow-md" data-testid="done">
      <span lang="hu" class="block text-xl font-semibold text-text-strong">Nincs több ellenőrizendő mondat. Köszönjük!</span>
      There is nothing left to check. Thank you!
      {#if data.skip.length}<a href={start} class="mt-2 block text-action underline"><span lang="hu">Kihagyott mondatok újbóli megjelenítése</span> (show the skipped sentences again)</a>{/if}
    </p>
  {/if}

  {#if data.last}
    <form method="POST" action="?/undo{query}" use:enhance={send} class="mt-6 border-t border-line pt-3 text-sm">
      <input type="hidden" name="id" value={data.last.id} />
      <p class="text-text-muted">
        <span lang="hu">Utolsó válasza</span> (your last answer): {#if data.last.choice}<span lang="hu">{USUAL[data.last.choice]}</span> ({data.last.choice}){:else}<span lang="hu">{data.last.verdict === 'ok' ? 'Jó' : 'Javítás kell'}</span>{/if},
        <span lang="hu" class="break-words" data-testid="last">{data.last.hu}</span>
      </p>
      <button disabled={busy} class="mt-2 min-h-11 rounded-md border border-line bg-card px-4 font-semibold">
        <span lang="hu">Visszavonás</span> (undo)
      </button>
    </form>
  {/if}
</main>
