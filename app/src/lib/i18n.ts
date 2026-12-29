import { toStore, type Readable } from 'svelte/store';
import { page } from '$app/state';
import { english, translator, type Translate } from './translator';

export * from './translator';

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
    return toStore(() => page.data).subscribe((data) => {
      if (data.messages !== last) run((last = data.messages) ? translator(data.lang, data.messages) : english);
    });
  }
};
