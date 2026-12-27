import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { aiAvailable, AiUnavailableError, chat, resolveProvider } from './provider';

// Start every test unconfigured, whatever the shell (scripts/dev-env.sh) exports.
beforeEach(() => {
  for (const name of ['AI_PROVIDER', 'ANTHROPIC_API_KEY', 'AI_BASE_URL']) vi.stubEnv(name, undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('resolveProvider', () => {
  it('prefers explicit AI_PROVIDER', () => {
    process.env.AI_PROVIDER = 'mock';
    process.env.ANTHROPIC_API_KEY = 'sk-x';
    expect(resolveProvider()).toBe('mock');
  });
  it('anthropic when key present', () => {
    delete process.env.AI_PROVIDER;
    process.env.ANTHROPIC_API_KEY = 'sk-x';
    expect(resolveProvider()).toBe('anthropic');
  });
  it('openai-compat when base url present', () => {
    delete process.env.AI_PROVIDER;
    process.env.AI_BASE_URL = 'http://ollama:11434/v1';
    expect(resolveProvider()).toBe('openai-compat');
  });
  it('mock outside production when nothing is set', () => {
    expect(resolveProvider()).toBe('mock');
    expect(aiAvailable()).toBe(true);
  });
  it('unavailable in production when nothing is set', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => resolveProvider()).toThrow(AiUnavailableError);
    expect(aiAvailable()).toBe(false);
  });
  it('explicit mock still works in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AI_PROVIDER', 'mock');
    expect(resolveProvider()).toBe('mock');
    expect(aiAvailable()).toBe(true);
  });
});

describe('chat (mock)', () => {
  it('returns deterministic reply with token counts', async () => {
    process.env.AI_PROVIDER = 'mock';
    const r = await chat([{ role: 'user', content: 'Szia!' }]);
    expect(r.text).toContain('MOCK_TUTOR_REPLY');
    expect(r.provider).toBe('mock');
    expect(r.outputTokens).toBeGreaterThan(0);
  });
});
