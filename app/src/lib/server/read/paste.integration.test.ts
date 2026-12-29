import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PASTE_MAX, PASTES_PER_HOUR } from '#lib/read/paste.ts';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { dictEntries, dictForms, userLemmaState, users } from '#lib/server/db/schema.ts';
import { POST } from '../../../routes/api/read/analyze/+server';

vi.mock('#lib/features.ts', () => ({ isSwitchedOff: () => false }));

/** Every row of every table, so that a changed row shows too. */
async function everything() {
  const { rows } = await getDb().execute<{ name: string }>(sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`);
  const contents = [];
  for (const { name } of rows) {
    const table = await getDb().execute<{ row: string }>(sql`SELECT t::text AS row FROM ${sql.identifier(name)} t ORDER BY 1`);
    contents.push([name, table.rows.map((r) => r.row)]);
  }
  return contents;
}

describe.skipIf(!process.env.DATABASE_URL)('reading a pasted text', () => {
  useOwnDatabase('paste');
  // Without any word in the dictionary the endpoint is off: paste-off.integration.test.ts.
  beforeAll(async () => {
    await getDb().insert(dictEntries).values({ lemma: 'xx-some-word', lemmaPlain: 'xx-some-word', pos: 'noun', glosses: [], glossesText: '', sourceUrl: 'x' });
  });

  // Everything the handler could write for a log, as one string.
  let logged = '';
  beforeEach(() => {
    logged = '';
    vi.stubEnv('NLP_BASE_URL', '');
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
      vi.spyOn(console, method).mockImplementation((...args) => void (logged += `${args.map(String).join(' ')}\n`));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const send = async (body: string, userId: string | null = randomUUID()) => {
    const request = new Request('http://localhost/api/read/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const event = { request, locals: { user: userId ? { id: userId } : null }, setHeaders: () => {} };
    try {
      const res = await POST(event as unknown as Parameters<typeof POST>[0]);
      return { status: res.status, body: await res.json() };
    } catch (e) {
      const { status, body } = e as { status: number; body: { message: string } };
      return { status, body };
    }
  };
  const paste = (text: unknown, userId?: string | null) => send(JSON.stringify({ text }), userId);

  it('gives each word its dictionary entry, and writes nothing', async () => {
    const [user] = await getDb().insert(users).values({ email: `paste-${randomUUID()}@example.com` }).returning();
    const [house] = await getDb()
      .insert(dictEntries)
      .values({ lemma: 'ház', lemmaPlain: 'haz', pos: 'noun', glosses: ['house', 'building'], glossesText: 'house', sourceUrl: 'x', level: 'A1' })
      .returning();
    await getDb().insert(dictForms).values({ form: 'házban', formPlain: 'hazban', entryId: house.id, tags: ['inessive', 'sg'], rawTags: [] });
    await getDb().insert(userLemmaState).values({ userId: user.id, entryId: house.id, senseKey: '', markedKnownAt: new Date() });

    const before = await everything();
    const { status, body } = await paste('Házban, xqzt.\n12 házban!', user.id);
    expect(status).toBe(200);
    expect(await everything()).toEqual(before);

    const words = body.sentences.flatMap((s: { tokens: unknown[] }) => s.tokens);
    expect(words).toHaveLength(3); // 12 is not a word
    expect(words[0]).toMatchObject({ text: 'Házban,', reading: { lemma: 'ház', glosses: ['house'], level: 'A1', entryPath: '/dictionary/h%C3%A1z' } });
    expect(words[1].reading).toBeNull();
    expect(body.summary).toEqual({ words: 3, known: 66, levels: [{ level: 'A1', share: 66 }, { level: null, share: 33 }] });
    expect(body.learner).toEqual({ [house.id]: { marked: true, inReview: false } });
    expect(logged).toBe('');
  });

  // The mock tags nothing; the real service does, also a word that has only one reading.
  it('keeps the one reading of a word the service has tagged', async () => {
    const [entry] = await getDb()
      .insert(dictEntries)
      .values({ lemma: 'alma', lemmaPlain: 'alma', pos: 'noun', glosses: ['apple'], glossesText: 'apple', sourceUrl: 'x' })
      .returning();
    await getDb().insert(dictForms).values({ form: 'almát', formPlain: 'almat', entryId: entry.id, tags: ['accusative', 'sg'], rawTags: [] });
    const span = { text: 'almát', start: 0, end: 5 };
    const token = { ...span, lemma: 'alma', pos: 'NOUN', feats: { Case: 'Acc' }, alpha: true };
    vi.stubEnv('NLP_BASE_URL', 'http://nlp.test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ sentences: [{ ...span, tokens: [token] }] })));
    const { status, body } = await paste('almát');
    vi.unstubAllGlobals();
    expect(status).toBe(200);
    expect(body.sentences[0].tokens[0].reading).toMatchObject({ lemma: 'alma', entryId: entry.id });
  });

  it('refuses a visitor, no text, and more than the limit', async () => {
    expect((await paste('Szia!', null)).status).toBe(401);
    for (const text of ['', '  \n ', 5, undefined]) expect((await paste(text)).status).toBe(400);
    expect((await paste('a'.repeat(PASTE_MAX))).status).toBe(200);
    const long = await paste('a'.repeat(PASTE_MAX + 1));
    expect(long).toMatchObject({ status: 413, body: { message: 'The text is longer than 5,000 characters. Shorten it and try again.' } });
  });

  it('allows each learner 30 texts an hour', async () => {
    const user = randomUUID();
    for (let i = 0; i < PASTES_PER_HOUR; i++) expect((await paste('Szia!', user)).status).toBe(200);
    expect((await paste('Szia!', user)).status).toBe(429);
    expect((await paste('Szia!')).status).toBe(200); // another learner
  });

  it('logs nothing of a body that is not JSON', async () => {
    expect((await send('{"text": titkos')).status).toBe(400);
    expect(logged).not.toContain('titkos');
  });

  it('logs nothing of the text when the language service fails, even if the service quotes it', async () => {
    vi.stubEnv('NLP_BASE_URL', 'http://nlp.test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('cannot read titkos', { status: 500 })));
    expect((await paste('titkos')).status).toBe(503);
    vi.unstubAllGlobals();
    expect(logged).toContain('reading a pasted text failed');
    expect(logged).toContain('nlp HTTP 500');
    expect(logged).not.toContain('titkos');
  });

  // Last: it breaks the database. A failed query's message lists its values, which are the learner's words.
  it('logs nothing of the text when the database fails', async () => {
    await getDb().execute(sql`DROP TABLE dict_forms`);
    expect((await paste('titkos')).status).toBe(503);
    expect(logged).toContain('reading a pasted text failed');
    expect(logged).not.toContain('titkos');
  });
});
