/** The text of a Commons licence by its short name ("CC BY-SA 4.0", "CC BY 3.0 hu", "CC0"). */
export function licenceUrl(name: string): string | null {
  if (/^CC0/i.test(name)) return 'https://creativecommons.org/publicdomain/zero/1.0/';
  const m = /^CC (BY(?:-SA)?) (\d\.\d)(?: ([a-z]{2}))?$/i.exec(name);
  return m ? `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/${m[3] ? `${m[3].toLowerCase()}/` : ''}` : null;
}
