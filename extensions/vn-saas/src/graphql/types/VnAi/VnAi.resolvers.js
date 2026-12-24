import { settings } from '../../../lib/core.js';
import { aiReady } from '../../../services/ai/model.js';

export default {
  Query: {
    vnAiEnabled: (_, { kind }) =>
      kind === 'admin'
        ? settings().aiAdminEnabled
        : settings().aiShopEnabled && settings().aiShopDailyLimit > 0 && aiReady()
  }
};
