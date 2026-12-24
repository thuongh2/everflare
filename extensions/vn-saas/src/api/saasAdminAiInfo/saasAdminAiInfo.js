import { handler } from '../../lib/core.js';
import { usage } from '../../services/ai/chat.js';
import { knownModels } from '../../services/ai/model.js';

export default handler(async () => ({ models: knownModels(), usage: await usage() }));
