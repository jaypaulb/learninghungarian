<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  import { noteSignup } from '$lib/analytics';
  let { form } = $props();
</script>

<Meta title="Create an account · Magyarul" description="Create a free Magyarul account to save your Hungarian lesson progress and review words." path="/signup" />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-teal-700">Create an account</h1>
  <p class="mt-2 text-sm text-slate-600">Free. Just an email and a password, so your progress and review words are saved. If you forget it, use "Forgot your password?" on the sign-in page and the site owner will email you a new one by hand.</p>
  <form method="POST" onsubmit={noteSignup} class="mt-6 space-y-4">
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
    <label class="block text-sm font-semibold text-slate-700">
      Password
      <input
        name="password"
        type="password"
        required
        minlength="8" maxlength="128"
        autocomplete="new-password"
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
      />
    </label>
    {#if form?.error}<p role="alert" class="text-sm text-red-700">{form.error}</p>{/if}
    <button class="w-full rounded-md bg-teal-700 px-4 py-2.5 font-semibold text-white hover:bg-teal-800">Create an account</button>
  </form>
  <p class="mt-4 text-sm text-slate-600">Already have an account? <a href="/login" class="text-teal-700 underline">Sign in</a></p>
</main>
