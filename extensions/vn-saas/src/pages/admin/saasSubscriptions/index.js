import { setContextValue } from '@evershop/evershop/graphql/services';

export default request => {
  setContextValue(request, 'pageInfo', {
    title: 'Subscriptions and invoices',
    description: 'Subscriptions and invoices'
  });
};
