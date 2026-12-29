import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { scribe, validKey } from '../../../../scripts/voices.mjs';
import { recordingSeconds, toWav } from './audio';
import { error } from '@sveltejs/kit';

export function resolveSttProvider() {
  const { STT_PROVIDER, STT_BASE_URL, ELEVENLABS_API_KEY, NODE_ENV } = process.env;
  if (STT_PROVIDER === 'elevenlabs') return validKey(ELEVENLABS_API_KEY ?? '') ? 'elevenlabs' : null;
  if (STT_PROVIDER === 'mock') return NODE_ENV === 'production' ? null : 'mock';
  if (STT_BASE_URL) return 'whisper';
  return NODE_ENV === 'production' ? null : 'mock';
}

function limit() {
  const seconds = Number(process.env.STT_MONTHLY_SECONDS);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 0;
}

// The unprefixed month holds spoken characters. This row counts seconds independently.
const month = () => 'stt:' + new Date().toISOString().slice(0, 7);

export function recordingNotice() {
  return resolveSttProvider() === 'elevenlabs' && limit()
    ? 'We send your recording to ElevenLabs to turn it into text and do not keep it.'
    : null;
}

export async function speechAvailable(): Promise<boolean> {
  const provider = resolveSttProvider();
  if (provider !== 'elevenlabs') return !!provider;
  const max = limit();
  if (!max) return false;
  const { rows } = await getDb().execute(sql`SELECT characters FROM speech_months WHERE month = ${month()}`);
  return Number(rows[0]?.characters ?? 0) < max;
}

export class DailySpeechLimit extends Error {}

// shortcut: daily usage resets on restart and is per process, move to PostgreSQL before a second instance runs.
let day = '';
let usage = new Map<string, number>();

export function reserveDaily(userId: string, seconds: number) {
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) {
    day = today;
    usage = new Map();
  }
  const configured = Number(process.env.STT_DAILY_SECONDS_PER_LEARNER);
  const max = Number.isSafeInteger(configured) && configured > 0 ? configured : 600;
  const counts = usage; // A late refund belongs to the day of the reservation.
  const total = (counts.get(userId) ?? 0) + seconds;
  if (total > max) throw new DailySpeechLimit();
  counts.set(userId, total);
  return () => counts.set(userId, counts.get(userId)! - seconds);
}

async function reserveMonth(seconds: number) {
  const max = limit();
  const reserved = await getDb().execute(sql`
    INSERT INTO speech_months AS m (month, characters)
    SELECT ${month()}, ${seconds}::bigint WHERE ${seconds}::bigint <= ${max}::bigint
    ON CONFLICT (month) DO UPDATE SET characters = m.characters + excluded.characters
      WHERE m.characters + excluded.characters <= ${max}::bigint
    RETURNING month`);
  if (!reserved.rows.length) throw new Error('Speech checking is unavailable');
}

async function recognize(userId: string, wav: Blob) {
  const seconds = recordingSeconds(wav);
  const refund = reserveDaily(userId, seconds);
  try {
    await reserveMonth(seconds);
  } catch (e) {
    refund();
    throw e;
  }
  // Count every send, even a timeout. Neither a transport error nor the response body is safe to log.
  const res = await scribe(process.env.ELEVENLABS_API_KEY!, wav, 'speech.wav').catch(() => null);
  if (!res?.ok) throw new Error('ElevenLabs transcription failed');
  const text = (await res.json().catch(() => null))?.text;
  if (typeof text !== 'string' || !text.trim() || text.includes('\0') || !text.isWellFormed()) {
    throw new Error('ElevenLabs gave no usable transcript');
  }
  return text.trim();
}

export async function transcribe(userId: string, audio: Blob, mockTranscript?: string, lesson = false) {
  const provider = resolveSttProvider();
  if (!provider || (provider === 'elevenlabs' && !limit())) throw new Error('Speech checking is unavailable');
  // Keep the original lesson upload for Whisper and the test double only.
  if (!lesson || provider === 'elevenlabs') {
    const wav = await toWav(audio);
    if (!wav) throw error(415, 'That is not a recording this page can read.');
    audio = wav;
  }
  if (provider === 'elevenlabs') return { transcript: await recognize(userId, audio), provider };
  if (provider === 'mock') {
    return { transcript: mockTranscript ?? 'MOCK_TRANSCRIPT', provider };
  }
  const base = process.env.STT_BASE_URL!; // e.g. http://whisper:9000
  const form = new FormData();
  form.append('audio_file', audio, audio.type === 'audio/wav' ? 'speech.wav' : 'speech.webm');
  const res = await fetch(`${base}/asr?output=json&language=hu&task=transcribe`, {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    body: form
  });
  if (!res.ok) throw new Error(`whisper HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return { transcript: (data.text ?? '').trim(), provider };
}
