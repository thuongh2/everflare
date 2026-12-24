import { setContextValue } from '@evershop/evershop/graphql/services';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';

export default request => {
  setContextValue(request, 'pageInfo', { title: translate('Pricing'), description: translate('Pricing') });
};
