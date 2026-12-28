import type { PageServerLoad } from './$types';
import { outline } from '$lib/engine/exam-rules';
import { attemptsFor, requirePaper } from '$lib/server/exams';

export const load: PageServerLoad = async ({ locals, params }) => {
  const paper = await requirePaper(params.examId);
  const attempts = locals.user ? await attemptsFor(locals.user.id, paper.id) : [];
  const { id, exam, level, title, description, status } = paper;
  return {
    paper: { id, exam, level, title, description, status },
    sections: outline(paper),
    rules: paper.passRules,
    signedIn: !!locals.user,
    attempts: attempts.map((a) => ({
      id: a.id,
      startedAt: a.startedAt,
      finished: !!a.finishedAt,
      verdicts: a.scores?.verdicts ?? [],
      estimate: Object.values(a.state.speaking ?? {}).some((t) => t.marks),
      got: a.scores?.sections.reduce((n, s) => n + (s.available ? s.got : 0), 0) ?? 0,
      max: a.scores?.sections.reduce((n, s) => n + (s.available ? s.max : 0), 0) ?? 0
    }))
  };
};
