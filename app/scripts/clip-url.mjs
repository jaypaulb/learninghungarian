// The player swaps /f/ for /m/ without another server request. Version the pair together.
export function clipUrl(/** @type {import('./audio-manifest.mjs').Manifest} */ manifest, /** @type {string} */ id, /** @type {string} */ voice) {
  const digest = (/** @type {string} */ v) => manifest[id]?.files.find((f) => f.voice === v)?.sha256.slice(0, 12);
  const version = voice === 'f' ? [digest('f'), digest('m')].filter(Boolean).join('-') : digest(voice);
  return `/audio/${voice}/${id}.mp3${version ? `?v=${version}` : ''}`;
}
