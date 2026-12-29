import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from './db';
import { stories } from './db/schema';

type Track = { file: string; bytes: number; seconds: number };
export type Episode = { id: string; version: number; f: Track; m: Track };
export const directory = process.env.PODCAST_DIR || 'dist-audio/podcast';
export const rights = '© 2025–2026 Jaypaul Barrow. Stories and AI-generated audio. All rights reserved. No redistribution or model training.';

export async function episodes() {
  const built: Episode[] = JSON.parse(await readFile(join(directory, 'episodes.json'), 'utf8'));
  const byId = new Map(built.map((e) => [e.id, e]));
  const rows = await getDb().select({
    id: stories.id, title: stories.title, titleEn: stories.titleEn, level: stories.level,
    version: stories.contentVersion, provenance: stories.provenance
  }).from(stories).where(and(eq(stories.status, 'reviewed'), isNull(stories.retiredAt)));
  return rows.flatMap(({ provenance, ...story }) => {
    const episode = byId.get(story.id);
    return episode?.version === story.version ? [{ ...story, ...episode, date: provenance.validatedOn }] : [];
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
<copyright>${rights}</copyright>
<itunes:author>Jaypaul Barrow</itunes:author>
<itunes:category text="Education"><itunes:category text="Language Learning"/></itunes:category>
<itunes:explicit>false</itunes:explicit>
<itunes:image href="${site}/icons/icon-512.png"/>
${items.map((e) => {
    const track = e[voice];
    return `<item>
<title>${e.level} · ${xml(e.title)} — ${xml(e.titleEn)}</title>
<description>${e.level} · ${xml(e.titleEn)}. ${rights}</description>
${read ? `<link>${site}/read/${e.id}</link>` : ''}
<guid isPermaLink="false">magyarul-${e.id}-${voice}</guid>
${Number.isFinite(Date.parse(e.date)) ? `<pubDate>${new Date(e.date).toUTCString()}</pubDate>` : ''}
<enclosure url="${site}/podcast/${track.file}" length="${track.bytes}" type="audio/mpeg"/>
<itunes:duration>${track.seconds}</itunes:duration>
</item>`;
  }).join('\n')}
</channel>
</rss>`;
}
