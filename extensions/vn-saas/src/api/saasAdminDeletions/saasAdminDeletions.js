import { handler } from '../../lib/core.js';
import { listDeletions } from '../../services/privacy.js';

export default handler(() => listDeletions());
