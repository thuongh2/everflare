import { setContextValue } from '@evershop/evershop/graphql/services';

export default request => {
  setContextValue(request, 'pageInfo', {
    title: 'Google and Facebook login',
    description: 'Google and Facebook login'
  });
};
