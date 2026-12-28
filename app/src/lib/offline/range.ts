// Apart from audio.ts, because the service worker uses it and may not import `$app/...`.

/** Answers a player's request for a part of a file that is held whole. Safari plays nothing without it. */
export async function part(file: Response, range: string | null): Promise<Response> {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!asked || (!asked[1] && !asked[2])) return file;
  const blob = await file.blob();
  const start = asked[1] ? Number(asked[1]) : Math.max(0, blob.size - Number(asked[2]));
  const end = asked[1] && asked[2] ? Math.min(Number(asked[2]), blob.size - 1) : blob.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': blob.type || 'audio/mpeg',
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${blob.size}`,
      'Accept-Ranges': 'bytes'
    }
  });
}
