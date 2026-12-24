import { setContextValue } from '@evershop/evershop/graphql/services';

export default request => {
  setContextValue(request, 'pageInfo', { title: 'Customer requests', description: 'Customer requests' });
};
