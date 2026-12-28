<script lang="ts">
  import type { Step } from './session';
  let { step }: { step: Step } = $props();
</script>

{step.name}{#if step.hu}{' '}<span lang="hu">{step.hu}</span> ({step.en}){/if}
