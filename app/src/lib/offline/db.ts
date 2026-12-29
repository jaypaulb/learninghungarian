// What this browser keeps for use without a connection: the pages the learner saved, and answers that
// have not reached the server. The About page describes both: change it together with this file.
// The service worker reads it too, so nothing here may need a window when it is imported.
import { clearSignOut, signedOutHere } from '#lib/guest-progress.ts';

export type SavedPage = {
  /** The account it was saved in, as its marker (account-marker.ts), or NOBODY. Shown to no other. */
  owner: string;
  path: string;
  of?: string; // the page it was saved along with, and goes with, such as a story for its dictation
  title: string;
  titleEn?: string; // when `title` is Hungarian
  titleLang?: string; // when `title` is translated
  version: number; // of the content
  build: string; // of the app: the page's scripts are in that build's cache
  voice: 'f' | 'm';
  lang?: string; // of the explanations; missing on what was saved before there was a choice
  oneVoice?: boolean; // a dialogue: each line in its speaker's voice, and `voice` is `f`
  bytes: number;
  missing: number; // recordings the site did not have
  files: string[]; // in the cache FILES
  html: string;
};

/** Something the learner did that the server has not confirmed. Sent to `url` as it is, once or more. */
export type Waiting = { eventId: string; accountId: string; url: string; body: Record<string, unknown>; at: number };

type Rows = { pages: SavedPage; events: Waiting; meta: { key: string; value: string } };

/** The recordings and pictures of all saved pages. */
export const FILES = 'lh-files';
/** Followed by the build's version. */
export const SHELL = 'lh-shell-';

let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lh-offline', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('pages', { keyPath: ['owner', 'path'] });
      request.result.createObjectStore('events', { keyPath: 'eventId' });
      request.result.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => (opened = undefined);
      db.onversionchange = () => {
        db.close();
        opened = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((e) => {
    opened = undefined;
    throw e;
  }));
}

/** Everything was removed from this device since the work began. */
export class Wiped extends Error {}

/** Settles when it is on the disk. */
async function run<T>(stores: (keyof Rows)[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = work(tx);
    tx.oncomplete = () => resolve(request?.result as T);
    tx.onabort = () => reject(tx.error ?? request?.error ?? new Wiped());
  });
}

export const all = <S extends keyof Rows>(store: S) => run<Rows[S][]>([store], 'readonly', (tx) => tx.objectStore(store).getAll());
export const get = <S extends keyof Rows>(store: S, key: IDBValidKey) =>
  run<Rows[S] | undefined>([store], 'readonly', (tx) => tx.objectStore(store).get(key));
export const put = <S extends keyof Rows>(store: S, row: Rows[S]) => run([store], 'readwrite', (tx) => void tx.objectStore(store).put(row));
export const remove = (store: keyof Rows, keys: IDBValidKey[]) =>
  run([store], 'readwrite', (tx) => keys.forEach((key) => tx.objectStore(store).delete(key)));

/** Changes with every `wipe`. Read it before work that takes long, and give it to `putPage` at the end. */
export const generation = async () => (await get('meta', 'wiped'))?.value ?? '';

/** Stores a page, or throws `Wiped`. The check and the write are one transaction, so no `wipe` fits between them, from any tab. */
export const putPage = (page: SavedPage, since: string) =>
  run(['pages', 'meta'], 'readwrite', (tx) => {
    const wiped = tx.objectStore('meta').get('wiped');
    wiped.onsuccess = () => {
      if ((wiped.result?.value ?? '') === since) tx.objectStore('pages').put(page);
      else tx.abort();
    };
  });

/** Everything, of whoever used this browser. A page that is being saved meanwhile is not stored any more. */
export async function wipe() {
  await run(['pages', 'events', 'meta'], 'readwrite', (tx) => {
    tx.objectStore('pages').clear();
    tx.objectStore('events').clear();
    tx.objectStore('meta').put({ key: 'wiped', value: crypto.randomUUID() });
  });
  await caches.delete(FILES);
}

/** One at a time over all tabs, where the browser can do that. */
export const alone = <T>(name: string, work: () => Promise<T>): Promise<T> =>
  globalThis.navigator?.locks ? (navigator.locks.request(name, work) as Promise<T>) : work();

let sweeping: Promise<void> | undefined;

/** In a page, before anything is read or written: whoever signed out here leaves nothing behind. */
export const swept = () =>
  (sweeping ??= (async () => {
    if (!signedOutHere()) return;
    await wipe();
    clearSignOut();
  })().catch((e) => {
    sweeping = undefined;
    throw e;
  }));
