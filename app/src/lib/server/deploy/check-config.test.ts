import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const SITE = 'https://magyarul.example.com';
const nyolc = {
  image: 'ghcr.io/jaypaulb/learninghungarian:latest',
  pull_policy: 'never',
  environment: { ORIGIN: SITE, DATABASE_URL: 'postgresql://nyolc:s3cret@postgresql:5432/nyolc', ADMIN_EMAILS: 'admin@example.com', AI_MODEL: '' } as Record<string, string | undefined>,
  labels: { 'traefik.enable': 'true', 'traefik.http.routers.nyolc-rtr.rule': 'Host(`magyarul.example.com`)' }
};
const run = (service: object, site = SITE) =>
  spawnSync(process.execPath, ['../deploy/hal/check-config.mjs', site], { input: JSON.stringify({ services: { nyolc: service } }), encoding: 'utf8' });
const withOrigin = (ORIGIN: string | undefined) => ({ ...nyolc, environment: { ...nyolc.environment, ORIGIN } });

describe('check-config.mjs', () => {
  it('accepts a good configuration and prints no value', () => {
    const { status, stdout } = run(nyolc);
    expect(status, stdout).toBe(0);
    expect(stdout).toContain('set:   ADMIN_EMAILS DATABASE_URL ORIGIN');
    expect(stdout).not.toContain('s3cret');
    expect(stdout).not.toContain('admin@example.com');
  });

  it.each([
    'http://magyarul.example.com',
    `${SITE}/`,
    `${SITE}/learn`,
    `${SITE}:443`,
    'https://Magyarul.example.com',
    'magyarul.example.com',
    ''
  ])('refuses the address "%s", also when both sides agree on it', (address) => {
    expect(run(withOrigin(address)).status).toBe(1);
    if (address) expect(run(withOrigin(address), address).status).toBe(1);
  });

  it('refuses another or a missing ORIGIN', () => {
    expect(run(withOrigin('https://other.example.com')).status).toBe(1);
    expect(run(withOrigin(undefined)).status).toBe(1);
  });

  it('refuses a configuration without an administrator', () => {
    expect(run({ ...nyolc, environment: { ...nyolc.environment, ADMIN_EMAILS: '' } }).status).toBe(1);
  });

  it('refuses an image the runbook does not tag, a missing database and a test setting', () => {
    expect(run({ ...nyolc, image: 'ghcr.io/jaypaulb/learninghungarian:v1' }).status).toBe(1);
    expect(run({ ...nyolc, environment: { ORIGIN: SITE, DATABASE_URL: '' } }).status).toBe(1);
    expect(run({ ...nyolc, environment: { ...nyolc.environment, AI_PROVIDER: 'mock' } }).status).toBe(1);
  });
});
