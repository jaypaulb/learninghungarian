<script lang="ts">
  // One writing task while it is sat. The text goes the same way as every other exam answer.
  import { tick } from 'svelte';
  import { MAX_TEXT, type PublicTask } from '$lib/engine/exam-rules';
  import { countWords } from '$lib/writing';

  let { task, number, value, onanswer }: { task: PublicTask; number: number; value: string; onanswer: (text: string) => void } = $props();

  let box = $state<HTMLTextAreaElement>();
  const words = $derived(countWords(value));
  const [min, max] = $derived(task.words);

  async function insert(letter: string) {
    if (!box) return;
    const { selectionStart: start, selectionEnd: end } = box;
    if (box.value.length - (end - start) >= MAX_TEXT) return;
    box.setRangeText(letter, start, end, 'end');
    onanswer(box.value);
    await tick();
    box.focus();
  }
</script>

<section class="space-y-2" data-task={task.id}>
  <h3 class="font-semibold text-text-strong">Task {number}: {task.prompt.en}</h3>
  <p class="text-lg" lang="hu">{task.prompt.hu}</p>
  <p class="text-sm text-text-muted">Cover these points, in {min} to {max} words:</p>
  <ul class="list-disc pl-5">
    {#each task.points as point}
      <li>{point.en} <span class="text-text-muted" lang="hu">({point.hu})</span></li>
    {/each}
  </ul>
  <label for="writing-{task.id}" class="block font-semibold text-text-strong">Your text for task {number}</label>
  <div class="flex flex-wrap gap-1" role="group" aria-label="Hungarian letters for task {number}">
    {#each 'áéíóöőúüű' as letter}
      <button type="button" lang="hu" onclick={() => insert(letter)} class="min-h-11 min-w-11 rounded-md border border-line bg-card text-lg hover:bg-action-tint">{letter}</button>
    {/each}
  </div>
  <textarea
    id="writing-{task.id}"
    bind:this={box}
    {value}
    oninput={(e) => onanswer(e.currentTarget.value)}
    lang="hu"
    rows="10"
    maxlength={MAX_TEXT}
    spellcheck="false"
    autocomplete="off"
    autocorrect="off"
    autocapitalize="off"
    class="w-full rounded-md border border-line bg-card p-3 leading-relaxed"
  ></textarea>
  <p class="flex flex-wrap justify-between gap-x-4 text-sm text-text-muted">
    <span data-testid="word-count">
      {words} {words === 1 ? 'word' : 'words'} ·
      {words < min ? `${min - words} more to reach the target` : words > max ? `${words - max} over the target` : 'within the target'}
    </span>
    <span>{value.length} of {MAX_TEXT} characters</span>
  </p>
</section>
