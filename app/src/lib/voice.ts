import { writable } from 'svelte/store';
import { browser } from '$app/environment';

export type Voice = 'f' | 'm';

// Female is the default and what the server renders. Hydration does not repair attribute
// mismatches, so the saved per-browser choice is applied after mount via restoreVoice().
export const voice = writable<Voice>('f');

export function restoreVoice() {
  if (!browser) return;
  if (localStorage.getItem('voice') === 'm') voice.set('m');
  voice.subscribe((v) => localStorage.setItem('voice', v));
}

/** Audio URLs are stored for the female voice (/audio/f/..); swap the folder for the chosen voice. */
export function forVoice(src: string, v: Voice) {
  if (v === 'f' || !src.startsWith('/audio/f/')) return src;
  return src.replace('/audio/f/', '/audio/m/').replace(/\?v=[a-f0-9]+-([a-f0-9]+)$/, '?v=$1');
}

/** PUBLIC_AUDIO_BASE_URL, when set, serves audio from elsewhere; empty means this site. */
export const withBase = (src: string, base = '') => base.replace(/\/+$/, '') + src;
