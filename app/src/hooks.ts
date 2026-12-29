import type { Reroute } from '@sveltejs/kit/hooks';
import { isSwitchedOff } from '#lib/features.ts';

// The one guard for areas that are switched off: their address, and everything under it, answers
// 404 even when the routes exist. It runs on the server and for links followed in the browser,
// which would not reach a server hook for a page without a server `load`.
export const reroute: Reroute = ({ url }) => (isSwitchedOff(url.pathname) ? '/switched-off' : undefined);
