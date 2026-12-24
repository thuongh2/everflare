import { handler } from '../../lib/core.js';
import { saveConfig } from '../../services/config.js';

export default handler(request => saveConfig(request.body));
