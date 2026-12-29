<script lang="ts">
  import { t } from '#lib/i18n.ts';
  // What happens to answers given before signing in. A new account, or one with no answers, gets
  // them at once. An account with answers of its own is asked first.
  import { afterNavigate, invalidateAll } from '$app/navigation';
  import { allowGuestMerge, claimGuest, clearGuest, GUEST_BATCH, guestEvents, guestOwner, removeGuestEvents } from '#lib/guest-progress.ts';

  let { userId }: { userId?: string } = $props();

  // the account the question is for
  let askFor = $state<string>();
  let failed = $state(false);
  let busy = $state(false);

  /** Oldest first, a batch at a time. What has arrived leaves the list, so it can stop anywhere. */
  async function merge(accountId: string) {
    if (!claimGuest(accountId)) return void (askFor = undefined);
    allowGuestMerge(accountId);
    failed = false;
    const events = guestEvents().sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
    for (let i = 0; i < events.length; i += GUEST_BATCH) {
      // another tab may have signed out or discarded the list meanwhile
      if (guestOwner()?.id !== accountId) break;
      const batch = events.slice(i, i + GUEST_BATCH);
      const res = await fetch('/api/progress/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, events: batch })
      }).catch(() => null);
      if (!res?.ok) {
        failed = true;
        // another account is signed in now, so the page has to find out which
        if (res?.status === 409) await invalidateAll();
        return;
      }
      removeGuestEvents(batch);
    }
    askFor = undefined;
    await invalidateAll();
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    try {
      await task();
    } finally {
      busy = false;
    }
  }

  // Runs on the first load too. A request that fails is tried again on the next page.
  afterNavigate(() => {
    // read first: this is also what clears the list after a sign-out
    const pending = guestEvents().length > 0;
    const owner = guestOwner();
    if (!userId || !pending || (owner && owner.id !== userId)) return void (askFor = undefined);
    const id = userId;
    run(async () => {
      if (owner?.add) return merge(id);
      const res = await fetch('/api/progress/merge').catch(() => null);
      if (!res?.ok) return;
      const account = await res.json();
      // claimed only once the server agrees: this page may be left over from a signed-out account
      if (account.accountId !== id) await invalidateAll();
      else if (!claimGuest(id)) return;
      else if (account.hasProgress) askFor = id;
      else await merge(id);
    });
  });

  function discard() {
    clearGuest();
    askFor = undefined;
  }
</script>

{#if askFor && askFor === userId}
  <section aria-label={$t('Progress on this device')} class="mx-auto mt-4 max-w-3xl px-4 md:px-8">
    <div class="rounded-lg border border-action-line bg-card p-4 text-sm shadow-md">
      <p class="font-semibold text-text-strong">{$t('This device has progress from before you signed in. Add it to your account?')}</p>
      {#if failed}<p role="alert" class="mt-1 text-error">{$t('That did not work. Check your connection and try again.')}</p>{/if}
      {#if busy}<p role="status" class="mt-1 text-text-muted">{$t('Adding your answers…')}</p>{/if}
      <div class="mt-3 flex gap-3">
        <button disabled={busy} onclick={() => run(() => merge(askFor!))} class="min-h-11 rounded-md bg-action px-4 py-2 font-semibold text-on-action hover:bg-action-hover disabled:opacity-60">{$t('Add')}</button>
        <button disabled={busy} onclick={discard} class="min-h-11 rounded-md border border-action-line px-4 py-2 font-semibold text-action hover:bg-action-tint disabled:opacity-60">{$t('Discard')}</button>
      </div>
    </div>
  </section>
{/if}
