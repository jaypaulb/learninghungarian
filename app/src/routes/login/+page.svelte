<script lang="ts">
  import Meta from '$lib/seo/Meta.svelte';
  let { form } = $props();
</script>

<Meta title="Sign in · Magyarul" description="Sign in to Magyarul to keep your Hungarian lesson progress and review words." path="/login" />

<main class="mx-auto max-w-sm px-4 py-12 md:px-8">
  <h1 class="text-2xl font-bold text-teal-700">Sign in</h1>
  <p class="mt-2 text-sm text-slate-600">Welcome back.</p>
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
    <label class="block text-sm font-semibold text-slate-700">
      Password
      <input
        name="password"
        type="password"
        required
        
        autocomplete="current-password"
        class="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-base font-normal"
      />
    </label>
    {#if form?.error}<p role="alert" class="text-sm text-red-700">{form.error}</p>{/if}
    <button class="w-full rounded-md bg-teal-700 px-4 py-2.5 font-semibold text-white hover:bg-teal-800">Sign in</button>
  </form>
  <p class="mt-4 text-sm text-slate-600"><a href="/forgot" class="text-teal-700 underline">Forgot your password?</a></p>
  <p class="mt-2 text-sm text-slate-600">New here? <a href="/signup" class="text-teal-700 underline">Create an account</a></p>
</main>
