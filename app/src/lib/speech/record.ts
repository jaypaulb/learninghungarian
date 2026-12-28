/** The microphone, for a page that records a short reply. */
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
  const rec = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 }); // 20 s stays well under the server's limit
  let dropped = false;
  const stop = () => void (rec.state === 'recording' && rec.stop());
  const limit = setTimeout(stop, seconds * 1000);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    clearTimeout(limit);
    stream.getTracks().forEach((t) => t.stop());
    if (!dropped) done(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
  };
  rec.start();
  return {
    stop,
    cancel: () => {
      dropped = true;
      stop();
    }
  };
}
