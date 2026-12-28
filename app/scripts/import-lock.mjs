/**
 * Makes imports take turns: waits until no other import (dictionary or content) of this database is
 * running, and holds the turn until the connection ends. Two at once lock the same rows in different
 * orders, and PostgreSQL ends one of them with "deadlock detected".
 * @param {import('pg').ClientBase} client
 */
export async function takeImportTurn(client) {
  const key = "hashtext('magyarul import')";
  const { rows } = await client.query(`SELECT pg_try_advisory_lock(${key}) AS free`);
  if (rows[0].free) return;
  console.log('Another import is running: waiting for it to finish.');
  await client.query(`SELECT pg_advisory_lock(${key})`);
}
