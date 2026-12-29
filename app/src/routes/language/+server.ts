import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { LANGUAGES } from '#lib/features.ts';
import { isLang, LANG_COOKIE, LANG_SETTING, syncShownLanguage, YEAR } from '#lib/server/i18n.ts';
import { setSetting } from '#lib/server/settings.ts';

/** The language of the explanations, from LanguageChoice.svelte: kept in the account, and in this browser for when nobody is signed in. */
export const POST: RequestHandler = async ({ request, url, locals, cookies }) => {
  if (!LANGUAGES) throw error(404, 'Not found');
  const form = await request.formData();
  const lang = form.get('lang');
  if (!isLang(lang)) throw error(400, 'There is no such language here.');
  if (locals.user) await setSetting(locals.user.id, LANG_SETTING, lang);
  cookies.set(LANG_COOKIE, lang, { path: '/', maxAge: YEAR, httpOnly: true, sameSite: 'lax' });
  syncShownLanguage(cookies, lang);
  // Back to the page it was chosen on, never to another site: a path that starts with two slashes would be one.
  const base = new URL('/', url);
  const back = URL.canParse(String(form.get('back')), base) ? new URL(String(form.get('back')), base) : base;
  throw redirect(303, back.origin === base.origin && !back.pathname.startsWith('//') ? back.pathname + back.search : '/');
};
