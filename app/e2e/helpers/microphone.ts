import type { Page } from '@playwright/test';

type Held = { allow?: () => void; live: MediaStreamTrack[]; started: number };
const held = () => window as unknown as Held;

/** Keeps the browser's permission question open until `allow`, and counts the recorders started. */
export async function holdMicrophone(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Held;
    w.live = [];
    w.started = 0;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      await new Promise<void>((done) => (w.allow = done));
      const stream = await real(c);
      w.live.push(...stream.getTracks());
      return stream;
    };
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...a) {
      w.started++;
      start.apply(this, a);
    };
  });
}

/** Waits until the page has put the permission question. */
export async function microphoneAsked(page: Page) {
  await page.waitForFunction(() => !!(window as unknown as Held).allow);
}

/** Grants the permission, and says what came of it: the tracks' states and the recorders started. */
export async function allowMicrophone(page: Page) {
  await microphoneAsked(page);
  await page.evaluate(() => (window as unknown as Held).allow!());
  await page.waitForFunction(() => (window as unknown as Held).live.length > 0);
  return page.evaluate(() => {
    const w = window as unknown as Held;
    return { tracks: w.live.map((t) => t.readyState), started: w.started };
  });
}
