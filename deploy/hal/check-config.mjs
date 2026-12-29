// Reads the stack's resolved configuration and checks the site's part of it, before the switch:
//   compose config --format json nyolc | node deploy/hal/check-config.mjs "$SITE"
// Prints names only, never a value: the configuration holds the secrets.
import { text } from 'node:stream/consumers';

const site = process.argv[2];
if (!site) throw new Error('usage: check-config.mjs <public address>');
const { image, environment: env = {}, labels = {}, pull_policy, tmpfs = [] } = JSON.parse(await text(process.stdin)).services.nyolc;
/** What a browser sends as Origin: https, a lower-case host, no default port, no path and no slash at the end. */
const canonical = (address) => URL.canParse(address ?? '') && new URL(address).protocol === 'https:' && new URL(address).origin === address;
const host = URL.canParse(site) ? new URL(site).hostname : '';
const seconds = Number(env.STT_MONTHLY_SECONDS || 0);
const dailySeconds = Number(env.STT_DAILY_SECONDS_PER_LEARNER ?? 600);
const checks = {
  'recordings are converted in memory (SPEECH_TMPDIR names a tmpfs)': Boolean(env.SPEECH_TMPDIR) && tmpfs.some((t) => t.split(':')[0] === env.SPEECH_TMPDIR),
  'STT_DAILY_SECONDS_PER_LEARNER is a positive whole number': Number.isSafeInteger(dailySeconds) && dailySeconds > 0,
  'STT_PROVIDER is empty, whisper or elevenlabs': ['', 'whisper', 'elevenlabs'].includes(env.STT_PROVIDER ?? ''),
  'explicit Whisper has STT_BASE_URL': env.STT_PROVIDER !== 'whisper' || Boolean(env.STT_BASE_URL),
  'ElevenLabs transcription has ELEVENLABS_API_KEY': env.STT_PROVIDER !== 'elevenlabs' || /^[\x21-\x7e]+$/.test(env.ELEVENLABS_API_KEY ?? ''),
  'STT_MONTHLY_SECONDS is a non-negative whole number': Number.isSafeInteger(seconds) && seconds >= 0,
  'the public address is given in the form browsers send: https://name, nothing after it': canonical(site),
  'ORIGIN is in that form too': canonical(env.ORIGIN),
  'ORIGIN is the public address (without it every sign-in and answer is refused, with another host name every passkey fails)': env.ORIGIN === site,
  'DATABASE_URL is set': /^postgres(ql)?:\/\/[^:]+:[^@]+@/.test(env.DATABASE_URL ?? ''),
  'ADMIN_EMAILS names an administrator (without one nobody can hand out a new password)': Boolean(env.ADMIN_EMAILS),
  'no test setting is there': !['IMPORT_DRAFTS', 'AI_PROVIDER', 'AUTH_RATE_LIMIT', 'DEV_USER_EMAIL', 'NODE_ENV'].some((n) => n in env),
  'Traefik sends the public address to the container': labels['traefik.enable'] === 'true' && labels['traefik.http.routers.nyolc-rtr.rule'] === `Host(\`${host}\`)`,
  'the image is the one the runbook tags': image === 'ghcr.io/jaypaulb/learninghungarian:latest',
  'the image is never pulled from the registry': pull_policy === 'never'
};
for (const [what, ok] of Object.entries(checks)) console.log(ok ? 'ok     ' : 'FAILED ', what);
const names = (set) => Object.keys(env).filter((n) => Boolean(env[n]) === set).sort().join(' ');
console.log(`\nset:   ${names(true)}\nempty: ${names(false)}`);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
