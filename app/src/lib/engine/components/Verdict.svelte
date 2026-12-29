<script lang="ts">
  import { t } from '#lib/i18n.ts';
  import { FEEDBACK, type AnswerClass } from '#lib/engine/validate.ts';

  let { result, id = 'feedback', class: spacing = '' }: { result: AnswerClass | null; id?: string; class?: string } = $props();
</script>

<!-- Mount before the answer so assistive technology observes the change. -->
<span aria-live="polite" aria-atomic="true" class={spacing}>
  {#if result}
    {const message = $derived(FEEDBACK[result])}
    <span class="text-sm" data-testid={id}>{#if message.hu}<span lang="hu">{message.hu}</span>{' '}{/if}{$t(message.en)}</span>
  {/if}
</span>
