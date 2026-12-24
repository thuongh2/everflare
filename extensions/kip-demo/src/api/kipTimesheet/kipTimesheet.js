import { handler } from '../../../../vn-saas/dist/lib/core.js';
import { requireMember } from '../../../../vn-saas/dist/services/organizations.js';
import { timesheet } from '../../services/board.js';

export default handler(async request =>
  timesheet((await requireMember(request, ['owner', 'admin'])).org, request.query)
);
