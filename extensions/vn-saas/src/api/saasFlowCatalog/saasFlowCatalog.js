import { handler } from '../../lib/core.js';
import { catalog } from '../../services/flow/admin.js';

export default handler(() => catalog());
