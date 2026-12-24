import { handler } from '../../lib/core.js';
import { board } from '../../services/warehouse.js';

export default handler(request => board(request.query.step));
