import { ACCOUNT_COOKIE, NOBODY, SHOWN_LANG_COOKIE } from '$lib/account-marker';
import { SIGNED_OUT_COOKIE, SWEEP_COOKIE } from '$lib/guest-progress';
import { translator, type Messages, type Translate } from '$lib/translator';
import type { SavedPage } from './db';

/** The texts of this file in the other languages, put in by `vite.config.ts`: without a connection there is nobody to ask for them. */
declare const FALLBACK_MESSAGES: Record<string, Messages>;
/** English for a language there is no translation in. */
const translate = (lang: string) => (Object.hasOwn(FALLBACK_MESSAGES, lang) ? translator(lang, FALLBACK_MESSAGES[lang]) : translator());

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nameOf = (lang: string, t: Translate) => new Intl.DisplayNames([t.lang], { type: 'language' }).of(lang)!;

/** `TranslationNote.svelte` as text, with `more` above its line. Empty in English without `more`. */
function note(t: Translate, name: string, more = '') {
  const label = /* i18n */ 'Machine-translated, not yet checked by a native speaker.';
  const lines = [more, t.own ? `${t(label)} <span lang="en">(${label})</span>` : ''].filter(Boolean);
  if (!lines.length) return '';
  return `<aside id="saved-in" lang="${t.lang}" class="mx-auto my-4 max-w-3xl px-4 text-sm md:px-8" aria-label="${name}">
    <div class="space-y-1 rounded-lg bg-warning-tint px-4 py-2 text-warning-strong">${lines.map((line) => `<p>${line}</p>`).join('')}</div>
  </aside>`;
}

/** A saved page as it was saved. If that was in another language than `lang`, it says so, outside of what its scripts manage. */
export function savedPage({ html, lang: savedIn = 'en' }: Pick<SavedPage, 'html' | 'lang'>, lang: string): string {
  const t = translate(lang);
  if (savedIn === t.lang) return html;
  const said = t('This page was saved in {language}. You will see it in the language you chose when you are connected again.', { language: nameOf(savedIn, t) });
  return html.replace(/<body[^>]*>/, (body) => body + note(t, t('About this saved page'), said));
}

type Listed = Pick<SavedPage, 'path' | 'of' | 'title' | 'titleEn' | 'titleLang' | 'lang'>;

/**
 * What a page that is not saved shows without a connection, in `lang`. Made by the service worker, so it knows
 * nobody's account and cannot tell which parts of the site are switched on: it promises nothing about them.
 */
export function fallbackPage(saved: Listed[], styles: string[], lang: string): string {
  const t = translate(lang);
  const rows = saved
    .filter((p) => p.title && !p.of)
    .map((p) => {
      const about = [
        p.titleEn && `<span lang="en">${escape(p.titleEn)}</span>`,
        (p.lang ?? 'en') !== t.lang && t('Saved in {language}', { language: nameOf(p.lang ?? 'en', t) })
      ].filter(Boolean);
      return `<li><a href="${escape(p.path)}" class="block min-h-14 px-5 py-3 font-semibold hover:bg-action-tint hover:text-action-hover">
        <span lang="${p.titleEn ? 'hu' : escape(p.titleLang ?? 'en')}">${escape(p.title)}</span>${about.length ? ` <span class="font-normal text-text-muted">${about.join(' · ')}</span>` : ''}</a></li>`;
    })
    .join('');
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#0f766e" />
<title>${t('This needs a connection')} · Magyarul</title>
<link rel="icon" href="/favicon.svg" />
${styles.map((href) => `<link rel="stylesheet" href="${href}" />`).join('')}
</head>
<body class="bg-surface text-text">
<header class="border-b border-line bg-card/80">
  <div class="mx-auto flex max-w-3xl items-center justify-between px-4 py-2 text-sm font-semibold md:px-8 lg:max-w-4xl">
    <a href="/" class="inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-action">magyarul</a>
    <span class="rounded-full bg-warning-tint px-2 py-0.5 text-xs text-warning-strong">${t('Offline')}</span>
  </div>
</header>
${note(t, t('About this translation'))}
<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">${t('This needs a connection')}</h1>
  <p class="mt-3 leading-relaxed">${t('You are offline, and this page is not saved on this device.')}</p>
  <p class="mt-4"><a href="" class="inline-flex min-h-11 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover">${t('Try again')}</a></p>
  ${
    rows
      ? `<h2 class="mt-8 text-lg font-semibold text-text-strong">${t('Saved on this device')}</h2>
  <ul class="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">${rows}</ul>`
      : `<p class="mt-8 text-sm text-text-muted">${t('When you are connected, you can keep a page here with the button “Save for offline” on it.')}</p>`
  }
</main>
</body>
</html>`;
}

/** Only `askPage` sends it, and only the worker reads it: a request with it is answered with a saved page. */
export const SAVED_FOR = 'x-saved-for';
/** The language, sent with it. */
export const SAVED_IN = 'x-saved-in';

/**
 * What the worker answers before any saved page. It holds nothing private: it reads itself who is signed in
 * and which language the site shows now, asks the worker for what that account may see at this address
 * (SAVED_FOR, SAVED_IN), and looks once more just before it shows it. If it cannot tell, it asks for no
 * one's pages.
 */
export const askPage = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Magyarul</title></head>
<body><script>
const now = () => {
  try {
    const cookies = Object.fromEntries(document.cookie.split('; ').map((c) => c.split('=')));
    const owner = cookies['${SIGNED_OUT_COOKIE}'] || cookies['${SWEEP_COOKIE}'] ? '?' : cookies['${ACCOUNT_COOKIE}'] || '${NOBODY}';
    return { '${SAVED_FOR}': owner, '${SAVED_IN}': cookies['${SHOWN_LANG_COOKIE}'] || 'en' };
  } catch {
    return { '${SAVED_FOR}': '?' };
  }
};
const before = now();
fetch(location.pathname, { headers: before })
  .then((res) => res.text())
  .then((page) => {
    if (JSON.stringify(now()) !== JSON.stringify(before)) return location.reload();
    document.open();
    document.write(page);
    document.close();
  });
</script></body></html>`;
