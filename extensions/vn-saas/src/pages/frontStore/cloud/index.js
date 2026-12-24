import { setContextValue } from '@evershop/evershop/graphql/services';

/** A page to show, for a company that does not exist: closed unless someone asks for it. */
const open = ['VN_CLOUD_PAGE', 'VN_DEMO'].some(k => process.env[k] === 'true');

export default (request, response, next) => {
  if (!open) {
    response.status(404);
    next();
    return;
  }
  response.set('X-Robots-Tag', 'noindex');
  setContextValue(request, 'pageInfo', {
    title: 'Trạm Mây: thuê cloud server, hosting và email doanh nghiệp',
    description: 'Tự chọn CPU, RAM, SSD và xem giá ngay. Cloud server, cloud hosting, email theo tên miền riêng.'
  });
  next();
};
