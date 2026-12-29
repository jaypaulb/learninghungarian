import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page } from '@playwright/test';
import pg from 'pg';
import { testAudio } from './by-ear';

const clipId = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 20);

/**
 * A drill with one pair of the course, `fel` and `fél`, whose clips are confirmed. The real ones wait for a native
 * speaker, and the test drill of the sound pairs has no pair that is judged. `remove` it at the end.
 */
export async function sayItDrill() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const id = `sounds-${randomUUID()}`;
  const pairs = [[{ hu: 'fel', en: 'up' }, { hu: 'fél', en: 'half' }]];
  await db.query(`INSERT INTO drills (id, title, skill, level, status, srs, content_version, content_hash) VALUES ($1, 'Short or long vowel?', 'vowel-length', 'A1', 'reviewed', '[]', 1, 'x')`, [id]);
  await db.query(`INSERT INTO drill_frames (drill_id, id, position, frame) VALUES ($1, 'which', 0, $2)`, [id, JSON.stringify({ id: 'which', ask: 'hear', pairs })]);
  for (const { hu } of pairs[0])
    for (const voice of ['f', 'm', 'f2']) {
      const { rows } = await db.query(
        `INSERT INTO review_items (kind, owner_id, ref, hu, audio_url, content_hash) VALUES ('audio', $1, $2, $3, $4, $5) RETURNING id, content_hash`,
        [id, `${voice}/${hu}`, hu, `/audio/${voice}/${clipId(hu)}.mp3`, randomUUID()]
      );
      await db.query(`INSERT INTO content_reviews (item_id, content_hash, hu, verdict) VALUES ($1, $2, $3, 'ok')`, [rows[0].id, rows[0].content_hash, hu]);
    }
  return {
    path: `/practice/${id}`,
    async remove() {
      await db.query('DELETE FROM review_items WHERE owner_id = $1', [id]);
      await db.query('DELETE FROM drills WHERE id = $1', [id]);
      await db.end();
    }
  };
}

type Answers = { other?: boolean | null; judged?: boolean | null; remark?: object | null };

/**
 * A stand-in for the pronunciation service, for a copy of the app. `hang`: it says what it judges, and then never
 * answers about a recording. `words` and `sentences`: the contrasts it judges in each. `asked` lists every request: the address, its words, and how the recording began.
 */
export async function fakePron(answers: Answers = {}, { hang = false, words = ['e/é', 's/sz'], sentences = ['e/é'] } = {}) {
  const asked: { path: string; words: Record<string, string>; starts: string }[] = [];
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    const url = new URL(request.url!, 'http://x');
    const sent = Buffer.concat(parts);
    const line = sent.indexOf('\n'); // the words, then the recording
    asked.push({ path: request.url!, words: JSON.parse(sent.toString('utf8', 0, Math.max(line, 0)) || '{}'), starts: sent.toString('latin1', line + 1, line + 5) });
    if (hang && url.pathname !== '/health') return;
    const body = url.pathname === '/health' ? { judged: words.length ? { e: ['é'], é: ['e'] } : {}, words, sentences } : { other: false, judged: true, remark: null, ...answers };
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    close: () => (server.closeAllConnections(), void server.close())
  };
}

/** Opens the drill of `sayItDrill` at its address, and answers the first question. */
export async function answerWhich(page: Page, address: string) {
  await testAudio(page);
  await page.goto(address);
  await page.locator('[data-exercise-type]').getByRole('button', { name: 'fél', exact: true }).click();
  await expect(page.getByTestId('solution')).toBeVisible();
}

/** The open page hears a tone, because the browser of the test may have no microphone. */
export const toneMicrophone = (page: Page) =>
  page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext();
      const tone = audio.createOscillator();
      const out = audio.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      return out.stream;
    };
  });

/** The same as `answerWhich`, and then says the word. */
export async function sayWord(page: Page, address: string) {
  await answerWhich(page, address);
  await toneMicrophone(page);
  const step = page.getByTestId('say-it');
  await step.getByRole('button', { name: '● Record' }).click();
  await page.waitForTimeout(700); // record something
  await step.getByRole('button', { name: '■ Stop' }).click();
}

export async function recordSentence(page: Page) {
  const exercise = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
  await toneMicrophone(page);
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (to, init) => {
      if (init?.body instanceof FormData) init.body.set('mockTranscript', 'Nyolc, kilenc, tíz.'); // for the picture
      return send(to, init);
    };
  });
  await exercise.getByTestId('record').click();
  await page.waitForTimeout(700); // record something
  await exercise.getByTestId('stop').click();
  return exercise;
}
