<script lang="ts">
  // A recording with a limited number of plays. Each one is fetched, and counted, on the server.
  import { voice } from '#lib/voice.ts';

  let {
    url,
    body,
    plays,
    used: initial
  }: { url: string; body: Record<string, unknown>; plays: number; used: number } = $props();

  // svelte-ignore state_referenced_locally
  let used = $state(initial);
  let busy = $state(false);
  let blocked = $state(false);
  let message = $state('');
  let audio: HTMLAudioElement | undefined = $state();
  let src = $state<string>();

  async function start() {
    try {
      await audio!.play();
      blocked = false;
    } catch {
      // Some browsers refuse to start sound after a wait. The clip is here, so a second tap plays it.
      blocked = true;
      busy = false;
      message = 'Tap “Start the recording” to hear it.';
    }
  }

  async function play() {
    busy = true;
    message = '';
    if (blocked) return start();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, voice: $voice })
    }).catch(() => null);
    if (!res?.ok) {
      busy = false;
      if (res?.status === 403) used = plays;
      else if (res?.status === 409) location.reload();
      else message = 'The recording could not be loaded. Try again.';
      return;
    }
    used = Number(res.headers.get('X-Plays-Used'));
    if (src) URL.revokeObjectURL(src);
    const clip = await res.blob().catch(() => null);
    if (!clip) {
      // The play was counted when the answer started, so say so rather than pretend otherwise.
      busy = false;
      message = 'The connection broke while the recording was loading.';
      return;
    }
    src = URL.createObjectURL(clip);
    audio!.src = src;
    await start();
  }
</script>

<div class="flex flex-wrap items-center gap-3">
  <audio bind:this={audio} onended={() => (busy = false)}></audio>
  <button
    type="button"
    onclick={play}
    disabled={busy || (used >= plays && !blocked)}
    class="min-h-11 rounded-md bg-action px-4 font-semibold text-on-action hover:bg-action-hover disabled:opacity-60"
  >
    {blocked ? 'Start the recording' : busy ? 'Playing…' : 'Play the recording'}
  </button>
  <span class="text-sm text-text-muted" data-testid="plays-left">
    {plays - used} of {plays} {plays === 1 ? 'play' : 'plays'} left
  </span>
  <span class="text-sm text-warning-strong" role="status">{message}</span>
</div>
