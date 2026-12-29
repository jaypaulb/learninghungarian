/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

// Serves the pages the learner saved (src/lib/offline) when there is no connection. Nothing else is kept
// but the site's own scripts, styles, fonts and icons: no page is stored because someone opened it.
import { build, version } from '$service-worker';
import { ACCOUNT_COOKIE, NOBODY, SHOWN_LANG_COOKIE } from '$lib/account-marker';
import { SIGNED_OUT_COOKIE, SWEEP_COOKIE } from '$lib/guest-progress';
import { all, FILES, SHELL } from '$lib/offline/db';
import { askPage, fallbackPage, SAVED_FOR, SAVED_IN } from '$lib/offline/fallback';
import { part } from '$lib/offline/range';

const worker = self as unknown as ServiceWorkerGlobalScope & {
  cookieStore?: { get(name: string): Promise<{ value: string } | null> };
};

const MINE = SHELL + version;
// Not the pictures of the manual, which are ten times the rest.
const shell = build.filter((file) => /\.(js|css|woff2)$/.test(file));
const icons = ['/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'];
/** A saved page is shown when the site takes longer than this, as on a train. */
const PATIENCE = 5000;

worker.addEventListener('install', (event) => {
  event.waitUntil(caches.open(MINE).then((cache) => cache.addAll([...shell, ...icons])));
});

worker.addEventListener('activate', (event) => {
  // Pages that are open already can save and play at once.
  event.waitUntil(tidy(true).then(() => worker.clients.claim()));
});

worker.addEventListener('message', (event) => {
  if (event.data === 'reload') event.waitUntil(worker.skipWaiting());
  if (event.data === 'tidy') event.waitUntil(tidy());
});

/** Removes the scripts of earlier builds, except those a saved page still needs. */
async function tidy(activating = false) {
  if (!activating && (worker.registration.waiting || worker.registration.installing)) return; // the next build's are there too
  const needed = new Set([MINE, ...(await all('pages')).map((p) => SHELL + p.build)]);
  for (const name of await caches.keys()) if (name.startsWith(SHELL) && !needed.has(name)) await caches.delete(name);
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

const stored = () => all('pages').catch(() => []);

type Whose = { owner: string | null; lang: string };

/** Whose pages may be shown now, null for nobody's, and in which language. Only where the worker can read cookies. */
async function current(): Promise<Whose | null> {
  const cookies = worker.cookieStore!;
  if ((await cookies.get(SIGNED_OUT_COOKIE)) || (await cookies.get(SWEEP_COOKIE))) return null; // their pages are about to be removed
  return { owner: (await cookies.get(ACCOUNT_COOKIE))?.value || NOBODY, lang: (await cookies.get(SHOWN_LANG_COOKIE))?.value || 'en' };
}

/** The owner's copy of a page in the language chosen, or else the list of what they saved in it. Both are asked last, just before anything is shown. */
async function savedFor(whose: () => Promise<Whose | null>, path: string): Promise<{ copy?: Response; other: Response }> {
  const pages = await stored();
  const now = await whose().catch(() => null);
  const mine = pages.filter((p) => p.owner === now?.owner && (p.lang ?? 'en') === now.lang);
  const copy = mine.find((p) => p.path === path);
  return { copy: copy && html(copy.html), other: html(fallbackPage(mine, shell.filter((f) => f.endsWith('.css'))), 503) };
}

async function page(request: Request, path: string): Promise<Response> {
  // A fresh visitor page in the HTTP cache may have been removed from the offline list.
  const network = fetch(request, { cache: 'no-store' }).catch(() => null);
  const first = await Promise.race([network, new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), PATIENCE))]);
  if (first instanceof Response) return first;
  if (!worker.cookieStore) {
    const some = first === null || (await stored()).some((p) => p.path === path);
    return (some ? null : await network) ?? html(askPage());
  }
  if (first === 'late') {
    const answer = (await savedFor(current, path)).copy ?? (await network);
    if (answer) return answer;
  }
  const { copy, other } = await savedFor(current, path);
  return copy ?? other;
}

/** From this build, or for a saved page from its own. */
const kept = async (request: Request) =>
  (await (await caches.open(MINE)).match(request.url, { ignoreVary: true })) ?? (await caches.match(request.url, { ignoreVary: true }));

const savedFile = (request: Request) =>
  caches
    .open(FILES)
    .then((files) => files.match(request.url))
    .catch(() => undefined);

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Saving a page fetches recordings and pictures too, and must get them from the site: `destination` is empty then.
  if (request.destination === 'audio') {
    event.respondWith(savedFile(request).then((file) => (file ? part(file, request.headers.get('range')) : fetch(request))));
  } else if (url.origin !== location.origin) return;
  else if (request.destination === 'image' && url.pathname.startsWith('/img/')) event.respondWith(savedFile(request).then((file) => file ?? fetch(request)));
  else if (request.headers.has(SAVED_FOR)) // from askPage
    event.respondWith(savedFor(async () => ({ owner: request.headers.get(SAVED_FOR), lang: request.headers.get(SAVED_IN) ?? 'en' }), url.pathname).then(({ copy, other }) => copy ?? other));
  else if (request.mode === 'navigate') event.respondWith(page(request, url.pathname));
  else if (url.pathname.startsWith('/_app/immutable/')) event.respondWith(kept(request).then((file) => file ?? fetch(request)));
  else if (icons.includes(url.pathname)) event.respondWith(fetch(request).catch(async () => (await kept(request)) ?? Response.error()));
});
