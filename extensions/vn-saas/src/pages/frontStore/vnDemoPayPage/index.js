import { setContextValue } from '@evershop/evershop/graphql/services';
import { demoOn } from '../../../services/demo.js';

export default (request, response, next) => {
  if (!demoOn) response.status(404);
  response.set('X-Robots-Tag', 'noindex');
  setContextValue(request, 'pageInfo', { title: 'Cổng thanh toán thử', description: 'Cổng thanh toán thử' });
  next();
};
