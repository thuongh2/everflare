import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cleanup, customer, pool } from './setup.mjs';
import { fakeProvider } from './social-provider.mjs';

const fake = await fakeProvider();
Object.assign(process.env, { OAUTH_GOOGLE_ISSUER: fake.url, OAUTH_FACEBOOK_URL: fake.url });
const S = await import('../dist/services/social.js');
const { saveConfig, readConfig } = await import('../dist/services/config.js');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, e.message);
    return true;
  });

/** Goes through the provider like a browser and returns who came back. */
async function visit(provider, change = f => f) {
  const { url, flow } = await S.startSocial(provider, `https://shop.test/oauth/${provider}/callback`, '/checkout');
  const back = new URL((await fetch(url, { redirect: 'manual' })).headers.get('location'));
  return S.finishSocial(change(flow), provider, back.search.slice(1));
}
before(async () => {
  assert.deepEqual(S.socialLogins(), []);
  await saveConfig({
    googleClientId: 'gid',
    googleClientSecret: 'gsecret-123456',
    facebookAppId: 'fid',
    facebookAppSecret: 'fsecret-123456'
  });
});
after(async () => {
  await fake.close();
  await cleanup();
});

test('Google: a new customer is made once and found again, also after changing their email', async () => {
  const person = await visit('google');
  assert.deepEqual(person, { provider: 'google', subject: 'g-1', email: 'lan@gmail.test', name: 'Lan' });
  assert.ok(fake.verifier && fake.seen.at(-1).code_challenge_method === 'S256');
  const id = await S.customerFor(person);
  fake.person = { ...fake.person, email: 'moi@gmail.test' };
  assert.equal(await S.customerFor(await visit('google')), id);
  await q('UPDATE customer SET status = 0 WHERE customer_id = $1', [id]);
  await code(S.customerFor(person), 'disabled');
  assert.deepEqual(S.socialLogins(), ['google', 'facebook']);
  assert.equal(JSON.stringify(readConfig()).includes('gsecret'), false);
});

test('Google: anything that does not match what was started is refused', async () => {
  for (const bad of ['signature', 'audience', 'nonce']) {
    fake.bad = bad;
    await assert.rejects(visit('google'), undefined, bad);
  }
  fake.bad = null;
  await assert.rejects(visit('google', f => ({ ...f, state: 'other' })));
  await assert.rejects(visit('google', f => ({ ...f, verifier: undefined, nonce: 'other' })));
  await code(
    visit('google', () => undefined),
    'expired'
  );
  await code(
    visit('google', f => ({ ...f, provider: 'facebook' })),
    'expired'
  );
  await code(
    visit('google', f => ({ ...f, at: Date.now() - 11 * 60e3 })),
    'expired'
  );
  fake.person = { sub: 'g-2', email: 'x@gmail.test', email_verified: false, name: 'X' };
  await code(S.customerFor(await visit('google')), 'noemail');
});

test('an email with an account is not taken over; it is linked after its owner signs in', async () => {
  const mine = await customer('chu');
  const theirs = await customer('nguoikhac');
  fake.person = { id: 77, name: 'Chủ', email: 'CHU@test.vn' };
  const person = await visit('facebook');
  assert.equal(fake.proof?.length, 64);
  await code(S.customerFor(person), 'exists');
  const waiting = { ...person, at: Date.now() };
  assert.equal(await S.linkWaiting(theirs.customer_id, waiting), false);
  assert.equal(await S.linkWaiting(mine.customer_id, { ...waiting, at: 0 }), false);
  await code(S.customerFor(person), 'exists');
  assert.equal(await S.linkWaiting(mine.customer_id, waiting), true);
  assert.equal(await S.customerFor(person), mine.customer_id);
  fake.person = { id: 78, name: 'Không email' };
  await code(S.customerFor(await visit('facebook')), 'noemail');
  await q('DELETE FROM customer WHERE customer_id = $1', [mine.customer_id]);
  assert.equal((await q(`SELECT 1 FROM customer_identity WHERE subject = '77'`)).length, 0);
});

test('returns only to pages of this shop', () => {
  for (const bad of ['//evil.test', 'https://evil.test', '/\\evil.test', '/oauth/google', undefined, ['/a'], '/a\nb'])
    assert.equal(S.safePath(bad), '/');
  assert.equal(S.safePath('/checkout?a=1'), '/checkout?a=1');
});
