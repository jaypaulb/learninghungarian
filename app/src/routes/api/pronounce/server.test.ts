import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { POST } from './+server';

const { toWav } = vi.hoisted(() => ({ toWav: vi.fn() }));
vi.mock('#lib/server/speech/audio.ts', () => ({ toWav }));
vi.mock('#lib/server/pron/client.ts', () => ({ pronunciationOn: () => true, saidOther: async () => true }));

const post = () => {
  const form = new FormData();
  form.append('audio', new Blob(['x']), 'speech.webm');
  form.append('word', 'fel');
  form.append('other', 'fél');
  const request = new Request('http://test/api/pronounce', { method: 'POST', body: form, headers: { 'content-length': '500' } });
  return POST({ locals: { user: { id: randomUUID() } }, request } as unknown as Parameters<typeof POST>[0]);
};

it('works on four recordings at once and tells a fifth it is busy', async () => {
  let finish = (_: Blob) => {};
  const wav = new Promise<Blob>((resolve) => (finish = resolve));
  toWav.mockReturnValue(wav);
  const four = Array.from({ length: 4 }, post);
  await vi.waitFor(() => expect(toWav).toHaveBeenCalledTimes(4));
  await expect(post()).rejects.toMatchObject({ status: 503 });
  finish(new Blob(['x']));
  for (const response of await Promise.all(four)) expect(await response.json()).toEqual({ other: true });
  toWav.mockResolvedValueOnce(null);
  await expect(post()).rejects.toMatchObject({ status: 415 });
  expect((await post()).status).toBe(200); // every place was given back
});
