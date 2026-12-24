import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { execute, parse } from 'graphql';
import { cleanup, customer, pool } from './setup.mjs';

const A = await import('../dist/services/admin.js');
const X = await import('../dist/services/access.js');
const { guardData, protect } = await import('../dist/services/guardData.js');
const core = path.dirname(fileURLToPath(import.meta.resolve('@evershop/evershop/lib/helpers'))).replace(/\/lib$/, '');
const load = f => import(path.join(core, f));
const guard = (await import('../dist/api/global/[getCurrentUser]vnAdminGuard[auth].js')).default;
const still = (await import('../dist/api/refreshUserToken/[bodyParser]vnStillValid[refreshToken].js')).default;
const { generateToken, generateRefreshToken, TOKEN_TYPES } = await load('lib/util/jwt.js');
const { comparePassword } = await load('lib/util/passwordHelper.js');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c) => assert.rejects(p, e => (assert.equal(e.code, c), true));
Object.assign(process.env, { JWT_ADMIN_SECRET: 'a'.repeat(40), JWT_ADMIN_REFRESH_SECRET: 'b'.repeat(40) });
after(cleanup);
const [owner] = await q('SELECT * FROM admin_user');
const token = made => made.link.split('#')[1];

const found = kind => {
  const list = [];
  for (const root of [path.join(core, 'modules'), fileURLToPath(new URL('../dist', import.meta.url))])
    for (const f of readdirSync(root, { recursive: true })) {
      if (!f.endsWith('/route.json') && f !== 'route.json') continue;
      const at = f.split('/');
      if (!(kind === 'page' ? /(^|\/)pages\/admin\/[^/]+\/route\.json$/ : /(^|\/)api\/[^/]+\/route\.json$/).test(f))
        continue;
      const r = JSON.parse(readFileSync(path.join(root, f), 'utf8'));
      if (kind === 'api' && r.access === 'public') continue;
      list.push(at.at(-2));
    }
  return new Set(list);
};

test('the list of rights names only pages and routes that exist', () => {
  const pages = found('page'),
    routes = found('api');
  for (const [p, r] of Object.entries(X.PERMS)) {
    for (const id of r.pages ?? []) assert.ok(pages.has(id), `${p}: page ${id}`);
    for (const id of r.routes) assert.ok(routes.has(id), `${p}: route ${id}`);
    for (const id of r.needs ?? []) assert.ok(X.PERMS[id], id);
  }
  for (const perms of Object.values(X.ROLES)) if (perms !== '*') for (const p of perms) assert.ok(X.PERMS[p], p);
  for (const id of X.closedPages(X.NOBODY)) assert.ok(pages.has(id), id);
  // No link stays in the menu to a page that would be refused.
  const closed = new Set(X.closedPages(X.NOBODY)),
    open = [...pages].filter(id => X.pageOpen(X.NOBODY, id));
  assert.deepEqual(
    [...pages].filter(id => !closed.has(id) && !open.includes(id)),
    ['saasWorkflow', 'webhookEdit', 'importView']
      .filter(id => pages.has(id))
      .sort((a, b) => [...pages].indexOf(a) - [...pages].indexOf(b))
  );
});
test('what gives power over the store stays with owners, whatever is ticked', () => {
  const all = { owner: false, perms: new Set(Object.keys(X.PERMS)) },
    routes = X.routesOf(all).split(',');
  const kept = [...found('api')].filter(r => !routes.includes(r));
  for (const id of [
    'saveSetting',
    'saasAdminSaveSettings',
    'saasAdminSettings',
    'saasAdminUsers',
    'saasAdminUserNew',
    'saasAdminUserLink',
    'saasAdminUserActive',
    'saasAdminSetRole',
    'saasAdminRoleSave',
    'saasAdminRoleRemove',
    'saasAdminApiKeys',
    'saasAdminApiKeyNew',
    'createWebhook',
    'updateWebhook',
    'saasFlowSave',
    'saasFlowCreate',
    'saasAdminAudit',
    'sessionTokens',
    'createImportJob',
    'updateShopMetafields',
    'saasAdminProcessDeletion'
  ])
    assert.ok(kept.includes(id), id);
  for (const id of [
    'paymentSetting',
    'systemSetting',
    'saasStaff',
    'saasApi',
    'webhookGrid',
    'saasWorkflows',
    'importGrid',
    'aPageFromAnotherExtension'
  ])
    assert.equal(X.pageOpen(all, id), false, id);
  assert.equal(X.firstPage(X.accessFrom(X.ROLES.warehouse)), 'saasWarehouse');
  assert.equal(X.firstPage(X.NOBODY), 'saasNoAccess');
});
test('staff join with a link that works once, and never get more than their role', async () => {
  const made = await A.addStaff({ name: 'Lan', email: 'Lan@Test.vn', role: 'warehouse' });
  await code(A.addStaff({ name: 'Lan 2', email: 'lan@test.vn', role: 'viewer' }), 'STAFF_EXISTS');
  await code(A.addStaff({ name: 'x', email: 'x@test.vn', role: 'boss' }), 'INVALID_INPUT');
  await code(A.addStaff({ name: 'x', email: 'x@test.vn' }), 'INVALID_INPUT');
  const [row] = await q(`SELECT * FROM admin_user WHERE email = 'lan@test.vn'`);
  assert.equal(row.roles, 'role:warehouse');
  assert.equal(row.vn_waiting, true);
  assert.ok(!(await q('SELECT token_hash FROM vn_staff_link'))[0].token_hash.includes(token(made)));
  await code(A.joinStaff({ token: token(made), password: 'short' }), 'WEAK_PASSWORD');
  await code(A.joinStaff({ token: 'wrong', password: 'a-long-password-1' }), 'LINK_ENDED');
  await code(A.joinStaff({ token: { $ne: 1 }, password: 'a-long-password-1' }), 'INVALID_INPUT');
  const again = await A.staffLink(row.uuid);
  await code(A.joinStaff({ token: token(made), password: 'a-long-password-1' }), 'LINK_ENDED');
  const both = await Promise.allSettled(
    [1, 2].map(() => A.joinStaff({ token: token(again), password: 'a-long-password-1' }))
  );
  assert.equal(both.filter(r => r.status === 'fulfilled').length, 1);
  const [now] = await q(`SELECT * FROM admin_user WHERE email = 'lan@test.vn'`);
  assert.ok(comparePassword('a-long-password-1', now.password));
  assert.equal(now.vn_waiting, false);
  const late = await A.staffLink(row.uuid);
  await q(`UPDATE vn_staff_link SET expires_at = now() - interval '1 second'`);
  await code(A.joinStaff({ token: token(late), password: 'a-long-password-1' }), 'LINK_ENDED');
  assert.ok(!JSON.stringify(await A.listAdmins(owner)).includes(now.password));
});
test('one owner who can sign in always stays', async () => {
  const two = await A.addStaff({ name: 'Bình', email: 'binh@test.vn', role: 'owner' });
  await code(A.setAdminRole(owner.uuid, 'viewer'), 'LAST_OWNER'); // Bình never set a password
  await A.joinStaff({ token: token(two), password: 'a-long-password-2' });
  await code(A.setStaffActive(owner, owner.uuid, false), 'NOT_YOURSELF');
  await A.setAdminRole(two.id, 'viewer');
  await code(A.setAdminRole(owner.uuid, 'viewer'), 'LAST_OWNER');
});
test('an account made without a role can only look, except the very first', async () => {
  await q(`INSERT INTO admin_user (email, password, full_name) VALUES ('cli@test.vn','x','CLI')`);
  assert.equal((await q(`SELECT roles FROM admin_user WHERE email = 'cli@test.vn'`))[0].roles, 'role:viewer');
  assert.equal((await q('SELECT roles FROM admin_user WHERE admin_user_id = $1', [owner.admin_user_id]))[0].roles, '*');
});
test('own roles', async () => {
  const r = await A.saveRole({ name: 'Thu ngân', perms: ['payments.edit'] });
  assert.deepEqual([...r.perms].sort(), ['orders.view', 'payments.edit', 'payments.view']);
  await code(A.saveRole({ name: 'thu ngân', perms: ['overview'] }), 'ROLE_NAME_USED');
  await code(A.saveRole({ name: 'x', perms: [] }), 'INVALID_INPUT');
  await code(A.saveRole({ name: 'x', perms: ['*'] }), 'INVALID_INPUT');
  await code(A.saveRole({ name: 'x', perms: ['constructor'] }), 'INVALID_INPUT');
  const [lan] = await q(`SELECT * FROM admin_user WHERE email = 'lan@test.vn'`);
  await A.setAdminRole(lan.uuid, r.key);
  await code(A.removeRole(r.key), 'ROLE_IN_USE');
  assert.ok((await A.routesFor(`role:${r.key}`)).includes('captureOrder'));
  assert.ok(!(await A.routesFor(`role:${r.key}`)).includes('createOrderRefund'));
  await A.saveRole({ key: r.key, name: 'Thu ngân', perms: ['orders.view'] });
  assert.ok(!(await A.routesFor(`role:${r.key}`)).includes('captureOrder'));
  await A.setAdminRole(lan.uuid, 'warehouse');
  await A.removeRole(r.key);
  await code(A.removeRole('owner'), 'NOT_FOUND');
});

/** What the guard makes of a call. */
async function pass(user, { bearer, id = 'saasAdminStock', method = 'GET' } = {}) {
  const request = {
    getCurrentUser: () => user,
    currentRoute: { id, access: 'private' },
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
    method,
    path: '/x',
    locals: { user }
  };
  await new Promise((done, stop) => {
    guard(request, { on() {} }, e => (e ? stop(e) : done()));
  });
  return request.locals;
}
test('a locked account, a new password and a new role count for tokens that are already out', async () => {
  const [lan] = await q(`SELECT * FROM admin_user WHERE email = 'lan@test.vn'`);
  await q(
    `INSERT INTO session (sid, sess, expire) VALUES ('s1', $1, now() + interval '1 day'), ('s2', '{"userID":99999}', now() + interval '1 day')`,
    [JSON.stringify({ userID: lan.admin_user_id })]
  );
  await q('UPDATE admin_user SET vn_tokens_from = NULL WHERE admin_user_id = $1', [lan.admin_user_id]);
  const bearer = generateToken({ user: lan }, TOKEN_TYPES.ADMIN),
    refresh = generateRefreshToken({ user: lan }, TOKEN_TYPES.ADMIN);
  const ask = async () => {
    let status = 200;
    await new Promise(done => {
      still(
        { body: { refreshToken: refresh } },
        {
          status(s) {
            status = s;
            return this;
          },
          json: done
        },
        done
      );
    });
    return status;
  };
  assert.ok((await pass(lan, { bearer })).user);
  assert.equal(await ask(), 200);
  await q(`UPDATE admin_user SET vn_tokens_from = now() + interval '5 seconds' WHERE admin_user_id = $1`, [
    lan.admin_user_id
  ]);
  assert.equal((await pass(lan, { bearer })).user, undefined);
  assert.equal(await ask(), 401);
  await A.setStaffActive(owner, lan.uuid, false);
  assert.equal((await pass(lan)).user, undefined);
  assert.deepEqual(
    (await q('SELECT sid FROM session')).map(r => r.sid),
    ['s2']
  );
  await code(A.staffLink(lan.uuid), 'STAFF_LOCKED');
  await A.setStaffActive(owner, lan.uuid, true);
  assert.ok((await pass(lan)).user.roles.includes('saasAdminStock'));
});
test('an outside AI gets what both the person and the connection may do', async () => {
  const l = await pass({ ...owner, grant: { role: 'viewer', via: 'Claude' } });
  assert.ok(!l.context.vnAccess.owner);
  assert.ok(!l.user.roles.includes('saasAdminStockChange'));
  assert.ok(l.user.roles.includes('saasAdminStock'));
});

test('data nobody may see through GraphQL comes back empty, however it is asked for', async () => {
  const schema = protect((await load('modules/graphql/services/buildSchema.js')).default);
  const c = await customer('bi-mat');
  await q(
    `INSERT INTO setting (name, value, is_json) VALUES ('stripeSecretKey','sk_live_hidden',false), ('paypalClientSecret','pp_hidden',false), ('s3SecretAccessKey','s3_hidden',false) ON CONFLICT (name) DO UPDATE SET value = excluded.value`
  );
  await q(
    `INSERT INTO webhook (name, url, secret, topics) VALUES ('W','https://x.vn','whsec_hidden','["order_placed"]')`
  ).catch(async () => {
    await q(
      `INSERT INTO webhook (name, url, secret, topics) VALUES ('W','https://x.vn','whsec_hidden','{order_placed}')`
    );
  });
  const { refreshSetting } = await load('modules/setting/services/setting.js').catch(() => ({}));
  await refreshSetting?.();
  const query = `{ a: setting { storeName k: stripeSecretKey paypalClientSecret s3SecretAccessKey metaData } ...F webhooks { secret } products { items { sku } total } }
    fragment F on Query { boss: adminUsers { items { email } } list: customers { items { email orders { orderNumber } } total } one: customer(id: "${c.uuid}") { email } orders { items { customerEmail } total currentFilters { key } } coupons { items { coupon } } contactSubmissions { items { email } } importJobs { total } }`;
  const run = async access => {
    const r = await execute({ schema, document: parse(query), contextValue: { user: owner, vnAccess: access, pool } });
    assert.equal(r.errors, undefined, JSON.stringify(r.errors));
    return r.data;
  };
  const boss = await run(X.accessFrom('*'));
  assert.ok(boss.list.items.some(i => i.email === c.email));
  assert.equal(boss.one.email, c.email);
  assert.ok(boss.boss.items.length);
  assert.equal(boss.webhooks[0].secret, 'whsec_hidden');
  for (const access of [undefined, X.NOBODY, X.accessFrom(['products.view', 'content'])]) {
    const r = await run(access),
      all = JSON.stringify(r);
    assert.ok(!/hidden|@test\.vn/.test(all), all);
    assert.deepEqual([r.list.items, r.list.total, r.one, r.orders.items, r.webhooks], [[], 0, null, [], []]);
  }
  const some = await run(X.accessFrom(['customers.view']));
  assert.ok(some.list.items.some(i => i.email === c.email));
  assert.ok(!/hidden/.test(JSON.stringify(some)));
  // Interfaces and types that a new version adds should be looked at once.
  const { needed } = await import('../dist/services/guardData.js');
  const open = [];
  for (const f of Object.values(schema.getQueryType().getFields()))
    if (!needed(schema.getQueryType(), f)) open.push(f.name);
  assert.deepEqual(
    open.filter(n => /customer|order|admin|webhook|submission|coupon|payment|secret|user/i.test(n)).sort(),
    ['couponBlockWidget', 'currentAdminUser', 'currentCustomer', 'paymentStatusList', 'webhookLogLimit', 'webhookMax']
      .filter(n => open.includes(n))
      .sort()
  );
});

test('in development, where every page gets a new schema, the checks are there too', async () => {
  const { getRequestSchema } = await load('modules/graphql/services/getRequestSchema.js');
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  try {
    const request = { currentRoute: { isAdmin: true } };
    await guardData(request);
    const schema = await getRequestSchema(request);
    const ask = vnAccess =>
      execute({
        schema,
        document: parse('{ setting { stripeSecretKey } }'),
        contextValue: { user: owner, vnAccess, pool }
      });
    assert.equal((await ask(X.NOBODY)).data.setting.stripeSecretKey, null);
    assert.equal((await ask(X.accessFrom('*'))).data.setting.stripeSecretKey, 'sk_live_hidden');
  } finally {
    process.env.NODE_ENV = before;
  }
});
