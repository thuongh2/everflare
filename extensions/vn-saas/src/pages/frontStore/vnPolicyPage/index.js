import { setContextValue } from '@evershop/evershop/graphql/services';
import { publicPolicy } from '../../../services/legal/policies.js';

export default async (request, response, next) => {
  try {
    const p = await publicPolicy(request.params.slug);
    if (!p) response.status(404);
    else setContextValue(request, 'pageInfo', { title: p.title, description: p.title });
    setContextValue(request, 'vnSlug', request.params.slug);
    next();
  } catch (e) {
    next(e);
  }
};
