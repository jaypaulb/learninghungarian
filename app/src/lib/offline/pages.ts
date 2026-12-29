// Saving pages for use without a connection. The page does it, not the service worker: browsers stop a
// worker that takes long, and a story's recordings on a slow connection do. The worker serves them.
import { ACCOUNT_COOKIE, NOBODY, readCookie, SHOWN_LANG_COOKIE } from '#lib/account-marker.ts';
import { offlineReviews } from './enabled';
import { withBase, type Voice } from '#lib/voice.ts';
import { placesOf, filesIn } from './audio';
import { all, alone, FILES, generation, get, putPage, remove, SHELL, Wiped, type SavedPage } from './db';
import { swept } from './sweep';

/** The list itself, saved along with the first page so that it opens without a connection too. */
export const LIST = '/offline';
const AT_ONCE = 4;

/** Whether the account a page was made for is still the one signed in. */
const signedInAs = (owner: string) => (readCookie(ACCOUNT_COOKIE) ?? NOBODY) === owner;
/** The language the site shows now. Not that of the open tab, which can be from before it was changed. */
const shownLang = () => readCookie(SHOWN_LANG_COOKIE) ?? 'en';
/** One in another language is still shown, and says so, until `refreshPages` has replaced it. */
export const inShownLang = (p: SavedPage) => (p.lang ?? 'en') === shownLang();
const key = ({ owner, path }: Pick<SavedPage, 'owner' | 'path'>) => [owner, path];

/** What one tab is saving must not look unused to another. */
const LOCK = 'lh-offline';

export async function savedPages(owner: string): Promise<SavedPage[]> {
  await swept();
  return (await all('pages')).filter((p) => p.owner === owner && p.path !== LIST && !p.of);
}

export const isSaved = async (owner: string, path: string) => {
  await swept();
  return !!(await get('pages', [owner, path]));
};

/** For the learner to read. */
export class NotSaved extends Error {}

/** The build whose scripts this page needs, all of them stored by the service worker. */
async function buildOf(html: string): Promise<string> {
  const files = [...new Set(html.match(/_app\/immutable\/[\w./-]+/g))].map((f) => `/${f}`);
  for (const name of (await caches.keys()).filter((n) => n.startsWith(SHELL)).reverse()) { // the newest first
    const shell = await caches.open(name);
    const found = await Promise.all(files.map((f) => shell.match(f, { ignoreVary: true })));
    if (files.length && found.every(Boolean)) return name.slice(SHELL.length);
  }
  throw new NotSaved(/* i18n */ 'The site has just been updated. Load this page again, then save it.');
}

type Item = Pick<SavedPage, 'owner' | 'path' | 'of' | 'title' | 'titleEn' | 'titleLang' | 'version' | 'voice' | 'oneVoice'>;

/** `since`: the `generation` when this began. */
async function store(item: Item, since: string, base: string | undefined, renew: boolean, onProgress?: (done: number, of: number) => void): Promise<SavedPage> {
  const stale = () => {
    if (!signedInAs(item.owner)) throw new NotSaved(/* i18n */ 'The account that is signed in has changed. Load this page again.');
  };
  stale();
  const res = await fetch(item.path, { cache: 'no-store' });
  if (!res.ok || res.redirected) throw new Error(`${item.path}: ${res.status}`);
  const html = await res.text();
  // Another tab may have signed in to another account just now: this must be the owner's page.
  if (!html.includes(item.owner === NOBODY ? 'accountMarker:null' : `accountMarker:"${item.owner}"`)) throw new NotSaved(/* i18n */ 'The account that is signed in has changed. Load this page again.');
  const lang = /<html lang="([\w-]+)"/.exec(html)?.[1] ?? 'en';
  const changed = () => {
    if (lang !== shownLang()) throw new NotSaved(/* i18n */ 'The language has been changed. Load this page again.');
  };
  changed();
  // The title in that language, from the save button (SaveOffline.svelte). The pages that go with one have none.
  const button = new DOMParser().parseFromString(html, 'text/html').querySelector<HTMLElement>('[data-testid="save-offline"]');
  const build = await buildOf(html);

  const cache = await caches.open(FILES);
  const wanted = item.path === LIST ? [] : filesIn(html);
  const files: string[] = [];
  let bytes = new Blob([html]).size;
  let missing = 0;
  let done = 0;
  onProgress?.(0, wanted.length);

  async function fetchOne(path: string) {
    const sound = path.startsWith('/audio/');
    for (const place of placesOf(path, item.voice)) {
      const url = new URL(sound ? withBase(place, base) : place, location.origin).href;
      const held = renew ? undefined : await cache.match(url);
      // Pictures and recordings from older builds may have unversioned addresses.
      const res = held ?? (await fetch(url, { cache: renew ? 'no-cache' : 'default' }));
      if (res.status === 404) continue;
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const blob = await res.blob();
      if ((await generation()) !== since) throw new Wiped();
      if (!held) await cache.put(url, new Response(blob, { headers: { 'Content-Type': sound ? 'audio/mpeg' : blob.type } }));
      files.push(url);
      bytes += blob.size;
      return;
    }
    if (sound) missing++; // a picture has a text in its place
  }
  const queue = [...wanted];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        await fetchOne(path);
        onProgress?.(++done, wanted.length);
      }
    })
  );

  stale();
  changed();
  const page = { ...item, title: button?.dataset.title ?? item.title, titleEn: button ? button.dataset.titleEn : item.titleEn, titleLang: button ? button.dataset.titleLang : item.titleLang, lang, build, bytes, missing, files, html };
  await putPage(page, since); // last: a page is saved whole or not at all
  return page;
}

/** What nothing uses any more, such as after a page was removed or half saved: pages that went with it, and recordings. */
async function prune() {
  const paths = new Set((await all('pages')).map((p) => p.path));
  await remove('pages', (await all('pages')).filter((p) => p.of && !paths.has(p.of)).map(key));
  const used = new Set((await all('pages')).flatMap((p) => p.files));
  const cache = await caches.open(FILES);
  for (const { url } of await cache.keys()) if (!used.has(url)) await cache.delete(url);
}

const listOf = (owner: string): Item => ({ owner, path: LIST, title: '', version: 0, voice: 'f' });

/** `also`: pages that go with it. Throws `NotSaved` with something to tell the learner, or whatever else went wrong. */
export async function savePage(item: Item, also: string[], base?: string, onProgress?: (done: number, of: number) => void): Promise<SavedPage> {
  await swept();
  const since = await generation();
  // Undefined where the browser, or a test, does not allow one.
  const worker: ServiceWorkerRegistration | undefined = await navigator.serviceWorker.register('/service-worker.js').catch(() => undefined);
  if (!worker) throw new NotSaved(/* i18n */ 'This browser cannot save pages.');
  await navigator.serviceWorker.ready;
  void navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear it to make room
  return alone(LOCK, async () => {
    try {
      const before = (await all('pages')).find((p) => p.owner === item.owner && p.path === item.path);
      const page = await store(item, since, base, !!before && before.version !== item.version, onProgress);
      for (const path of also) await store({ ...item, path, of: item.path }, since, base, false);
      await store(listOf(item.owner), since, base, false);
      return page;
    } catch (e) {
      if (e instanceof Wiped) throw new NotSaved(/* i18n */ 'This page was not saved: what this device kept was removed in the meantime.');
      throw e;
    } finally {
      await prune().catch(() => {});
    }
  });
}

export const removePage = (page: SavedPage) =>
  alone(LOCK, async () => {
    await remove('pages', [key(page)]);
    await prune();
  });

/**
 * With a connection, after a page has loaded. Pages whose content has a new version, that were made by
 * an earlier build of the site, or that are in another language than the one chosen now, are saved again. What a visitor saved becomes the account's that signs in;
 * another account's pages go. One that fails is tried again on the next page.
 */
export async function refreshPages(owner: string, build: string, base?: string): Promise<void> {
  await swept();
  if (!signedInAs(owner)) return;
  const since = await generation();
  if (!(await all('pages')).length) return;
  await alone(LOCK, async () => {
    if (!signedInAs(owner)) return;
    const pages = await all('pages');
    const others = owner === NOBODY ? [] : pages.filter((p) => p.owner !== owner && p.owner !== NOBODY);
    if (others.length) await remove('pages', others.map(key));
    const versions: Record<string, number> | undefined = await fetch('/api/offline').then((r) => (r.ok ? r.json() : undefined), () => undefined);
    if (!versions) return;
    for (const old of pages) {
      if (others.includes(old) || (owner === NOBODY && old.owner !== NOBODY)) continue;
      if (old.path === '/review' && !offlineReviews()) {
        await remove('pages', [key(old)]);
        continue;
      }
      const adopted = old.owner !== owner;
      const version = versions[old.of ?? old.path] ?? old.version;
      if (old.path !== '/review' && !adopted && old.build === build && old.version === version && inShownLang(old)) continue;
      const has = adopted && (await all('pages')).some((p) => p.owner === owner && inShownLang(p) && p.path === old.path);
      try {
        if (!has) await store({ ...old, owner, version }, since, base, old.version !== version);
        if (adopted) await remove('pages', [key(old)]);
      } catch {
        // the old copy stays, with the scripts it needs
      }
    }
    await prune();
    (await navigator.serviceWorker.ready).active?.postMessage('tidy');
  });
}
