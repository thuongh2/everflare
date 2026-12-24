import { setContextValue } from '@evershop/evershop/graphql/services';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';

export default (request, response, next) => {
  if (!request.isCustomerLoggedIn()) {
    response.redirect('/account/login?redirect=/account/organization');
    return;
  }
  setContextValue(request, 'pageInfo', { title: translate('Organization'), description: translate('Organization') });
  next();
};
