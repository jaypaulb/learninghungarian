import { expect, it, vi } from 'vitest';
import type pg from 'pg';
import { getDb } from './index';

it('survives an error on an idle connection instead of ending the process', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const pool = (getDb() as unknown as { $client: pg.Pool }).$client;
  // Without a listener, emit('error') throws, which is what took the server down.
  expect(() => pool.emit('error', Object.assign(new Error('terminating connection'), { code: '57P01' }))).not.toThrow();
  expect(log).toHaveBeenCalledWith('[db] idle connection lost: 57P01');
  log.mockRestore();
});
