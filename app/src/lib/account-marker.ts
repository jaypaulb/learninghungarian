/**
 * A cookie that scripts can read, beside the session cookie they cannot: which account the browser is
 * signed in to now. It names nobody and signs nobody in. See `AccountCheck.svelte`.
 */
export const ACCOUNT_COOKIE = 'lh_account';

export const accountCookie = (): string | null =>
  document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${ACCOUNT_COOKIE}=`))
    ?.slice(ACCOUNT_COOKIE.length + 1) || null;
