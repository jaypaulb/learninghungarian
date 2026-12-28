/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

// Serves the pages the learner saved (src/lib/offline) when there is no connection. Nothing else is kept
// but the site's own scripts, styles, fonts and icons: no page is stored because someone opened it.
import { build, version } from '$service-worker';
import { ACCOUNT_COOKIE, NOBODY } from '$lib/account-marker';
import { SIGNED_OUT_COOKIE, SWEEP_COOKIE } from '$lib/guest-progress';
import { all, FILES, get, SHELL, type SavedPage } from '$lib/offline/db';
import { fallbackPage } from '$lib/offline/fallback';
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

/** Whose pages may be shown now; null for nobody's. The cookie is the truth, where a worker can read it. */
async function currentOwner(): Promise<string | null> {
  if (!worker.cookieStore) return (await get('meta', 'owner'))?.value ?? null;
  if ((await worker.cookieStore.get(SIGNED_OUT_COOKIE)) || (await worker.cookieStore.get(SWEEP_COOKIE))) return null; // their pages are about to be removed
  return (await worker.cookieStore.get(ACCOUNT_COOKIE))?.value || NOBODY;
}

async function mySaved(): Promise<SavedPage[]> {
  const owner = await currentOwner().catch(() => null);
  return owner === null ? [] : (await all('pages').catch(() => [])).filter((p) => p.owner === owner);
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

async function page(request: Request, path: string): Promise<Response> {
  const network = fetch(request);
  network.catch(() => {}); // it may fail after a saved page was shown
  const saved = await mySaved();
  const copy = saved.find((p) => p.path === path);
  try {
    if (!copy) return await network;
    return await Promise.race([network, new Promise<Response>((resolve) => setTimeout(() => resolve(html(copy.html)), PATIENCE))]);
  } catch {
    return copy ? html(copy.html) : html(fallbackPage(saved, shell.filter((f) => f.endsWith('.css'))), 503);
  }
}

/** From this build, or for a saved page from its own. */
const kept = async (request: Request) =>
  (await (await caches.open(MINE)).match(request.url, { ignoreVary: true })) ?? (await caches.match(request.url, { ignoreVary: true }));

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Saving a page fetches recordings too, and must get them from the site: that is not a player's request.
  if (request.destination === 'audio') {
    event.respondWith(
      caches
        .open(FILES)
        .then((files) => files.match(request.url))
        .catch(() => undefined)
        .then((file) => (file ? part(file, request.headers.get('range')) : fetch(request)))
    );
  } else if (url.origin !== location.origin) return;
  else if (request.mode === 'navigate') event.respondWith(page(request, url.pathname));
  else if (url.pathname.startsWith('/_app/immutable/')) event.respondWith(kept(request).then((file) => file ?? fetch(request)));
  else if (icons.includes(url.pathname)) event.respondWith(fetch(request).catch(async () => (await kept(request)) ?? Response.error()));
});
