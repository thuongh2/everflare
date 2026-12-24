import { mcpOn } from '../../../services/mcp/connections.js';
import { resourceMetadata } from '../../../services/mcp/oauth.js';

// Takes `next` so that EverShop does not go on to draw a page after this answer.
// eslint-disable-next-line no-unused-vars
export default (request, response, next) => {
  if (mcpOn()) response.json(resourceMetadata());
  else response.status(404).json({ error: 'not_found' });
};
