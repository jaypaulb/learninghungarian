import { DESTINATIONS } from '$lib/features';

// An area that is switched on but has no route of its own yet. A real route, such as
// src/routes/read/, wins over this one, so nothing here needs removing when it is built.
export const match = (param: string) => DESTINATIONS.some((d) => d.enabled && d.href === `/${param}`);
