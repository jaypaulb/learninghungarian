<script lang="ts">
  // A question as it is asked in an exam: it takes an answer and says nothing about it.
  import Match from '#lib/engine/components/Match.svelte';
  import { MAX_ANSWER, points, type Answer, type PublicItem } from '#lib/engine/exam-rules.ts';

  import { RUN_TEXT, type RunText } from './run-text';

  let {
    item,
    number,
    value,
    lang,
    text = RUN_TEXT.en,
    onanswer
  }: {
    item: PublicItem;
    number: number;
    value: Answer | undefined;
    /** The language of the question and its choices, where it is not the page's. */
    lang?: 'hu';
    text?: RunText;
    onanswer: (v: Answer) => void;
  } = $props();

  const parts = $derived(item.payload.prompt.split('___'));
  const label = $derived(text.question(number));
</script>

<fieldset class="min-w-0 rounded-lg border border-line bg-card p-4" data-item={item.id} {lang}>
  <legend class="px-1 text-sm font-semibold text-text-muted" lang={lang && text === RUN_TEXT.en ? 'en' : undefined}>
    {label} · {text.points(points(item.points))}
  </legend>
  {#if item.type === 'mcq' || item.type === 'match'}
    <p>{item.payload.prompt}</p>
  {/if}

  {#if item.type === 'mcq'}
    <div class="mt-2 space-y-2">
      {#each item.payload.options ?? [] as option, i}
        <label class="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 has-[:checked]:border-action has-[:checked]:bg-action-tint">
          <input type="radio" name={item.id} checked={value === i} onchange={() => onanswer(i)} />
          <span>{option}</span>
        </label>
      {/each}
    </div>
  {:else if item.type === 'match'}
    <Match left={item.payload.left!} right={item.payload.right!} value={value as (number | null)[] | undefined} choice={text.choice} onchange={onanswer} />
  {:else}
    <p class="leading-loose">
      {#each parts as part, i}
        {part}{#if i < parts.length - 1}
          {#if item.type === 'dropdown'}
            <select
              class="mx-1 min-h-11 max-w-[calc(100%-0.5rem)] rounded-md border border-field-strong bg-card px-2"
              aria-label="{label}: {text.choose}"
              value={(value as string) ?? ''}
              onchange={(e) => onanswer(e.currentTarget.value)}
            >
              <option value="">…</option>
              {#each item.payload.options ?? [] as option}<option value={option}>{option}</option>{/each}
            </select>
          {:else}
            <input
              class="mx-1 min-h-11 w-40 max-w-full rounded-md border border-field-strong px-3 text-center"
              aria-label="{label}: {text.yourAnswer}"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              maxlength={MAX_ANSWER}
              value={(value as string) ?? ''}
              oninput={(e) => onanswer(e.currentTarget.value)}
            />
          {/if}
        {/if}
      {/each}
    </p>
  {/if}
</fieldset>
