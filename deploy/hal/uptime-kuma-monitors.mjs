// Creates the administrator and the site's monitors in an empty Uptime Kuma 2, or adds the missing monitors to it.
// Runs inside the container, which has the client library: docs/runbooks/hal-deploy.md, Watching.
// KUMA_USER, KUMA_PASSWORD   the administrator (made on the first run)
// MONITORS                   JSON: [{ "name", "url", "keyword"? , "invert"? }, …]
// WAIT=1                     then waits until every monitor has had a check, and prints the states
import { createRequire } from 'node:module';
const { io } = createRequire('/app/package.json')('socket.io-client');
const { KUMA_USER, KUMA_PASSWORD, MONITORS, WAIT, KUMA_URL = 'http://127.0.0.1:3001' } = process.env;
if (!KUMA_USER || !KUMA_PASSWORD || KUMA_PASSWORD.length < 16) throw new Error('KUMA_USER, or a KUMA_PASSWORD of 16 characters or more, is not set');
const wanted = JSON.parse(MONITORS);
const socket = io(KUMA_URL, { reconnectionDelayMax: 1000 });
const beats = {};
let list = {};
socket.on('monitorList', (l) => (list = l));
socket.on('updateMonitorIntoList', (l) => Object.assign(list, l));
socket.on('heartbeat', (b) => (beats[b.monitorID] = b));
socket.on('heartbeatList', (id, all) => all.length && (beats[id] ??= all.at(-1)));
const ask = (event, ...args) =>
  new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`${event}: no answer`)), 20_000);
    socket.emit(event, ...args, (answer) => {
      clearTimeout(late);
      if (answer?.ok === false) reject(new Error(`${event}: ${answer.msg}`));
      else resolve(answer);
    });
  });
await new Promise((resolve, reject) => {
  socket.on('connect', resolve);
  setTimeout(() => reject(new Error('cannot connect')), 120_000);
});
if (await ask('needSetup')) {
  await ask('setup', KUMA_USER, KUMA_PASSWORD);
  console.log('administrator created');
}
await ask('login', { username: KUMA_USER, password: KUMA_PASSWORD, token: '' });
await ask('getMonitorList');
const there = new Map(Object.values(list).map((m) => [m.name, m]));
let different = false;
for (const { name, url, keyword, invert = false } of wanted) {
  const old = there.get(name);
  if (old) {
    const same = old.url === url && (old.keyword || null) === (keyword ?? null);
    different ||= !same;
    console.log(same ? `there already  ${name}` : `DIFFERENT      ${name}: has ${old.url} ${old.keyword ?? ''}, wanted ${url} ${keyword ?? ''}; not changed`);
    continue;
  }
  await ask('add', {
    type: keyword ? 'keyword' : 'http', name, url, keyword: keyword ?? null, invertKeyword: invert, method: 'GET',
    interval: 60, retryInterval: 60, resendInterval: 0, maxretries: 2, timeout: 30, maxredirects: 5, active: true,
    accepted_statuscodes: ['200-299'], notificationIDList: {}, conditions: [], ignoreTls: false, upsideDown: false,
    expiryNotification: false, kafkaProducerBrokers: [], kafkaProducerSaslOptions: { mechanism: 'None' }, rabbitmqNodes: []
  });
  console.log(`added          ${name}`);
}
if (WAIT) {
  const until = Date.now() + 60_000;
  while (Date.now() < until && Object.keys(list).some((id) => !beats[id])) await new Promise((r) => setTimeout(r, 500));
}
await ask('getMonitorList');
for (const m of Object.values(list)) {
  const last = beats[m.id] ?? (await ask('getMonitorBeats', m.id, 1)).data.at(-1);
  console.log(['DOWN', 'UP', 'PENDING'][last?.status] ?? 'no check yet', ' ', m.name, last?.status === 1 ? '' : `(${last?.msg})`);
}
process.exit(different ? 1 : 0);
