import { expect, it } from 'vitest';
import { row } from './exports';

it('keeps tabs, line breaks, quotes and comment markers inside one Anki record', () => {
  expect(row('#word', 'a\tb\r\nc', '"quoted"', '')).toBe('"#word"\ta b c\t"""quoted"""\t');
});
