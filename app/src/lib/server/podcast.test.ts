import { expect, it } from 'vitest';
import { feedPath, levels, rss } from './podcast';

it('adds distinct level feeds above 100 episodes and keeps the selected voice', () => {
  const items = Array(100).fill({ level: 'B1' });
  expect(levels(items)).toEqual([]);
  expect(levels([...items, { level: 'A2' }])).toEqual(['A2', 'B1']);
  expect(feedPath('f')).toBe('/podcast.xml');
  expect(feedPath('m', 'A2')).toBe('/podcast.xml?voice=m&level=A2');
});

it('escapes both titles and self links and omits the reader when switched off', () => {
  const f = { file: 'a.mp3', bytes: 42, seconds: 3 };
  const story = { id: 'story-x', version: 1, title: '<&>', titleEn: 'A & B', date: '2026-12-29', level: 'A2' as const, f, m: f };
  const feed = rss('https://example.com', [story], 'm', 'A2', false);
  expect(feed).toContain('&lt;&amp;&gt; — A &amp; B');
  expect(feed).toContain('?voice=m&amp;level=A2');
  expect(feed).not.toContain('/read/');
});
