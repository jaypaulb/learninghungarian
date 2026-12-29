<!-- Words and phrases with their meaning, and the buttons that put them in the learner's review. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { EndingItem } from '#lib/server/stories/ending.ts';
  import HuText from './HuText.svelte';

  let {
    groups,
    url,
    accountId,
    tap = false
  }: {
    groups: { heading?: string; items: EndingItem[] }[];
    /** Takes `{ cardId }`, or `{}` for all of them. */
    url: string;
    accountId?: string;
    /** The words can be tapped for their dictionary entry and recording. */
    tap?: boolean;
  } = $props();

  let ready = $state(false);
  onMount(() => void (ready = true));

  let added = $state<Record<string, true>>({});
  let busy = $state(false);
  let failure = $state('');
  const has = (item: EndingItem) => item.inReview || !!added[item.cardId!];
  const cards = $derived(groups.flatMap((g) => g.items).filter((i) => i.cardId));
  const allAdded = $derived(cards.every(has));

  /** One card, or all of them. */
  async function add(cardId?: string) {
    if (busy) return;
    busy = true;
    failure = '';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId })
      });
      if (res.ok) for (const card of cards) if (!cardId || card.cardId === cardId) added[card.cardId!] = true;
      if (!res.ok) failure = (await res.json().catch(() => null))?.message ?? 'Couldn’t save that. Try again.';
    } catch {
      failure = 'Couldn’t save that. Check your connection and try again.';
    }
    busy = false;
  }

  // Not `disabled` once pressed, which would drop the focus.
  const button =
    'min-h-11 shrink-0 rounded-md border border-action px-3 text-sm font-semibold text-action hover:bg-action-tint disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60';
</script>

{#snippet list(items: EndingItem[])}
  <ul class="divide-y divide-line">
    {#each items as item (item.hu)}
      <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
        <p class="min-w-0 break-words"><span lang="hu" class="text-lg text-text-strong">{#if tap}<HuText text={item.hu} />{:else}{item.hu}{/if}</span>{#if item.en}<span class="sr-only">: </span><span class="block text-sm text-text-muted">{item.en}</span>{/if}</p>
        {#if accountId && item.cardId}
          {const mine = $derived(has(item))}
          <button type="button" class={button} disabled={!ready} aria-disabled={mine || busy} onclick={() => mine || add(item.cardId!)}
            >{mine ? '✓ In your review' : 'Add to my review'}<span class="sr-only">&nbsp;<span lang="hu">{item.hu}</span></span></button
          >
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<div class="mt-3 rounded-xl bg-card px-4 py-2 shadow-md md:px-6">
  {#each groups as { heading, items }, i}
    {#if heading && i}<h3 class="mt-2 border-t border-line pt-4 font-semibold text-text-strong">{heading}</h3>{/if}
    {@render list(items)}
  {/each}
</div>
{#if !accountId}
  <p class="mt-3 text-sm text-text-muted"><a href="/login" class="font-semibold text-action underline">Sign in</a> to add these to your review.</p>
{:else if cards.length}
  <button type="button" class="{button} mt-3" disabled={!ready} aria-disabled={allAdded || busy} onclick={() => allAdded || add()}
    >{allAdded ? '✓ All in your review' : 'Add all to my review'}</button
  >
{/if}
{#if failure}<p role="alert" class="mt-2 text-sm text-error">{failure}</p>{/if}
