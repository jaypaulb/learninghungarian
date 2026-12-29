/** The microphone, for a page that records a short reply. */

/** What the server takes in one request, the form around the recording included (BODY_SIZE_LIMIT, 512K unless set). */
export const MAX_BODY_BYTES = 512 * 1024;
export const MAX_AUDIO_BYTES = MAX_BODY_BYTES - 4096;
export const TOO_LARGE = /* i18n */ 'That recording is too long to send. Try a shorter one.';

export type Recording = { stop: () => void; cancel: () => void };

/**
 * Records until `stop` or for `seconds`, then hands the audio to `done`; `cancel` drops it.
 * `wanted` is asked once the browser has given the microphone, which can be long after the click: if it
 * says no, the microphone is let go, nothing is recorded and the result is null.
 * Throws with a message for the learner when there is no microphone to use.
 */
export async function startRecording(
  seconds: number,
  done: (audio: Blob) => void,
  wanted: () => boolean
): Promise<Recording | null> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error("Your browser doesn't support recording here.");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    throw new Error('The microphone is blocked. Allow it in the address bar.');
  }
  if (!wanted()) {
    stream.getTracks().forEach((t) => t.stop());
    return null;
  }
  const chunks: BlobPart[] = [];
  let dropped = false;
  let limit: ReturnType<typeof setTimeout> | undefined;
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let rec: MediaRecorder;
  const stop = () => void (rec.state === 'recording' && rec.stop());
  try {
    rec = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 }); // 20 s stays well under the server's limit
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      clearTimeout(limit);
      release();
      if (!dropped) done(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
    };
    rec.start();
  } catch {
    release(); // the caller gets no handle, so nobody else can
    throw new Error("Your browser couldn't start recording here.");
  }
  limit = setTimeout(stop, seconds * 1000);
  return {
    stop,
    cancel: () => {
      dropped = true;
      stop();
    }
  };
}
