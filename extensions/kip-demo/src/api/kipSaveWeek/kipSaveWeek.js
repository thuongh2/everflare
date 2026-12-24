import { handler } from '../../../../vn-saas/dist/lib/core.js';
import { requireMember } from '../../../../vn-saas/dist/services/organizations.js';
import { saveWeek } from '../../services/board.js';

export default handler(async request => saveWeek((await requireMember(request, ['owner', 'admin'])).org, request.body));
