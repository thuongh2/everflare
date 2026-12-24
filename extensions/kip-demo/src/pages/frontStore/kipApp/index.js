import { setContextValue } from '@evershop/evershop/graphql/services';

export default (request, response, next) => {
  if (!request.isCustomerLoggedIn()) {
    response.redirect('/account/login?redirect=/kip');
    return;
  }
  response.set('X-Robots-Tag', 'noindex');
  setContextValue(request, 'pageInfo', { title: 'Bảng ca', description: 'Bảng ca của quán' });
  next();
};
