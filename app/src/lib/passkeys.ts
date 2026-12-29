// The browser's half of adding a passkey and signing in with one.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

async function call(method: 'POST' | 'PUT', path: string, body: object = {}) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? /* i18n */ 'Something went wrong. Try again.');
  return data;
}

export async function addPasskey(name: string): Promise<void> {
  const optionsJSON = await call('POST', '/api/passkeys');
  await call('PUT', '/api/passkeys', { name, response: await startRegistration({ optionsJSON }) });
}

/** `sign-in`, or `confirm` that the person signed in is the owner of the account. */
export async function usePasskey(to: 'sign-in' | 'confirm'): Promise<void> {
  const path = `/api/passkeys/${to}`;
  const optionsJSON = await call('POST', path);
  await call('PUT', path, { response: await startAuthentication({ optionsJSON }) });
}

export function passkeyProblem(e: unknown): string {
  const name = e instanceof Error ? e.name : '';
  // Browsers do not say whether the person cancelled, waited too long or has no passkey here.
  if (name === 'NotAllowedError' || name === 'AbortError') return /* i18n */ 'No passkey was used. Try again, or carry on without one.';
  if (name === 'InvalidStateError') return /* i18n */ 'This device already has a passkey for your account.';
  return e instanceof Error && name === 'Error' ? e.message : /* i18n */ 'This browser could not use a passkey.';
}
