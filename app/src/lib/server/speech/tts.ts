/**
 * Text-to-speech for the replies of the conversation partner and the examiner (course audio is
 * pre-generated, never made here). Real backend: ElevenLabs, which bills every character, so a clip is
 * bought once and kept, and the month and each person's day have a limit. Mock: a committed silent clip, outside production only.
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

/** This person has used today's allowance. Others can still have replies spoken. */
export class DayLimitError extends Error {}

/** A limit in characters. Anything but a whole number of 0 or more switches spoken replies off. */
function limit(name: string, standard: number): number {
  const characters = Number(process.env[name] || standard);
  if (!Number.isSafeInteger(characters) || characters < 0) throw new Error(`${name} is not a whole number of 0 or more`);
  return characters;
}

interface Limits {
  month: number;
  day: number;
}
interface Reservation {
  userId: string;
  month: string;
  day: string;
  characters: number;
}

/**
 * Counts the characters for the month and for the person's day before the call, both or neither. Each
 * row is tested and raised in one statement, so parallel requests cannot pass a limit together.
 */
async function reserve(userId: string, characters: number, limits: Limits): Promise<Reservation> {
  const day = new Date().toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  await getDb().transaction(async (tx) => {
    const inMonth = await tx.execute(sql`
      INSERT INTO speech_months AS m (month, characters)
      SELECT ${month}, ${characters}::bigint WHERE ${characters}::bigint <= ${limits.month}::bigint
      ON CONFLICT (month) DO UPDATE SET characters = m.characters + excluded.characters
        WHERE m.characters + excluded.characters <= ${limits.month}::bigint
      RETURNING month`);
    if (!inMonth.rows.length) throw new Error('the monthly limit of spoken characters is reached');
    const inDay = await tx.execute(sql`
      INSERT INTO speech_days AS d (user_id, day, characters)
      SELECT ${userId}::uuid, ${day}, ${characters}::bigint WHERE ${characters}::bigint <= ${limits.day}::bigint
      ON CONFLICT (user_id, day) DO UPDATE SET characters = d.characters + excluded.characters
        WHERE d.characters + excluded.characters <= ${limits.day}::bigint
      RETURNING day`);
    if (!inDay.rows.length) throw new DayLimitError('the daily allowance of spoken characters is used up');
  });
  return { userId, month, day, characters };
}

async function giveBack({ userId, month, day, characters }: Reservation) {
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`UPDATE speech_months SET characters = characters - ${characters} WHERE month = ${month}`);
    await tx.execute(sql`UPDATE speech_days SET characters = characters - ${characters} WHERE user_id = ${userId} AND day = ${day}`);
  });
}

async function find(id: string): Promise<Clip | null> {
  const { rows } = await getDb().execute(sql`UPDATE speech_clips SET used_at = now() WHERE id = ${id} RETURNING audio`);
  return rows.length ? new Uint8Array(rows[0].audio as Buffer) : null;
}

/** Keeps a clip and drops the least recently used ones until the rest fit, one caller at a time. */
export async function keep(id: string, audio: Clip, maxBytes = CACHE_BYTES) {
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('speech_clips'))`);
    await tx.execute(sql`
      INSERT INTO speech_clips (id, audio, used_at) VALUES (${id}, ${Buffer.from(audio)}, clock_timestamp()) ON CONFLICT DO NOTHING`);
    // A clip played at this very moment may still go, and is bought again when next asked for.
    await tx.execute(sql`
      DELETE FROM speech_clips WHERE id IN (
        SELECT id FROM (
          SELECT id, sum(octet_length(audio)) OVER (ORDER BY used_at DESC, id) AS total FROM speech_clips
        ) kept WHERE total > ${maxBytes})`);
  });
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

async function findOrBuy(id: string, key: string, limits: Limits, userId: string, text: string, path: string, body: string): Promise<Clip> {
  const kept = await find(id);
  if (kept) return kept;
  const reservation = await reserve(userId, text.length, limits);
  const { status, audio } = await buy(key, path, body);
  if (!audio) {
    if (REFUSED.includes(status)) await giveBack(reservation);
    throw new Error(`ElevenLabs answered HTTP ${status}`);
  }
  try {
    await keep(id, audio);
  } catch {
    // It is paid for, so it is played. Not the error itself: it would print the whole clip.
    console.error('tts: a clip could not be kept');
  }
  return audio;
}

// shortcut: one process serves the site; with several, each could buy the same clip once.
const underWay = new Map<string, Promise<Clip>>();

/**
 * Returns MP3 bytes. Throws when spoken replies are off, a limit is reached (DayLimitError for the
 * person's own) or ElevenLabs fails.
 */
export async function speak(text: string, voice: Voice, userId: string): Promise<Clip> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production') throw new Error('ELEVENLABS_API_KEY is not set');
    return new Uint8Array(Buffer.from(SILENCE, 'base64'));
  }
  if (!validKey(key)) throw new Error('ELEVENLABS_API_KEY: the key is not a single line without spaces');
  // Off by default. A day's 2,000 characters are about forty replies: docs/ai-routing.md, "Spoken replies".
  const limits = { month: limit('SPEECH_MONTHLY_CHARACTERS', 0), day: limit('SPEECH_DAILY_CHARACTERS', 2000) };
  if (!limits.month) throw new Error('spoken replies are off: SPEECH_MONTHLY_CHARACTERS is 0');

  const { path, body } = speechRequest(VOICES[voice].id, text, REPLY_MODEL);
  // Text, voice, model and settings: whatever changes the sound changes the id.
  const id = createHash('sha256').update(`${path}\n${body}`).digest('hex');
  const others = underWay.get(id);
  if (others)
    return others.catch((e) => {
      // Whoever asked first has no allowance left. This person may have.
      if (e instanceof DayLimitError) return speak(text, voice, userId);
      throw e;
    });
  const clip = findOrBuy(id, key, limits, userId, text, path, body).finally(() => underWay.delete(id));
  underWay.set(id, clip);
  return clip;
}
