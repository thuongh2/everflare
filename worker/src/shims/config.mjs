// The `config` package without its folder: config/default.json from the build, then NODE_CONFIG.
import { config as built } from '../../.gen/files.mjs';
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, b) => {
  for (const [k, v] of Object.entries(b ?? {})) a[k] = plain(v) && plain(a[k]) ? merge(a[k], v) : v;
  return a;
};
const data = merge(structuredClone(built), JSON.parse(globalThis.process?.env?.NODE_CONFIG || '{}'));
if (globalThis.process?.env?.COOKIE_SECRET)
  merge(data, { system: { session: { cookieSecret: process.env.COOKIE_SECRET } } });
const find = p =>
  String(p)
    .split('.')
    .reduce((o, k) => o?.[k], config);
const config = Object.assign(
  Object.create({
    get(p) {
      const v = find(p);
      if (v === undefined) throw new Error(`Configuration property "${p}" is not defined`);
      return v;
    },
    has: p => find(p) !== undefined,
    util: {
      setModuleDefaults(name, defaults) {
        config[name] = merge(structuredClone(defaults), config[name]);
        return config[name];
      },
      toObject: (o = config) => JSON.parse(JSON.stringify(o)),
      extendDeep: merge,
      getEnv: () => 'production'
    }
  }),
  data
);
export default config;
export const { get, has, util } = config;
