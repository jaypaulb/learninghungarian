import { describe, expect, it } from 'vitest';
import { creditOf, fileName } from '../../../../scripts/commons-audio.mjs';

const info = (licence: string, url = 'https://creativecommons.org/licenses/by-sa/3.0', artist = '<a href="//commons.wikimedia.org/wiki/User:Example">Example</a>') => ({
  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Hu-x.ogg',
  extmetadata: { LicenseShortName: { value: licence }, LicenseUrl: { value: url }, Artist: { value: artist } }
});

describe('recordings from Wikimedia Commons', () => {
  it('are found from the address in the dictionary', () => {
    expect(fileName('https://upload.wikimedia.org/wikipedia/commons/transcoded/0/02/Hu-%C3%A1cs.ogg/Hu-%C3%A1cs.ogg.mp3')).toBe('Hu-ács.ogg');
    expect(fileName('https://upload.wikimedia.org/wikipedia/commons/0/02/Hu-%C3%A1cs.ogg')).toBe('Hu-ács.ogg');
    expect(fileName('https://example.com/0/02/a.ogg')).toBeUndefined();
  });

  it('are credited to the speaker, under a licence that allows them', () => {
    expect(creditOf(info('CC BY-SA 3.0'))).toEqual({
      author: 'Example', licence: 'CC BY-SA 3.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Hu-x.ogg'
    });
    expect(creditOf(info('CC0', 'http://creativecommons.org/publicdomain/zero/1.0/', '<ul><li>Speaker: <a>A B</a></li>\n<li>Recorder: <a>C</a></li></ul>'))?.author).toBe('A B');
  });

  it('are left out without a free licence, its address, or an author', () => {
    for (const licence of ['CC BY-NC 4.0', 'CC BY-ND 4.0', 'GFDL', '']) expect(creditOf(info(licence)), licence).toBeNull();
    expect(creditOf(info('CC BY 4.0', ''))).toBeNull();
    expect(creditOf(info('CC BY 4.0', undefined, ''))).toBeNull();
    expect(creditOf(undefined)).toBeNull();
  });
});
