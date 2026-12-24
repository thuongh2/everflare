import { error as logError } from '@evershop/evershop/lib/log';
import { fail, HttpError } from '../../../lib/core.js';
import { mcpOn, rolesUnder } from '../../../services/mcp/connections.js';
import { consentAnswer, consentDetails } from '../../../services/mcp/oauth.js';

/** Under the consent page's own address, because the browser sends the sign-in cookie only there. */
// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  try {
    const user = request.getCurrentUser();
    if (!user) fail(401, 'NOT_AUTHORIZED');
    if (!mcpOn()) fail(404, 'MCP_OFF');
    let data;
    if (request.method === 'POST') {
      if (!request.is('application/json')) fail(415, 'JSON_REQUIRED');
      data = await consentAnswer(request, response, user);
    } else data = { ...(await consentDetails(request, response)), email: user.email, roles: rolesUnder(user.roles) };
    response.json({ data });
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) logError(e);
    response
      .status(known ? e.status : 500)
      .json({ error: { code: known ? e.code : 'INTERNAL_ERROR', message: known ? e.message : 'Internal error' } });
  }
};
