// Reads the stack's resolved configuration and checks the site's part of it, before the switch:
//   compose config --format json nyolc | node deploy/hal/check-config.mjs "$SITE"
// Prints names only, never a value: the configuration holds the secrets.
import { text } from 'node:stream/consumers';

const site = process.argv[2];
if (!site) throw new Error('usage: check-config.mjs <public address>');
const { environment: env = {}, labels = {}, pull_policy } = JSON.parse(await text(process.stdin)).services.nyolc;
const host = new URL(site).hostname;
const checks = {
  'ORIGIN is the public address (without it every sign-in and answer is refused, with another host name every passkey fails)': env.ORIGIN === site,
  'DATABASE_URL is set': /^postgres(ql)?:\/\/[^:]+:[^@]+@/.test(env.DATABASE_URL ?? ''),
  'no test setting is there': !['IMPORT_DRAFTS', 'AI_PROVIDER', 'STT_PROVIDER', 'AUTH_RATE_LIMIT', 'DEV_USER_EMAIL', 'NODE_ENV'].some((n) => n in env),
  'Traefik sends the public address to the container': labels['traefik.enable'] === 'true' && labels['traefik.http.routers.nyolc-rtr.rule'] === `Host(\`${host}\`)`,
  'the image is never pulled from the registry': pull_policy === 'never'
};
for (const [what, ok] of Object.entries(checks)) console.log(ok ? 'ok     ' : 'FAILED ', what);
const names = (set) => Object.keys(env).filter((n) => Boolean(env[n]) === set).sort().join(' ');
console.log(`\nset:   ${names(true)}\nempty: ${names(false)}`);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
