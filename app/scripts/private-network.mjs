// Runs a command, the browser tests, in a network of its own:
//   node scripts/private-network.mjs playwright test
// Chromium drops every open request (net::ERR_NETWORK_CHANGED) when a network interface of the
// machine comes or goes, so anyone starting a container could fail a test. It has no switch to
// turn that off, but in a Linux network namespace it cannot see the machine's interfaces.
// Only the test stack and the database are passed through, by way of Unix sockets.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';

const UNSHARE = ['--map-current-user', '--keep-caps', '--net'];
// Loopback alone would make Chromium report that it is offline, so add a pair of
// interfaces that lead nowhere (192.0.2.0/24 is reserved for documentation). Without
// `addrgenmode none` they get an IPv6 address a second or two later, while Chromium is
// loading its first page: the very change this script is here to prevent.
const INTERFACES = `ip link set lo up && ip link add t0 type veth peer name t1 &&
  ip link set t0 addrgenmode none && ip link set t1 addrgenmode none &&
  ip addr add 192.0.2.1/24 dev t0 && ip link set t1 up && ip link set t0 up &&
  ip route add default via 192.0.2.2`;

const inside = process.env.LH_PRIVATE_NETWORK; // the sockets' folder
const urls = [process.env.SMOKE_BASE_URL ?? 'http://localhost:3000', process.env.DATABASE_URL].filter(Boolean).map((u) => new URL(u));
const command = process.argv.slice(2);

function relay(from, to) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((a) => {
      const b = net.connect(to);
      pipeline(a, b, a, () => {}); // a dropped connection is for the browser to report
    });
    server.on('error', reject).listen(from, resolve);
  });
}

function run([file, ...args], env = {}, cleanUp = () => {}) {
  const child = spawn(file, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  process.on('SIGINT', () => {}); // the terminal sends it to the child too: wait for that to finish
  process.on('SIGTERM', () => child.kill());
  child.on('error', (e) => { cleanUp(); console.error(e.message); process.exit(1); });
  child.on('exit', (code) => { cleanUp(); process.exit(code ?? 1); });
}

if (inside) {
  const ready = spawnSync('sh', ['-c', INTERFACES], { stdio: 'inherit' });
  if (ready.status !== 0) process.exit(1);
  for (const { port } of urls) await relay({ host: '127.0.0.1', port }, `${inside}/${port}`);
  run(command);
} else if (!urls.every((u) => u.hostname === 'localhost' && u.port)) {
  run(command); // testing something that is not on this machine
} else if (spawnSync('unshare', [...UNSHARE, 'sh', '-c', INTERFACES]).status !== 0) {
  console.error('private-network.mjs: this machine does not allow a private network, so a container that starts or stops can fail a browser test (net::ERR_NETWORK_CHANGED).');
  run(command);
} else {
  const dir = mkdtempSync(`${tmpdir()}/lh-network-`);
  for (const { port } of urls) await relay(`${dir}/${port}`, { host: '127.0.0.1', port });
  run(['unshare', ...UNSHARE, process.execPath, fileURLToPath(import.meta.url), ...command],
    { LH_PRIVATE_NETWORK: dir }, () => rmSync(dir, { recursive: true, force: true }));
}
