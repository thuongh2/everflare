import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { cleanup, pool } from './setup.mjs';

const { handleRequest, openRequest } = await import('../dist/services/legal/requests.js');
const { today } = await import('../dist/services/today.js');
after(cleanup);

test('the bell hears about a customer request until it is answered', async () => {
  let t = await today('7', { owner: true });
  assert.equal(t.todo.requests, 0);
  assert.deepEqual(t.asked, []);
  const r = await openRequest(
    { kind: 'complaint', name: 'Hoa', email: 'hoa@test.vn', body: 'Áo bị lỗi đường may' },
    { request: { headers: {}, socket: {}, ip: '127.0.0.1', get: () => undefined } }
  );
  t = await today('7', { owner: true });
  assert.equal(t.todo.requests, 1);
  assert.equal(t.asked.length, 1);
  assert.ok(Math.abs(Date.now() - t.asked[0]) < 60e3);
  const { uuid } = (await pool.query('SELECT uuid FROM vn_request WHERE code = $1', [r.code])).rows[0];
  await handleRequest(uuid, { do: 'reply' }, 'cskh@test.vn');
  t = await today('7', { owner: true });
  assert.equal(t.todo.requests, 1, 'still open');
  assert.deepEqual(t.asked, [], 'but no longer new');
  await handleRequest(uuid, { do: 'done', answer: 'Đã đổi áo mới' }, 'cskh@test.vn');
  assert.equal((await today('7', { owner: true })).todo.requests, 0);
});

test('without a role the dashboard says nothing', async () => {
  const t = await today('7');
  assert.deepEqual([t.sales, t.figures, t.low, t.asked], [[], null, [], []]);
  assert.ok(Object.values(t.todo).every(x => x === 0));
});
