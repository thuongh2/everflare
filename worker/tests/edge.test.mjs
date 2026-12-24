import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrive, finish, missingKeys } from '../src/edge.mjs';
import { direct, shared } from '../src/address.mjs';
import { ipKeyGenerator, rateLimit } from '../src/shims/rateLimit.mjs';
import { scope } from '../src/scope.mjs';
import { page, pickHome, use } from '../src/setup.mjs';
process.env.EVERSHOP_HOME_URL = 'https://shop.example';
const env = { EVERSHOP_HOME_URL: 'https://shop.example' };
const at = (url, headers = {}, method = 'GET') => arrive(new Request(url, { method, headers }), env);

test('the visitor cannot choose the address or the port that is recorded', () => {
  const { request: r } = at('https://shop.example/', {
    'x-forwarded-for': '9.9.9.9',
    forwarded: 'for=9.9.9.9',
    'x-client-port': '1',
    'cf-connecting-ip': '1.2.3.4'
  });
  assert.equal(r.headers.get('x-forwarded-for'), '1.2.3.4');
  assert.equal(r.headers.get('forwarded'), null);
  assert.equal(r.headers.get('x-client-port'), null);
  assert.equal(
    at('https://shop.example/', { 'x-forwarded-for': '9.9.9.9' }).request.headers.get('x-forwarded-for'),
    null
  );
  assert.equal(
    arrive(new Request('https://shop.example/', { headers: { 'x-client-port': '5050' } }), {
      ...env,
      CLIENT_PORT_RULE: 'on'
    }).request.headers.get('x-client-port'),
    '5050'
  );
});
test('http goes to https, but not while trying it on this computer', () => {
  const { answer } = at('http://shop.example/a?b=1');
  assert.equal(answer.status, 308);
  assert.equal(answer.headers.get('location'), 'https://shop.example/a?b=1');
  assert.ok(at('http://localhost:8787/').request);
});
test('cookies are locked to https and keep what they already say', async () => {
  const h = new Headers({ 'x-powered-by': 'Express' });
  h.append('set-cookie', 'asid=1; Path=/; HttpOnly');
  h.append('set-cookie', 'x=2; SameSite=None; Secure');
  const r = finish(new Response('hi', { headers: h }), new Request('https://shop.example/'), env);
  assert.deepEqual(r.headers.getSetCookie(), [
    'asid=1; Path=/; HttpOnly; SameSite=Lax; Secure',
    'x=2; SameSite=None; Secure'
  ]);
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(r.headers.get('strict-transport-security'), /31536000/);
  assert.equal(await r.text(), 'hi');
});
test('HEAD answers like GET without a body', async () => {
  const q = new Request('https://shop.example/', { method: 'HEAD' });
  assert.equal(arrive(q, env).request.method, 'GET');
  const r = finish(new Response('hi'), q, env);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), '');
});
test('a body that is sent survives', async () => {
  const { request: r } = arrive(new Request('https://shop.example/api', { method: 'POST', body: '{"a":1}' }), env);
  assert.equal(await r.text(), '{"a":1}');
});
test('keys that are missing or short are replaced by the kept ones, good ones stay', () => {
  const names = missingKeys({}),
    keys = Object.fromEntries(names.map(k => [k, 'k'.repeat(64)]));
  assert.equal(names.length, 7);
  const mine = { COOKIE_SECRET: 'm'.repeat(40), JWT_ADMIN_SECRET: 'short' };
  process.env.COOKIE_SECRET = mine.COOKIE_SECRET;
  use(mine, { keys, home: 'https://a.example' });
  assert.equal(process.env.COOKIE_SECRET, mine.COOKIE_SECRET);
  assert.equal(process.env.JWT_ADMIN_SECRET, keys.JWT_ADMIN_SECRET);
  assert.equal(process.env.EVERSHOP_HOME_URL, 'https://a.example');
});
test('the address of the store moves from workers.dev to a real domain, never back', () => {
  const w = 'https://s.acme.workers.dev',
    d = 'https://shop.example';
  assert.equal(pickHome({}, undefined, w), w);
  assert.equal(pickHome({}, w, d), d);
  assert.equal(pickHome({}, d, w), d);
  assert.equal(pickHome({}, d, undefined), d);
  assert.equal(pickHome({ EVERSHOP_HOME_URL: 'https://set.example' }, w, d), 'https://set.example');
});
test('the page before the store opens says what to do and is not kept', async () => {
  const r = page('weak_password');
  assert.equal(r.status, 503);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(await r.text(), /ADMIN_PASSWORD/);
  assert.match(await page('something else').text(), /Logs/);
});
test('visitors share connections on Neon, the installer has its own, other databases stay as they are', () => {
  const a = 'postgresql://u:' + 'p-pooler.x@ep-cool-sun-a1b2.ap-southeast-1.aws.neon.tech/db?sslmode=require',
    b = a.replace('a1b2.', 'a1b2-pooler.');
  assert.equal(shared(a), b);
  assert.equal(shared(b), b);
  assert.equal(direct(b), a);
  assert.equal(direct(a), a);
  const other = 'postgres://u:p@db.example.com:5432/shop';
  assert.equal(shared(other), other);
  assert.equal(direct(other), other);
  assert.equal(shared(undefined), undefined);
});

test('sign-in tries are counted per IPv6 network, not per address', async () => {
  assert.equal(ipKeyGenerator('1.2.3.4'), '1.2.3.4');
  assert.equal(ipKeyGenerator('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(ipKeyGenerator('2001:db8:1:22ff::1'), ipKeyGenerator('2001:0DB8:0001:2200:9:9:9:9'));
  assert.notEqual(ipKeyGenerator('2001:db8:1:2200::1'), ipKeyGenerator('2001:db8:1:2300::1'));
  assert.equal(ipKeyGenerator('::1'), '0000:0000:0000:00');
  const keys = new Set();
  const env = { BACKSTAGE: { idFromName: n => n, get: () => ({ allow: async key => keys.add(key) }) } };
  const limit = rateLimit({ windowMs: 900e3, limit: 8, handler() {} });
  for (const ip of ['2001:db8:1:2200::1', '2001:db8:1:22aa::2'])
    await new Promise(next => {
      scope.run({ env }, () => limit({ headers: { 'cf-connecting-ip': ip } }, {}, next));
    });
  assert.equal(keys.size, 1);
});
