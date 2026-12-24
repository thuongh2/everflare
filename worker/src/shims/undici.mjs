// Workers cannot reach private networks and choose their own connections, so the guarded agents have nothing to do here.
export class Agent {
  close() {
    return Promise.resolve();
  }
  destroy() {
    return Promise.resolve();
  }
}
export const buildConnector = () => () => {};
export const fetch = (url, { dispatcher, ...init } = {}) => globalThis.fetch(url, init);
export const Headers = globalThis.Headers,
  Response = globalThis.Response,
  Request = globalThis.Request,
  FormData = globalThis.FormData;
export const setGlobalDispatcher = () => {},
  getGlobalDispatcher = () => new Agent();
export default { Agent, buildConnector, fetch };
