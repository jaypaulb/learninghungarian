import { describe, expect, it } from 'vitest';
import { translator } from '#lib/translator.ts';
import { megabytes, placesOf, filesIn } from './audio';
import { askPage, fallbackPage, savedPage } from './fallback';
import { part } from './range';

describe('recordings of a page', () => {
  it('finds each once, in the data and in the markup, also with another base address', () => {
    const html = '{audioUrl:"/audio/f/ab12.mp3"} <audio src="https://cdn.example/audio/f/ab12.mp3"> "/audio/n/x-1.mp3" /audio/f/no.txt';
    expect(filesIn(html)).toEqual(['/audio/f/ab12.mp3', '/audio/n/x-1.mp3']);
  });
  it('keeps the query in both cache keys when switching voice', () => {
    const [path] = filesIn('/audio/f/ab12.mp3?v=1234-abcd"');
    expect(placesOf(path, 'm')).toEqual(['/audio/m/ab12.mp3?v=abcd', '/audio/f/ab12.mp3?v=1234-abcd']);
  });
  it('finds the pictures', () => {
    expect(filesIn('<img src="/img/stories/a-1.webp"> "/img/stories/a-1.webp" file:"stories/b.webp" /img/x.txt')).toEqual(['/img/stories/a-1.webp']);
  });
  it('tries the chosen voice first, then the stored address', () => {
    expect(placesOf('/audio/f/a.mp3', 'm')).toEqual(['/audio/m/a.mp3', '/audio/f/a.mp3']);
    expect(placesOf('/audio/f/a.mp3', 'f')).toEqual(['/audio/f/a.mp3']);
    expect(placesOf('/audio/n/a.mp3', 'm')).toEqual(['/audio/n/a.mp3']);
  });
  it('says how large', () => {
    expect(megabytes(2_412_000)).toBe('2.4 MB');
    expect(megabytes(4)).toBe('under 0.1 MB');
    expect(megabytes(2_412_000, translator('de'))).toBe('2,4 MB');
  });
});

describe('a part of a recording', () => {
  const ask = async (range: string | null) => {
    const res = await part(new Response(new Blob(['0123456789'], { type: 'audio/mpeg' })), range);
    return [res.status, await res.text(), res.headers.get('content-range')];
  };
  it.each([
    [null, 200, '0123456789', null],
    ['bytes=0-', 206, '0123456789', 'bytes 0-9/10'],
    ['bytes=0-1', 206, '01', 'bytes 0-1/10'],
    ['bytes=4-99', 206, '456789', 'bytes 4-9/10'],
    ['bytes=-3', 206, '789', 'bytes 7-9/10'],
    ['bytes=10-', 416, '', 'bytes */10'],
    ['bytes=-', 200, '0123456789', null]
  ])('%s', async (range, ...answer) => expect(await ask(range)).toEqual(answer));
});

it('the offline page writes a title as text', () => {
  const page = fallbackPage([{ path: '/learn/x"y', title: '<img src=x>' }], ['/a.css'], 'en');
  expect(page).not.toContain('<img');
  expect(page).toContain('&#60;img src=x&#62;');
  expect(page).toContain('/learn/x&#34;y');
});

it('the offline page speaks the language chosen, and marks each title with its own', () => {
  const saved = [
    { path: '/learn/a', title: 'Zahlen', titleLang: 'de', lang: 'de' },
    { path: '/learn/b', title: 'Numbers' },
    { path: '/read/c', title: 'A piac', titleEn: 'The market', lang: 'de' }
  ];
  const german = fallbackPage(saved, [], 'de');
  expect(german).toContain('<html lang="de">');
  expect(german).toContain('Dafür brauchst du eine Verbindung');
  expect(german).toContain('<span lang="en">(Machine-translated, not yet checked by a native speaker.)</span>');
  expect(german).toContain('<span lang="de">Zahlen</span></a>');
  expect(german).toContain('<span lang="en">Numbers</span> <span class="font-normal text-text-muted">Auf Englisch gespeichert</span>');
  expect(german).toContain('<span lang="hu">A piac</span> <span class="font-normal text-text-muted"><span lang="en">The market</span></span>');
  // `xx`: a cookie says what it likes.
  for (const lang of ['en', 'xx', 'toString']) {
    const english = fallbackPage(saved, [], lang);
    expect(english).toContain('<html lang="en">');
    expect(english).not.toContain('Machine-translated');
    expect(english).toContain('<span lang="de">Zahlen</span> <span class="font-normal text-text-muted">Saved in German</span>');
  }
});

it('a saved page in another language than the one chosen says so, in the one chosen', () => {
  const html = '<html lang="de"><body class="a"><div>Zahlen</div></body></html>';
  expect(savedPage({ html, lang: 'de' }, 'de')).toBe(html);
  expect(savedPage({ html }, 'en')).toBe(html); // from before there was a choice
  expect(savedPage({ html, lang: 'de' }, 'en')).toMatch(/<body class="a"><aside id="saved-in" lang="en"[^>]*>\s*<div[^>]*><p>This page was saved in German\. [^<]*<\/p><\/div>\s*<\/aside><div>Zahlen/);
  expect(savedPage({ html }, 'de')).toMatch(/<aside id="saved-in" lang="de".*Diese Seite wurde auf Englisch gespeichert\..*Machine-translated/s);
});

it('the page that asks has its own message in each language, and English without scripts', () => {
  const page = askPage();
  expect(page).toMatch(/<noscript><main lang="en"/);
  expect(page).toMatch(/<template lang="en"><main lang="en"[^>]*>\s*<h1>This needs a connection/);
  expect(page).toMatch(/<template lang="de"><main lang="de"[^>]*>\s*<h1>Dafür brauchst du eine Verbindung.*Machine-translated/s);
});
