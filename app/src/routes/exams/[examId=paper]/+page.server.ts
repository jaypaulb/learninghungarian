import type { PageServerLoad } from './$types';
import { outline } from '#lib/engine/exam-rules.ts';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import { attemptsFor, requirePaper } from '#lib/server/exams/index.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
  const paper = await requirePaper(params.examId);
  const attempts = locals.user ? await attemptsFor(locals.user.id, paper.id) : [];
  const { id, exam, level, title, description, status } = paper;
  return {
    paper: { id, exam, level, title, description, status },
    sections: outline(paper),
    rules: paper.passRules,
    signedIn: !!locals.user,
    writingAi: paper.sections.some((s) => s.kind === 'writing') && (await aiAvailable('exam_scoring')),
    attempts: attempts.map((a) => ({
      id: a.id,
      startedAt: a.startedAt,
      finished: !!a.finishedAt,
      verdicts: a.scores?.verdicts ?? [],
      // As the result page says it: what was left out unscored, and what rests on an AI's estimate.
      notScored: a.scores?.sections.filter((s) => s.notScored).map((s) => s.title) ?? [],
      estimated:
        a.scores?.sections
          .filter((s) => s.available && a.state.paper.sections.some((p) => p.id === s.id && (p.kind === 'writing' || p.kind === 'speaking')))
          .map((s) => s.title) ?? [],
      // An AI's estimate of speaking is never counted up as rules "passed".
      speakingEstimate: Object.values(a.state.speaking ?? {}).some((t) => t.marks),
      got: a.scores?.sections.reduce((n, s) => n + (s.available ? s.got : 0), 0) ?? 0,
      max: a.scores?.sections.reduce((n, s) => n + (s.available ? s.max : 0), 0) ?? 0
    }))
  };
};
