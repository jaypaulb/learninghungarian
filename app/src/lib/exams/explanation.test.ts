import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Explanation from './Explanation.svelte';

const html = (text: string) => render(Explanation, { props: { text } }).body.replace(/<!--.*?-->/g, '');

describe('Explanation', () => {
  it('says a marked part in Hungarian and shows the same text without the marks', () => {
    const out = html("Vienna is '`Bécs`' in Hungarian & more.");
    expect(out).toContain('<span lang="hu">Bécs</span>');
    expect(out.replace(/<[^>]*>/g, '')).toBe("Vienna is 'Bécs' in Hungarian &amp; more.");
  });

  it('leaves an unmarked explanation as it was, markup escaped', () => {
    expect(html('<b>Faust</b>')).toBe('&lt;b>Faust&lt;/b>');
  });
});
