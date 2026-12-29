<!-- “Save for offline” on a lesson or a story. Use it inside {#key path}. -->
<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { onMount, untrack } from 'svelte';
  import { page } from '$app/state';
  import * as env from '$app/env/public';
  import { NOBODY } from '#lib/account-marker.ts';
  import { OFFLINE } from '#lib/features.ts';
  import { voice, type Voice } from '#lib/voice.ts';
  import { megabytes } from './audio';
  import type { SavedPage } from './db';
  import { inShownLang, NotSaved, savedPages, savePage } from './pages';
  import { NEEDS_CONNECTION, offline, refreshed, savedHere } from './status';

  let {
    path,
    also = [],
    title,
    titleEn,
    titleLang,
    version,
    oneVoice = false,
    bytes
  }: { path: string; /** Pages that go with it. Their recordings and pictures must be among this page's. */ also?: string[]; title: string; titleEn?: string; titleLang?: string; version: number; /** Each line has its speaker's voice, whichever is chosen. */ oneVoice?: boolean; /** Of the recordings and pictures, where known. */ bytes: Record<Voice, number | null> } = $props();

  let possible = $state(OFFLINE); // until the browser says otherwise
  let ready = $state(false);
  let saved = $state.raw<SavedPage>();
  let progress = $state('');
  let failure = $state('');
  const owner = $derived(page.data.accountMarker ?? NOBODY);
  // In the other voice it is saved again. `f` keeps every address as it is stored, which is what a page with fixed voices plays.
  const asked = $derived<Voice>(oneVoice ? 'f' : $voice);
  /** This page is that copy, shown by the worker, which says above it that it is in another language (fallback.ts). */
  let isCopy = $state(false);
  // One in another language is saved again by itself. Until there is a connection for that, it is what can be had.
  const done = $derived(!!saved && saved.voice === asked && (inShownLang(saved) || $offline || isCopy));
  const size = $derived(bytes[asked] ? ` (${megabytes(bytes[asked], $t)})` : '');

  onMount(async () => {
    possible = OFFLINE && 'serviceWorker' in navigator && 'caches' in window && 'indexedDB' in window;
    if (!possible) return;
    await look();
    ready = true;
  });
  async function look() {
    isCopy = !!document.getElementById('saved-in');
    saved = await savedPages(owner).then((all) => all.find((p) => p.path === path), () => undefined);
  }
  // It may have been saved again in the language chosen now.
  $effect(() => {
    if ($refreshed && untrack(() => ready && !(saved && inShownLang(saved)))) void look();
  });

  async function save() {
    if (progress || done) return;
    failure = '';
    if ($offline) return void (failure = NEEDS_CONNECTION);
    progress = $t('Saving…');
    try {
      saved = await savePage({ owner, path, title, titleEn, titleLang, version, voice: asked, oneVoice }, also, env.PUBLIC_AUDIO_BASE_URL, (n, of) => {
        if (of) progress = $t('Saving… {n} of {of} files', { n, of });
      });
      savedHere.set(true);
    } catch (e) {
      failure =
        e instanceof NotSaved
          ? e.message
          : (e as Error).name === 'QuotaExceededError'
            ? /* i18n */ 'There is not enough room on this device. Remove a saved page first.'
            : /* i18n */ 'Couldn’t save this page. Check your connection and try again.';
    }
    progress = '';
  }
</script>

{#if possible}
  <div lang={$t.own} class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="save-offline" data-title={title} data-title-en={titleEn} data-title-lang={titleLang}>
    <!-- Not `disabled` once pressed, which would drop the focus. -->
    <button
      type="button"
      class="min-h-11 rounded-md border border-action px-3 font-semibold text-action hover:bg-action-tint disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60"
      disabled={!ready}
      aria-disabled={!!progress || done}
      onclick={save}>{done ? `✓ ${$t('Saved for offline')}` : `${$t('Save for offline')}${size}`}</button
    >
    {#if saved}<a href="/offline" class="inline-flex min-h-11 items-center font-semibold text-action underline">{$t('Your saved pages')}</a>{/if}
    <p role="status" class="text-text-muted">
      {progress}{#if !progress && done && saved?.missing}{saved.missing === 1 ? $t('One recording could not be found, so there is no sound for it.') : $t('{n} recordings could not be found, so there is no sound for them.', { n: saved.missing })}{/if}
    </p>
    {#if failure}<p role="alert" class="w-full text-error">{$t(failure)}</p>{/if}
  </div>
{/if}
