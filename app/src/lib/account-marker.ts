/**
 * A cookie that scripts can read, beside the session cookie they cannot: which account the browser is
 * signed in to now. It names nobody and signs nobody in. See `AccountCheck.svelte`.
 */
export const ACCOUNT_COOKIE = 'lh_account';
export const SIGNED_OUT_COOKIE = 'lh_signed_out';
/** Set when a sign-out has been noticed, until `offline/sweep.ts` has removed the saved pages too, which takes longer. */
export const SWEEP_COOKIE = 'lh_sweep';
/**
 * The same for the language of the explanations: what the site shows this browser now, wherever that was
 * chosen. Missing for English. A page saved for offline in another one says so.
 */
export const SHOWN_LANG_COOKIE = 'lh_lang';
/** The marker of the account a page was made for, on everything it sends: this header, or a form field named as the cookie. */
export const ACCOUNT_HEADER = 'x-account';
/** What a visitor's page sends instead of a marker. */
export const NOBODY = 'none';

/** Requests whose purpose is to change who is signed in: they do not depend on who was. */
export const CHANGES_ACCOUNT = ['/login', '/login/recovery', '/signup', '/logout', '/api/passkeys/sign-in'];

/** Null if it is not there, or if this browser does not let scripts read cookies, which throws in some contexts. */
export function readCookie(name: string): string | null {
  try {
    return (
      document.cookie
        .split('; ')
        .find((c) => c.startsWith(`${name}=`))
        ?.slice(name.length + 1) || null
    );
  } catch {
    return null;
  }
}
