import { HttpError } from '../../lib/core.js';

/** Tools call the store's own API as the person who is chatting, so EverShop's permission checks, validation and audit log all apply. */
export function storeApi(cookie, token) {
  return async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api${path}`, {
      method,
      signal: AbortSignal.timeout(30e3),
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : { cookie: cookie ?? '' }),
        'content-type': 'application/json'
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const out = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new HttpError(response.status, 'STORE_API', out.error?.message || `The store answered ${response.status}`);
    return out.data;
  };
}
export const vnd = n => `${Number(n).toLocaleString('vi-VN')} ₫`;
/**
 * What a tool returns. `text` goes to the model. `title`, `cards` and `link` are drawn by the chat from real data,
 * so what a person sees does not depend on how the model words it. `changed` marks a write.
 */
export const result = (data, view = {}) => ({
  content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }],
  details: view
});
export const stop = message => {
  throw new Error(message);
};
