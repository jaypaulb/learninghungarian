import { defineParams } from '@sveltejs/kit/params';
import { isTrack } from '#lib/exams/is-track.ts';
import { DESTINATIONS } from '#lib/features.ts';

// An area without a route of its own yet. A real route, such as src/routes/read/, wins over this
// one, so nothing here needs removing when it is built. src/hooks.ts keeps switched-off areas dark.
export const params = defineParams({
  track: (slug) => isTrack(slug) ? slug : undefined,
  paper: (slug) => isTrack(slug) ? undefined : slug,
  unbuilt: (param) => DESTINATIONS.some((d) => d.href === `/${param}`) ? param : undefined
});
