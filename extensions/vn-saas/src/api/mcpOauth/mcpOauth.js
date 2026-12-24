import { error as logError } from '@evershop/evershop/lib/log';
import { mcpOn } from '../../services/mcp/connections.js';
import { limitRegistrations, serveOauth } from '../../services/mcp/oauth.js';

/** The body is left unread: oidc-provider reads it itself. */
// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  try {
    if (!mcpOn()) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    if (request.params.rest === 'register' && !limitRegistrations(request.ip)) {
      response.status(429).json({ error: 'too_many_requests' });
      return;
    }
    await serveOauth(request, response);
  } catch (e) {
    logError(e);
    if (!response.headersSent) response.status(500).json({ error: 'server_error' });
  }
};
