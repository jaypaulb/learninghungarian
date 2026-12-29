import { describe, it, expect, vi, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { getDb } from '#lib/server/db/index.ts';
import { drills } from '#lib/server/db/schema.ts';
import { keepGoing } from './keep-going';

vi.mock('#lib/features.ts', () => ({ isSwitchedOff: vi.fn(() => false) }));
afterEach(() => void vi.mocked(isSwitchedOff).mockReset().mockReturnValue(false));

const links = {
  scenarios: ['a1-coffee'],
  drills: ['drill-articles', 'drill-accusative'],
  grammar: ['accusative'],
  stories: ['story-halat-kerek']
};
const titles = async (of = links) => (await keepGoing(of)).map((c) => c.title);

describe.skipIf(!process.env.DATABASE_URL)('Keep going', () => {
  it('has a card for each kind, with its links in the order of the file', async () => {
    const cards = await keepGoing(links);
    expect(cards.map((c) => c.title)).toEqual(['Read', 'Look it up', 'Practise', 'Speak']);
    expect(cards.flatMap((c) => c.items.map((i) => i.href))).toEqual([
      '/read/story-halat-kerek',
      '/grammar/accusative',
      '/practice/drill-articles',
      '/practice/drill-accusative',
      '/speak/a1-coffee'
    ]);
    expect(cards[0].items[0]).toEqual({ title: 'Halat kérek!', titleEn: 'Fish, please!', href: '/read/story-halat-kerek' });
  });

  it('has no card for a kind without a link', async () => {
    expect(await titles({ ...links, scenarios: [] })).toEqual(['Read', 'Look it up', 'Practise']);
    expect(await keepGoing({})).toEqual([]);
  });

  it.each([
    ['/read', 'Read'],
    ['/grammar', 'Look it up'],
    ['/practice', 'Practise'],
    ['/speak', 'Speak']
  ])('has no card for %s while it is switched off', async (area, title) => {
    vi.mocked(isSwitchedOff).mockImplementation((path) => path === area);
    expect(await titles()).toEqual(['Read', 'Look it up', 'Practise', 'Speak'].filter((t) => t !== title));
  });

  it('leaves out what has been retired since, or never reached this site', async () => {
    const id = `drill-${randomUUID()}`;
    const db = getDb();
    await db.insert(drills).values({
      id, title: 'Retired', skill: 'articles', level: 'A1', status: 'reviewed', srs: [], contentVersion: 1, contentHash: 'x', retiredAt: new Date()
    });
    try {
      expect(await keepGoing({ drills: [id], stories: ['story-that-was-refused'] })).toEqual([]);
    } finally {
      await db.delete(drills).where(eq(drills.id, id));
    }
  });
});
