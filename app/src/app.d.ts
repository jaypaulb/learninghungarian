// See https://svelte.dev/docs/kit/types#app.d.ts
import type { User } from '#lib/server/db/schema.ts';

declare global {
  namespace App {
    interface Error {
      message: string;
      code?: 'wrong_account' | 'retired_exercise';
    }
    interface Locals {
      user: User | null;
      /** Which account that is, as the script-readable cookie has it. */
      accountMarker: string | null;
      /** The language of the explanations and the interface, `en` unless the learner chose another. */
      lang: string;
    }
    // interface PageData {}
    // interface Platform {}
  }
}

export {};
