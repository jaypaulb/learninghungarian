import { clearSignOut, signedOutHere } from '#lib/guest-progress.ts';
import { wipe } from './db';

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
