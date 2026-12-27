import { describe, expect, it } from 'vitest';
import { forVoice, withBase } from './voice';

describe('voice addresses', () => {
  it('swaps only the paired default voices', () => {
    expect(forVoice('/audio/f/a.mp3', 'm')).toBe('/audio/m/a.mp3');
    for (const src of ['/audio/n/a.mp3', '/audio/piper-anna/a.mp3', '/audio/commons/a.mp3']) expect(forVoice(src, 'm')).toBe(src);
  });

  it('puts the audio base address in front only when there is one', () => {
    expect(withBase('/audio/f/a.mp3', undefined)).toBe('/audio/f/a.mp3');
    expect(withBase('/audio/f/a.mp3', '')).toBe('/audio/f/a.mp3');
    expect(withBase('/audio/f/a.mp3', 'https://files.example.com/')).toBe('https://files.example.com/audio/f/a.mp3');
  });
});
