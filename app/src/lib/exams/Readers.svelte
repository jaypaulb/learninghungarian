<script lang="ts">
  // The easy readers about one topic of the cultural knowledge exam.
  let { readers }: { readers: { id: string; title: string; titleEn: string; level: string; read: boolean }[] } = $props();
</script>

<ul class="mt-2 space-y-1">
  {#each readers as { id, title, titleEn, level, read } (id)}
    <li>
      <a href="/read/{id}" class="inline-flex min-h-11 flex-wrap items-center gap-x-2 text-action hover:underline">
        <span lang="hu" class="font-semibold">{title}</span>
        <span class="text-sm text-text-muted">{titleEn} · {level}{read ? ' · ✓ read' : ''}</span>
      </a>
    </li>
  {/each}
</ul>
