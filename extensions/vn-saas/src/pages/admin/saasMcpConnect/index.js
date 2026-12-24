import { setContextValue } from '@evershop/evershop/graphql/services';

export default request => {
  setContextValue(request, 'pageInfo', { title: 'Connect an AI app', description: 'Connect an AI app' });
};
