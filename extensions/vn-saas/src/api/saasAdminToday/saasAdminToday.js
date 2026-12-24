import { handler } from '../../lib/core.js';
import { today } from '../../services/today.js';

export default handler(request => today(request.query.range, request.locals.context.vnAccess));
