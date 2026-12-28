import { writable } from 'svelte/store';

/** True once the browser says so and the site cannot be reached. Set by Offline.svelte. */
export const offline = writable(false);
/**
 * True while the open page is saved, in the chosen voice. Its recordings must then be asked for with
 * `crossorigin`: Firefox passes one from another host to the service worker only so. On other pages the
 * attribute would stop the sound wherever that host sends no `Access-Control-Allow-Origin`.
 */
export const savedHere = writable(false);
export const NEEDS_CONNECTION = 'This needs a connection, and you are offline.';
