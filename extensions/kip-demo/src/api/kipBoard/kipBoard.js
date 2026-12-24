import { handler } from '../../../../vn-saas/dist/lib/core.js';
import { requireMember } from '../../../../vn-saas/dist/services/organizations.js';
import { board } from '../../services/board.js';

export default handler(async request => {
  const { org } = await requireMember(request);
  return board(org, request.query, org.role);
});
