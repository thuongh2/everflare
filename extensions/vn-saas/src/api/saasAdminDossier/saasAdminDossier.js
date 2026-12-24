import { handler } from '../../lib/core.js';
import { dossier } from '../../services/legal/duties.js';

export default handler(() => dossier());
