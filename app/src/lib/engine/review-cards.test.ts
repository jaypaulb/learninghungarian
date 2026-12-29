import { describe, expect, it } from 'vitest';
import { cutGap, meaningOptions, reviewCounts } from './review-cards';

describe('cutGap', () => {
  it('removes exactly the word’s form and nothing around it', () => {
    expect(cutGap('Vettem egy táskát.', ['táska', 'táskát'])).toEqual({ before: 'Vettem egy ', answer: 'táskát', after: '.' });
    expect(cutGap('Táskát vettem!', ['táskát'])).toEqual({ before: '', answer: 'Táskát', after: ' vettem!' });
  });

  it('does not cut inside a longer or hyphenated word', () => {
    expect(cutGap('A táskában van.', ['táska'])).toBeNull();
    expect(cutGap('Küldj e-mailt!', ['mailt'])).toBeNull();
  });

  it('gives no card when the word is missing or there twice', () => {
    expect(cutGap('Ez egy alma.', ['körte'])).toBeNull();
    expect(cutGap('Alma, alma.', ['alma'])).toBeNull();
  });
});

describe('meaningOptions', () => {
  it('offers the right meaning with three different others', () => {
    const options = meaningOptions('dog', ['cat', 'Dog', 'cat', 'house', 'tree', 'water'])!;
    expect(new Set(options).size).toBe(4);
    expect(options).toContain('dog');
    expect(options).not.toContain('Dog');
  });

  it('is null without three others', () => {
    expect(meaningOptions('dog', ['cat', 'cat', 'house', 'dog'])).toBeNull();
  });
});

describe('reviewCounts', () => {
  it('keeps what is due, what today takes and what waits apart', () => {
    expect(reviewCounts(42, 30)).toEqual({ due: 42, today: 30, waiting: 12 });
    expect(reviewCounts(42, 0)).toEqual({ due: 42, today: 0, waiting: 42 });
    expect(reviewCounts(5, 30)).toEqual({ due: 5, today: 5, waiting: 0 });
  });
});
