import { writable } from 'svelte/store';

/** True once the browser says so and the site cannot be reached. Set by Offline.svelte. */
export const offline = writable(false);
/**
 * True while the open page is saved. Its recordings must then be asked for with `crossorigin`: Firefox
 * passes one from another host to the service worker only so. On other pages the attribute would stop the
 * sound wherever that host sends no `Access-Control-Allow-Origin`.
 */
export const savedHere = writable(false);
/** Goes up when the saved pages have been brought up to date, which can change whose they are. */
export const refreshed = writable(0);
/** Answers that are neither sent nor on the device: they are gone when this page is. Set by send-answer.ts. */
export const unsaved = writable(0);
/** A visitor's last answer could not be kept in this browser. Set by guest-progress.ts. */
export const guestFull = writable(false);
export const NEEDS_CONNECTION = /* i18n */ 'This needs a connection, and you are offline.';
