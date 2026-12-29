// A timed clip is asked for by its take, the start of the checksum of its bytes: word times are true of
// those bytes only, and a clip keeps its address when it is made again. Used by the app and by the
// service worker, which may not import `$app/...`.

export const TAKE = /^\/audio\/take\/([0-9a-f]{16})(\/[fmn]\/[0-9a-f]{20}\.mp3)$/;

export const takeOf = async (bytes: BufferSource) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

/** The saved copy of the clip at this path, if what is saved is the take that is asked for. It may be saved from another host. */
export async function savedTake(files: Cache, path: string): Promise<Response | undefined> {
  const [, take, clip] = TAKE.exec(path) ?? [];
  if (!take) return;
  for (const key of await files.keys()) {
    if (!new URL(key.url).pathname.endsWith(`/audio${clip}`)) continue;
    const file = await files.match(key);
    if (file && (await takeOf(await file.clone().arrayBuffer())) === take) return file;
  }
}
