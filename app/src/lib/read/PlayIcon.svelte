<!-- An icon and no text, so that it is no part of the sentence it stands in. -->
<script lang="ts">
  let { name, size = 20 }: { name: 'play' | 'pause' | 'previous' | 'next'; size?: number } = $props();
  const paths = {
    play: 'M7 4v16l13-8z',
    pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
    previous: 'M5 4h3v16H5zM20 4v16L9 12z',
    next: 'M16 4h3v16h-3zM4 4v16l11-8z'
  };
</script>

<svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true"><path d={paths[name]} /></svg>
