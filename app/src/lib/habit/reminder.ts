/** A calendar file (RFC 5545) with one event a day. The time has no zone: it is the learner's own clock. */
export function reminderFile(time: string, origin: string, now: number, id: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RangeError('not a time');
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const site = `${origin}/`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Magyarul//Study reminder//EN',
    'BEGIN:VEVENT',
    `UID:${id}@${new URL(origin).hostname}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${stamp.slice(0, 8)}T${time.replace(':', '')}00`,
    'DURATION:PT15M',
    'RRULE:FREQ=DAILY',
    'SUMMARY:Magyarul: a little Hungarian',
    `DESCRIPTION:Open ${site}`,
    `URL:${site}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  // A line is folded before its 76th byte; every character here is one byte.
  return lines.map((line) => line.match(/.{1,74}/g)!.join('\r\n ')).join('\r\n') + '\r\n';
}
