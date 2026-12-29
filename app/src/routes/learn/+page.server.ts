import type { PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { modules, lessons, lessonProgress, assessments } from '#lib/server/db/schema.ts';
import { asc, eq } from 'drizzle-orm';
import { courseTexts, pageLanguage } from '#lib/server/i18n.ts';
import { verifiedOwners } from '#lib/server/reviews/status.ts';

export const load: PageServerLoad = async (event) => {
  const { locals } = event;
  const db = getDb();
  const progress = locals.user
    ? await db
        .select({ lessonId: lessonProgress.lessonId, status: lessonProgress.status })
        .from(lessonProgress)
        .where(eq(lessonProgress.userId, locals.user.id))
    : [];
  const progressById = new Map(progress.map((p) => [p.lessonId, p.status]));
  const mods = await db.select().from(modules).orderBy(asc(modules.tier), asc(modules.position));
  const lessRows = await db
    .select({
      id: lessons.id,
      moduleId: lessons.moduleId,
      title: lessons.title,
      position: lessons.position,
      status: lessons.status,
      estimatedMinutes: lessons.estimatedMinutes
    })
    .from(lessons)
    .orderBy(asc(lessons.position));
  const text = await courseTexts(locals.lang);
  const title = (path: string, en: string) => {
    const said = text(path, en);
    return { title: said.text, textLang: said.textLang };
  };
  const verified = await verifiedOwners('lesson');
  const less = lessRows.map((l) => ({
    ...l,
    ...title(`lessons[${l.id}].title`, l.title),
    status: verified.has(l.id) ? ('native_verified' as const) : l.status,
    progress: progressById.get(l.id) ?? null
  }));

  const assessRows = await db
    .select({ id: assessments.id, tier: assessments.tier })
    .from(assessments);

  // Group: tier -> modules -> lessons. Tiers with no modules simply don't
  // appear (C1/C2 stay invisible until content exists).
  const tiers: { tier: string; assessmentId: string | null; modules: { id: string; title: string; textLang?: string; description: { text: string; textLang?: string } | null; lessons: typeof less }[] }[] = [];
  for (const m of mods) {
    let tier = tiers.find((t) => t.tier === m.tier);
    if (!tier) {
      tier = { tier: m.tier, assessmentId: assessRows.find((a) => a.tier === m.tier)?.id ?? null, modules: [] };
      tiers.push(tier);
    }
    tier.modules.push({
      id: m.id,
      ...title(`modules[${m.id}].title`, m.title),
      description: m.description ? text(`modules[${m.id}].description`, m.description) : null,
      lessons: less.filter((l) => l.moduleId === m.id)
    });
  }
  return { ...(await pageLanguage(event)), tiers };
};
