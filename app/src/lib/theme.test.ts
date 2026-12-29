import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('colour utilities under src use theme tokens', () => {
  const palette = /\b[\w-]+-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)\b/g;
  const found: string[] = [];
  for (const entry of globSync('src/**/*', { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const matches = readFileSync(file, 'utf8').match(palette);
    if (matches) found.push(file + ' ' + matches.join(', '));
  }
  expect(found, 'Use the colour tokens in app.css').toEqual([]);
});
