import type { Readable } from 'svelte/store';
import { page } from '$app/stores';

/** Translations of the interface by their English text. A text with a number can have one per plural form (Intl.PluralRules). */
export type Messages = Record<string, string | Record<string, string>>;
export type Translate = ((en: string, values?: Record<string, string | number>) => string) & { lang: string };

/** Gives the English text where there is no translation of exactly it. `{name}` is filled in from `values`; `{n}` chooses the plural form. */
export function translator(lang = 'en', messages: Messages = {}): Translate {
  const t = (en: string, values: Record<string, string | number> = {}) => {
    const found = Object.hasOwn(messages, en) ? messages[en] : en;
    const text = typeof found === 'string' ? found : (found[new Intl.PluralRules(lang).select(Number(values.n))] ?? found.other);
    return text.replace(/\{(\w+)\}/g, (slot, name) => String(values[name] ?? slot));
  };
  return Object.assign(t, { lang });
}

export const english = translator();

/** Pages whose own text goes through `$t`. Add a page here when it does; the rest are marked as English and say so. */
const TRANSLATED = ['/', '/learn', '/learn/[lessonId]', '/assess/[assessmentId]', '/login', '/login/recovery', '/signup', '/more'];
export const isTranslated = ({ route, error }: { route: { id: string | null }; error?: unknown }) => !!error || TRANSLATED.includes(route.id ?? '');

/**
 * `$t('Show answer')` in a component. The server sends the messages with the page, and only to someone who
 * chose another language. Not `derived`, which would share one page's language between requests on the server.
 */
export const t: Readable<Translate> = {
  subscribe(run) {
    let last: unknown = NaN;
    return page.subscribe(({ data }) => {
      if (data.messages !== last) run((last = data.messages) ? translator(data.lang, data.messages) : english);
    });
  }
};
