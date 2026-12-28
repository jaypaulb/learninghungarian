import { describe, expect, it } from 'vitest';
import { licenceUrl } from './licence';

describe('licenceUrl', () => {
  it('finds the text of the licences a recording may have', () => {
    expect(licenceUrl('CC BY-SA 4.0')).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
    expect(licenceUrl('CC BY 3.0 hu')).toBe('https://creativecommons.org/licenses/by/3.0/hu/');
    expect(licenceUrl('CC0')).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
    expect(licenceUrl('GFDL')).toBeNull();
  });
});
