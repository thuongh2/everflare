import { handler } from '../../lib/core.js';
import { demoAnswer } from '../../services/demo.js';

export default handler(request => demoAnswer(request.params.ref, request.body));
