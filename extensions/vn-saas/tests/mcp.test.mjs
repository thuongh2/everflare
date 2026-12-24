import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import express from 'express';
import { cleanup, pool } from './setup.mjs';

const PORT = 4771;
Object.assign(process.env, {
  PORT: String(PORT),
  JWT_ADMIN_SECRET: 'test-secret-test-secret-test-secret',
  EVERSHOP_HOME_URL: `http://localhost:${PORT}`
});
const HOME = `http://localhost:${PORT}`;
const { saveConfig } = await import('../dist/services/config.js');
const A = await import('../dist/services/admin.js');
const C = await import('../dist/services/mcp/connections.js');
const S = await import('../dist/services/mcp/server.js');
const O = await import('../dist/services/mcp/oauth.js');
const { default: guard } = await import('../dist/api/global/[getCurrentUser]vnAdminGuard[auth].js');
const { verifyToken } = await import('@evershop/evershop/lib/util/jwt');
const load = async p => (await import(`../dist/${p}.js`)).default;
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, e.message);
    return true;
  });

let server;
let owner;
let helper;
const hits = [];
const admin = (email, roles) =>
  q(`INSERT INTO admin_user (email, password, full_name, status, roles) VALUES ($1,'x','NV',true,$2) RETURNING *`, [
    email,
    roles
  ]).then(r => r[0]);
before(async () => {
  [owner] = await q('SELECT * FROM admin_user LIMIT 1');
  helper = await admin('support@test.vn', 'role:support');
  await q(`INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, placed_at)
    VALUES ('M1','new',1,'VND','Chị Hoa','hoa@secret.vn',500000,500000,500000,500000,1,0,0,0,500000,'cod_pending','pending',now())`);
  await q(
    `INSERT INTO coupon (coupon, status, discount_type, discount_amount, description) VALUES ('CU10', true, 'percentage_discount_to_entire_order', 10, 'x')`
  );
  const app = express();
  app.all('/api/mcp', await load('api/mcpEndpoint/mcpEndpoint'));
  app.all('/api/mcp-auth/authorize/:uid', await load('api/mcpOauth/mcpOauth'));
  app.all('/api/mcp-auth/:rest', await load('api/mcpOauth/mcpOauth'));
  app.get('/.well-known/oauth-protected-resource/api/mcp', await load('pages/frontStore/mcpResource/index'));
  app.get('/.well-known/:doc', await load('pages/frontStore/mcpDiscovery/index'));
  app.post('/admin/mcp/connect/:uid/data', express.json(), (req, res, next) =>
    O.consentAnswer(req, res, owner).then(d => res.json(d), next)
  );
  // Plays the store's own API, behind the real guard.
  app.use(
    '/api',
    express.json(),
    (req, res, next) => {
      const user = verifyToken(req.headers.authorization.slice(7), 'admin').user;
      req.locals = { user };
      req.getCurrentUser = () => req.locals.user;
      req.currentRoute = { id: req.path.startsWith('/coupons') ? 'updateCoupon' : 'other', access: 'private' };
      guard(req, res, next);
    },
    (req, res) => {
      const { roles } = req.getCurrentUser();
      hits.push([req.method, req.path, req.body, roles]);
      if (roles !== '*' && !roles.split(',').includes(req.currentRoute.id))
        return res.status(401).json({ error: { message: 'Unauthorized' } });
      return res.json({ data: {} });
    }
  );
  app.use((e, req, res, next) => res.status(e.status ?? 500).json({ code: e.code })); // eslint-disable-line no-unused-vars
  server = await new Promise(r => {
    const s = app.listen(PORT, () => r(s));
  });
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await cleanup();
});

let n = 0;
async function rpc(token, method, params = {}) {
  const r = await fetch(`${HOME}/api/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params })
  });
  const raw = await r.text();
  const body = raw.startsWith('{') ? JSON.parse(raw) : JSON.parse(/^data: (\{.*)$/m.exec(raw)?.[1] ?? 'null');
  return { status: r.status, headers: r.headers, result: body?.result, error: body?.error };
}
const names = async token => (await rpc(token, 'tools/list')).result.tools.map(t => t.name);
const use = async (token, name, args = {}) => {
  const { result: r } = await rpc(token, 'tools/call', { name, arguments: args });
  return { text: r.content[0].text, isError: r.isError === true };
};

test('off until an owner switches it on; without a key the answer says where to sign in', async () => {
  assert.equal((await rpc(null, 'tools/list')).status, 404);
  assert.equal((await fetch(`${HOME}/.well-known/oauth-authorization-server`)).status, 404);
  await saveConfig({ mcpEnabled: true });
  const r = await rpc(null, 'tools/list');
  assert.equal(r.status, 401);
  assert.match(
    r.headers.get('www-authenticate'),
    /resource_metadata="http:\/\/localhost:4771\/\.well-known\/oauth-protected-resource\/api\/mcp"/
  );
  assert.equal((await rpc('evk_wrong', 'tools/list')).status, 401);
  assert.equal((await rpc('nonsense', 'tools/list')).status, 401);
});

test('a role decides which tools exist, and never exceeds the person', async () => {
  const view = (await C.createKey(owner, { name: 'Xem', role: 'viewer', days: 30 })).key;
  const all = (await C.createKey(owner, { name: 'Codex', role: 'owner', days: 30 })).key;
  const seen = await names(view);
  assert.ok(seen.includes('find_orders') && seen.includes('check_approval'));
  for (const t of ['change_prices', 'ship_order', 'cancel_order', 'refund_order', 'issue_einvoice', 'create_coupon'])
    assert.ok(!seen.includes(t), t);
  assert.ok((await names(all)).includes('change_prices'));
  assert.ok(
    (await rpc(view, 'tools/call', { name: 'cancel_order', arguments: { order_number: 'M1', reason: 'x' } })).error,
    'a hidden tool cannot be called by name'
  );
  await code(C.createKey(helper, { name: 'Cao', role: 'owner', days: 30 }), 'ROLE_TOO_HIGH');
  await code(C.createKey(helper, { name: 'Khác', role: 'accountant', days: 30 }), 'ROLE_TOO_HIGH');
  // The person loses rights: so does the key, at once.
  const boss2 = await admin('boss2@test.vn', '*');
  const { key } = await C.createKey(boss2, { name: 'B', role: 'owner', days: 30 });
  await q(`UPDATE admin_user SET roles = 'role:viewer' WHERE admin_user_id = $1`, [boss2.admin_user_id]);
  assert.ok(!(await names(key)).includes('change_prices'));
  await q('UPDATE admin_user SET status = false WHERE admin_user_id = $1', [boss2.admin_user_id]);
  assert.equal((await rpc(key, 'tools/list')).status, 401);
  assert.equal((await q('SELECT token_hash FROM mcp_connection LIMIT 1'))[0].token_hash.length, 64);
});

test('ordinary work runs as the person, inside the role, and is written down', async () => {
  const { key } = await C.createKey(owner, { name: 'Codex', role: 'owner', days: 30 });
  hits.length = 0;
  const r = await use(key, 'turn_coupon_on_or_off', { code: 'cu10', active: false });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual([hits[0][0], hits[0][2].status, hits[0][3]], ['PATCH', 0, '*']);
  await new Promise(done => {
    setTimeout(done, 100);
  });
  assert.match(
    (await q('SELECT admin_email FROM vn_admin_audit ORDER BY audit_id DESC LIMIT 1'))[0].admin_email,
    /^owner@test\.vn \(Codex\)$/
  );
  const orders = await use(key, 'find_orders');
  assert.match(orders.text, /Chị Hoa/);
  assert.doesNotMatch(orders.text, /secret\.vn/);
  assert.equal(
    (await use(key, 'sales_report', { days: 'x', group_by: 'day' }).catch(() => ({ isError: true }))).isError,
    true
  );
  assert.equal((await C.routesBoth('*', 'viewer')).includes('updateCoupon'), false);
});

test('grave work waits for a person, runs once, and only what they read', async () => {
  const { key } = await C.createKey(owner, { name: 'Claude', role: 'owner', days: 30 });
  hits.length = 0;
  const r = await use(key, 'cancel_order', { order_number: 'M1', reason: 'thử' });
  assert.match(r.text, /^NOT done yet/);
  assert.equal(hits.length, 0);
  const [a] = await S.listApprovals(owner);
  assert.match(a.body, /Hủy đơn #M1 của Chị Hoa/);
  assert.match((await use(key, 'check_approval', { request: a.id })).text, /Still waiting/);
  assert.equal((await q(`SELECT 1 FROM notify_event WHERE event = 'ai_approval'`)).length, 1);
  assert.equal((await S.listApprovals(helper)).length, 0);
  await code(S.answerApproval(helper, 'c=1', a.id, { approve: true }), 'AI_ALREADY_ANSWERED');
  await q(`UPDATE "order" SET grand_total = 900000 WHERE order_number = 'M1'`);
  await code(S.answerApproval(owner, 'c=1', a.id, { approve: true }), 'APPROVAL_CHANGED');
  await q(`UPDATE "order" SET grand_total = 500000 WHERE order_number = 'M1'`);
  await S.answerApproval(owner, 'c=1', a.id, { approve: false });
  assert.match((await use(key, 'check_approval', { request: a.id })).text, /declined/);
  await code(S.answerApproval(owner, 'c=1', a.id, { approve: true }), 'AI_ALREADY_ANSWERED');
  assert.equal((await S.listCalls(owner)).find(x => x.tool === 'cancel_order').outcome, 'declined');
  // An approved request runs once, with the rights of whoever approved.
  await use(key, 'cancel_order', { order_number: 'M1', reason: 'thật' });
  const [b] = await S.listApprovals(owner);
  const twice = await Promise.allSettled([1, 2].map(() => S.answerApproval(owner, 'c=1', b.id, { approve: true })));
  assert.ok(hits.length <= 1);
  assert.ok(twice.some(x => x.status === 'rejected'));
  assert.ok(['done', 'failed'].includes((await S.listCalls(owner)).find(x => x.tool === 'cancel_order').outcome));
  // Another connection cannot look at this request.
  const other = (await C.createKey(owner, { name: 'Khác', role: 'viewer', days: 1 })).key;
  assert.equal((await use(other, 'check_approval', { request: a.id })).isError, true);
});

const b64 = v => createHash('sha256').update(v).digest('base64url');
/** Goes through OAuth the way Claude does. Returns the token answer. */
async function signIn({
  role = 'viewer',
  approve = true,
  redirect = 'http://localhost:9999/callback',
  port,
  jar = new Map(),
  document
} = {}) {
  const meta = await (await fetch(`${HOME}/.well-known/oauth-authorization-server`)).json();
  const client = document
    ? { client_id: document }
    : await (
        await fetch(meta.registration_endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            client_name: 'Claude',
            redirect_uris: [redirect],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none'
          })
        })
      ).json();
  assert.ok(client.client_id, JSON.stringify(client));
  const verifier = randomBytes(32).toString('base64url');
  const go = async (url, options = {}) => {
    const r = await fetch(url, {
      redirect: 'manual',
      ...options,
      headers: { ...options.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }
    });
    for (const c of r.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    return r;
  };
  const to = port ? redirect.replace(/:\d+/, `:${port}`) : redirect;
  const url = `${meta.authorization_endpoint}?${new URLSearchParams({ client_id: client.client_id, response_type: 'code', redirect_uri: to, state: 's1', scope: 'mcp', code_challenge: b64(verifier), code_challenge_method: 'S256', resource: `${HOME}/api/mcp` })}`;
  const ask = (await go(url)).headers.get('location');
  assert.match(ask, /^\/admin\/mcp\/connect\/[\w-]+$/);
  const { next } = await (
    await go(`${HOME}${ask}/data`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approve, role, name: 'Claude web' })
    })
  ).json();
  const back = new URL((await go(next)).headers.get('location'));
  assert.ok(back.href.startsWith(to));
  assert.equal(back.searchParams.get('state'), 's1');
  assert.equal(back.searchParams.get('iss'), HOME);
  if (!approve) return back.searchParams.get('error');
  const token = (body, auth = verifier) =>
    fetch(meta.token_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: client.client_id,
        ...body,
        ...(body.code ? { code_verifier: auth, redirect_uri: to } : {})
      })
    }).then(async r => ({ status: r.status, ...(await r.json()) }));
  return { meta, token, code: back.searchParams.get('code'), go, url, jar };
}

test('OAuth: sign in, use, refresh, disconnect', async () => {
  const s = await signIn({ role: 'accountant', port: 51234 });
  assert.ok(
    s.meta.client_id_metadata_document_supported &&
      s.meta.token_endpoint_auth_methods_supported.includes('none') &&
      s.meta.code_challenge_methods_supported.includes('S256') &&
      s.meta.authorization_response_iss_parameter_supported
  );
  const t = await s.token({ grant_type: 'authorization_code', code: s.code, resource: `${HOME}/api/mcp` });
  assert.equal(t.token_type, 'Bearer', JSON.stringify(t));
  const seen = await names(t.access_token);
  assert.ok(seen.includes('refund_order') && !seen.includes('change_prices'));
  // The browser session ending must not end the connection.
  await q(`DELETE FROM mcp_oauth WHERE model = 'Session'`);
  assert.equal((await rpc(t.access_token, 'tools/list')).status, 200);
  const again = await s.token({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
  assert.ok(again.access_token && again.refresh_token !== t.refresh_token);
  assert.equal((await rpc(again.access_token, 'tools/list')).status, 200);
  // Every new app asks again, also in the same browser.
  assert.match((await s.go(s.url)).headers.get('location'), /^\/admin\/mcp\/connect\//);
  // The same browser may connect a second app with another role.
  const s2 = await signIn({ role: 'viewer', jar: s.jar });
  const t2 = await s2.token({ grant_type: 'authorization_code', code: s2.code });
  assert.ok(!(await names(t2.access_token)).includes('refund_order'));
  const c = (await C.listConnections(owner)).find(x => x.kind === 'oauth' && x.role === 'accountant');
  assert.deepEqual([c.name, c.role, c.kind], ['Claude web', 'accountant', 'oauth']);
  await C.revokeConnection(owner, c.id);
  assert.equal((await rpc(again.access_token, 'tools/list')).status, 401);
  assert.equal((await s.token({ grant_type: 'refresh_token', refresh_token: again.refresh_token })).status, 400);
});

// What the real clients publish about themselves (copied 22/12/2026). Only the download is played here.
const published = {
  'https://chatgpt.com/oauth/codex/client.json': {
    client_uri: 'https://chatgpt.com/codex',
    application_type: 'native',
    redirect_uris: ['http://127.0.0.1/callback', 'http://localhost/callback'],
    token_endpoint_auth_method: 'none',
    token_endpoint_auth_methods_supported: ['none'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_name: 'Codex',
    logo_uri: 'https://persistent.oaistatic.com/sonic/misc/openai-logo.png'
  },
  'https://claude.ai/oauth/claude-code-client-metadata': {
    client_name: 'Claude Code',
    client_uri: 'https://claude.ai',
    redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    application_type: 'native',
    token_endpoint_auth_method: 'none'
  },
  'https://claude.ai/oauth/mcp-oauth-client-metadata': {
    client_name: 'Claude',
    client_uri: 'https://claude.ai',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
    grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none'
  }
};
test('OAuth: Codex, Claude Code and Claude on the web introduce themselves by address', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (url, o) =>
    published[url] ? Promise.resolve(Response.json({ client_id: String(url), ...published[url] })) : real(url, o);
  try {
    for (const [
      document,
      {
        redirect_uris: [uri]
      }
    ] of Object.entries(published)) {
      const s = await signIn({
        document,
        redirect: uri
          .replace('http://127.0.0.1/', 'http://127.0.0.1:1/')
          .replace('http://localhost/', 'http://localhost:1/'),
        port: uri.startsWith('http:') ? 45678 : undefined
      });
      const t = await s.token({ grant_type: 'authorization_code', code: s.code });
      assert.equal((await rpc(t.access_token, 'tools/list')).status, 200, document);
      assert.ok(t.refresh_token);
    }
  } finally {
    globalThis.fetch = real;
  }
});

test('OAuth: refusals', async () => {
  assert.equal(await signIn({ approve: false }), 'access_denied');
  const s = await signIn();
  assert.equal(
    (
      await s.token(
        { grant_type: 'authorization_code', code: s.code },
        'wrong-verifier-wrong-verifier-wrong-verifier-1'
      )
    ).status,
    400
  );
  const p = await signIn();
  await p.token({ grant_type: 'authorization_code', code: p.code });
  assert.equal((await p.token({ grant_type: 'authorization_code', code: p.code })).status, 400, 'a code works once');
  const bad = async change => {
    const u = new URL(p.url);
    change(u.searchParams);
    return p.go(u);
  };
  assert.equal((await bad(x => x.set('redirect_uri', 'https://evil.test/cb'))).status, 400);
  assert.match((await bad(x => x.delete('code_challenge'))).headers.get('location') ?? '', /error=invalid_request/);
  assert.match(
    (await bad(x => x.set('resource', 'https://other.test/mcp'))).headers.get('location') ?? '',
    /error=invalid_target/
  );
});

test('clean-up keeps what is in use', async () => {
  const { key } = await C.createKey(owner, { name: 'K', role: 'viewer', days: 30 });
  await q(`UPDATE mcp_oauth SET created_at = now() - interval '8 days' WHERE model = 'Client'`);
  await S.forgetOldMcp();
  assert.equal((await rpc(key, 'tools/list')).status, 200);
  assert.ok((await q(`SELECT 1 FROM mcp_oauth WHERE model = 'Keys'`)).length);
});

test('a new password or a locked account ends the AI connections of that person only', async () => {
  const lan = await admin('lan@test.vn', 'role:support');
  const make = u => C.createKey(u, { name: 'k', role: 'support', days: 30 }).then(k => k.key);
  const status = async key => (await rpc(key, 'tools/list')).status;
  const other = await make(helper);
  const first = await make(lan);
  assert.equal(await status(first), 200);
  const { link } = await A.staffLink(lan.uuid);
  assert.equal(await status(first), 200, 'the link alone changes nothing');
  await A.joinStaff({ token: link.split('#')[1], password: 'a-long-password-1' });
  assert.equal(await status(first), 401);
  const second = await make(lan);
  await A.setStaffActive(owner, lan.uuid, false);
  await A.setStaffActive(owner, lan.uuid, true);
  assert.equal(await status(second), 401, 'unlocking does not bring the key back');
  assert.equal(await status(other), 200);
});
