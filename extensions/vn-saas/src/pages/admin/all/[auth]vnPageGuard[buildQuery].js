import { setContextValue } from '@evershop/evershop/graphql/services';
import { buildUrl } from '@evershop/evershop/lib/router';
import { firstPage, pageOpen } from '../../../services/access.js';
import { accessOf } from '../../../services/admin.js';
import { guardData } from '../../../services/guardData.js';

/** Opens an admin page only for a role that includes it. The menu hides the others, but an address can be typed. */
export default async (request, response, next) => {
  try {
    await guardData(request);
    const user = request.locals?.user;
    if (user) {
      const access = await accessOf(user.roles);
      setContextValue(request, 'vnAccess', access);
      const id = request.currentRoute.id;
      if (!pageOpen(access, id)) {
        response.redirect(302, buildUrl(id === 'dashboard' ? firstPage(access) : 'saasNoAccess'));
        return;
      }
    }
    next();
  } catch (e) {
    next(e);
  }
};
