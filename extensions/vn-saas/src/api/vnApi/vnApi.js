import { fail, handler, HttpError } from '../../lib/core.js';
import { note, whoCalls } from '../../services/api/keys.js';
import { openapi } from '../../services/api/openapi.js';
import { find } from '../../services/api/operations.js';
import { origin } from '../../services/legal/consent.js';

/** The one door for partners: who asks, what the key allows, then the work. Everything it can do is listed in services/api/operations.js. */
const work = handler(async request => {
  const key = await whoCalls(request);
  request.locals.apiKey = key;
  const stop = (...e) => {
    request.locals.apiCode = e[1];
    return fail(...e);
  };
  const { operation, params, methods } = find(
    request.method,
    request.originalUrl
      .split('?')[0]
      .replace(/^\/api\/v1/, '')
      .replace(/\/$/, '')
  );
  if (!operation)
    return methods.length
      ? stop(405, 'METHOD_NOT_ALLOWED', `Use ${methods.join(' or ')}`)
      : stop(404, 'NOT_FOUND', 'There is no such address, see /docs/api');
  if (!key.scopes.includes(operation.scope)) stop(403, 'SCOPE_MISSING', `This key does not have ${operation.scope}`);
  try {
    return await operation.run({ params, query: request.query, body: request.body ?? {}, by: `API ${key.name}` });
  } catch (e) {
    request.locals.apiCode = e instanceof HttpError ? e.code : 'INTERNAL_ERROR';
    throw e;
  }
});
export default (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  if (request.method === 'GET' && request.params.rest === 'openapi.json') {
    response.status(200).json(openapi());
    return undefined;
  }
  response.on('finish', () => {
    const { apiKey, apiCode } = request.locals;
    if (apiKey)
      note(apiKey, {
        method: request.method,
        path: request.originalUrl.split('?')[0],
        status: response.statusCode,
        code: apiCode,
        ip: origin(request).ip
      });
  });
  return work(request, response, next);
};
