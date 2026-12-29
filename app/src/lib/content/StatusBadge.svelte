<!-- The honest-labelling ladder of DESIGN.md. -->
<script module lang="ts">
  const STATUS = {
    draft: { text: /* i18n */ 'draft', cls: 'bg-warning-tint text-warning-strong' },
    reviewed: { text: /* i18n */ 'AI-drafted, provisional', cls: 'bg-info-tint text-info-strong' },
    community_verified: { text: /* i18n */ 'community-verified', cls: 'bg-success-tint text-success-strong' },
    native_verified: { text: /* i18n */ 'verified by a native speaker', cls: 'bg-success-tint text-success-strong' }
  };
</script>

<script lang="ts">
  import { t } from '#lib/i18n.ts';
  let { status }: { status: keyof typeof STATUS } = $props();
</script>

<span lang={$t.own} class="rounded-full px-2 py-0.5 text-xs {STATUS[status].cls}">{$t(STATUS[status].text)}</span>
