import { setContextValue } from '@evershop/evershop/graphql/services';

export default request => {
  setContextValue(request, 'pageInfo', { title: 'Subscriptions and data', description: 'Subscriptions and data' });
};
