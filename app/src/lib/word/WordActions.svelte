<!-- The two buttons of the popover and of a word's page, for a signed-in learner: add the word to review, mark it known. -->
<script module lang="ts">
  import type { WordState } from '#lib/server/words/state.ts';

  // By entry, so that two readings of one word show the same state, and a reopened popover the saved one.
  // The page's account only: a change of account loads the page anew.
  const states = $state<Record<number, WordState>>({});

  /** The state that came with a look-up or a page. In the browser only: on the server this would be shared by everybody. */
  export const remember = (found: Record<number, WordState>) => void Object.assign(states, found);
</script>

<script lang="ts">
  let { entryId, hasMeaning }: { entryId: number; hasMeaning: boolean } = $props();

  let busy = $state(false);
  let failure = $state('');
  const word = $derived(states[entryId] ?? { marked: false, inReview: false });

  async function save(path: string, body: Record<string, unknown>, set: Partial<typeof word>) {
    if (busy) return;
    busy = true;
    failure = '';
    try {
      const res = await fetch(`/api/words/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entryId, ...body })
      });
      if (res.ok) states[entryId] = { ...word, ...set };
      else failure = (await res.json().catch(() => null))?.message ?? 'Couldn’t save that. Try again.';
    } catch {
      failure = 'Couldn’t save that. Check your connection and try again.';
    }
    busy = false;
  }

  // Not `disabled`, which would drop the focus out of the popover.
  const button =
    'min-h-11 rounded-md border border-action px-3 font-semibold text-action hover:bg-action-tint aria-disabled:cursor-default aria-disabled:opacity-60';
</script>

<div class="flex flex-wrap gap-2" data-testid="word-actions">
  {#if word.inReview}
    <button type="button" class={button} aria-disabled="true">✓ In your review</button>
  {:else if hasMeaning}
    <button type="button" class={button} aria-disabled={busy} onclick={() => save('deck', {}, { inReview: true })}>
      Add to my review
    </button>
  {/if}
  <button
    type="button"
    class="{button} aria-pressed:bg-action-tint"
    aria-pressed={word.marked}
    aria-disabled={busy}
    onclick={() => save('known', { known: !word.marked }, { marked: !word.marked })}
  >
    {#if word.marked}<span aria-hidden="true">✓&nbsp;</span>{/if}I know this word
  </button>
</div>
{#if failure}<p role="alert" class="text-error">{failure}</p>{/if}
