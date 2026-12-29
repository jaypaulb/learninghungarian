import { describe, expect, it } from 'vitest';
import { megabytes, placesOf, filesIn } from './audio';
import { fallbackPage } from './fallback';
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
  const page = fallbackPage([{ path: '/learn/x"y', title: '<img src=x>' }], ['/a.css']);
  expect(page).not.toContain('<img');
  expect(page).toContain('&#60;img src=x&#62;');
  expect(page).toContain('/learn/x&#34;y');
});
