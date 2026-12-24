// /images?src=&w=&h=&q=&f=  The machine version resizes with sharp. Here Cloudflare Images does; without it, the original is sent.
const FORMATS = { webp: 'image/webp', avif: 'image/avif', jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png' };
// Cloudflare bills each new size of a picture, so a visitor may not choose any size: the next larger one of this list is made.
const WIDTHS = [
  16, 32, 48, 64, 96, 128, 180, 192, 256, 320, 384, 512, 640, 750, 828, 1080, 1200, 1600, 1920, 2048, 3840
];
const fit = n => WIDTHS.find(w => w >= n) ?? 3840;
export async function image(request, env, ctx, read) {
  const u = new URL(request.url),
    src = u.searchParams.get('src') ?? '';
  let path = src;
  try {
    const s = new URL(src, u.origin);
    if (s.origin !== u.origin) return null;
    path = decodeURIComponent(s.pathname);
  } catch {
    return null;
  }
  if (!path.startsWith('/assets/') || path.includes('..')) return null;
  const number = (...k) => {
    for (const n of k) {
      const v = Math.round(Number(u.searchParams.get(n)));
      if (v > 0) return v;
    }
  };
  const w = number('w', 'width') ?? 1600,
    width = fit(w),
    height = number('h', 'height') === w ? width : undefined,
    quality = Math.min(Math.ceil((number('q', 'quality') ?? 75) / 10) * 10, 100);
  const asked = u.searchParams.get('f') ?? u.searchParams.get('format'),
    type = FORMATS[asked] ?? (/image\/webp/.test(request.headers.get('accept') ?? '') ? 'image/webp' : 'image/jpeg');
  // One key for all ways to ask for the same picture, whatever else stands in the address.
  const cache = caches.default,
    key = new Request(
      `${u.origin}/images?src=${encodeURIComponent(path)}&w=${width}&h=${height ?? ''}&q=${quality}&f=${type}`
    ),
    hit = await cache.match(key);
  if (hit) return hit;
  if (
    env.LIMIT_IMAGE &&
    !(
      await env.LIMIT_IMAGE.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' }).catch(() => ({
        success: true
      }))
    ).success
  )
    return new Response('Too many requests', { status: 429, headers: { 'retry-after': '60' } });
  const file = await read(path);
  if (!file?.ok) return new Response('Not found', { status: 404 });
  let out = file;
  if (env.IMAGES && !/svg|gif/.test(file.headers.get('content-type') ?? '')) {
    const [a, b] = file.body.tee();
    try {
      out = (
        await env.IMAGES.input(a)
          .transform({ width, ...(height ? { height } : {}), fit: 'scale-down' })
          .output({ format: type, quality })
      ).response();
    } catch (e) {
      console.warn('Picture not resized:', e.message);
      out = new Response(b, file);
    }
  }
  out = new Response(out.body, out);
  out.headers.set('cache-control', 'public, max-age=31536000, immutable');
  out.headers.set('vary', 'Accept');
  out.headers.delete('set-cookie');
  ctx.waitUntil(cache.put(key, out.clone()).catch(() => {}));
  return out;
}
