import { socialLogins } from '../../../services/social.js';

export default { Query: { vnSocialLogins: () => socialLogins() } };
