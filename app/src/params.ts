import { defineParams } from '@sveltejs/kit/params';
import { DESTINATIONS } from '$lib/features';

// An area without a route of its own yet. A real route, such as src/routes/read/, wins over this
// one, so nothing here needs removing when it is built. src/hooks.ts keeps switched-off areas dark.
export const params = defineParams({
  unbuilt: (param) => DESTINATIONS.some((d) => d.href === `/${param}`) ? param : undefined
});
