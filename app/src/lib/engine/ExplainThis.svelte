<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { NEEDS_CONNECTION, offline } from '#lib/offline/status.ts';
  import { handOver } from '#lib/follow-up.ts';

  // `saved` settles when the answer has reached the server, which explains only answered exercises.
  let { exerciseId, answer, result, saved }: { exerciseId: string; answer: string; result: 'wrong' | 'accent'; saved?: Promise<unknown> } = $props();

  const MAX_ANSWER = 500;
  const UNAVAILABLE = /* i18n */ 'The tutor is unavailable right now.';
  let open = $state(false);
  let busy = $state(false);
  let text = $state('');
  let followUp = $state(false);
  let problem = $state('');
  let account = '';

  async function toggle() {
    open = !open;
    if (!open || busy || text) return;
    busy = true;
    problem = '';
    try {
      account = page.data.user?.id ?? '';
      await saved;
      const res = await fetch('/api/tutor/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exerciseId, answer: answer.slice(0, MAX_ANSWER), result, lang: $t.lang })
      });
      const body = await res.json().catch(() => null);
      if (res.ok) ({ explanation: text, followUp } = body);
      else problem = body?.message ?? UNAVAILABLE;
    } catch {
      problem = $offline ? NEEDS_CONNECTION : UNAVAILABLE;
    } finally {
      busy = false;
    }
  }

  function ask(e: MouseEvent) {
    e.preventDefault();
    handOver(text, account);
    goto('/tutor');
  }
</script>

<button onclick={toggle} aria-expanded={open} class="mt-2 min-h-11 rounded-md border border-field-line px-3 text-sm font-semibold text-action hover:bg-panel" data-testid="explain">{$t('Explain this')}</button>
<div role="status">
  {#if open}
    <div class="mt-2 rounded-lg bg-action-tint p-3 text-sm leading-relaxed text-heading ring-1 ring-action-line" data-testid="explanation">
      {#if busy}
        <p>{$t('Thinking…')}</p>
      {:else if problem}
        <p>{$t(problem)}</p>
      {:else}
        <p class="whitespace-pre-wrap break-words">{text}</p>
        {#if followUp}<a href="/tutor" onclick={ask} class="inline-flex min-h-11 items-center font-semibold text-action underline">{$t('Ask a follow-up')}</a>{/if}
      {/if}
    </div>
  {/if}
</div>
