<script lang="ts">
  import { onMount } from 'svelte';
  import { ACCOUNT_COOKIE } from '#lib/account-marker.ts';
  import Meta from '#lib/seo/Meta.svelte';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  let notice = $state<HTMLElement>();
  onMount(() => notice?.focus());
  const panel = 'mt-5 rounded-xl bg-card p-5 shadow-md';
  const field = 'mt-1 block min-h-11 w-full rounded-md border border-text-muted bg-card px-3 text-base font-normal';
  const button = 'min-h-11 rounded-md bg-action px-4 py-2 text-sm font-semibold text-on-action hover:bg-action-hover';
</script>

<Meta title="Your classes" description="Join a class or set work for your learners." path="/classes" noindex />

{#snippet work(items: PageProps['data']['learning'][number]['work'])}
  <ul class="mt-2 divide-y divide-line">
    {#each items as item}
      <li class="flex flex-wrap items-center justify-between gap-x-3 py-2">
        <a class="inline-flex min-h-11 items-center font-semibold text-action underline" href={item.href}>{item.title}</a>
        <span class="text-sm text-text-muted">Due {item.due}</span>
      </li>
    {:else}
      <li>No work assigned yet.</li>
    {/each}
  </ul>
{/snippet}

{#snippet confirmChange(classId: string, nickname?: string)}
  <details class="group mt-1 text-sm">
    <summary class="cursor-pointer py-3 font-semibold text-error">
      <span class="group-open:hidden">{nickname ? 'Remove ' + nickname : 'Replace join code'}</span>
      <span class="hidden group-open:inline">Cancel</span>
    </summary>
    <form method="POST" action={nickname ? '?/removeMember' : '?/replaceCode'}>
      <input type="hidden" name={ACCOUNT_COOKIE} value={data.accountMarker} />
      <input type="hidden" name="classId" value={classId} />
      {#if nickname}
        <input type="hidden" name="nickname" value={nickname} />
        <p>You will lose access to {nickname}’s results. They can rejoin with a valid code.</p>
      {:else}
        <p>The old code will stop working immediately. Current members will stay in the class.</p>
      {/if}
      <button class="mt-2 min-h-11 rounded-md bg-error px-4 font-semibold text-on-action">
        {nickname ? 'Confirm removal of ' + nickname : 'Confirm new code'}
      </button>
    </form>
  </details>
{/snippet}

<main class="mx-auto max-w-3xl break-words px-4 py-8 text-text md:px-8">
  <h1 class="text-2xl font-bold text-action">Your classes</h1>
  <p class="mt-1 text-sm text-text-muted">For teachers and learners aged 16 and up.</p>
  {#if form?.message}<p bind:this={notice} tabindex="-1" role="alert" class="mt-4 rounded-md bg-error-tint p-3 text-error">{form.message}</p>{/if}

  {#each data.learning as group}
    <section class={panel}>
      <h2 class="text-lg font-semibold text-text-strong">{group.name}</h2>
      <p class="text-sm">Your nickname is {group.nickname}.</p>
      {@render work(group.work)}
      <form method="POST" action="?/leave" class="mt-4">
        <input type="hidden" name="classId" value={group.id} />
        <button class="min-h-11 rounded-md border border-error px-3 text-sm font-semibold text-error">Leave class</button>
      </form>
    </section>
  {/each}

  <section tabindex="-1" id="join" class={panel}>
    {#if form?.invite}
      {const invite = $derived(form.invite)}
      <h2 bind:this={notice} tabindex="-1" class="text-lg font-semibold text-text-strong">Join {invite.group.name}?</h2>
      {@render work(invite.work)}
      <p class="mt-3">Your teacher will see only your nickname, completion and first-try accuracy for lessons and stories assigned to this class. This includes earlier results and work assigned later.</p>
      <p class="mt-2">Your email, answers, writing, conversations and other activity stay private. Leave at any time to end access.</p>
      <form method="POST" action="?/join" class="mt-4 space-y-3">
        <input type="hidden" name="code" value={invite.code} />
        <input type="hidden" name="classId" value={invite.group.id} />
        <label class="block font-semibold">Class nickname<input class={field} name="nickname" required maxlength="60" /></label>
        <label class="flex min-h-11 items-center gap-3"><input type="checkbox" name="agree" value="yes" required /> I am 16 or older and agree to share these results.</label>
        <button class={button}>Join class</button>
        <a class="ml-3 inline-flex min-h-11 items-center p-2 text-action underline" href="/classes">Cancel</a>
      </form>
    {:else}
      <h2 class="text-lg font-semibold text-text-strong">Join a class</h2>
      <form method="POST" action="?/preview" class="mt-3 flex flex-wrap items-end gap-3">
        <label class="min-w-0 flex-auto font-semibold">Join code<input class={field} name="code" required autocomplete="off" autocapitalize="off" /></label>
        <button class={button}>Preview class</button>
      </form>
    {/if}
  </section>

  <h2 tabindex="-1" id="teach" class="mt-8 text-xl font-bold text-action">Teach a class</h2>
  {#each data.teaching as group}
    {const members = $derived([...new Set(group.results.map((r) => r.nickname))])}
    <section tabindex="-1" id="class-{group.id}" class={panel}>
      <h3 class="text-lg font-semibold text-text-strong">{group.name}</h3>
      <p class="mt-1">Join code <code class="select-all break-all rounded bg-action-tint px-2 py-1" data-testid="code">{group.code}</code></p>
      <p class="mt-2 text-sm text-text-muted">Share only with your learners. Anyone with the code can join.</p>
      {@render confirmChange(group.id)}
      <h4 class="mt-5 font-semibold">Assignments</h4>
      {@render work(group.work)}
      {#if data.choices}
        <form method="POST" action="?/assign" class="mt-3 flex flex-wrap items-end gap-3">
          <input type="hidden" name="classId" value={group.id} />
          <label class="min-w-0 flex-[1_1_16rem] font-semibold">Lesson or story
            <select class={field} name="item" required>
              <option value="">Choose work</option>
              {#each ['lessons', 'stories'] as kind}
                {const items = $derived(kind === 'lessons' ? data.choices.lessons : data.choices.stories)}
                {#if items.length}
                  <optgroup label={kind === 'lessons' ? 'Lessons' : 'Stories'}>
                    {#each items as item}
                      <option value="{kind === 'lessons' ? 'lesson' : 'story'}:{item.id}">{item.tier} · {item.title}</option>
                    {/each}
                  </optgroup>
                {/if}
              {/each}
            </select>
          </label>
          <label class="font-semibold">Due date<input class={field} name="due" type="date" required /></label>
          <button class={button}>Assign</button>
        </form>
      {/if}
      <h4 class="mt-6 font-semibold">Members and results</h4>
      {#if members.length}
        <p class="mt-1 text-sm text-text-muted">Accuracy counts first tries on answered questions. A dash means no answers yet.</p>
        {#each group.work as item}
          <table class="mt-4 w-full table-fixed text-left text-sm">
            <caption class="pb-2 text-left font-semibold">{item.title}</caption>
            <thead><tr><th scope="col">Nickname</th><th scope="col">Completed</th><th scope="col">Accuracy</th></tr></thead>
            <tbody>
              {#each group.results.filter((r) => r.href === item.href) as result}
                <tr class="border-t border-line">
                  <th scope="row" class="py-2 pr-2 font-normal">{result.nickname}</th>
                  <td>{result.complete ? 'Yes' : 'No'}</td>
                  <td>{result.accuracy === null ? '—' : Math.round(result.accuracy * 100) + '%'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/each}
        <h4 class="mt-5 font-semibold">Manage members</h4>
        {#each members as member}
          {@render confirmChange(group.id, member)}
        {/each}
      {:else}
        <p class="mt-1 text-sm text-text-muted">No learners have joined yet.</p>
      {/if}
    </section>
  {/each}
  <form method="POST" action="?/create" class="{panel} flex flex-wrap items-end gap-3">
    <label class="min-w-0 flex-auto font-semibold">Class name<input class={field} name="name" required maxlength="60" /></label>
    <button class={button}>Create class</button>
  </form>
</main>
