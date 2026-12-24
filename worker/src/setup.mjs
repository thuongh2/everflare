// What a visitor sees until the store can open, and what one Worker instance must know before it starts.
import { missingKeys } from './edge.mjs';

const HOW = 'Vào dash.cloudflare.com, mở Worker này, chọn Settings, Variables and Secrets.';
const TEXT = {
  waiting: [
    'Đang chuẩn bị cửa hàng',
    'Lần đầu cần khoảng một phút để tạo các bảng trong database. Trang này tự tải lại.'
  ],
  no_database: ['Chưa có database', `Thiếu secret DATABASE_URL. ${HOW}`],
  bad_address: [
    'Địa chỉ database chưa đúng dạng',
    `DATABASE_URL phải có dạng postgresql://user:matkhau@may/ten-database. ${HOW}`
  ],
  refused: ['Database không nhận mật khẩu', `Chép lại địa chỉ kết nối từ Neon vào secret DATABASE_URL. ${HOW}`],
  no_answer: ['Không kết nối được database', `Kiểm tra database còn hoạt động và DATABASE_URL đúng. ${HOW}`],
  no_email: ['Thiếu email quản trị', `Đặt secret ADMIN_EMAIL là một địa chỉ email. ${HOW}`],
  weak_password: ['Mật khẩu quản trị quá ngắn', `Secret ADMIN_PASSWORD cần ít nhất 12 ký tự. ${HOW}`],
  failed: [
    'Chưa cập nhật được database',
    'Mở Worker trên dash.cloudflare.com, mục Logs, để xem lỗi. Dữ liệu cũ không thay đổi.'
  ]
};
export function page(code) {
  const [title, text] = TEXT[code] ?? TEXT.failed,
    wait = code === 'waiting';
  return new Response(
    `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex">${wait ? '<meta http-equiv="refresh" content="4">' : ''}<title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:1.0625rem/1.6 system-ui,sans-serif;color:#1f2933;background:#fff}main{max-width:34rem;padding:1.5rem}h1{font-size:1.5rem;line-height:1.3;margin:0 0 .5rem}p{margin:0}</style><main><h1>${title}</h1><p>${text}</p></main></html>`,
    {
      status: 503,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'retry-after': wait ? '4' : '60'
      }
    }
  );
}

/** Puts the keys and the address of the store where EverShop looks for them. Keys set by hand as secrets win. */
export function use(env, { keys, home }) {
  for (const k of missingKeys(env)) process.env[k] = keys[k];
  process.env.EVERSHOP_HOME_URL = home;
}
const temporary = url => /\.workers\.dev$/.test(new URL(url).hostname);
/** The address in emails and for payment gateways: the one that was set, else the one the store is opened on. A real domain replaces workers.dev. */
export const pickHome = (env, known, origin) =>
  env.EVERSHOP_HOME_URL || (known && !(origin && temporary(known) && !temporary(origin)) ? known : origin);

let ready, home;
/** Returns the page to show instead of the store, or nothing when the store may answer. */
export async function prepare(request, env, ctx, backstage) {
  const { origin } = new URL(request.url);
  if (ready && pickHome(env, home, origin) !== home) ready = undefined;
  const mine = (ready ??= backstage(env)
    .open(origin)
    .then(
      r => {
        if (r.error) {
          ready = undefined;
          return r;
        }
        home = r.home;
        use(env, r);
        return r;
      },
      e => {
        ready = undefined;
        console.error('Setup:', e);
        return { error: 'failed' };
      }
    ));
  ctx.waitUntil(mine);
  let timer;
  const r = await Promise.race([
    mine,
    new Promise(done => {
      timer = setTimeout(() => done({ error: 'waiting' }), 6000);
    })
  ]);
  clearTimeout(timer);
  return r.error ? page(r.error) : null;
}
