<script lang="ts">
  import { t } from '#lib/i18n.ts';
</script>

<button type="button" lang={$t.own} class="min-h-11 rounded-md border border-action px-4 text-sm font-semibold text-action hover:bg-action-tint" onclick={() => window.print()}>{$t('Print')}</button>
