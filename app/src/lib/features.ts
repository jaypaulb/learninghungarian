import { env } from '$env/dynamic/public';

/**
 * Every main area of the site, in menu order. `alwaysOn: false` areas appear only when their id is
 * in the comma-separated environment variable PUBLIC_FEATURES (docs/build-agent-handbook.md).
 * `also`: further addresses that belong to the area and are switched with it.
 */
const AREAS = [
  { id: 'today', href: '/', label: 'Today', hu: 'Ma', alwaysOn: true },
  { id: 'learn', href: '/learn', label: 'Learn', hu: 'Tanulás', alwaysOn: true },
  { id: 'read', href: '/read', label: 'Read', hu: 'Olvasás', alwaysOn: false },
  { id: 'practice', href: '/practice', label: 'Practice', hu: 'Gyakorlás', alwaysOn: false },
  { id: 'dictionary', href: '/dictionary', label: 'Dictionary', hu: 'Szótár', alwaysOn: false, also: ['/conjugate'] },
  { id: 'grammar', href: '/grammar', label: 'Grammar', hu: 'Nyelvtan', alwaysOn: false },
  { id: 'speak', href: '/speak', label: 'Speak', hu: 'Beszéd', alwaysOn: false },
  { id: 'write', href: '/write', label: 'Write', hu: 'Írás', alwaysOn: false },
  { id: 'exams', href: '/exams', label: 'Exams', hu: 'Vizsgák', alwaysOn: false },
  { id: 'review', href: '/review', label: 'Review', hu: 'Ismétlés', alwaysOn: true },
  { id: 'tutor', href: '/tutor', label: 'Tutor', hu: 'AI-tanár', alwaysOn: true }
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
export const MENU = menuFor(DESTINATIONS);
export const MORE = { href: '/more', label: 'More', hu: 'Továbbiak' };

export const isCurrent = (href: string, pathname: string) =>
  pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));

/** True for an area that is not switched on, and for every address under it or in its `also`. */
export function isSwitchedOff(pathname: string, destinations = DESTINATIONS) {
  try {
    pathname = decodeURI(pathname); // SvelteKit decodes before it looks for a route: /%72ead is /read
  } catch {
    return false; // malformed: SvelteKit answers 400 itself
  }
  return destinations.some((d) => !d.enabled && [d.href, ...('also' in d ? d.also : [])].some((href) => isCurrent(href, pathname)));
}
