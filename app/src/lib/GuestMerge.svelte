<script lang="ts">
  // What happens to answers given before signing in. A new account, or one with no answers, gets
  // them at once. An account with answers of its own is asked first.
  import { afterNavigate, invalidateAll } from '$app/navigation';
  import { clearGuest, guestEvents, removeGuestEvents } from '$lib/guest-progress';

  let { userId }: { userId?: string } = $props();

  // the account the question is for
  let askFor = $state<string>();
  let failed = $state(false);
  let busy = $state(false);

  async function merge(accountId: string) {
    const events = guestEvents();
    const res = await fetch('/api/progress/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId, events })
    }).catch(() => null);
    failed = !res?.ok;
    if (res?.ok) {
      removeGuestEvents(events);
      askFor = undefined;
    }
    // also after a 409: another account is signed in now, so the page has to find out which
    if (res?.ok || res?.status === 409) await invalidateAll();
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
    if (!userId || guestEvents().length === 0) return void (askFor = undefined);
    const id = userId;
    run(async () => {
      const res = await fetch('/api/progress/merge').catch(() => null);
      if (!res?.ok) return;
      if ((await res.json()).hasProgress) askFor = id;
      else await merge(id);
    });
  });

  function discard() {
    clearGuest();
    askFor = undefined;
  }
</script>

{#if askFor && askFor === userId}
  <section aria-label="Progress on this device" class="mx-auto mt-4 max-w-3xl px-4 md:px-8">
    <div class="rounded-lg border border-action-line bg-card p-4 text-sm shadow-md">
      <p class="font-semibold text-text-strong">This device has progress from before you signed in. Add it to your account?</p>
      {#if failed}<p role="alert" class="mt-1 text-error">That did not work. Check your connection and try again.</p>{/if}
      <div class="mt-3 flex gap-3">
        <button disabled={busy} onclick={() => run(() => merge(askFor!))} class="min-h-11 rounded-md bg-action px-4 py-2 font-semibold text-on-action hover:bg-action-hover disabled:opacity-60">Add</button>
        <button disabled={busy} onclick={discard} class="min-h-11 rounded-md border border-action-line px-4 py-2 font-semibold text-action hover:bg-action-tint disabled:opacity-60">Discard</button>
      </div>
    </div>
  </section>
{/if}
