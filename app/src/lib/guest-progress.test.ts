import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addGuestEvent, allowGuestMerge, claimGuest, clearGuest, GUEST_CAP, GUEST_KEY, guestEvents, guestOwner, removeGuestEvents, type GuestEvent } from './guest-progress';

const event = (n: number): GuestEvent => ({ exerciseId: `ex${n}`, result: 'correct', eventId: `id${n}`, occurredAt: '2026-12-28T10:00:00.000Z' });

describe('guest progress', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps only the event fields', () => {
    addGuestEvent({ ...event(1), accountId: undefined, answer: 'typed text' } as GuestEvent);
    expect(guestEvents()).toEqual([event(1)]);
  });

  it('keeps how a flashcard was graded', () => {
    addGuestEvent({ ...event(1), selfGraded: 'easy' });
    expect(guestEvents()[0].selfGraded).toBe('easy');
  });

  it('drops the oldest beyond the cap', () => {
    store.set(GUEST_KEY, JSON.stringify(Array.from({ length: GUEST_CAP }, (_, i) => event(i))));
    addGuestEvent(event(GUEST_CAP));
    expect(guestEvents()).toHaveLength(GUEST_CAP);
    expect(guestEvents()[0]).toEqual(event(1));
  });

  it('removes what was sent and keeps what was added since', () => {
    addGuestEvent(event(1));
    addGuestEvent(event(2));
    removeGuestEvents([event(1)]);
    expect(guestEvents()).toEqual([event(2)]);
    clearGuest();
    expect(store.size).toBe(0);
  });

  it('gives the list to the first account only, until it is empty', () => {
    addGuestEvent(event(1));
    expect(claimGuest('a')).toBe(true);
    expect(claimGuest('b')).toBe(false);
    allowGuestMerge('a');
    expect(guestOwner()).toEqual({ id: 'a', add: true });
    removeGuestEvents([event(1)]);
    expect(guestOwner()).toBeNull();
  });

  it('clears itself when the server has said signed out', () => {
    addGuestEvent(event(1));
    const doc = { cookie: 'voice=m; lh_signed_out=1' };
    vi.stubGlobal('document', doc);
    expect(guestEvents()).toEqual([]);
    expect(doc.cookie).toContain('Max-Age=0');
    expect(store.size).toBe(0);
  });

  it('survives rubbish and a blocked store', () => {
    store.set(GUEST_KEY, '{');
    expect(guestEvents()).toEqual([]);
    store.set(GUEST_KEY, JSON.stringify([null, { exerciseId: 1 }, event(1)]));
    expect(guestEvents()).toEqual([event(1)]);
    vi.stubGlobal('localStorage', undefined);
    expect(() => addGuestEvent(event(2))).not.toThrow();
  });
});
