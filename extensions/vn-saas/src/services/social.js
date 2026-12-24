import { addConsent } from './legal/consent.js';
import { logLogin } from './legal/logins.js';
import { termsVersion } from './legal/policies.js';
import { createHmac } from 'node:crypto';
import { createCustomer, getCustomerByEmail } from '@evershop/evershop/customer/services';
import * as client from 'openid-client';
import { fail, one, pool } from '../lib/core.js';
import { credential } from './config.js';

const GRAPH = 'v27.0';
const STARTED_FOR = 10 * 60e3;
/** openid-client does the protocol: state, nonce, PKCE, the code exchange and the checks on Google's signed token. */
const PROVIDERS = {
  google: { id: 'googleClientId', secret: 'googleClientSecret', scope: 'openid email profile' },
  facebook: { id: 'facebookAppId', secret: 'facebookAppSecret', scope: 'public_profile email' }
};
export const socialReady = p => Boolean(credential(PROVIDERS[p].id) && credential(PROVIDERS[p].secret));
export const socialLogins = () => Object.keys(PROVIDERS).filter(socialReady);

const cache = new Map();
async function configOf(provider) {
  if (!socialReady(provider)) fail(404, 'NOT_CONFIGURED');
  const id = credential(PROVIDERS[provider].id);
  const secret = credential(PROVIDERS[provider].secret);
  const known = cache.get(provider);
  if (known?.id === id && known.secret === secret && known.until > Date.now()) return known.config;
  // The two addresses are changed only for tests.
  const base =
    provider === 'google'
      ? process.env.OAUTH_GOOGLE_ISSUER || 'https://accounts.google.com'
      : process.env.OAUTH_FACEBOOK_URL;
  const execute = base?.startsWith('http:') ? [client.allowInsecureRequests] : [];
  let config;
  if (provider === 'google')
    config = await client.discovery(new URL(base), id, secret, undefined, {
      execute: [...execute, client.enableNonRepudiationChecks]
    });
  else {
    config = new client.Configuration(
      {
        issuer: base || 'https://www.facebook.com',
        authorization_endpoint: `${base || 'https://www.facebook.com'}/${GRAPH}/dialog/oauth`,
        token_endpoint: `${base || 'https://graph.facebook.com'}/${GRAPH}/oauth/access_token`
      },
      id,
      secret
    );
    execute.forEach(f => f(config));
  }
  cache.set(provider, { id, secret, config, until: Date.now() + 3600e3 });
  return config;
}

/** Only pages of this shop. */
export const safePath = path =>
  typeof path === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(path) && path.length <= 500 && !path.startsWith('/oauth/')
    ? path
    : '/';

/** Where to send the visitor, and what to keep in their session until they come back. */
export async function startSocial(provider, callback, redirect) {
  const config = await configOf(provider);
  const flow = { provider, callback, redirect: safePath(redirect), state: client.randomState(), at: Date.now() };
  const parameters = { redirect_uri: callback, scope: PROVIDERS[provider].scope, state: flow.state };
  if (provider === 'google') {
    flow.nonce = client.randomNonce();
    flow.verifier = client.randomPKCECodeVerifier();
    Object.assign(parameters, {
      nonce: flow.nonce,
      code_challenge: await client.calculatePKCECodeChallenge(flow.verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account'
    });
  } else parameters.auth_type = 'rerequest'; // asks again for an email that was refused before
  return { url: client.buildAuthorizationUrl(config, parameters).href, flow };
}

/** Who came back: { subject, email, name }. Throws when anything does not match what was started. */
export async function finishSocial(flow, provider, query) {
  if (!flow || flow.provider !== provider || Date.now() - flow.at > STARTED_FOR) fail(400, 'expired');
  const config = await configOf(provider);
  const here = new URL(flow.callback);
  here.search = query;
  const tokens = await client.authorizationCodeGrant(config, here, {
    expectedState: flow.state,
    ...(provider === 'google'
      ? { expectedNonce: flow.nonce, pkceCodeVerifier: flow.verifier, idTokenExpected: true }
      : {})
  });
  if (provider === 'google') {
    const c = tokens.claims();
    return { provider, subject: c.sub, email: c.email_verified === true ? c.email : null, name: c.name };
  }
  const me = new URL(`${process.env.OAUTH_FACEBOOK_URL || 'https://graph.facebook.com'}/${GRAPH}/me`);
  me.search = new URLSearchParams({
    fields: 'id,name,email',
    appsecret_proof: createHmac('sha256', credential('facebookAppSecret')).update(tokens.access_token).digest('hex')
  });
  const response = await client.fetchProtectedResource(config, tokens.access_token, me, 'GET');
  const person = await response.json();
  if (!person?.id) throw new Error('Facebook returned no profile');
  return { provider, subject: String(person.id), email: person.email || null, name: person.name };
}

const link = (customerId, { provider, subject }) =>
  pool.query(
    'INSERT INTO customer_identity (provider, subject, customer_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
    [provider, subject, customerId]
  );

/**
 * The customer to sign in. An email that already has an account is not taken over: EverShop does not check emails at sign-up,
 * so somebody else may have made that account. Its owner signs in the usual way once, then the two are linked.
 */
export async function customerFor(person, request) {
  const known = await one(
    pool,
    `SELECT c.customer_id, c.status FROM customer_identity i JOIN customer c USING (customer_id) WHERE i.provider = $1 AND i.subject = $2`,
    [person.provider, person.subject]
  );
  if (known) return known.status === 1 ? known.customer_id : fail(403, 'disabled');
  if (!person.email) fail(400, 'noemail');
  const email = person.email.toLowerCase();
  if (await getCustomerByEmail(email)) fail(409, 'exists');
  const made = await createCustomer(
    { email, full_name: String(person.name || email.split('@')[0]).slice(0, 200), status: 1 },
    { allowNoPassword: true }
  );
  await link(made.customer_id, person);
  // The page says that going on with Google or Facebook means agreeing to the terms.
  const version = await termsVersion();
  if (version)
    await addConsent(
      { purpose: 'terms', granted: true, version, source: person.provider, customerId: made.customer_id, email },
      request
    );
  await logLogin(
    { kind: 'customer', event: 'register', method: person.provider, id: made.customer_id, email },
    request
  );
  return made.customer_id;
}
/** After a normal sign-in: link the account that was waiting, when it has the same email. */
export async function linkWaiting(customerId, person) {
  if (!person || Date.now() - person.at > STARTED_FOR) return false;
  const c = await one(pool, 'SELECT 1 FROM customer WHERE customer_id = $1 AND lower(email) = lower($2)', [
    customerId,
    person.email
  ]);
  if (c) await link(customerId, person);
  return Boolean(c);
}
