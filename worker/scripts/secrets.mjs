// Writes new random keys to .secrets.json, which the first deploy sends along (npm run deploy:first), so the store never runs without them.
// Never overwrites the file: new keys sign everybody out.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const names = [
  'COOKIE_SECRET',
  'JWT_ADMIN_SECRET',
  'JWT_ADMIN_REFRESH_SECRET',
  'JWT_CUSTOMER_SECRET',
  'JWT_CUSTOMER_REFRESH_SECRET',
  'CART_RECOVERY_TOKEN_SECRET',
  'ORDER_TRACKING_TOKEN_SECRET'
];
writeFileSync(
  '.secrets.json',
  JSON.stringify(Object.fromEntries(names.map(n => [n, randomBytes(32).toString('hex')])), null, 2),
  { mode: 0o600, flag: 'wx' }
);
console.log('Saved .secrets.json. Delete it after the deploy.');
