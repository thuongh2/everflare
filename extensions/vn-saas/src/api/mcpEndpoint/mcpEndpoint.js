import { error as logError } from '@evershop/evershop/lib/log';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { byKey, mcpOn } from '../../services/mcp/connections.js';
import { byAccessToken, challenge } from '../../services/mcp/oauth.js';
import { mcpHandler } from '../../services/mcp/server.js';

const serve = toNodeHandler(mcpHandler);

/** Where Claude, Codex and other AI apps connect. Signed in with a key made in the admin (evk_...) or with OAuth. */
// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  try {
    if (!mcpOn()) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    const value = /^Bearer (\S{1,500})$/i.exec(request.headers.authorization ?? '')?.[1];
    const connection = value ? await (value.startsWith('evk_') ? byKey(value) : byAccessToken(value)) : null;
    if (!connection) {
      response
        .status(401)
        .set('WWW-Authenticate', challenge(value && 'invalid_token'))
        .json({ error: value ? 'invalid_token' : 'unauthorized' });
      return;
    }
    request.auth = { token: 'hidden', clientId: connection.name, scopes: ['mcp'], extra: { connection } };
    await serve(request, response);
  } catch (e) {
    logError(e);
    if (!response.headersSent) response.status(500).json({ error: 'server_error' });
  }
};
