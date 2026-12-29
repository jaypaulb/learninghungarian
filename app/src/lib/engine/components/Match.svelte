<script lang="ts">
  // One drop-down per left-hand item: works by keyboard and on a phone, with no dragging.
  let {
    left,
    right,
    value,
    choice = 'Choose…',
    onchange
  }: { left: string[]; right: string[]; value: (number | null)[] | undefined; choice?: string; onchange: (v: (number | null)[]) => void } = $props();

  function choose(l: number, e: Event) {
    const v = (e.target as HTMLSelectElement).value;
    onchange(left.map((_, i) => (i === l ? (v === '' ? null : Number(v)) : (value?.[i] ?? null))));
  }
</script>

<ul class="mt-2 space-y-2">
  {#each left as item, l}
    <li>
      <label class="flex flex-wrap items-center justify-between gap-2">
        <span>{item}</span>
        <select
          class="min-h-11 w-full rounded-md border border-field-strong bg-card px-2 sm:w-64"
          value={String(value?.[l] ?? '')}
          onchange={(e) => choose(l, e)}
        >
          <option value="">{choice}</option>
          {#each right as option, r}<option value={String(r)}>{option}</option>{/each}
        </select>
      </label>
    </li>
  {/each}
</ul>
