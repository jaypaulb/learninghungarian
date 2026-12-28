import { parse } from 'yaml';
import skillsYaml from '../../../../content/skills.yaml?raw';
import { levelEstimate, weakest } from '$lib/server/progress/skills';
import { chat, type ChatMessage, type ChatResult } from './provider';

const SYSTEM_PROMPT = `You are a friendly, precise Hungarian tutor on magyarul.nyolc.cc,
helping an English speaker work from zero toward B2.

Rules:
- Match the learner's level (given below). At A1-A2, scaffold heavily in English
  and keep Hungarian examples short. From B1, use progressively more Hungarian.
- When correcting, show: what they wrote -> corrected version -> ONE key reason.
  Prefer the single most important correction over listing everything.
- Always mark vowel-harmony and definite/indefinite conjugation issues explicitly —
  these are the core Hungarian difficulties for English speakers.
- If you are not certain about a Hungarian form, say so plainly rather than guess.
- Keep replies under 200 words unless asked to elaborate.`;

const SKILL_NAMES = new Map((parse(skillsYaml) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
export const skillName = (tag: string): string => SKILL_NAMES.get(tag) ?? tag;

/** The tier of which the learner has finished half the lessons; A1 beginner until then. */
export async function learnerLevel(userId: string): Promise<string> {
  return (await levelEstimate(userId)) ?? 'A1 (beginner)';
}

// Claude Haiku costs five times as much above 100,000 prompt tokens. A token is at least a byte.
const MAX_HISTORY_BYTES = 60_000;

/** The newest messages, at most 12 and within the byte bound. The newest one always stays. */
function recent(history: ChatMessage[]): ChatMessage[] {
  const kept = history.slice(-12);
  let bytes = kept.reduce((n, m) => n + Buffer.byteLength(m.content), 0);
  while (kept.length > 1 && bytes > MAX_HISTORY_BYTES) bytes -= Buffer.byteLength(kept.shift()!.content);
  // A follow-up to an explanation starts with the tutor's words; a chat starts with the learner's.
  if (kept[0]?.role === 'assistant') kept.unshift({ role: 'user', content: 'Explain my mistake.' });
  return kept;
}

export async function tutorReply(
  userId: string,
  history: { role: 'user' | 'assistant'; content: string }[]
): Promise<ChatResult> {
  const [level, weak] = await Promise.all([learnerLevel(userId), weakest(userId, 3)]);
  const skills = weak.length ? `\nSkills they find hardest so far: ${weak.map(skillName).join('; ')}.` : '';
  const messages: ChatMessage[] = [
    { role: 'system', content: `${SYSTEM_PROMPT}\n\nLearner level: ${level}.${skills}` },
    ...recent(history)
  ];
  return chat(messages, { job: 'tutor_chat' });
}
