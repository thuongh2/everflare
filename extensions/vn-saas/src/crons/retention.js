import { forgetOldChats } from '../services/ai/chat.js';
import { forgetOldMcp } from '../services/mcp/server.js';
import { forgetOldRuns } from '../services/flow/admin.js';
import { forgetOldMessages } from '../services/notify/index.js';
import { forgetOldAds } from '../services/legal/ads.js';
import { forgetOldLogins } from '../services/legal/logins.js';
import { finishRetained } from '../services/privacy.js';

export default async () => {
  await forgetOldChats();
  await forgetOldMessages();
  await forgetOldMcp();
  await forgetOldRuns();
  await forgetOldLogins();
  await forgetOldAds();
  await finishRetained();
};
