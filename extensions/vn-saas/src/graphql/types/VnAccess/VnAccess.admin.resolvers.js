import { buildUrl } from '@evershop/evershop/lib/router';
import { closedPages, mayUseFiles } from '../../../services/access.js';

/** Pages with an id in their address have no fixed one to hide. */
const address = id => {
  try {
    return [buildUrl(id)];
  } catch {
    return [];
  }
};
export default {
  Query: {
    vnClosedPages: (_, __, { vnAccess: access }) =>
      access ? [...closedPages(access).flatMap(address), ...(mayUseFiles(access) ? [] : ['#'])] : []
  }
};
