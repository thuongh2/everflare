// Replaces EverShop's pool. Same name and methods, but every request opens its own through Hyperdrive or the Neon pooler,
// which keep the real connections. Session settings (SET TIMEZONE) do not survive such a pool: scripts/prepare-db.mjs
// stores the time zone on the database instead.
import { Pool } from 'pg';
import { shared } from '../address.mjs';
import { here, keep, watch } from '../scope.mjs';
function open() {
  const s = here();
  if (!s.pool) {
    const p = new Pool({
      connectionString: s.env.HYPERDRIVE?.connectionString ?? shared(s.env.DATABASE_URL),
      max: 5,
      idleTimeoutMillis: 0
    });
    p.on('error', () => {});
    // The store starts some queries without waiting for them (raising an event, for one). A Worker stops all work once the
    // answer is sent, so each query and each borrowed connection keeps the request alive until it is finished.
    const query = p.query.bind(p),
      connect = p.connect.bind(p);
    p.query = (...a) => {
      watch(a[0], s);
      if (typeof a.at(-1) === 'function') {
        const done = a.pop();
        let end;
        keep(
          new Promise(r => {
            end = r;
          }),
          s
        );
        return query(...a, (...r) => {
          try {
            done(...r);
          } finally {
            end();
          }
        });
      }
      return keep(query(...a), s);
    };
    p.connect = async (...a) => {
      if (typeof a[0] === 'function') return connect(...a);
      const c = await keep(connect(), s),
        release = c.release;
      if (!c.watched) {
        const ask = c.query;
        c.query = (...q) => {
          watch(q[0], s);
          return ask.apply(c, q);
        };
        c.watched = true;
      }
      let end;
      keep(
        new Promise(r => {
          end = r;
        }),
        s
      );
      c.release = (...r) => {
        end();
        c.release = release;
        return release.apply(c, r);
      };
      return c;
    };
    s.pool = p;
  }
  return s.pool;
}
export const pool = new Proxy(Object.create(Pool.prototype), {
  get: (_, k) => {
    if (k === 'on' || k === 'once') return () => pool;
    if (k === 'then') return undefined;
    const p = open(),
      v = p[k];
    return typeof v === 'function' ? v.bind(p) : v;
  }
});
export const getConnection = () => open().connect();
export const connectionSetting = {};
