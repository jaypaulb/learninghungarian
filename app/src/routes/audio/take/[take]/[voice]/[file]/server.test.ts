import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { takeOf } from '$lib/offline/take';
import { GET } from './+server';

const name = readdirSync('static/audio/f').find((f) => /^[0-9a-f]{20}\.mp3$/.test(f))!;
const bytes = readFileSync(`static/audio/f/${name}`);
const ask = async (take: string, voice = 'f', file = name, range?: string) => {
  const url = new URL(`http://localhost/audio/take/${take}/${voice}/${file}`);
  const request = new Request(url, range ? { headers: { range } } : {});
  return (await GET({ params: { take, voice, file }, request, url } as never)) as Response;
};

describe('a clip by its take', () => {
  it('gives the bytes of that take, whole or in part', async () => {
    const take = await takeOf(new Uint8Array(bytes));
    const whole = await ask(take);
    expect(Buffer.from(await whole.arrayBuffer()).equals(bytes)).toBe(true);
    expect(whole.headers.get('cache-control')).toContain('immutable');
    const some = await ask(take, 'f', name, 'bytes=0-9');
    expect([some.status, (await some.arrayBuffer()).byteLength]).toEqual([206, 10]);
  });

  it('gives nothing for another take, a clip that is not there, or a name that is no clip', async () => {
    const take = await takeOf(new Uint8Array(bytes));
    for (const [t, voice, file] of [['0'.repeat(16), 'f', name], [take, 'f', `${'0'.repeat(20)}.mp3`], [take, '..', name], [take, 'f', '../../../package.json']]) {
      await expect(ask(t, voice, file)).rejects.toMatchObject({ status: 404 });
    }
  });
});
