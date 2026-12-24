import { setContextValue } from '@evershop/evershop/graphql/services';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';

export default (request, response) => {
  response.set({ 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
  setContextValue(request, 'pageInfo', {
    title: translate('Choose your password'),
    description: translate('Choose your password')
  });
};
