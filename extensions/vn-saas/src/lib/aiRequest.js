import { error as logError } from '@evershop/evershop/lib/log';
import { getSettingSync } from '@evershop/evershop/setting/services';
import { ownerOf } from '../services/ai/chat.js';
import { one, pool, fail, HttpError, settings } from './core.js';

/** Who is talking, taken from the session and never from the request body. */
export function adminChat(request) {
  if (!settings().aiAdminEnabled) fail(403, 'AI_OFF', 'The assistant is switched off');
  const user = request.getCurrentUser();
  return { kind: 'admin', user, roles: user.roles, cookie: request.headers.cookie, page: request.body?.page };
}
export async function shopChat(request) {
  if (!settings().aiShopEnabled) fail(404, 'AI_OFF', 'The assistant is switched off');
  const session = request.locals?.sessionID ?? request.sessionID;
  if (!session || !request.headers.cookie) fail(400, 'SESSION_REQUIRED', 'Reload the page and try again');
  return {
    kind: 'shop',
    owner: ownerOf(session),
    customer: request.getCurrentCustomer?.() ?? null,
    cookie: request.headers.cookie,
    ip: request.ip,
    storeName: getSettingSync('storeName', '')
  };
}
/** Turn "/admin/order/edit/<id>" into something the model can use. */
async function describePage(path) {
  const [, kind, id] = /^\/admin\/(order|products)\/edit\/([0-9a-f-]{36})/.exec(path ?? '') ?? [];
  if (kind === 'order') {
    const o = await one(pool, 'SELECT order_number FROM "order" WHERE uuid = $1', [id]);
    return o && `đơn hàng #${o.order_number}`;
  }
  if (kind === 'products') {
    const p = await one(
      pool,
      'SELECT p.sku, d.name FROM product p JOIN product_description d ON d.product_description_product_id = p.product_id WHERE p.uuid = $1',
      [id]
    );
    return p && `sản phẩm ${p.name}, SKU ${p.sku}`;
  }
  return undefined;
}

/** Server-sent events. `prepare` checks everything first; only then does the stream start. */
export const streaming = prepare => async (request, response, next) => {
  try {
    if (!request.is('application/json')) fail(415, 'JSON_REQUIRED', 'Send Content-Type: application/json');
    if (request.body.page) request.body.page = await describePage(String(request.body.page));
    const run = await prepare(request);
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no'
    });
    const stop = new AbortController();
    response.on('close', () => stop.abort());
    const emit = event => {
      if (!response.writableEnded && !response.destroyed) response.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const beat = setInterval(() => {
      if (!response.destroyed) response.write(': still here\n\n');
    }, 15e3);
    try {
      await run(emit, stop.signal);
    } catch (e) {
      logError(e);
      emit({ type: 'error', code: 'INTERNAL_ERROR', message: '' });
    }
    clearInterval(beat);
    response.end();
  } catch (e) {
    if (!(e instanceof HttpError)) logError(e);
    const status = e instanceof HttpError ? e.status : 500;
    response.status(status).json({
      error: {
        status,
        code: e instanceof HttpError ? e.code : 'INTERNAL_ERROR',
        message: status === 500 ? 'Internal error' : e.message
      }
    });
  }
};
