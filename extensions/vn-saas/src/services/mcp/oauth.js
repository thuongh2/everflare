import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { error as logError } from '@evershop/evershop/lib/log';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import Provider, { errors, interactionPolicy } from 'oidc-provider';
import { fail, one, pool, text } from '../../lib/core.js';
import { byUuid, checkRole, createConnection } from './connections.js';

/** oidc-provider is the OAuth server. This file gives it a database, our addresses and the consent screen in the admin. */
export const issuer = () => getBaseUrl().replace(/\/+$/, '');
export const resource = () => `${issuer()}/api/mcp`;
const SCOPE = 'mcp';
const HOUR = 3600;
const DAY = 24 * HOUR;

class Store {
  constructor(model) {
    this.model = model;
  }
  async upsert(id, payload, expiresIn) {
    await pool.query(
      `INSERT INTO mcp_oauth (model, id, payload, grant_id, uid, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(secs => $6))
      ON CONFLICT (model, id) DO UPDATE SET payload = EXCLUDED.payload, grant_id = EXCLUDED.grant_id, uid = EXCLUDED.uid, expires_at = EXCLUDED.expires_at`,
      [this.model, id, JSON.stringify(payload), payload.grantId ?? null, payload.uid ?? null, expiresIn ?? null]
    );
  }
  async get(column, value) {
    const r = await one(
      pool,
      `SELECT payload, consumed_at FROM mcp_oauth WHERE model = $1 AND ${column} = $2 AND (expires_at IS NULL OR expires_at > now())`,
      [this.model, value]
    );
    return r ? { ...r.payload, ...(r.consumed_at ? { consumed: Math.floor(r.consumed_at / 1000) } : {}) } : undefined;
  }
  find(id) {
    return this.get('id', id);
  }
  findByUid(uid) {
    return this.get('uid', uid);
  }
  async findByUserCode() {
    return undefined;
  }
  async consume(id) {
    await pool.query('UPDATE mcp_oauth SET consumed_at = now() WHERE model = $1 AND id = $2', [this.model, id]);
  }
  async destroy(id) {
    await pool.query('DELETE FROM mcp_oauth WHERE model = $1 AND id = $2', [this.model, id]);
  }
  async revokeByGrantId(grantId) {
    await pool.query('DELETE FROM mcp_oauth WHERE grant_id = $1', [grantId]);
  }
}
/** Made once and kept, so sign-ins survive a restart. */
async function keys() {
  const load = () => one(pool, `SELECT payload FROM mcp_oauth WHERE model = 'Keys' AND id = 'main'`);
  let row = await load();
  if (!row) {
    const jwk = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' });
    await pool.query(`INSERT INTO mcp_oauth (model, id, payload) VALUES ('Keys', 'main', $1) ON CONFLICT DO NOTHING`, [
      JSON.stringify({
        jwks: { keys: [{ ...jwk, use: 'sig', alg: 'RS256', kid: 'main' }] },
        cookies: [randomBytes(32).toString('hex')]
      })
    ]);
    row = await load();
  }
  return row.payload;
}

const registered = new Map();
/** Anyone may register an app, as the standard asks, so it is limited per address. */
export function limitRegistrations(ip) {
  const now = Date.now();
  if (registered.size > 5000) registered.clear();
  const list = (registered.get(ip) ?? []).filter(t => t > now - 3600e3);
  if (list.length >= 30) return false;
  registered.set(ip, [...list, now]);
  return true;
}

let current;
async function build(home) {
  const { jwks, cookies } = await keys();
  const policy = interactionPolicy.base();
  // Every connection is agreed to by hand, also when the browser is still signed in from the last one.
  policy
    .get('login')
    .checks.add(
      new interactionPolicy.Check('ask_every_time', 'A person has to agree', ctx =>
        ctx.oidc.result?.login ? interactionPolicy.Check.NO_NEED_TO_PROMPT : interactionPolicy.Check.REQUEST_PROMPT
      )
    );
  const server = { scope: SCOPE, audience: `${home}/api/mcp`, accessTokenTTL: HOUR, accessTokenFormat: 'opaque' };
  const provider = new Provider(home, {
    adapter: Store,
    jwks,
    cookies: { keys: cookies, names: { session: 'vn_mcp_session', interaction: 'vn_mcp_ask', resume: 'vn_mcp_back' } },
    scopes: ['openid', 'offline_access', SCOPE],
    responseTypes: ['code'],
    pkce: { required: () => true },
    // "native" also covers https addresses; it lets command-line tools use any port on the person's own computer.
    clientDefaults: {
      application_type: 'native',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code']
    },
    clientAuthMethods: ['none', 'client_secret_post', 'client_secret_basic'],
    routes: {
      authorization: '/api/mcp-auth/authorize',
      token: '/api/mcp-auth/token',
      registration: '/api/mcp-auth/register',
      revocation: '/api/mcp-auth/revoke',
      jwks: '/api/mcp-auth/jwks',
      userinfo: '/api/mcp-auth/me',
      end_session: '/api/mcp-auth/end'
    },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      revocation: { enabled: true },
      pushedAuthorizationRequests: { enabled: false },
      registration: { enabled: true, initialAccessToken: false },
      clientIdMetadataDocument: { enabled: true, ack: 'draft-03' },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => `${home}/api/mcp`,
        useGrantedResource: () => true,
        getResourceServerInfo: (_, wanted) => {
          if (wanted.replace(/\/$/, '') !== `${home}/api/mcp`) throw new errors.InvalidTarget();
          return server;
        }
      }
    },
    interactions: {
      policy,
      url(ctx, interaction) {
        // Somebody who must sign in to the admin first lands on the dashboard; this brings them back here.
        ctx.cookies.set('vn_mcp_return', interaction.uid, {
          httpOnly: false,
          path: '/admin',
          maxAge: 600e3,
          signed: false,
          sameSite: 'lax',
          overwrite: true
        });
        return `/admin/mcp/connect/${interaction.uid}`;
      }
    },
    findAccount: async (_, id) => ((await byUuid(id)) ? { accountId: id, claims: () => ({ sub: id }) } : undefined),
    // The connection decides how long access lasts, not the browser that agreed to it.
    expiresWithSession: () => false,
    issueRefreshToken: (_, client) => client.grantTypeAllowed('refresh_token'),
    ttl: {
      AccessToken: HOUR,
      AuthorizationCode: 60,
      Grant: 90 * DAY,
      IdToken: HOUR,
      Interaction: 600,
      RefreshToken: 90 * DAY,
      Session: HOUR
    },
    renderError: (ctx, out) => {
      ctx.type = 'html';
      ctx.body = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Không kết nối được</title><body style="font:16px/1.6 system-ui;max-width:34rem;margin:15vh auto;padding:0 1rem"><h1 style="font-size:1.5rem">Không kết nối được</h1><p>Hãy quay lại ứng dụng AI và thử kết nối lại từ đầu.</p><p style="color:#666">${String(out.error).replace(/[^\w ]/g, '')}</p>`;
    }
  });
  provider.proxy = true;
  provider.on('server_error', (_, e) => logError(e));
  return provider;
}
async function get() {
  const home = issuer();
  if (current?.home !== home) current = { home, provider: build(home) };
  try {
    return await current.provider;
  } catch (e) {
    current = null;
    throw e;
  }
}
/** The address people use is the configured one, whatever proxy the request came through. */
function dress(request) {
  const home = new URL(issuer());
  request.headers['x-forwarded-proto'] = home.protocol.slice(0, -1);
  request.headers['x-forwarded-host'] = home.host;
}
/** Each connection is its own account, so a browser that connected one app before starts afresh for the next. */
function forgetLast(request) {
  if (request.headers.cookie)
    request.headers.cookie = request.headers.cookie
      .split(/; */)
      .filter(c => !c.startsWith('vn_mcp_session'))
      .join('; ');
}
export async function serveOauth(request, response) {
  const provider = await get();
  dress(request);
  forgetLast(request);
  return provider.callback()(request, response);
}

/** Tells an AI app where to sign in (RFC 9728). */
export const resourceMetadata = () => ({
  resource: resource(),
  authorization_servers: [issuer()],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'EverShop'
});
export const challenge = extra =>
  `Bearer ${extra ? `error="${extra}", ` : ''}resource_metadata="${issuer()}/.well-known/oauth-protected-resource/api/mcp", scope="${SCOPE}"`;

/** The connection behind an access token, or null. */
export async function byAccessToken(value) {
  const provider = await get();
  const token = await provider.AccessToken.find(value);
  if (!token?.isValid || token.aud !== resource() || !token.scopes.has(SCOPE)) return null;
  return byUuid(token.accountId);
}

/** ---------- The consent screen ---------- */
async function asked(request, response) {
  dress(request);
  const provider = await get();
  try {
    const i = await provider.interactionDetails(request, response);
    return i.uid === request.params.uid ? { provider, interaction: i } : fail(410, 'CONNECT_EXPIRED');
  } catch {
    return fail(410, 'CONNECT_EXPIRED', 'Start again from the AI app');
  }
}
export async function consentDetails(request, response) {
  const {
    provider,
    interaction: { params }
  } = await asked(request, response);
  const client = await provider.Client.find(params.client_id);
  const to = new URL(params.redirect_uri);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(to.hostname);
  // A name is only what the app says about itself. Where the answer is sent is a fact.
  return {
    app: String(client?.clientName || 'AI').slice(0, 80),
    sendsTo: local ? null : to.protocol.startsWith('http') ? to.host : to.protocol.slice(0, -1)
  };
}
export async function consentAnswer(request, response, user) {
  const { provider, interaction } = await asked(request, response);
  const { client_id: clientId } = interaction.params;
  let result = { error: 'access_denied', error_description: 'The person said no' };
  if (request.body.approve === true) {
    const c = await createConnection(pool, user, {
      name: text(request.body.name, 'name', 100),
      role: checkRole(request.body.role, user),
      kind: 'oauth'
    });
    const grant = new provider.Grant({ accountId: c.uuid, clientId });
    grant.addOIDCScope(`openid offline_access ${SCOPE}`);
    grant.addResourceScope(resource(), SCOPE);
    const grantId = await grant.save();
    await pool.query('UPDATE mcp_connection SET grant_id = $2 WHERE connection_id = $1', [c.connection_id, grantId]);
    result = { login: { accountId: c.uuid, remember: false }, consent: { grantId } };
  }
  return { next: await provider.interactionResult(request, response, result, { mergeWithLastSubmission: false }) };
}
