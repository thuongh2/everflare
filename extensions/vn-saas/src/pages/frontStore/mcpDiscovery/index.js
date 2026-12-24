import { mcpOn } from '../../../services/mcp/connections.js';
import { serveOauth } from '../../../services/mcp/oauth.js';

export default async (request, response, next) => {
  try {
    if (!mcpOn()) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    await serveOauth(request, response);
  } catch (e) {
    next(e);
  }
};
