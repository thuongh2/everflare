// Starts the store once per Worker instance: the same steps as `evershop start`, without migrations, port and child processes.
import http from 'node:http';
import { createApp } from '@core/bin/lib/app.js';
import { getEnabledExtensions } from '@core/bin/extension/index.js';
import { loadBootstrapScript } from '@core/bin/lib/bootstrap/bootstrap.js';
import { getCoreModules } from '@core/bin/lib/loadModules.js';
import { lockAddressRegistry } from '@core/lib/address/formats.js';
import { lockHooks } from '@core/lib/util/hookable.js';
import { addProcessor, lockRegistry } from '@core/lib/util/registry.js';
import { lockCarrierRegistry } from '@core/modules/oms/services/carrier/registry.js';
import { refreshSetting } from '@core/modules/setting/services/setting.js';
import { r2 } from './r2.mjs';
import config from './shims/config.mjs';

let ready,
  readAt = 0;
export const modules = () => [...getCoreModules(), ...getEnabledExtensions()];
async function start() {
  // The key may have come after this module was read (setup.mjs).
  config.system = { ...config.system, session: { ...config.system?.session, cookieSecret: process.env.COOKIE_SECRET } };
  const app = createApp();
  for (const m of modules()) await loadBootstrapScript(m, { command: 'start', env: 'production', process: 'main' });
  for (const [name, value] of Object.entries(r2))
    addProcessor(name, v => (process.env.MEDIA_BUCKET === 'off' ? v : value), 99);
  lockHooks();
  lockRegistry();
  lockCarrierRegistry();
  lockAddressRegistry();
  readAt = Date.now();
  http.createServer(app).listen(8080);
}
export async function boot() {
  await (ready ??= start().catch(e => {
    ready = undefined;
    throw e;
  }));
  // Another instance may have saved new settings. The machine version never has this case.
  if (Date.now() - readAt > 5000) {
    readAt = Date.now();
    await refreshSetting();
  }
}
