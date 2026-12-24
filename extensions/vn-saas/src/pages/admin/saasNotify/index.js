import { setContextValue } from '@evershop/evershop/graphql/services';

export default request => {
  setContextValue(request, 'pageInfo', { title: 'Notifications', description: 'Notifications' });
};
