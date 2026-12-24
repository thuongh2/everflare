import { handler } from '../../lib/core.js';
import { moves } from '../../services/warehouse.js';

export default handler(() => moves());
