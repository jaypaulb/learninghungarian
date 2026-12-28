import { ACCOUNT_COOKIE, NOBODY } from '$lib/account-marker';
import { SIGNED_OUT_COOKIE, SWEEP_COOKIE } from '$lib/guest-progress';
import type { SavedPage } from './db';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * What a page that is not saved shows without a connection. Made by the service worker, so it knows nobody's
 * account and cannot tell which parts of the site are switched on: it promises nothing about them.
 */
export function fallbackPage(saved: Pick<SavedPage, 'path' | 'of' | 'title' | 'titleEn'>[], styles: string[]): string {
  const rows = saved
    .filter((p) => p.title && !p.of)
    .map(
      (p) => `<li><a href="${escape(p.path)}" class="block min-h-14 px-5 py-3 font-semibold hover:bg-action-tint hover:text-action-hover">
        <span${p.titleEn ? ' lang="hu"' : ''}>${escape(p.title)}</span>${p.titleEn ? ` <span class="font-normal text-text-muted">${escape(p.titleEn)}</span>` : ''}</a></li>`
    )
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#0f766e" />
    <script>
      try {
        const theme = localStorage.getItem('theme');
        if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
      } catch {} // Storage may be unavailable.
    </script>
<title>This needs a connection · Magyarul</title>
<link rel="icon" href="/favicon.svg" />
${styles.map((href) => `<link rel="stylesheet" href="${href}" />`).join('')}
</head>
<body class="bg-surface text-text">
<header class="border-b border-line bg-card/80">
  <div class="mx-auto flex max-w-3xl items-center justify-between px-4 py-2 text-sm font-semibold md:px-8 lg:max-w-4xl">
    <a href="/" class="inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-action">magyarul</a>
    <span class="rounded-full bg-warning-tint px-2 py-0.5 text-xs text-warning-strong">Offline</span>
  </div>
</header>
<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">This needs a connection</h1>
  <p class="mt-3 leading-relaxed">You are offline, and this page is not saved on this device.</p>
  <p class="mt-4"><a href="" class="inline-flex min-h-11 items-center rounded-md bg-action px-4 text-sm font-semibold text-on-action hover:bg-action-hover">Try again</a></p>
  ${
    rows
      ? `<h2 class="mt-8 text-lg font-semibold text-text-strong">Saved on this device</h2>
  <ul class="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-md">${rows}</ul>`
      : '<p class="mt-8 text-sm text-text-muted">When you are connected, you can keep a page here with the button “Save for offline” on it.</p>'
  }
</main>
</body>
</html>`;
}

/** Only `askPage` sends it, and only the worker reads it: a request with it is answered with a saved page. */
export const SAVED_FOR = 'x-saved-for';

/**
 * For a browser whose service worker cannot read cookies. It holds nothing private: it reads itself who is
 * signed in, asks the worker for what that account may see at this address (SAVED_FOR), and looks
 * once more just before it shows it. If it cannot tell, it asks for no one's pages.
 */
export const askPage = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Magyarul</title></head>
<body><script>
const owner = () => {
  try {
    const cookies = Object.fromEntries(document.cookie.split('; ').map((c) => c.split('=')));
    return cookies['${SIGNED_OUT_COOKIE}'] || cookies['${SWEEP_COOKIE}'] ? '?' : cookies['${ACCOUNT_COOKIE}'] || '${NOBODY}';
  } catch {
    return '?';
  }
};
const before = owner();
fetch(location.pathname, { headers: { '${SAVED_FOR}': before } })
  .then((res) => res.text())
  .then((page) => {
    if (owner() !== before) return location.reload();
    document.open();
    document.write(page);
    document.close();
  });
</script></body></html>`;
