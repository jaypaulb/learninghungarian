// Set (or create) an account password from the command line, for accounts that predate
// in-app sign-up. Forgotten passwords normally go through /forgot and /admin/resets instead.
//   printf '%s' "$PW" | node scripts/set-password.mjs someone@example.com
// Also signs the account out everywhere and removes its passkeys and recovery codes, as /admin/resets does.
// The password is read from stdin so it never lands in shell history or `ps`.
import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { newEmailError } from './email-address.mjs';

const email = process.argv[2]?.trim().toLowerCase();
const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!email || password.length < 8) throw new Error('usage: <password on stdin, 8+ chars> | node scripts/set-password.mjs <email>');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('base64')}$${scryptSync(password, salt, 64).toString('base64')}`;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  // Only an address that would be new is checked: an account that already has an odd one keeps working.
  const bad = newEmailError(email);
  if (bad && !(await client.query('SELECT 1 FROM users WHERE email=$1', [email])).rowCount) throw new Error(bad);
  await client.query('BEGIN');
  const res = await client.query(
    `INSERT INTO users (email, password_hash) VALUES ($1,$2)
     ON CONFLICT (email) DO UPDATE SET password_hash=$2 RETURNING id`,
    [email, hash]
  );
  for (const table of ['passkeys', 'recovery_codes', 'webauthn_challenges', 'sessions']) {
    await client.query(`DELETE FROM ${table} WHERE user_id=$1`, [res.rows[0].id]);
  }
  await client.query('COMMIT');
} finally {
  await client.end(); // ends an unfinished transaction too
}
console.log(`Password set for ${email}; existing sessions signed out, passkeys and recovery codes removed.`);
