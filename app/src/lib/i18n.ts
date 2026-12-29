import type { Readable } from 'svelte/store';
import { page } from '$app/stores';

/** Translations of the interface by their English text. A text with a number can have one per plural form (Intl.PluralRules). */
export type Messages = Record<string, string | Record<string, string>>;
export type Translate = ((en: string, values?: Record<string, string | number>) => string) & {
  lang: string;
  /** For the `lang` of what `$t` gives inside something in another language. Undefined for English, which the page is in anyway. */
  own: string | undefined;
  /** For the `lang` of a text of the course: `textLang` if it is translated, and English if it is not. */
  of: (textLang?: string) => string | undefined;
};

/** Gives the English text where there is no translation of exactly it. `{name}` is filled in from `values`; `{n}` chooses the plural form. */
export function translator(lang = 'en', messages: Messages = {}): Translate {
  const t = (en: string, values: Record<string, string | number> = {}) => {
    const found: unknown = Object.hasOwn(messages, en) ? messages[en] : en;
    const forms = (typeof found === 'object' && found) || { other: found };
    const form = (forms as Record<string, unknown>)[new Intl.PluralRules(lang).select(Number(values.n))] ?? (forms as Record<string, unknown>).other;
    // Not translated yet, or not in a form that can be used.
    const text = typeof form === 'string' && form.trim() ? form : en;
    return text.replace(/\{(\w+)\}/g, (slot, name) => String(values[name] ?? slot));
  };
  const own = lang === 'en' ? undefined : lang;
  return Object.assign(t, { lang, own, of: (textLang?: string) => textLang ?? (own && 'en') });
}

export const english = translator();

/** What comes before and after a text in another language that a sentence of the interface has in it, at `{slot}`. */
export function around(t: Translate, en: string, slot: string, values: Record<string, string | number> = {}): [string, string] {
  const [before, after = ''] = t(en, { ...values, [slot]: '\0' }).split('\0');
  return [before, after];
}

/** Pages whose own text goes through `$t`. Add a page here when it does; the rest are marked as English and say so. */
const TRANSLATED = ['/', '/learn', '/learn/[lessonId]', '/assess/[assessmentId]', '/login', '/login/recovery', '/signup', '/more'];
/** A route with an error page of its own, which is in English. */
const OWN_ERROR = '/dictionary/[lemma]';
export const isTranslated = ({ route, error }: { route: { id: string | null }; error?: unknown }) =>
  error ? route.id !== OWN_ERROR : TRANSLATED.includes(route.id ?? '');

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
