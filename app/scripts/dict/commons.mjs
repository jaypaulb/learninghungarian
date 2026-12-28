// Human recordings on Wikimedia Commons: which file a dictionary address names, its licence and
// author, and a polite download (one request at a time).
// Wikimedia's robot policy asks for derived files rather than originals, and throttles originals hard:
// the MP3 copy a dictionary address names is fetched, not the original upload.

const API = 'https://commons.wikimedia.org/w/api.php';
// Wikimedia asks automated clients to say what they are. No personal details.
const AGENT = 'audio-build-script/1.0 (language-learning course; fetches pronunciation recordings it credits)';
// Wikimedia allows a client that gives no contact address about 10 file requests a minute.
const FILE_PAUSE = 6500;
const API_PAUSE = 1000;
/** Only these may be used (docs/licences.md): CC0, CC BY, CC BY-SA. */
const LICENCE = /^(cc0|cc-by(-sa)?-\d\.\d(-[a-z]{2})?)$/i;

/** The `File:` title behind an upload.wikimedia.org address, or null for any other address. */
export function commonsTitle(/** @type {string} */ address) {
  const m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:transcoded\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/.exec(address);
  if (!m) return null;
  return `File:${decodeURIComponent(m[1]).replaceAll('_', ' ')}`;
}

const ENTITIES = /** @type {Record<string, string>} */ ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' });
const plainText = (/** @type {string} */ html) =>
  html
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => {
      if (e[0] !== '#') return ENTITIES[e] ?? all;
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What may be used of one `imageinfo` answer: null unless the licence is allowed and the author is
 * stated plainly. Nothing is guessed.
 * @returns {{ url: string, author: string, licence: string, sourceUrl: string } | null}
 */
export function usable(/** @type {any} */ info) {
  const meta = info?.extmetadata ?? {};
  const code = String(meta.License?.value ?? '');
  const licence = plainText(String(meta.LicenseShortName?.value ?? ''));
  const author = plainText(String(meta.Artist?.value ?? ''));
  if (!LICENCE.test(code) || !licence || !info.url || !info.descriptionurl) return null;
  if (!author || author.length > 200 || /^(unknown|anonymous|n\/a|\?)/i.test(author) || /[\p{Cc}\p{Cs}]/u.test(author)) return null;
  return { url: info.url, author, licence, sourceUrl: info.descriptionurl };
}

let last = 0;
/** One request, after a pause; a 429 or a server error is tried again. */
export async function politeFetch(/** @type {string} */ url, pause = FILE_PAUSE) {
  for (let attempt = 1; ; attempt++) {
    await new Promise((r) => setTimeout(r, Math.max(0, last + pause - Date.now())));
    last = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(60_000) });
    const wait = Number(res.headers.get('retry-after')) || 5 * attempt;
    // A long wait is Commons saying stop: the next run goes on from here.
    if (res.ok || attempt === 5 || wait > 120 || (res.status !== 429 && res.status < 500)) return res;
    console.log(`Commons answered ${res.status}: waiting ${wait} s.`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}

/**
 * `usable` of every title, 50 to a request. A missing file is null.
 * @param {string[]} titles
 */
export async function commonsInfo(titles) {
  /** @type {Record<string, ReturnType<typeof usable>>} */
  const found = {};
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const query = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', redirects: '1', maxlag: '5',
      prop: 'imageinfo', iiprop: 'url|extmetadata', iiextmetadatafilter: 'License|LicenseShortName|Artist',
      titles: batch.join('|')
    });
    const res = await politeFetch(`${API}?${query}`, API_PAUSE);
    const body = res.ok ? await res.json() : null;
    if (!body?.query) throw new Error(`Commons API: HTTP ${res.status}${body?.error ? `, ${body.error.code}` : ''}`);
    const renamed = new Map([...(body.query.normalized ?? []), ...(body.query.redirects ?? [])].map((r) => [r.from, r.to]));
    const pages = new Map(body.query.pages.map((/** @type {any} */ p) => [p.title, p]));
    for (const title of batch) {
      let to = title;
      for (let n = 0; renamed.has(to) && n < 3; n++) to = renamed.get(to);
      found[title] = usable(/** @type {any} */ (pages.get(to))?.imageinfo?.[0]);
    }
  }
  return found;
}
