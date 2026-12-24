import { publicPolicies, publicPolicy, termsVersion } from '../../../services/legal/policies.js';
import { shop } from '../../../services/legal/shop.js';

const out = p => p && { ...p, publishedAt: p.publishedAt.toISOString() };
export default {
  Query: {
    vnShopOwner: () => shop(),
    vnPolicies: async () => (await publicPolicies()).map(out),
    vnPolicy: async (_, { slug }) => out(await publicPolicy(slug)),
    vnTermsVersion: () => termsVersion()
  }
};
