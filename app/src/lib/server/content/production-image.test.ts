// The production image holds only part of the app (Dockerfile, runtime stage), and no other test builds it.
// On 2026-12-28 the content import began to load src/lib/engine and the image no longer started.
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { expect, test } from "vitest";

const app = process.cwd();

function reached(file: string, seen: Set<string>) {
  if (seen.has(file)) return;
  seen.add(file);
  if (!existsSync(file)) return;
  const code = readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  for (const m of code.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g))
    reached(resolve(dirname(file), m[1]), seen);
}

test("the production image holds every file its start-up scripts load", () => {
  const runtime = readFileSync(resolve(app, "Dockerfile"), "utf8").split(
    "AS runtime",
  )[1];
  // shortcut: reads `COPY a b ./c` lines whose target has the same path as the source, which is all the Dockerfile has
  const copied = [
    ...runtime.matchAll(/^COPY (?!--from)(.+) \.\/\S*$/gm),
  ].flatMap((m) => m[1].split(" "));
  const files = new Set<string>();
  // the two scripts docker-entrypoint.sh runs before the server
  for (const entry of ["scripts/migrate.js", "scripts/import-content.js"])
    reached(resolve(app, entry), files);
  const missing = [...files]
    .map((f) => relative(app, f))
    .filter(
      (f) =>
        !existsSync(resolve(app, f)) ||
        !copied.some((c) => f === c || f.startsWith(c + "/")),
    );
  expect(missing).toEqual([]);
  expect(files.size).toBeGreaterThan(10);
});
