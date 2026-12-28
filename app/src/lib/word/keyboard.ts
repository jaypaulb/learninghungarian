import { writable } from 'svelte/store';
import { browser } from '$app/environment';

/**
 * Whether words are buttons, one Tab stop each. Off by default: a page then reads and tabs as plain
 * text, and words are still tapped. The server renders it off; the saved choice comes after mount.
 */
export const keyboardWords = writable(false);

const KEY = 'keyboardWords';

export function restoreKeyboardWords() {
  if (!browser) return;
  try {
    keyboardWords.set(localStorage.getItem(KEY) === '1');
  } catch {
    // storage is blocked: the choice lasts as long as the page
  }
}

export function setKeyboardWords(on: boolean) {
  keyboardWords.set(on);
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // as above
  }
}
