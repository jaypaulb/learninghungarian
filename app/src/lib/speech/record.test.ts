import { afterEach, describe, expect, it, vi } from 'vitest';
import { startRecording } from './record';

describe('startRecording', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it.each(['constructor', 'start'])('lets the microphone go when the recorder throws in its %s', async (where) => {
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    const refuse = () => {
      throw new DOMException('no', 'NotSupportedError');
    };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => tracks }) } });
    vi.stubGlobal(
      'MediaRecorder',
      class {
        constructor() {
          if (where === 'constructor') refuse();
        }
        start = refuse;
      }
    );
    vi.useFakeTimers();
    await expect(startRecording(20, () => {}, () => true)).rejects.toThrow("couldn't start recording");
    for (const track of tracks) expect(track.stop).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
