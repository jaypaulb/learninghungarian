import { parse } from 'yaml';
import changelogYaml from '../../../content/changelog.yaml?raw';
import { addDays } from '#lib/exams/plan.ts';

type Entry = { release: number; date: string; title: string; points: string[] };

export const changelog: Entry[] = parse(changelogYaml);

export function whatsNew(entries: Entry[], day: string) {
  const latest = entries[0];
  return latest && latest.date <= day && day <= addDays(latest.date, 7) ? latest.release : null;
}
