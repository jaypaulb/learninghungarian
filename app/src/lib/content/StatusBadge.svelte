<!-- The honest-labelling ladder of DESIGN.md. -->
<script module lang="ts">
  const STATUS = {
    draft: { text: 'draft', cls: 'bg-warning-tint text-warning-strong' },
    reviewed: { text: 'AI-drafted, provisional', cls: 'bg-info-tint text-info-strong' },
    community_verified: { text: 'community-verified', cls: 'bg-success-tint text-success-strong' },
    native_verified: { text: 'verified by a native speaker', cls: 'bg-success-tint text-success-strong' }
  };
</script>

<script lang="ts">
  let { status }: { status: keyof typeof STATUS } = $props();
</script>

<span class="rounded-full px-2 py-0.5 text-xs {STATUS[status].cls}">{STATUS[status].text}</span>
