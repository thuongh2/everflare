import { handler } from '../../lib/core.js';
import { requireMember, setMember } from '../../services/organizations.js';

export default handler(async request => {
  const { org, customer } = await requireMember(request);
  return setMember(org, customer, request.params.member, request.body.role ?? '');
});
