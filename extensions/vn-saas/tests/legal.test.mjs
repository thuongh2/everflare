import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { cleanup, customer, pool } from './setup.mjs';

const { saveConfig } = await import('../dist/services/config.js');
const P = await import('../dist/services/legal/policies.js');
const C = await import('../dist/services/legal/consent.js');
const L = await import('../dist/services/legal/logins.js');
const R = await import('../dist/services/legal/requests.js');
const D = await import('../dist/services/legal/duties.js');
const A = await import('../dist/services/legal/ads.js');
const V = await import('../dist/services/privacy.js');
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, e.message);
    return true;
  });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const from = (body = {}, extra = {}) => ({
  body,
  ip: '::ffff:203.0.113.9',
  socket: { remotePort: 51515, remoteAddress: '::ffff:203.0.113.9' },
  get: () => 'Firefox',
  getCurrentUser: () => undefined,
  getCurrentCustomer: () => undefined,
  ...extra
});
const fill = t => t.replace(/\[(?:điền|chọn)[^\]]*\]/gi, 'x');
const cart = async mail =>
  (
    await q(
      `INSERT INTO cart (status, currency, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total) VALUES (TRUE,'VND',$1,1,1,1,1,1,0,0,0,1) RETURNING uuid`,
      [mail]
    )
  )[0].uuid;
after(cleanup);

test('policies: gaps stop publishing, published text is fixed, versions count up', async () => {
  assert.equal(await P.termsVersion(), null);
  await C.checkOrder(await cart('nobody@test.vn')); // nothing published: orders go on as before
  const list = await P.listPolicies();
  assert.equal(list.length, 7);
  const terms = list.find(p => p.id === 'dieu-khoan');
  assert.ok(terms.gaps.length);
  await code(P.savePolicy('dieu-khoan', { ...terms, publish: true }, 'o'), 'POLICY_HAS_GAPS');
  await code(P.savePolicy('constructor', { title: 'a', body: 'b' }, 'o'), 'NOT_FOUND');
  await P.savePolicy('dieu-khoan', { title: terms.title, body: fill(terms.body), publish: true }, 'o');
  assert.equal(await P.termsVersion(), null); // the privacy policy is needed too
  const privacy = list.find(p => p.id === 'bao-mat');
  await P.savePolicy('bao-mat', { title: privacy.title, body: fill(privacy.body), publish: true }, 'o');
  await P.savePolicy('bao-mat', { title: privacy.title, body: 'Bản mới', publish: true }, 'o');
  assert.equal(await P.termsVersion(), 'dieu-khoan:1,bao-mat:2');
  assert.equal((await P.publicPolicy('bao-mat')).body, 'Bản mới');
  await assert.rejects(q(`UPDATE vn_policy SET body = 'x'`), /append-only/);
});

test('sign-up and checkout need a real yes to the current terms', async () => {
  await code(C.checkSignUp(from({ email: 'a@test.vn' })), 'TERMS_NEEDED');
  await code(C.checkSignUp(from({ vnTerms: 'true' })), 'TERMS_NEEDED');
  const r = from({ email: 'a@test.vn', vnTerms: true });
  const yes = await C.checkSignUp(r);
  assert.deepEqual(r.body, { email: 'a@test.vn' }); // EverShop never sees our fields
  assert.equal(yes.marketing, false);
  assert.equal(await C.checkSignUp(from({}, { getCurrentUser: () => ({}) })), null);
  const cu = await customer('thao');
  await C.keepSignUp(cu, yes, 'register', r);
  const [row] = await C.consentsOf('THAO@test.vn');
  assert.deepEqual(
    [row.purpose, row.granted, row.version, row.ip],
    ['terms', true, 'dieu-khoan:1,bao-mat:2', '203.0.113.9']
  );
  assert.equal(await C.mayAdvertise(cu.email, cu.customer_id), false);

  const id = await cart('Guest@test.vn');
  const tick = (purpose, granted) => C.tickCheckout(from({ cartId: id, purpose, granted }));
  await code(C.checkOrder(id), 'TERMS_NEEDED');
  await tick('terms', true);
  await C.checkOrder(id);
  await tick('terms', false);
  await code(C.checkOrder(id), 'TERMS_NEEDED');
  await tick('terms', true);
  await tick('marketing', true);
  await C.checkOrder(id);
  assert.equal(await C.mayAdvertise('guest@test.vn', null), true);
  await P.savePolicy('dieu-khoan', { title: 'Điều khoản', body: 'Bản hai', publish: true }, 'o');
  await code(C.checkOrder(id), 'TERMS_NEEDED'); // the yes was for the old text
  await code(tick('analytics', true), 'INVALID_INPUT');
});

test('sign-in log keeps IP and port, cannot be changed, exports safely', async () => {
  const run = async (status, body) => {
    let done;
    const next = () => {};
    L.watchLogin('customer', 'login')(
      from(body),
      {
        statusCode: status,
        on: (_, f) => {
          done = f;
        }
      },
      next
    );
    done();
    await new Promise(r => setTimeout(r, 60));
  };
  await run(200, { email: 'thao@test.vn' });
  await run(500, { email: '=HYPERLINK("x")' });
  const list = await L.listLogins();
  assert.deepEqual(
    list.map(l => l.event),
    ['failed', 'login']
  );
  assert.deepEqual([list[1].ip, list[1].port], ['203.0.113.9', 51515]);
  await assert.rejects(q('DELETE FROM vn_login_log'), /12 months/);
  await assert.rejects(q(`UPDATE vn_login_log SET ip = 'x'`), /12 months/);
  await q(
    `INSERT INTO vn_login_log (kind, event, at) VALUES ('customer','login', now() - interval '13 months'), ('customer','login', now() - interval '11 months')`
  );
  await L.forgetOldLogins();
  assert.equal((await L.listLogins()).length, 3);
  const f = await L.exportLogins({ search: '203.0.113.9' });
  assert.equal(f.rows, 2);
  assert.ok(f.csv.includes(`"'=HYPERLINK`));
  assert.equal((await L.exportLogins({ from: '2020-01-01', to: '2020-01-02' })).rows, 0);
  await code(L.exportLogins({ from: 'x' }), 'INVALID_INPUT');
});
test('behind a proxy the port is only taken from the proxy', () => {
  const at = header =>
    C.origin(
      from(
        {},
        { socket: { remotePort: 5, remoteAddress: '10.0.0.1' }, get: h => (h === 'x-client-port' ? header : 'UA') }
      )
    ).port;
  assert.equal(at('40000'), 40000);
  assert.equal(at(undefined), null);
  assert.equal(at('70000'), null);
});

test('requests: deadlines by kind, one extension, tracking needs code and email', async () => {
  const friday = new Date('2026-12-25T03:00:00Z');
  assert.equal(R.addWorkingDays(friday, 2).toISOString(), '2026-12-29T03:00:00.000Z');
  const ask = (kind, email = `${kind}@test.vn`) =>
    R.openRequest(
      { kind, name: 'Khách', email, body: 'Nội dung' },
      { request: from({}, { ip: `10.0.0.${email.length}` }) },
      friday
    );
  const days = async kind => Math.round((new Date((await ask(kind)).due) - friday) / 864e5);
  assert.deepEqual(
    [await days('access'), await days('restrict'), await days('delete'), await days('complaint'), await days('report')],
    [10, 15, 20, 7, 1]
  );
  await code(ask('constructor'), 'INVALID_INPUT');
  const list = await R.listRequests();
  assert.equal(list[0].kind, 'report'); // nearest deadline first
  const r = list.find(x => x.kind === 'access');
  await code(R.trackRequest({ code: r.code, email: 'other@test.vn' }), 'REQUEST_NOT_FOUND');
  await code(R.handleRequest(r.id, { do: 'extend', days: 11, answer: 'Lý do' }, 'o'), 'INVALID_INPUT');
  await R.handleRequest(r.id, { do: 'extend', days: 10, answer: 'Lý do' }, 'o');
  await code(R.handleRequest(r.id, { do: 'extend', days: 1, answer: 'Nữa' }, 'o'), 'CANNOT_EXTEND');
  await code(R.handleRequest(r.id, { do: 'done' }, 'o'), 'INVALID_INPUT');
  await R.handleRequest(r.id, { do: 'done', answer: 'Đã gửi bản sao' }, 'o');
  await code(R.handleRequest(r.id, { do: 'refused', answer: 'x' }, 'o'), 'ALREADY_PROCESSED');
  const t = await R.trackRequest({ code: r.code.toLowerCase(), email: 'ACCESS@test.vn' });
  assert.deepEqual([t.status, t.answer], ['done', 'Đã gửi bản sao']);
  for (let i = 0; i < 5; i++)
    await R.openRequest(
      { kind: 'access', name: 'S', email: 'spam@test.vn', body: 'x' },
      { request: from({}, { ip: '10.9.9.9' }) }
    );
  await code(
    R.openRequest(
      { kind: 'access', name: 'S', email: 'new@test.vn', body: 'x' },
      { request: from({}, { ip: '10.9.9.9' }) }
    ),
    'TOO_MANY_REQUESTS'
  );
});

test('incidents count 72 hours, reminders go out once, papers escape text', async () => {
  await code(
    D.saveIncident(null, { title: 'x', foundAt: new Date(Date.now() + 36e5), data: { what: 'y' } }, 'o'),
    'BAD_FOUND_AT'
  );
  const { id } = await D.saveIncident(
    null,
    {
      title: 'Lộ <b>danh sách</b>',
      foundAt: new Date(Date.now() - 73 * 36e5),
      data: { what: '<script>alert(1)</script>' }
    },
    'o'
  );
  assert.equal((await D.listIncidents())[0].late, true);
  assert.ok(await D.remind());
  assert.equal(await D.remind(), 0);
  const { html } = await D.incidentPaper(id);
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;'));
  await code(D.stepIncident(id, { step: 'reported' }), 'INVALID_INPUT');
  await D.stepIncident(id, { step: 'reported', ref: 'A05-1' });
  await D.stepIncident(id, { step: 'closed' });
  await code(D.saveIncident(id, { title: 'z', foundAt: new Date(), data: { what: 'z' } }, 'o'), 'ALREADY_PROCESSED');
  assert.equal((await D.listIncidents())[0].late, false);
});

test('duties read the store and the yearly report comes back', async () => {
  const get = async (id, now) => (await D.listDuties(now)).find(d => d.id === id);
  assert.equal((await get('owner')).status, 'todo');
  await code(saveConfig({ legalTaxCode: '12' }), 'BAD_TAX_CODE');
  await code(saveConfig({ moitUrl: 'https://online.gov.vn.evil.com/x' }), 'BAD_MOIT_URL');
  await saveConfig({
    legalName: 'Công ty SẢI',
    legalRep: 'A',
    legalRegNo: '1',
    legalRegDate: '1/1/2024',
    legalRegPlace: 'Hà Nội',
    legalTaxCode: '0101234567',
    legalAddress: '1 Lê Lợi',
    legalPhone: '0900000000',
    legalEmail: 'shop@test.vn',
    moitUrl: 'http://online.gov.vn/Home/WebDetails/1'
  });
  assert.deepEqual([(await get('owner')).status, (await get('moit')).status], ['done', 'done']);
  await code(D.saveDuty('dpia', { status: 'na' }, 'o'), 'WHY_NEEDED');
  await D.saveDuty('dpia', { status: 'na', note: 'Hộ kinh doanh' }, 'o');
  assert.equal((await get('dpia')).status, 'na');
  await D.saveDuty('report', { status: 'done', doneOn: '2027-02-01' }, 'o');
  const now = await get('report', new Date('2027-02-10T00:00:00Z'));
  assert.deepEqual([now.status, now.due.toISOString().slice(0, 10)], ['done', '2028-02-14']);
  const next = await get('report', new Date('2028-02-20T00:00:00Z'));
  assert.deepEqual([next.status, next.late], ['todo', true]);
  assert.ok((await D.dossier()).html.includes('Công ty SẢI'));
});

test('advertising: consent, label, sender, three a day, one-click stop', async () => {
  assert.equal((await A.adBlocked('thao@test.vn', null)).skip, true);
  assert.equal(await A.adBlocked('guest@test.vn', null), null);
  const ad = A.adPreview({ subject: 'Giảm 10%', text: 'Nội dung' });
  assert.ok(
    ad.subject.startsWith('[QC] ') &&
      ad.text.includes('1 Lê Lợi') &&
      ad.text.trim().split('\n').at(-1).includes('từ chối')
  );
  assert.equal(A.adPreview({ subject: '[QC] Giảm', text: '' }).subject, '[QC] Giảm');
  for (let i = 0; i < 3; i++) await q(`INSERT INTO vn_ad_mail (email, subject) VALUES ('Guest@test.vn','x')`);
  assert.match((await A.adBlocked('guest@test.vn', null)).why, /24 giờ/);
  const [m] = await q('SELECT uuid FROM vn_ad_mail LIMIT 1');
  await A.stopAds(m.uuid, from());
  await A.stopAds(m.uuid, from());
  assert.equal(await C.mayAdvertise('guest@test.vn', null), false);
  assert.equal((await C.consentsOf('guest@test.vn')).filter(c => c.source === 'email').length, 1);
  await code(A.stopAds('00000000-0000-4000-8000-000000000000', from()), 'NOT_FOUND');
});

test('deleting an account keeps the answers without the person', async () => {
  const cu = await customer('xoa');
  await V.recordConsent(cu, { purpose: 'marketing', granted: true, policyVersion: 'v' }, from());
  const data = await V.exportData(cu);
  assert.ok(Array.isArray(data.signIns) && Array.isArray(data.requests));
  const { id } = await V.requestDeletion(cu);
  await V.processDeletion(id, 1);
  const [c] = await q('SELECT email, ip, granted FROM vn_consent WHERE customer_id = $1', [cu.customer_id]);
  assert.deepEqual(c, { email: null, ip: null, granted: true });
});
