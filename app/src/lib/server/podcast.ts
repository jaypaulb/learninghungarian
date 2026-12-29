import { error } from '@sveltejs/kit';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { clipUrl } from '../../../scripts/clip-url.mjs';
import { getDb } from './db';
import { stories } from './db/schema';

type Track = { file: string; bytes: number; seconds: number };
export type Episode = { id: string; version: number; f: Track; m: Track };
export const directory = process.env.PODCAST_DIR || 'dist-audio/podcast';
const author = 'Jaypaul Barrow';
export const rights = `© 2025–2026 ${author}. Stories and AI-generated audio. All rights reserved. No redistribution or model training.`;

const manifest = join(directory, 'episodes.json');
let cached: { mtime: number; list: ReturnType<typeof loadEpisodes> } | undefined;
let missing = false;

export async function episodes() {
  let current;
  try {
    const { mtimeMs } = await stat(manifest);
    // Share the pending read and database query across simultaneous requests.
    if (cached?.mtime !== mtimeMs) cached = { mtime: mtimeMs, list: loadEpisodes() };
    current = cached;
    const items = await current.list;
    missing = false;
    return items;
  } catch (cause) {
    if (!current || cached === current) cached = undefined;
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
    if (!missing) console.warn(`Missing podcast manifest: ${manifest}`);
    missing = true;
    error(404, 'Podcast unavailable');
  }
}

async function loadEpisodes() {
  const built: Episode[] = JSON.parse(await readFile(manifest, 'utf8'));
  const byId = new Map(built.map((e) => [e.id, e]));
  const rows = await getDb().select({
    id: stories.id, title: stories.title, titleEn: stories.titleEn, level: stories.level,
    version: stories.contentVersion, provenance: stories.provenance
  }).from(stories).where(and(eq(stories.status, 'reviewed'), isNull(stories.retiredAt)));
  return rows.flatMap(({ provenance, ...story }) => {
    const episode = byId.get(story.id);
    return episode?.version === story.version && episode.f?.file && episode.m?.file ? [{ ...story, ...episode, date: provenance.validatedOn }] : [];
  }).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id));
}

export function levels(items: { level: string }[]) {
  return items.length > 100 ? [...new Set(items.map((e) => e.level))].sort() : [];
}

export function feedPath(voice: 'f' | 'm', level = '') {
  const params = new URLSearchParams();
  if (voice === 'm') params.set('voice', voice);
  if (level) params.set('level', level);
  return '/podcast.xml' + (params.size ? '?' + params : '');
}

const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function rss(origin: string, items: Awaited<ReturnType<typeof episodes>>, voice: 'f' | 'm', level: string, read: boolean) {
  const site = xml(origin);
  const title = `Magyarul · Hungarian stories${level ? ' · ' + xml(level) : ''} · ${voice === 'm' ? 'Male' : 'Female'} voice`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${title}</title>
<link>${site}/podcast</link>
<atom:link href="${site}${xml(feedPath(voice, level))}" rel="self" type="application/rss+xml"/>
<description>Short Hungarian stories for learners, read by AI voices.</description>
<language>hu</language>
<copyright>${xml(rights)}</copyright>
<itunes:author>${xml(author)}</itunes:author>
<itunes:category text="Education"><itunes:category text="Language Learning"/></itunes:category>
<itunes:explicit>false</itunes:explicit>
<itunes:image href="${site}/icons/podcast.png"/>
${items.map((e) => {
    const track = e[voice];
    // Each joined MP3 is named by its own checksum, even when both feeds share a dialogue.
    const sha256 = track.file.slice(0, -4);
    const enclosure = clipUrl({ [sha256]: { files: [{ voice, sha256 }] } }, sha256, voice, '/podcast');
    return `<item>
<title>${e.level} · ${xml(e.title)} — ${xml(e.titleEn)}</title>
<description>${e.level} · ${xml(e.titleEn)}. ${xml(rights)}</description>
${read ? `<link>${site}/read/${e.id}</link>` : ''}
<guid isPermaLink="false">magyarul-${e.id}-${voice}</guid>
${Number.isFinite(Date.parse(e.date)) ? `<pubDate>${new Date(e.date).toUTCString()}</pubDate>` : ''}
<enclosure url="${site}${xml(enclosure)}" length="${track.bytes}" type="audio/mpeg"/>
<itunes:duration>${track.seconds}</itunes:duration>
</item>`;
  }).join('\n')}
</channel>
</rss>`;
}
