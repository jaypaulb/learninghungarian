<script lang="ts">
  import { voice, type Voice } from '$lib/voice';
  let { tall = false }: { /** 44 px high, for a bar of its own. */ tall?: boolean } = $props();
</script>

<div role="group" aria-label="Speaker voice" class="flex overflow-hidden rounded-md border border-action-line text-xs font-semibold">
  {#each [['f', 'Female'], ['m', 'Male']] as [v, label]}
    <button
      type="button"
      onclick={() => voice.set(v as Voice)}
      aria-pressed={$voice === v}
      aria-label="{label} voice"
      title="{label} voice"
      class="whitespace-nowrap px-2 py-2 text-text-muted hover:bg-action-tint aria-pressed:bg-action aria-pressed:text-on-action {tall ? 'min-h-11' : ''}"
      >{label}</button
    >
  {/each}
</div>
