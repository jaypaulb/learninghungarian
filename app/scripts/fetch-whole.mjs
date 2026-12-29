/**
 * fetch with one deadline for all of it: connecting, the headers and the answer to its last byte. Answers with the
 * status and headers, and the whole body; a refusal (not 2xx) comes without its body, which is not read.
 * No redirects: they could take a key or a recording to another host. That option is also why the timer is our own:
 * with `redirect: 'error'`, Node (24.11) loses an AbortSignal.timeout once memory is cleaned up while the body is read,
 * and an answer that comes a byte at a time is read for ever. For such requests use this, not AbortSignal.timeout.
 */
export async function fetchWhole(/** @type {string} */ url, /** @type {RequestInit} */ init, /** @type {number} */ ms, mostBytes = Infinity) {
  const stop = new AbortController();
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  /** @type {Promise<never>} */
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DOMException(`no complete answer in ${ms / 1000} seconds`, 'TimeoutError')), ms);
  });
  try {
    return await Promise.race([exchange(url, { ...init, redirect: 'error', signal: stop.signal }, stop.signal, mostBytes), late]);
  } finally {
    clearTimeout(timer);
    stop.abort(); // ends the request, and the reading of its answer
  }
}

async function exchange(/** @type {string} */ url, /** @type {RequestInit} */ init, /** @type {AbortSignal} */ signal, /** @type {number} */ mostBytes) {
  const res = await fetch(url, init);
  const { status, headers } = res;
  // Cancelled here as well: the signal alone does not always reach an answer that is being read.
  const reader = res.body?.getReader();
  const hangUp = () => void reader?.cancel().catch(() => {});
  signal.addEventListener('abort', hangUp);
  if (signal.aborted) hangUp();
  if (!res.ok || !reader) return new Response(null, { status, headers });
  /** @type {Uint8Array[]} */
  const parts = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > mostBytes) throw new RangeError('the answer is too large');
    parts.push(part.value);
  }
  return new Response(Buffer.concat(parts), { status, headers });
}
