import { setContextValue } from '@evershop/evershop/graphql/services';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';

export default (request, response, next) => {
  if (!request.isCustomerLoggedIn()) {
    response.redirect('/account/login?redirect=/account/privacy');
    return;
  }
  setContextValue(request, 'pageInfo', { title: translate('Privacy'), description: translate('Privacy') });
  next();
};
