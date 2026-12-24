// Adds the items sold on /cloud to the store, so its order buttons work.
//   docker compose exec app node sample-cloud.mjs
// Run it again after changing prices in extensions/vn-saas/src/ui/cloudDemo.js. Nothing is duplicated.
import pg from 'pg';

const { catalog } = await import(process.env.CLOUD_DEMO || './extensions/vn-saas/dist/ui/cloudDemo.js');
const { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_PASSWORD: password, DB_NAME: database } = process.env;
const db = new pg.Client({ host, port, user, password, database });
await db.connect();
const one = async (sql, args) => (await db.query(sql, args)).rows[0];
await db.query('begin');
let made = 0;
for (const { sku, name, price } of catalog()) {
  // Hidden from the shop's lists and search, but can be put in the cart. Nothing to deliver, so checkout asks for no shipping.
  const { id, added } = await one(
    `insert into product (sku, price, status, visibility, no_shipping_required, weight, group_id)
    values ($1, $2, true, false, true, 0, (select min(attribute_group_id) from attribute_group))
    on conflict (sku) do update set price = excluded.price, status = true returning product_id id, xmax = 0 as added`,
    [sku, price]
  );
  if (added) {
    made++;
    await db.query(
      'insert into product_description (product_description_product_id, name, url_key) values ($1, $2, $3)',
      [id, name, sku.toLowerCase()]
    );
    await db.query(
      'insert into product_inventory (product_inventory_product_id, qty, manage_stock, stock_availability) values ($1, 0, false, true) on conflict (product_inventory_product_id) do nothing',
      [id]
    );
  } else
    await db.query('update product_description set name = $2 where product_description_product_id = $1', [id, name]);
}
await db.query('commit');
await db.end();
console.log(`Cloud items: ${made} added, ${catalog().length - made} updated. Open /cloud to order.`);
