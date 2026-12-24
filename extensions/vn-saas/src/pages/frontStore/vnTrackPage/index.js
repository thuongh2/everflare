import { setContextValue } from '@evershop/evershop/graphql/services';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';

export default (request, response, next) => {
  // The address of this page identifies an order, so it must not reach the gateway or a search engine.
  response.set('Referrer-Policy', 'no-referrer');
  response.set('X-Robots-Tag', 'noindex');
  setContextValue(request, 'pageInfo', {
    title: translate('Follow your order'),
    description: translate('Follow your order')
  });
  next();
};
