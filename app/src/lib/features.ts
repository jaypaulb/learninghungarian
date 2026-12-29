import { env } from '$env/dynamic/public';
import { hasOffline, named, offlineReviews } from './offline/enabled';

/**
 * Every main area of the site, in menu order. `alwaysOn: false` areas appear only when their id is
 * in the comma-separated environment variable PUBLIC_FEATURES (docs/build-agent-handbook.md).
 * `also`: further addresses that belong to the area and are switched with it.
 */
const AREAS = [
  { id: 'today', href: '/', label: /* i18n */ 'Today', hu: 'Ma', alwaysOn: true },
  { id: 'learn', href: '/learn', label: /* i18n */ 'Learn', hu: 'Tanulás', alwaysOn: true },
  { id: 'read', href: '/read', label: /* i18n */ 'Read', hu: 'Olvasás', alwaysOn: false },
  { id: 'practice', href: '/practice', label: /* i18n */ 'Practice', hu: 'Gyakorlás', alwaysOn: false },
  { id: 'dictionary', href: '/dictionary', label: /* i18n */ 'Dictionary', hu: 'Szótár', alwaysOn: false, also: ['/conjugate'] },
  { id: 'grammar', href: '/grammar', label: /* i18n */ 'Grammar', hu: 'Nyelvtan', alwaysOn: false },
  { id: 'speak', href: '/speak', label: /* i18n */ 'Speak', hu: 'Beszéd', alwaysOn: false },
  { id: 'write', href: '/write', label: /* i18n */ 'Write', hu: 'Írás', alwaysOn: false },
  { id: 'exams', href: '/exams', label: /* i18n */ 'Exams', hu: 'Vizsgák', alwaysOn: false },
  { id: 'podcast', href: '/podcast', label: /* i18n */ 'Podcast', hu: '', alwaysOn: false, also: ['/podcast.xml'] },
  { id: 'review', href: '/review', label: /* i18n */ 'Review', hu: 'Ismétlés', alwaysOn: true },
  { id: 'tutor', href: '/tutor', label: /* i18n */ 'Tutor', hu: 'AI-tanár', alwaysOn: true },
  { id: 'classes', href: '/classes', label: /* i18n */ 'Classes', hu: 'Osztályok', alwaysOn: false }
] as const;

export type AreaId = (typeof AREAS)[number]['id'];

export function destinationsFor(publicFeatures = '') {
  const on = publicFeatures.split(',').map((s) => s.trim().toLowerCase());
  return AREAS.map(({ alwaysOn, ...area }) => ({ ...area, enabled: alwaysOn || on.includes(area.id) }));
}

/** The menu shows the first four enabled areas; the rest go under "More". */
export function menuFor(destinations: Destination[]) {
  const enabled = destinations.filter((d) => d.enabled);
  return { primary: enabled.slice(0, 4), overflow: enabled.slice(4) };
}

export type Destination = ReturnType<typeof destinationsFor>[number];

export const DESTINATIONS = destinationsFor(env.PUBLIC_FEATURES);

/**
 * Saving pages for use without a connection (src/lib/offline) is no area of the menu, but is switched on the
 * same way: `offline` in PUBLIC_FEATURES. Off, no service worker is registered (one found is removed), nothing
 * offers to save a page, and /offline answers 404. A registered worker stays in a visitor's browser, so this is
 * switched on only once the app has been tried on the devices it is for.
 */
export { hasOffline };
export const OFFLINE = hasOffline(env.PUBLIC_FEATURES);
export const OFFLINE_REVIEWS = offlineReviews();
/** The choice of another language than English (src/lib/i18n.ts), switched on by `languages`. Off, nobody is offered one and a choice made before counts for nothing. */
export const LANGUAGES = named(env.PUBLIC_FEATURES, 'languages');
export const MENU = menuFor(DESTINATIONS);
export const MORE = { href: '/more', label: /* i18n */ 'More', hu: 'Továbbiak' };

export const isCurrent = (href: string, pathname: string) =>
  pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));

/** True for an area that is not switched on, and for every address under it or in its `also`. */
export function isSwitchedOff(pathname: string, destinations = DESTINATIONS, offline = OFFLINE) {
  try {
    pathname = decodeURI(pathname); // SvelteKit decodes before it looks for a route: /%72ead is /read
  } catch {
    return false; // malformed: SvelteKit answers 400 itself
  }
  if (!offline && isCurrent('/offline', pathname)) return true;
  return destinations.some((d) => !d.enabled && [d.href, ...('also' in d ? d.also : [])].some((href) => isCurrent(href, pathname)));
}
