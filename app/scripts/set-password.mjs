// Set (or create) an account password from the command line, for accounts that predate
// in-app sign-up. Forgotten passwords normally go through /forgot and /admin/resets instead.
//   printf '%s' "$PW" | node scripts/set-password.mjs someone@example.com
// The password is read from stdin so it never lands in shell history or `ps`.
import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const email = process.argv[2]?.trim().toLowerCase();
const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!email || password.length < 8) throw new Error('usage: <password on stdin, 8+ chars> | node scripts/set-password.mjs <email>');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('base64')}$${scryptSync(password, salt, 64).toString('base64')}`;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const res = await pool.query(
  `INSERT INTO users (email, password_hash) VALUES ($1,$2)
   ON CONFLICT (email) DO UPDATE SET password_hash=$2 RETURNING id`,
  [email, hash]
);
await pool.query('DELETE FROM sessions WHERE user_id=$1', [res.rows[0].id]);
await pool.end();
console.log(`Password set for ${email}; existing sessions signed out.`);
