import { handler } from '../../../../vn-saas/dist/lib/core.js';
import { requireMember } from '../../../../vn-saas/dist/services/organizations.js';
import { saveSetup } from '../../services/board.js';

export default handler(async request =>
  saveSetup((await requireMember(request, ['owner', 'admin'])).org, request.body)
);
