import type { Cookies } from '@sveltejs/kit';
import { signedAge, signedTime } from './signed-time';

// Proof that this browser has just used a recovery code. A session alone must not be enough to
// replace the password: a borrowed one would then take over the account for good.
const COOKIE = 'new_password';
const PATH = '/account/password';
const MINUTES = 15;
const purpose = (userId: string) => `new-password:${userId}`;

export async function allowNewPassword(userId: string, cookies: Cookies): Promise<void> {
  cookies.set(COOKIE, await signedTime(purpose(userId)), {
    path: PATH,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MINUTES * 60
  });
}

export async function maySetNewPassword(userId: string, cookies: Cookies): Promise<boolean> {
  const age = await signedAge(purpose(userId), cookies.get(COOKIE));
  return age !== null && age < MINUTES * 60_000;
}

export const endNewPassword = (cookies: Cookies) => cookies.delete(COOKIE, { path: PATH });
