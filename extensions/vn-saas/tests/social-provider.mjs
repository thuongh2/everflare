import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

/** Plays Google (OpenID Connect) and Facebook (OAuth 2). `person` is who signs in next; `bad` breaks one thing. */
export async function fakeProvider(port = 0, host = '127.0.0.1', publicUrl) {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const other = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const state = {
    person: { sub: 'g-1', email: 'lan@gmail.test', email_verified: true, name: 'Lan' },
    bad: null,
    codes: new Map(),
    seen: []
  };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, state.url);
    const q = url.searchParams;
    const body = new URLSearchParams(raw);
    const json = (code, data) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (url.pathname === '/.well-known/openid-configuration')
      return json(200, {
        issuer: state.url,
        authorization_endpoint: `${state.url}/auth`,
        token_endpoint: `${state.url}/token`,
        jwks_uri: `${state.url}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256']
      });
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] });
    if (url.pathname === '/auth' || url.pathname.endsWith('/dialog/oauth')) {
      state.seen.push(Object.fromEntries(q));
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('state', q.get('state'));
      if (state.bad === 'deny') back.searchParams.set('error', 'access_denied');
      else {
        const code = Math.random().toString(36).slice(2);
        state.codes.set(code, { nonce: q.get('nonce'), challenge: q.get('code_challenge'), person: state.person });
        back.searchParams.set('code', code);
      }
      res.writeHead(302, { location: back.href });
      return res.end();
    }
    if (url.pathname === '/token' || url.pathname.endsWith('/oauth/access_token')) {
      const c = state.codes.get(body.get('code'));
      state.codes.delete(body.get('code'));
      if (!c) return json(400, { error: 'invalid_grant' });
      state.verifier = body.get('code_verifier');
      if (url.pathname !== '/token')
        return json(200, { access_token: `fb-${c.person.id}`, token_type: 'bearer', expires_in: 5000 });
      const jwt = await new SignJWT({ ...c.person, nonce: state.bad === 'nonce' ? 'x' : c.nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(state.url)
        .setAudience(state.bad === 'audience' ? 'someone-else' : body.get('client_id'))
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(state.bad === 'signature' ? other.privateKey : privateKey);
      return json(200, { access_token: 'g', token_type: 'Bearer', expires_in: 3600, id_token: jwt });
    }
    if (url.pathname.endsWith('/me')) {
      state.proof = q.get('appsecret_proof');
      return json(200, state.person);
    }
    return json(404, {});
  });
  await new Promise(r => server.listen(port, host, r));
  state.url = publicUrl ?? `http://127.0.0.1:${server.address().port}`;
  return Object.assign(state, {
    close: () =>
      new Promise(r => {
        server.closeAllConnections();
        server.close(r);
      })
  });
}
