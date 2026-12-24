import { handler } from '../../lib/core.js';
import { demoBill } from '../../services/demo.js';

export default handler(request => demoBill(request.params.ref));
