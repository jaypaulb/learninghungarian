import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { answerIds, outline, publicSection } from '#lib/engine/exam-rules.ts';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import { readEventOptions } from '#lib/server/progress/attempt-log.ts';
import {
  changeAttempt,
  deadline,
  openAttemptId,
  requirePaper,
  missedAnswers,
  saveAnswers,
  startAttempt,
  startSection
} from '#lib/server/exams/index.ts';
import { speakingAvailable, stageDeadline } from '#lib/server/exams/speaking.ts';

const results = (examId: string, attemptId: string) => `/exams/${examId}/results/${attemptId}`;

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.user) redirect(303, '/login');
  const paper = await requirePaper(params.examId);
  const openId = await openAttemptId(locals.user.id, paper.id);
  const head = { id: paper.id, exam: paper.exam, title: paper.title, status: paper.status };
  const writingAi = paper.sections.some((s) => s.kind === 'writing') && (await aiAvailable('exam_scoring'));
  if (!openId) return { paper: head, sections: outline(paper), rules: paper.passRules, writingAi, attempt: null };

  const { attempt, value: section } = await changeAttempt(locals.user.id, paper.id, openId, (a, s) => s);
  // Time ran out on the last section while the page was closed.
  if (attempt.finishedAt) redirect(303, results(paper.id, attempt.id));
  const { state, answers } = attempt;
  const next = section!;
  const end = deadline(state, next);
  const talk = end !== undefined && next.kind === 'speaking' ? state.speaking?.[next.id] : undefined;
  const ai = next.kind === 'speaking' && (await speakingAvailable());
  // A last line that never got its answer goes back into the box, not into the talk.
  // One left unanswered in an earlier stage stays in the talk.
  const open = talk?.lines.at(-1);
  const unanswered = open?.role === 'learner' && open.stage === talk?.stage ? open : undefined;
  return {
    paper: head,
    sections: outline(state.paper).map((s) => ({ ...s, done: !!state.sections[s.id]?.finishedAt })),
    rules: state.paper.passRules,
    writingAi,
    attempt: {
      aiNotice: !!state.aiNotice,
      id: attempt.id,
      sectionId: next.id,
      running:
        end === undefined
          ? null
          : {
              remainingMs: Math.max(0, end - Date.now()),
              section: publicSection(next),
              // This section's answers only: the page sends them back when it finishes.
              answers: Object.fromEntries(answerIds(next).flatMap((id) => (id in answers ? [[id, answers[id]]] : []))),
              revisions: Object.fromEntries(answerIds(next).map((id) => [id, state.revisions?.[id] ?? 0])),
              plays: (next.payload.parts ?? []).map((_, i) => state.plays[`${next.id}:${i}`] ?? 0),
              talk:
                next.kind === 'speaking'
                  ? {
                      ai,
                      stage: talk?.stage ?? 0,
                      stageRemainingMs: Math.max(0, stageDeadline(state, next) - Date.now()),
                      lines: (unanswered ? talk!.lines.slice(0, -1) : talk?.lines) ?? [],
                      draft: unanswered ? { text: unanswered.text, spoken: unanswered.spoken } : undefined,
                      // Without an AI there is nobody to talk to: the learner compares with these.
                      samples: ai ? undefined : next.payload.stages!.map((s) => s.samples)
                    }
                  : undefined
            }
    }
  };
};

export const actions: Actions = {
  start: async ({ locals, params, request }) => {
    if (!locals.user) redirect(303, '/login');
    const aiShown = (await request.formData()).get('ai') === '1';
    await startAttempt(locals.user.id, await requirePaper(params.examId), aiShown);
    redirect(303, `/exams/${params.examId}/run`);
  },

  begin: async ({ locals, params, request }) => {
    if (!locals.user) redirect(303, '/login');
    // The section the learner saw on the button: a stale tab must not start a later one's clock.
    const form = await request.formData();
    const sectionId = form.get('sectionId');
    const id = await openAttemptId(locals.user.id, params.examId);
    if (id) {
      await changeAttempt(locals.user.id, params.examId, id, (attempt, section) => {
        if (section && section.id === sectionId) startSection(attempt.state, section, form.get('ai') === '1');
      });
    }
    redirect(303, `/exams/${params.examId}/run`);
  },

  // An early finish closes the section at once. At zero the page calls this after the grace time,
  // when the section has already been closed; until then a save from any tab still counts.
  finish: async ({ locals, params, request }) => {
    if (!locals.user) redirect(303, '/login');
    const form = await request.formData();
    const attemptId = String(form.get('attemptId'));
    const sectionId = String(form.get('sectionId'));
    readEventOptions({ accountId: form.get('accountId') || undefined }, locals.user.id);
    let answers: Record<string, unknown>, revisions: Record<string, unknown>;
    try {
      answers = JSON.parse(String(form.get('answers'))) ?? {};
      revisions = JSON.parse(String(form.get('revisions'))) ?? {};
    } catch {
      error(400, 'answers and revisions must be JSON');
    }
    const { attempt, value: late } = await changeAttempt(locals.user.id, params.examId, attemptId, (a, section, close) => {
      if (!section || section.id !== sectionId || !a.state.sections[section.id]) return missedAnswers(a, answers, revisions);
      saveAnswers(a, section, answers, revisions);
      if (Date.now() < deadline(a.state, section)!) close();
      return false;
    });
    const to = attempt.finishedAt ? results(params.examId, attempt.id) : `/exams/${params.examId}/run`;
    redirect(303, late ? `${to}?late` : to);
  }
};
