import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { parse } from 'yaml';
import { blockFields, exerciseFields, translated, usable, type Entries, type Entry, type Field } from '../../../scripts/i18n.mjs';
import { SHOWN_LANG_COOKIE } from '#lib/account-marker.ts';
import { LANGUAGES } from '#lib/features.ts';
import { english, translator, type Messages, type Translate } from '#lib/i18n.ts';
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
export const YEAR = 365 * 24 * 60 * 60;
export const LANG_SETTING = 'language';
export const isLang = (lang: unknown): lang is string => LANGUAGES && LANGS.includes(lang as string);

/** What the account says, or this browser where there is none or it never chose. */
export async function chosenLanguage(userId: string | undefined, cookies: Cookies): Promise<string> {
  if (!LANGUAGES) return 'en';
  const set = userId && (await getSetting<unknown>(userId, LANG_SETTING, null));
  return [set, cookies.get(LANG_COOKIE)].find(isLang) ?? 'en';
}

/** Keeps the cookie that scripts and the service worker read (`SHOWN_LANG_COOKIE`) at `lang`. Writes only when it is wrong. */
export function syncShownLanguage(cookies: Cookies, lang: string): void {
  if ((cookies.get(SHOWN_LANG_COOKIE) || 'en') === lang) return;
  if (lang === 'en') return cookies.delete(SHOWN_LANG_COOKIE, { path: '/' });
  cookies.set(SHOWN_LANG_COOKIE, lang, { path: '/', maxAge: YEAR, httpOnly: false, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
}

const read = new Map<string, Promise<any>>();
/** Undefined if there is no such file. */
function file(lang: string, name: string): Promise<any> | undefined {
  const path = `${ROOT}${lang}/${name}.yaml`;
  if (!read.has(path) && files[path]) read.set(path, files[path]().then((text) => parse(text)));
  return read.get(path);
}

export const messages = async (lang: string): Promise<Messages | undefined> => (await file(lang, 'interface'))?.strings;
/**
 * For the page data of every page that has texts in the learner's language: that language, and the interface in it.
 * The layout has them too, but the browser keeps the layout's as they were when the tab was opened, and the
 * language can have been changed in another tab since. Only when the browser asks for data: with a whole page
 * the layout's are as new.
 * shortcut: the whole interface goes with every such step, some 10 kB compressed and never for a reader of English; send it only when the language differs if that grows.
 */
export const pageLanguage = async ({ locals: { lang }, isDataRequest }: Pick<RequestEvent, 'locals' | 'isDataRequest'>) =>
  isDataRequest ? { lang, messages: await messages(lang) } : {};
export const translatorFor = async (lang: string): Promise<Translate> => (lang === 'en' ? english : translator(lang, await messages(lang)));

type Raw = Record<string, { en: Entry['en'] } & Record<string, Entry['to']>>;
const entries = (lang: string, raw: Raw = {}): Entries =>
  Object.fromEntries(
    Object.entries(raw)
      .filter(([, e]) => e[lang] != null) // not translated yet
      .map(([path, e]) => [path, { en: e.en, to: e[lang] }])
  );

/** A text, and the language it is in where that is not English. */
type Said = { text: string; textLang?: string };
const say = (lang: string, all: Entries) => (path: string, en: string): Said => (usable(en, all[path]) ? { text: all[path].to as string, textLang: lang } : { text: en });

/** Translates titles and the like, `lessons[a1-numbers].title`: the English if there is none, or it was changed since. */
export const courseTexts = async (lang: string) => say(lang, entries(lang, (await file(lang, 'course'))?.strings));

/** The translations of one lesson or checkpoint, or null: `kind` is the folder. What has `textLang` is translated, all of it; the rest is all English. */
export async function contentTexts(lang: string, kind: 'lessons' | 'assessments', id: string) {
  const strings: Raw | undefined = (await file(lang, `${kind}/${id}`))?.strings;
  if (!strings) return null;
  const all = entries(lang, strings);
  const text = say(lang, all);
  const unit = <T extends { payload: unknown }>(row: T, fields: Field[], at: string): T & { textLang?: string } => {
    const payload = translated(row.payload, fields, all, at);
    return payload ? { ...row, payload, textLang: lang } : row;
  };
  return {
    text,
    /** A list, such as `objectives`, in one language. */
    list(path: string, en: string[]): { texts: string[]; textLang?: string } {
      const said = en.map((s, i) => text(`${path}[${i}]`, s));
      return said.every((s) => s.textLang) ? { texts: said.map((s) => s.text), textLang: lang } : { texts: en };
    },
    blocks: <T extends { position: number; type: string; payload: unknown }>(rows: T[]) =>
      rows.map((b) => unit(b, blockFields(b, `blocks[${b.position}]`), `blocks[${b.position}]`)),
    // An exercise's id in the database starts with that of its lesson.
    exercises: <T extends { id: string; type: string; payload: unknown }>(rows: T[]) =>
      rows.map((e) => unit(e, exerciseFields(e, `exercises[${e.id.slice(id.length + 1)}]`), `exercises[${e.id.slice(id.length + 1)}]`))
  };
}

/** Translates the lesson titles of a page that shows some. */
export async function lessonTitles(lang: string) {
  const text = await courseTexts(lang);
  return <T extends { id: string; title: string }>(lesson: T): T & { titleLang?: string } => {
    const { text: title, textLang } = text(`lessons[${lesson.id}].title`, lesson.title);
    return { ...lesson, title, titleLang: textLang };
  };
}

/** A lesson's title in English and in `lang`, null if it has none: for what the browser keeps while the language can change. */
export async function titlesOf(lesson: { id: string; title: string }, lang: string): Promise<Record<string, string | null>> {
  if (lang === 'en') return { en: lesson.title };
  const { title, titleLang } = (await lessonTitles(lang))(lesson);
  return { en: lesson.title, [lang]: titleLang ? title : null };
}
