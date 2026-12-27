/**
 * Text-to-speech adapter for AI replies (course audio is pre-generated, never made here).
 * Real backend: services/tts (Piper). Mock: a committed silent clip, outside production only.
 */
// Half a second of silence, MP3 (ffmpeg anullsrc).
const SILENCE = 'SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAAFgAAAvIARkZGRk9PT09PWFhYWGFhYWFhaWlpaXJycnJye3t7e4SEhISEjY2NjZaWlpaWnp6enqenp6ensLCwsLC5ubm5wsLCwsLLy8vL09PT09Pc3Nzc5eXl5eXu7u7u9/f39/f/////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQELwAAAAAAAALyJ6lGPQAAAAAAAAAAAAAAAAD/8xDEAAAAA0gAAAAATEFNRVVMQU1FMy4xMP/zEMQNAAADSAAAAAAwVVVVVUxBTUUzLjEw//MQxBoAAANIAAAAADBVVVVVTEFNRTMuMTD/8xDEJwAAA0gAAAAAMFVVVVVVVVVVVVVVVf/zEMQ0AAADSAAAAABVVVVVVVVVVVVVVVVV//MQxEEAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDETgAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMRbAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxGgAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDEdQAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMSCAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxI8AAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDEnAAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMSpAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxLYAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDEwwAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMTQAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxN0AAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDE6gAAA0gAAAAAVVVVVVVVVVVVVVVVVf/zEMTyAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxPIAAANIAAAAAFVVVVVVVVVVVVVVVVX/8xDE8gAAA0gAAAAAVVVVVVVVVVVVVVVVVQ==';

export const PIPER_VOICES = ['anna', 'berta', 'imre'] as const;
export type PiperVoice = (typeof PIPER_VOICES)[number];
export const MAX_SPEAK_CHARS = 400;

/** Returns MP3 bytes. */
export async function speak(text: string, voice: PiperVoice): Promise<Uint8Array<ArrayBuffer>> {
  const base = process.env.TTS_BASE_URL; // e.g. http://nyolc-tts:8000
  if (!base) {
    if (process.env.NODE_ENV === 'production') throw new Error('TTS_BASE_URL is not configured');
    return new Uint8Array(Buffer.from(SILENCE, 'base64'));
  }
  const res = await fetch(`${base}/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!res.ok) throw new Error(`tts HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return new Uint8Array(await res.arrayBuffer());
}
