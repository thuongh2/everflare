import { handler } from '../../lib/core.js';
import { readConfig } from '../../services/config.js';

export default handler(() => readConfig());
