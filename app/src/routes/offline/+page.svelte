<script lang="ts">
  import { NOBODY } from '#lib/account-marker.ts';
  import { isSwitchedOff } from '#lib/features.ts';
  import { clearGuest, guestEvents } from '#lib/guest-progress.ts';
  import { megabytes } from '#lib/offline/audio.ts';
  import { wipe, type SavedPage } from '#lib/offline/db.ts';
  import { inShownLang, removePage, savedPages } from '#lib/offline/pages.ts';
  import { waiting } from '#lib/offline/queue.ts';
  import { refreshed } from '#lib/offline/status.ts';
  import Meta from '#lib/seo/Meta.svelte';

  let { data } = $props();
  let pages = $state.raw<SavedPage[]>();
  let unsent = $state(0);
  let used = $state<number>();
  let failure = $state('');
  let sure = $state(false);
  let heading: HTMLElement;

  async function read() {
    pages = await savedPages(data.accountMarker ?? NOBODY);
    unsent = data.user ? (await waiting(data.user.id)).length : 0;
    used = (await navigator.storage?.estimate?.())?.usage;
  }
  const attempt = (work: () => Promise<unknown>) =>
    work().then(read).catch(() => {
      pages ??= [];
      failure = 'This browser does not let the site keep pages on this device.';
    });
  $effect(() => {
    $refreshed;
    void attempt(async () => {});
  });

  async function remove(page: SavedPage) {
    await attempt(() => removePage(page));
    heading.focus(); // the button has gone
  }

  async function forget() {
    await attempt(async () => {
      await wipe();
      clearGuest();
    });
    sure = false;
    heading.focus();
  }

  const answers = $derived(data.user ? unsent : pages ? guestEvents().length : 0);
  const titleLang = (page: SavedPage) => (page.titleEn ? 'hu' : page.titleLang);
  const inEnglish = new Intl.DisplayNames(['en'], { type: 'language' });
  const outlined = 'min-h-11 shrink-0 rounded-md border px-4 text-sm font-semibold';
</script>

<Meta title="Saved for offline · Magyarul" description="The lessons and stories saved on this device." path="/offline" noindex />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 bind:this={heading} tabindex="-1" class="text-2xl font-bold text-action">Saved for offline</h1>
  <p class="mt-2 leading-relaxed">
    These pages, with their recordings and pictures, open on this device without a connection. Answers you give there are sent when you are connected again.
  </p>

  {#if unsent}
    <p class="mt-4 rounded-lg bg-warning-tint px-4 py-3 text-sm text-warning-strong" data-testid="unsent">
      {unsent === 1 ? 'One thing you did is' : `${unsent} things you did are`} kept on this device and will be sent when you are connected.
    </p>
  {/if}

  {#if pages?.length}
    <ul class="mt-6 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md" data-testid="saved">
      {#each pages as page (page.path)}
        <li class="flex items-center justify-between gap-4 px-5 py-3">
          <div class="min-w-0">
            <a href={page.path} class="inline-flex min-h-11 items-center font-semibold text-action underline"><span lang={titleLang(page)}>{page.title}</span></a>
            <p class="text-sm text-text-muted">
              {[page.titleEn, !inShownLang(page) && `saved in ${inEnglish.of(page.lang ?? 'en')}`, page.path === '/review' ? 'Due cards' : page.path.startsWith('/read/') ? 'Story' : 'Lesson', page.oneVoice ? 'both voices' : `${page.voice === 'm' ? 'male' : 'female'} voice`, megabytes(page.bytes)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type="button" class="{outlined} border-error text-error hover:bg-error-tint" onclick={() => remove(page)}>Remove<span class="sr-only" lang={titleLang(page)}> {page.title}</span></button>
        </li>
      {/each}
    </ul>
  {:else if pages}
    <p class="mt-6">Nothing is saved yet. Open a <a href="/learn" class="font-semibold text-action underline">lesson</a>{#if !isSwitchedOff('/read')}{' '}or a <a href="/read" class="font-semibold text-action underline">story</a>{/if} and press “Save for offline”.</p>
  {:else}
    <p class="mt-6 text-text-muted">Looking…</p>
  {/if}
  {#if failure}<p role="alert" class="mt-3 text-sm text-error">{failure}</p>{/if}
  {#if used}<p class="mt-4 text-sm text-text-muted" data-testid="used">In all, this site uses {megabytes(used)} on this device, including the site itself.</p>{/if}

  {#if pages?.length || answers}
    <section aria-labelledby="forget" class="mt-10">
      <h2 id="forget" class="text-lg font-semibold text-text-strong">Forget this device</h2>
      <p class="mt-1 text-sm leading-relaxed">
        Removes every saved page{answers ? `, and ${answers === 1 ? 'one answer' : `${answers} answers`} kept only on this device, for good` : ''}. Signing out does the same.
      </p>
      <button type="button" class="{outlined} mt-3 border-error text-error hover:bg-error-tint" onclick={() => (sure ? forget() : (sure = true))}
        >{sure ? 'Really remove everything' : 'Remove everything'}</button
      >
    </section>
  {/if}
</main>
