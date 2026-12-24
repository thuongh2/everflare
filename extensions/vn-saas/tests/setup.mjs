import { createServer } from 'node:http';
import pg from 'pg';

process.env.DB_HOST ??= 'localhost';
process.env.DB_PORT ??= '5432';
process.env.DB_USER ??= 'postgres';
process.env.DB_PASSWORD ??= 'postgres';
process.env.DB_NAME = `vn_saas_test_${process.pid}`;
Object.assign(process.env, {
  PAYOS_CLIENT_ID: 'c',
  PAYOS_API_KEY: 'k',
  PAYOS_CHECKSUM_KEY: 'checksum',
  XINVOICE_APP_ID: 'a',
  XINVOICE_APP_SECRET: 's',
  XINVOICE_SERIES: '1C26TAA',
  SUPPRESS_NO_CONFIG_WARNING: '1',
  ALLOW_CONFIG_MUTATIONS: 'true'
});

const server = async sql => {
  const c = new pg.Client({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: 'postgres'
  });
  await c.connect();
  await c.query(sql);
  await c.end();
};
await server(`CREATE DATABASE ${process.env.DB_NAME}`);
const { installDatabase } = await import('../scripts/install-database.mjs');
await installDatabase({ email: 'owner@test.vn', password: 'a-long-password' });
export const { pool } = await import('../dist/lib/core.js');
export async function cleanup() {
  await pool.end();
  await server(`DROP DATABASE ${process.env.DB_NAME}`);
}

let n = 0;
export async function customer(name = `u${++n}`) {
  return (
    await pool.query(`INSERT INTO customer (email, password, full_name, status) VALUES ($1,'x',$2,1) RETURNING *`, [
      `${name}@test.vn`,
      name
    ])
  ).rows[0];
}
/** A small HTTP server; `reply(path, method, body)` returns [status, json]. */
export async function fakeServer(reply) {
  const s = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const answer = await reply(req.url, req.method, raw);
    if (!answer) {
      req.socket.destroy();
      return;
    }
    res.writeHead(answer[0], { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer[1]));
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${s.address().port}`,
    close: () =>
      new Promise(r => {
        s.closeAllConnections();
        s.close(r);
      })
  };
}
