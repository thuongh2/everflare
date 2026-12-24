import { handler } from '../../lib/core.js';
import { listConnections, mcpOn, roleName, rolesUnder, staff } from '../../services/mcp/connections.js';
import { resource } from '../../services/mcp/oauth.js';
import { listApprovals, listCalls } from '../../services/mcp/server.js';

export default handler(async request => {
  const user = staff(request);
  const [connections, approvals, calls] = await Promise.all([
    listConnections(user),
    listApprovals(user),
    listCalls(user)
  ]);
  return {
    enabled: mcpOn(),
    url: resource(),
    me: user.email,
    owner: user.roles === '*',
    role: roleName(user.roles),
    roles: rolesUnder(user.roles),
    connections,
    approvals,
    calls
  };
});
