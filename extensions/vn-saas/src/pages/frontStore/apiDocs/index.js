// The docs are drawn by Scalar from /api/v1/openapi.json. The file is fixed to one version and checked by its fingerprint,
// so the CDN cannot change what runs here. New version: change both, the fingerprint is `openssl dgst -sha384 -binary <file> | openssl base64 -A`.
const SCALAR = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0/dist/browser/standalone.js';
const PRINT = 'sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB';
const PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tài liệu API</title><style>body{margin:0;font-family:system-ui,sans-serif}noscript,#app:empty::before{display:block;padding:2rem}#app:empty::before{content:"Đang mở tài liệu..."}</style></head>
<body><div id="app"></div><noscript>Trang này cần JavaScript. Bản máy đọc được: <a href="/api/v1/openapi.json">openapi.json</a></noscript>
<script src="${SCALAR}" integrity="${PRINT}" crossorigin="anonymous"></script>
<script>window.Scalar ? Scalar.createApiReference('#app', { url: '/api/v1/openapi.json', telemetry: false, proxyUrl: '', withDefaultFonts: false, hideClientButton: true, showDeveloperTools: 'never', persistAuth: false, agent: { disabled: true }, mcp: { disabled: true }, defaultHttpClient: { targetKey: 'shell', clientKey: 'curl' }, customCss: '.light-mode,.dark-mode{--scalar-font:system-ui,sans-serif} .markdown td:first-child,.markdown th:first-child{white-space:nowrap!important;min-width:4.5rem}' }) : document.getElementById('app').innerHTML = '<p style="padding:2rem">Không tải được trình xem tài liệu. Bản máy đọc được: <a href="/api/v1/openapi.json">openapi.json</a></p>';</script></body></html>`;

// Three arguments and no next(): this page is not part of the shop's own layout.
// eslint-disable-next-line no-unused-vars
export default (request, response, next) => {
  response.set('X-Robots-Tag', 'noindex').status(200).type('html').send(PAGE);
};
