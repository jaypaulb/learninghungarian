/**
 * Text-to-speech for the replies of the conversation partner and the examiner (course audio is
 * pre-generated, never made here). Real backend: ElevenLabs, which bills every character, so a clip is
 * bought once and kept, and the month has a limit. Mock: a committed silent clip, outside production only.
 */
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import type { Voice } from '$lib/voice';
import { REPLY_MODEL, speechRequest, validKey, VOICES } from '../../../../scripts/voices.mjs';

// Half a second of silence, MP3 (ffmpeg anullsrc).
const SILENCE = 'SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAAFgAAAvIARkZGRk9PT09PWFhYWGFhYWFhaWlpaXJycnJye3t7e4SEhISEjY2NjZaWlpaWnp6enqenp6ensLCwsLC5ubm5wsLCwsLLy8vL09PT09Pc3Nzc5eXl5eXu7u7u9/f39/f/////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQELwAAAAAAAALyJ6lGPQAAAAAAAAAAAAAAAAD/8xDEAAAAA0gAAAAATEFNRVVMQU1FMy4xMP/zEMQNAAADSAAAAAAwVVVVVUxBTUUzLjEw//MQxBoAAANIAAAAADBVVVVVTEFNRTMuMTD/8xDEJwAAA0gAAAAAMFVVVVVVVVVVVVVVVf/zEMQ0AAADSAAAAABVVVVVVVVVVVVVVVVV//MQxEEAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDETgAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMRbAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxGgAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDEdQAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMSCAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxI8AAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDEnAAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMSpAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxLYAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDEwwAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMTQAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxN0AAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDE6gAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMTyAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxPIAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDE8gAAA0gAAAAAVVVVVVVVVVVVVVVVVQ==';

export const MAX_SPEAK_CHARS = 400;
// About three and a half hours of speech. The least recently played clips go first.
const CACHE_BYTES = 200_000_000;
const TIMEOUT_MS = 20_000;
// Turned away before anything was spoken, so not billed. Any other failure may have been.
const REFUSED = [400, 401, 402, 403, 404, 422, 429];

type Clip = Uint8Array<ArrayBuffer>;

/** SPEECH_MONTHLY_CHARACTERS. 0, the default, switches spoken replies off. */
function monthlyLimit(): number {
  const limit = Number(process.env.SPEECH_MONTHLY_CHARACTERS || 0);
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('SPEECH_MONTHLY_CHARACTERS is not a whole number of 0 or more');
  return limit;
}

/** Counts the characters before the call, in one statement, so parallel requests cannot pass the limit. */
async function reserve(characters: number, limit: number): Promise<string> {
  const month = new Date().toISOString().slice(0, 7);
  const { rows } = await getDb().execute(sql`
    INSERT INTO speech_months AS m (month, characters)
    SELECT ${month}, ${characters}::bigint WHERE ${characters}::bigint <= ${limit}::bigint
    ON CONFLICT (month) DO UPDATE SET characters = m.characters + excluded.characters
      WHERE m.characters + excluded.characters <= ${limit}::bigint
    RETURNING month`);
  if (!rows.length) throw new Error('the monthly limit of spoken characters is reached');
  return month;
}

async function find(id: string): Promise<Clip | null> {
  const { rows } = await getDb().execute(sql`UPDATE speech_clips SET used_at = now() WHERE id = ${id} RETURNING audio`);
  return rows.length ? new Uint8Array(rows[0].audio as Buffer) : null;
}

/** Drops the least recently used clips until the rest fit. */
export async function trimClips(maxBytes = CACHE_BYTES) {
  await getDb().execute(sql`
    DELETE FROM speech_clips WHERE id IN (
      SELECT id FROM (
        SELECT id, sum(octet_length(audio)) OVER (ORDER BY used_at DESC, id) AS total FROM speech_clips
      ) kept WHERE total > ${maxBytes})`);
}

/** Never the response body in an error: it is not ours and may repeat what we sent. */
async function buy(key: string, path: string, body: string): Promise<{ status: number; audio?: Clip }> {
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/${path}`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error', // the key goes to ElevenLabs only
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body
    });
    if (!res.ok) return { status: res.status };
    const audio = new Uint8Array(await res.arrayBuffer());
    if (audio.length && res.headers.get('content-type')?.startsWith('audio/')) return { status: res.status, audio };
  } catch {
    throw new Error('ElevenLabs: no complete answer');
  }
  throw new Error('ElevenLabs: the answer is not audio');
}

async function findOrBuy(id: string, key: string, limit: number, text: string, path: string, body: string): Promise<Clip> {
  const kept = await find(id);
  if (kept) return kept;
  const month = await reserve(text.length, limit);
  const { status, audio } = await buy(key, path, body);
  if (!audio) {
    if (REFUSED.includes(status))
      await getDb().execute(sql`UPDATE speech_months SET characters = characters - ${text.length} WHERE month = ${month}`);
    throw new Error(`ElevenLabs answered HTTP ${status}`);
  }
  try {
    await getDb().execute(sql`INSERT INTO speech_clips (id, audio) VALUES (${id}, ${Buffer.from(audio)}) ON CONFLICT DO NOTHING`);
    await trimClips();
  } catch {
    // It is paid for, so it is played. Not the error itself: it would print the whole clip.
    console.error('tts: a clip could not be kept');
  }
  return audio;
}

// shortcut: one process serves the site; with several, each could buy the same clip once.
const underWay = new Map<string, Promise<Clip>>();

/** Returns MP3 bytes. Throws when spoken replies are off, the month's limit is reached or ElevenLabs fails. */
export async function speak(text: string, voice: Voice): Promise<Clip> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production') throw new Error('ELEVENLABS_API_KEY is not set');
    return new Uint8Array(Buffer.from(SILENCE, 'base64'));
  }
  if (!validKey(key)) throw new Error('ELEVENLABS_API_KEY: the key is not a single line without spaces');
  const limit = monthlyLimit();
  if (!limit) throw new Error('spoken replies are off: SPEECH_MONTHLY_CHARACTERS is 0');

  const { path, body } = speechRequest(VOICES[voice].id, text, REPLY_MODEL);
  // Text, voice, model and settings: whatever changes the sound changes the id.
  const id = createHash('sha256').update(`${path}\n${body}`).digest('hex');
  let clip = underWay.get(id);
  if (!clip) {
    clip = findOrBuy(id, key, limit, text, path, body).finally(() => underWay.delete(id));
    underWay.set(id, clip);
  }
  return clip;
}
