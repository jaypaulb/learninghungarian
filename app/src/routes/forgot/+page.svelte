<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { form } = $props();
</script>

<Meta title="Forgot your password? · Magyarul" description="Ask for a new Magyarul password." path="/forgot" noindex />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-teal-700">Forgot your password?</h1>
  {#if form?.sent}
    <p role="status" class="mt-4 text-sm text-slate-700" data-testid="forgot-sent">
      Thanks. If an account exists for <strong>{form.email}</strong>, a new password will be sent to that address
      by email, usually within a day or two. This is a free, hand-run site, so please be patient.
    </p>
    <p class="mt-4 text-sm"><a href="/login" class="text-teal-700 underline">Back to sign in</a></p>
  {:else}
    <p class="mt-2 text-sm text-slate-600">
      Enter the email you signed up with. The site owner will set a new password and email it to that address.
    </p>
    <form method="POST" class="mt-6 space-y-4">
      <label class="block text-sm font-semibold text-slate-700">
        Email
        <input
          name="email"
          type="email"
          required
          autocomplete="email"
          defaultValue={form?.email ?? ''}
          class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
        />
      </label>
      {#if form?.error}<p role="alert" class="text-sm text-red-700">{form.error}</p>{/if}
      <button class="w-full rounded-md bg-teal-700 px-4 py-2.5 font-semibold text-white hover:bg-teal-800">Ask for a new password</button>
    </form>
  {/if}
</main>
