import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { Client } from 'pg';

const { DATABASE_URL, SEED_PASSWORD } = process.env;
if (!DATABASE_URL || !SEED_PASSWORD || SEED_PASSWORD.length < 12 || Buffer.byteLength(SEED_PASSWORD) > 72) {
  throw new Error('Set DATABASE_URL and SEED_PASSWORD (12 characters minimum, 72 bytes maximum)');
}
const client = new Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  for (const [username, role] of [['manager','MANAGER'], ['waiter','WAITER'], ['chef','CHEF'], ['cashier','CASHIER']]) {
    await client.query(`
      INSERT INTO employees(username, password_hash, full_name, role_code)
      VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO NOTHING
    `, [username, await bcrypt.hash(SEED_PASSWORD, 10), username, role]);
  }
  await client.query(`
    INSERT INTO menu_categories(name) VALUES ('Món chính'),('Đồ uống') ON CONFLICT DO NOTHING;
    INSERT INTO menu_items(code,name,category_id,sale_price)
      SELECT 'MC01','Cơm gà',id,65000 FROM menu_categories WHERE name='Món chính' AND deleted_at IS NULL ON CONFLICT DO NOTHING;
    INSERT INTO menu_items(code,name,category_id,sale_price)
      SELECT 'DU01','Trà tắc',id,25000 FROM menu_categories WHERE name='Đồ uống' AND deleted_at IS NULL ON CONFLICT DO NOTHING;
    INSERT INTO dining_tables(table_number,capacity,display_order)
      VALUES ('B01',4,1),('B02',6,2),('B03',2,3) ON CONFLICT DO NOTHING;
    INSERT INTO ingredients(code,name,unit,safety_qty)
      VALUES ('NL01','Gạo','kg',2),('NL02','Thịt gà','kg',2) ON CONFLICT DO NOTHING;
  `);
  await client.query('COMMIT');
  console.log('Seeded demo users, menu, tables and ingredient catalog.');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
