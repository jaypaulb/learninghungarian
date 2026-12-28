import { expect, it } from 'vitest';
import { reminderFile } from './reminder';

/** A strict reading of RFC 5545: CRLF line ends, folded lines of 75 octets, components that nest. */
export function parseCalendar(text: string) {
  expect(text.endsWith('\r\n')).toBe(true);
  expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  const stack: string[] = [];
  const components: Record<string, Record<string, string>> = {};
  for (const line of text.replaceAll('\r\n ', '').split('\r\n').slice(0, -1)) {
    const at = line.indexOf(':');
    expect(at).toBeGreaterThan(0);
    const [name, value] = [line.slice(0, at), line.slice(at + 1)];
    if (name === 'BEGIN') components[(stack.push(value), value)] = {};
    else if (name === 'END') expect(stack.pop()).toBe(value);
    else components[stack.at(-1)!][name] = value;
  }
  expect(stack).toEqual([]);
  return components;
}

it('is a valid calendar with one event that repeats every day at the chosen local time', () => {
  const file = reminderFile('18:30', 'https://example.com', Date.parse('2026-03-20T09:15:00Z'), 'abc');
  const { VCALENDAR, VEVENT } = parseCalendar(file);
  expect(VCALENDAR).toMatchObject({ VERSION: '2.0', PRODID: expect.any(String) });
  expect(VEVENT).toMatchObject({
    UID: 'abc@example.com',
    DTSTAMP: '20260320T091500Z',
    DTSTART: '20260320T183000',
    DURATION: 'PT15M',
    RRULE: 'FREQ=DAILY',
    URL: 'https://example.com/'
  });
  expect(VEVENT.DESCRIPTION).toContain('https://example.com/');
});

it('folds a long line', () => {
  parseCalendar(reminderFile('07:00', `https://${'a'.repeat(60)}.example.com`, 0, 'abc'));
});

it('refuses what is not a time', () => {
  for (const time of ['', '24:00', '9:00', '12:60', '18:30\r\nX:1']) expect(() => reminderFile(time, 'https://example.com', 0, 'a')).toThrow();
});
