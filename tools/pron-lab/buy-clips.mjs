// Buys the extra word clips listed in pairs.json ("buy" and "slips") from ElevenLabs, in the six voices of the sound pairs.
// Uses the site's own request, quota guard and clean-up; writes to the lab's folder, never under app/.
//   node buy-clips.mjs <folder>            what it would cost
//   node buy-clips.mjs <folder> --buy      buy it (ELEVENLABS_API_KEY, AUDIO_QUOTA_SHARE)
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAIR_VOICES, audioId, quotaCheck } from '../../app/scripts/audio-lib.mjs';
import { buyTake, lockDownloads, postProcess, subscription, unpaid } from '../../app/scripts/audio-synth.mjs';

const MOST = 3000; // characters, for the whole lab
const [folder, buy] = process.argv.slice(2);
if (!folder) throw new Error('usage: node buy-clips.mjs <folder> [--buy]');
const listed = JSON.parse(readFileSync(new URL('pairs.json', import.meta.url), 'utf8'));
const words = [...new Set([...listed.buy.flat(), ...listed.slips.map(([, slip]) => slip)])];
const raw = join(folder, 'raw');
mkdirSync(raw, { recursive: true });
const jobs = PAIR_VOICES.flatMap((voice) => words.map((text) => ({ voice, text, raw: join(raw, `${voice}-${audioId(text)}.mp3`), done: join(folder, voice, `${audioId(text)}.mp3`) })));
const cost = jobs.reduce((n, j) => n + unpaid(j.voice, j.text, j.raw), 0);
console.log(`${jobs.length} clips, ${cost} characters still to buy`);
if (jobs.reduce((n, j) => n + j.text.length, 0) > MOST) throw new Error(`more than ${MOST} characters`);
if (buy === '--buy') {
  lockDownloads(raw);
  const quota = quotaCheck(await subscription(), cost, Number(process.env.AUDIO_QUOTA_SHARE ?? 0.8));
  console.log(quota.summary);
  if (!quota.ok) throw new Error('past the allowance');
  for (const j of jobs) {
    await buyTake(j.voice, j.text, j.raw);
    if (existsSync(j.done)) continue;
    mkdirSync(join(folder, j.voice), { recursive: true });
    postProcess(j.raw, j.done, j.text);
  }
  console.log(quotaCheck(await subscription(), 0, 1).summary);
}
