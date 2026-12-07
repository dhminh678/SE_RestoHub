import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import bcrypt from 'bcryptjs';
import { createApp } from '../apps/api/src/app.js';

console.log('--- Đang khởi tạo cơ sở dữ liệu mẫu RestoHub (PGlite) ---');

const pg = await PGlite.create({
  extensions: { btree_gist },
  parsers: { 20: String, 1700: String },
});

const adapter = (handle) => async (sql, params) => {
  const result = await handle.query(sql, params?.map((v) => (v === undefined ? null : v)));
  return { rows: result.rows, rowCount: result.rows.length || result.affectedRows };
};

const db = {
  query: adapter(pg),
  transaction: (run) => pg.transaction((tx) => run({ query: adapter(tx) })),
  close: () => pg.close(),
};

// 1. Chạy migration
const migrationsDir = new URL('../db/migrations/', import.meta.url);
const migrationFiles = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
for (const name of migrationFiles) {
  await pg.exec(await readFile(new URL(name, migrationsDir), 'utf8'));
}

// 2. Tạo tài khoản mẫu
const seedPassword = randomBytes(16).toString('hex');
const hash = await bcrypt.hash(seedPassword, 10);
for (const [username, role, fullName] of [
  ['manager', 'MANAGER', 'Quản lý Nguyễn'],
  ['waiter', 'WAITER', 'Phục vụ Trần'],
  ['chef', 'CHEF', 'Đầu bếp Lê'],
  ['cashier', 'CASHIER', 'Thu ngân Phạm'],
]) {
  await db.query(
    'INSERT INTO employees(username, full_name, password_hash, role_code) VALUES($1, $2, $3, $4)',
    [username, fullName, hash, role]
  );
}

// 3. Tạo danh mục, món ăn, bàn ăn, nguyên liệu, voucher
await pg.exec(`
  INSERT INTO menu_categories(name) VALUES ('Món chính'), ('Đồ uống');
  INSERT INTO menu_items(code, name, category_id, sale_price)
    SELECT 'MC01', 'Cơm gà xối mỡ', id, 65000 FROM menu_categories WHERE name='Món chính';
  INSERT INTO menu_items(code, name, category_id, sale_price)
    SELECT 'MC02', 'Bò lúc lắc', id, 95000 FROM menu_categories WHERE name='Món chính';
  INSERT INTO menu_items(code, name, category_id, sale_price)
    SELECT 'DU01', 'Trà tắc khổng lồ', id, 25000 FROM menu_categories WHERE name='Đồ uống';
  INSERT INTO menu_items(code, name, category_id, sale_price)
    SELECT 'DU02', 'Nước cam tươi', id, 35000 FROM menu_categories WHERE name='Đồ uống';

  INSERT INTO dining_tables(table_number, capacity, display_order)
    VALUES ('B01', 4, 1), ('B02', 4, 2), ('B03', 6, 3), ('B04', 2, 4);

  INSERT INTO ingredients(code, name, unit, safety_qty)
    VALUES ('NL01', 'Gạo thơm', 'kg', 10), ('NL02', 'Thịt gà tươi', 'kg', 5), ('NL03', 'Thịt bò tươi', 'kg', 5);

  INSERT INTO vouchers(code, discount_type, discount_value, min_subtotal, valid_from, valid_until)
    VALUES('SALE10', 'PERCENT', 10, 50000, now() - interval '1 day', now() + interval '30 day');
`);

// 4. Khởi động API Express + Socket.IO
const { server } = createApp(db, {
  secret: randomBytes(48).toString('hex'),
  origins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
  proxyHops: 0,
});

server.listen(3000, '127.0.0.1', () => {
  console.log('✅ API Server đã sẵn sàng tại: http://localhost:3000');
  console.log('----------------------------------------------------');
  console.log('Tài khoản dùng thử (Mật khẩu chung: ' + seedPassword + '):');
  console.log(' - Quản lý : manager');
  console.log(' - Phục vụ : waiter');
  console.log(' - Bếp     : chef');
  console.log(' - Thu ngân: cashier');
  console.log('----------------------------------------------------');
  console.log('🚀 Đang khởi động Vite Web (cổng 5173)...');

  const vite = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', [
    'vite',
    '--config',
    'apps/web/vite.config.ts',
  ], {
    stdio: 'inherit',
    shell: true,
  });

  vite.on('close', (code) => {
    server.close();
    process.exit(code ?? 0);
  });
});
