import { AsyncLocalStorage } from 'node:async_hooks';
/** What belongs to one request: a Worker may not share a database connection between requests. */
export const scope = new AsyncLocalStorage();
export const here = () =>
  scope.getStore() ??
  (() => {
    throw new Error('Used outside a request');
  })();
/** Tables that change without anything to do afterwards: a visit, a basket, "I asked the gateway again". */
const QUIET = new Set([
  'session',
  'cart',
  'cart_item',
  'cart_address',
  'vn_login_log',
  'vn_consent',
  'vn_api_key',
  'vn_api_call',
  'vn_role',
  'vn_staff_link'
]);
const WRITE =
  /\binsert\s+into\s+"?(\w+)|\bupdate\s+(?:only\s+)?"?(\w+)"?\s+(?:(?:as\s+)?(?!set\b)\w+\s+)?set\b|\bdelete\s+from\s+"?(\w+)|\b(notify_add|flow_add)\s*\(/gi;
/** Notes that this request changed something, so that the timed jobs look at it. */
export function watch(query, s) {
  if (s.wrote) return;
  const sql = typeof query === 'string' ? query : (query?.text ?? '');
  for (const [, a, b, c, d] of sql.matchAll(WRITE))
    if (d || !(QUIET.has(a ?? b ?? c) || b === 'saas_payment_link')) {
      s.wrote = true;
      return;
    }
}
/** Remembers work that was started, whether or not anyone waits for it. */
export function keep(promise, s = here()) {
  const p = Promise.resolve(promise)
    .catch(() => {})
    .finally(() => s.open.delete(p));
  (s.open ??= new Set()).add(p);
  return promise;
}
/** Resolves when nothing started in this request is still running. A connection that is never given back stops counting after 25 s. */
export async function settled(s) {
  const end = Date.now() + 25000;
  while (s.open?.size && Date.now() < end) {
    await Promise.race([
      Promise.all(s.open),
      new Promise(r => {
        setTimeout(r, 1000);
      })
    ]);
    await new Promise(r => {
      setTimeout(r, 0);
    });
  }
}
