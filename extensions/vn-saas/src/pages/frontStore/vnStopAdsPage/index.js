import { setContextValue } from '@evershop/evershop/graphql/services';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';

export default (request, response, next) => {
  response.set('Referrer-Policy', 'no-referrer');
  response.set('X-Robots-Tag', 'noindex');
  setContextValue(request, 'pageInfo', {
    title: translate('Stop advertising emails'),
    description: translate('Stop advertising emails')
  });
  next();
};
