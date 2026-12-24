import { error } from '@evershop/evershop/lib/log';
import { HttpError } from '../../lib/core.js';
import { stopAds } from '../../services/legal/ads.js';

/** Mail programs post here with one click and no JSON. The address itself is the secret, so any body is fine. */
// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  try {
    response.status(200).json({ data: await stopAds(request.params.id, request) });
  } catch (e) {
    if (!(e instanceof HttpError)) error(e);
    response.status(e.status ?? 500).json({
      error: {
        status: e.status ?? 500,
        code: e.code ?? 'INTERNAL_ERROR',
        message: e.status ? e.message : 'Internal error'
      }
    });
  }
};
