import type { Cookies } from '@sveltejs/kit';
import { parse } from 'yaml';
import { translated, translatedText, type Entries, type Entry } from '../../../scripts/i18n.mjs';
import { LANGUAGES } from '$lib/features';
import { english, translator, type Messages, type Translate } from '$lib/i18n';
import { getSetting } from './settings';

/** `/app/i18n/<lang>/<file>.yaml`, read when first needed. */
const files = import.meta.glob<string>('../../../i18n/*/**/*.yaml', { query: '?raw', import: 'default' });
const ROOT = '../../../i18n/';

/** The languages there is a folder for, English first. */
export const LANGS = ['en', ...new Set(Object.keys(files).map((path) => path.slice(ROOT.length).split('/')[0]))];

/** What the choice of language shows: each language by its own name. Empty while they are switched off. */
export const languageChoice = LANGUAGES ? LANGS.map((id) => ({ id, name: new Intl.DisplayNames([id], { type: 'language' }).of(id)! })) : [];
/** `German`, for a prompt. */
export const inEnglish = (lang: string) => new Intl.DisplayNames(['en'], { type: 'language' }).of(lang)!;

export const LANG_COOKIE = 'lang';
export const LANG_SETTING = 'language';
export const isLang = (lang: unknown): lang is string => LANGUAGES && LANGS.includes(lang as string);

/** What the account says, or this browser where there is none or it never chose. */
export async function chosenLanguage(userId: string | undefined, cookies: Cookies): Promise<string> {
  if (!LANGUAGES) return 'en';
  const set = userId && (await getSetting<unknown>(userId, LANG_SETTING, null));
  return [set, cookies.get(LANG_COOKIE)].find(isLang) ?? 'en';
}

const read = new Map<string, Promise<any>>();
/** Undefined if there is no such file. */
function file(lang: string, name: string): Promise<any> | undefined {
  const path = `${ROOT}${lang}/${name}.yaml`;
  if (!read.has(path) && files[path]) read.set(path, files[path]().then((text) => parse(text)));
  return read.get(path);
}

export const messages = async (lang: string): Promise<Messages | undefined> => (await file(lang, 'interface'))?.strings;
export const translatorFor = async (lang: string): Promise<Translate> => (lang === 'en' ? english : translator(lang, await messages(lang)));

type Raw = Record<string, { en: Entry['en'] } & Record<string, Entry['to']>>;
const entries = (lang: string, raw: Raw = {}): Entries => 
  Object.fromEntries(
    Object.entries(raw)
      .filter(([, e]) => e[lang] != null) // not translated yet
      .map(([path, e]) => [path, { en: e.en, to: e[lang] }])
  );

/** Translates titles and the like, `lessons[a1-numbers].title`: the English if there is none, or it was changed since. */
export async function courseTexts(lang: string): Promise<(path: string, en: string) => string> {
  const found = entries(lang, (await file(lang, 'course'))?.strings);
  return (path, en) => translatedText(en, found[path]);
}

/** The translations of one lesson or checkpoint, or null: `kind` is the folder. */
export async function contentTexts(lang: string, kind: 'lessons' | 'assessments', id: string) {
  const strings: Raw | undefined = (await file(lang, `${kind}/${id}`))?.strings;
  if (!strings) return null;
  const all = entries(lang, strings);
  return {
    text: (path: string, en: string) => translatedText(en, all[path]),
    blocks: <T extends { position: number; payload: unknown }>(rows: T[]) => rows.map((b) => ({ ...b, payload: translated(b.payload, all, `blocks[${b.position}]`) })),
    // An exercise's id in the database starts with that of its lesson.
    exercises: <T extends { id: string; payload: unknown }>(rows: T[]) =>
      rows.map((e) => ({ ...e, payload: translated(e.payload, all, `exercises[${e.id.slice(id.length + 1)}]`) }))
  };
}

/** Translates the lesson titles of a page that shows some. */
export async function lessonTitles(lang: string) {
  const text = await courseTexts(lang);
  return <T extends { id: string; title: string }>(lesson: T): T => ({ ...lesson, title: text(`lessons[${lesson.id}].title`, lesson.title) });
}
