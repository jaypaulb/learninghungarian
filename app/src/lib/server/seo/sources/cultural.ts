import { TRACKS } from '$lib/exams/tracks';
import { topicsOf } from '$lib/server/exams/cultural';
import { registerSitemapSource } from '../sitemap';

const pages = Object.keys(TRACKS).flatMap((track) => {
  const topics = topicsOf(track).filter((t) => t.status !== 'draft');
  return topics.length ? ['', ...topics.flatMap((t) => [`/${t.id}`, `/${t.id}/quiz`])].map((page) => ({ path: `/exams/${track}${page}` })) : [];
});

registerSitemapSource('cultural', {
  under: '/exams',
  count: () => pages.length,
  page: (offset, limit) => pages.slice(offset, offset + limit)
});
