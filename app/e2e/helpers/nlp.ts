import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for the language service, for a copy of the app: words split on spaces. With `broken`, it
 * fails and quotes the text back, the worst a service could do to the app's log.
 */
export async function fakeNlp({ broken = false } = {}) {
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8').on('data', (part) => (body += part));
    request.on('end', () => {
      if (broken) return void response.writeHead(500).end(body);
      const { text } = JSON.parse(body) as { text: string };
      const tokens = [...text.matchAll(/\S+/g)].map((m) => ({ text: m[0], lemma: m[0], pos: 'X', feats: {}, start: m.index, end: m.index + m[0].length }));
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ sentences: [{ text, start: 0, end: text.length, tokens }] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => void server.close() };
}
