import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, rm, unlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import sharp from 'sharp';
import { HttpError } from '../apps/api/src/http.js';
import { adjustStock } from '../apps/web/src/stock-quantity.js';
import { cleanupUnusedIngredientImages, LOCAL_MENU_UPLOAD_DIR } from '../apps/api/src/menu-upload.js';
import { setupTestApp } from './support.js';

test('Inventory · danh mục nguyên liệu, cảnh báo tồn thấp và khóa đơn vị tính', async (t) => {
  const { api, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const chefToken = await login('chef');
  const waiterToken = await login('waiter');

  await api('/ingredients', 403, waiterToken);
  await api('/ingredients', 403, chefToken, { code: 'NL01', name: 'Gạo', unit: 'kg' });

  const rice = await api('/ingredients', 201, managerToken, {
    code: 'nl01',
    name: 'Gạo ST25',
    unit: 'kg',
    safety_qty: '5.000',
  });
  assert.equal(rice.code, 'NL01');
  await api('/ingredients', 409, managerToken, { code: 'NL01', name: 'Trùng', unit: 'kg' });

  // Tồn ban đầu 0 <= safety_qty 5 -> low_stock = true; trước giao dịch có thể đổi đơn vị
  let items = await api('/ingredients', 200, chefToken);
  assert.equal(items[0].low_stock, true);

  await api(`/ingredients/${rice.id}`, 200, managerToken, { unit: 'g' }, 'PATCH');
  await api(`/ingredients/${rice.id}`, 200, managerToken, { unit: 'kg' }, 'PATCH');

  // Sau khi có phiếu nhập kho -> khóa không cho đổi đơn vị tính, tồn > safety -> low_stock = false
  await api('/stock-receipts', 201, managerToken, {
    request_id: randomUUID(),
    supplier_name: 'Nông sản A',
    items: [{ ingredient_id: rice.id, quantity: '10.000', unit_cost: '25000' }],
  });
  await api(`/ingredients/${rice.id}`, 409, managerToken, { unit: 'g' }, 'PATCH');

  items = await api('/ingredients', 200, chefToken);
  assert.equal(items[0].low_stock, false);
  assert.equal(Number(items[0].stock_qty), 10);
});

test('Inventory · nhập kho, xuất kho nguyên tử (rollback khi vượt tồn) và idempotency', async (t) => {
  const { api, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const chefToken = await login('chef');

  const flour = await api('/ingredients', 201, managerToken, { code: 'NL01', name: 'Bột mì', unit: 'kg', safety_qty: '1' });
  const sugar = await api('/ingredients', 201, managerToken, { code: 'NL02', name: 'Đường', unit: 'kg', safety_qty: '1' });

  const receiptBody = {
    request_id: randomUUID(),
    supplier_name: 'Công ty Thực phẩm',
    note: 'Nhập đầu ngày',
    items: [
      { ingredient_id: flour.id, quantity: '5.500', unit_cost: '18000' },
      { ingredient_id: sugar.id, quantity: '2.000', unit_cost: '22000' },
    ],
  };

  // Bếp không được nhập kho; Quản lý nhập thành công + idempotency
  await api('/stock-receipts', 403, chefToken, receiptBody);
  await api('/stock-receipts', 400, managerToken, {
    ...receiptBody,
    request_id: randomUUID(),
    items: [
      { ingredient_id: flour.id, quantity: '1', unit_cost: '18000' },
      { ingredient_id: flour.id, quantity: '2', unit_cost: '18000' },
    ],
  });

  const savedReceipt = await api('/stock-receipts', 201, managerToken, receiptBody);
  assert.equal((await api('/stock-receipts', 200, managerToken, receiptBody)).id, savedReceipt.id);
  await api('/stock-receipts', 409, managerToken, { ...receiptBody, supplier_name: 'NCC khác' });

  // Xuất kho có dòng thứ 2 vượt tồn (3 > 2) -> rollback dòng 1 (Bột mì vẫn còn 5.5)
  const badIssue = {
    request_id: randomUUID(),
    reason: 'Làm bánh',
    items: [
      { ingredient_id: flour.id, quantity: '2.000' },
      { ingredient_id: sugar.id, quantity: '3.000' },
    ],
  };
  await api('/stock-issues', 409, chefToken, badIssue);

  let stock = await api('/ingredients', 200, chefToken);
  assert.equal(Number(stock[0].stock_qty), 5.5);
  assert.equal(Number(stock[1].stock_qty), 2);
  assert.equal((await api('/stock-issues', 200, chefToken)).length, 0);

  // Xuất kho hợp lệ + kiểm tra idempotency
  const goodIssue = {
    request_id: randomUUID(),
    reason: 'Làm bánh sáng',
    items: [
      { ingredient_id: flour.id, quantity: '2.250' },
      { ingredient_id: sugar.id, quantity: '1.500' },
    ],
  };
  const savedIssue = await api('/stock-issues', 201, chefToken, goodIssue);
  assert.equal((await api('/stock-issues', 200, chefToken, goodIssue)).id, savedIssue.id);
  await api('/stock-issues', 409, managerToken, goodIssue); // Khác người gửi cùng request_id -> 409

  stock = await api('/ingredients', 200, managerToken);
  assert.equal(Number(stock[0].stock_qty), 3.25);
  assert.equal(Number(stock[1].stock_qty), 0.5);
  const receipts = await api('/stock-receipts', 200, chefToken);
  assert.equal(receipts[0].items.length, 2);
  assert.ok(receipts[0].created_by_name);
  assert.equal((await api('/stock-receipts?q=' + encodeURIComponent(receipts[0].code), 200, chefToken)).length, 1);
  assert.equal((await api('/stock-receipts?q=' + encodeURIComponent('Bột mì'), 200, chefToken)).length, 1);
  assert.equal((await api('/stock-receipts?q=%25', 200, chefToken)).length, 0);
  const issues = await api('/stock-issues', 200, chefToken);
  assert.ok(issues[0].created_by_name);
  assert.equal((await api('/stock-issues?q=' + encodeURIComponent(issues[0].reason), 200, chefToken)).length, 1);
  assert.equal((await api('/stock-issues?q=' + encodeURIComponent('không-tồn-tại'), 200, chefToken)).length, 0);

  // Tính tồn dự kiến chính xác theo milliunit (không lệch dấu phẩy động)
  assert.deepEqual(adjustStock('0.100', '0.2', true), { value: '0.300', negative: false });
  assert.deepEqual(adjustStock('10000000000.123', '0.124', false), { value: '9999999999.999', negative: false });
  assert.deepEqual(adjustStock('1.000', '1.001', false), { value: '-0.001', negative: true });
  assert.equal(adjustStock('1.000', '0', true), null);
});

test('Inventory · tải lên ảnh nguyên liệu vào thư mục ingredients/, phân quyền và lưu/thay/gỡ URL', async (t) => {
  const { api, base, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');
  const cashierToken = await login('cashier');

  const upload = async (token: string | undefined, file?: { data: Uint8Array; name: string; type: string }) => {
    const form = new FormData();
    if (file) form.append('image', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);
    return fetch(`${base}/api/ingredient-images`, {
      method: 'POST',
      body: form,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  };

  const validPng = await sharp({
    create: { width: 1800, height: 1200, channels: 3, background: { r: 60, g: 150, b: 90 } },
  }).png().toBuffer();

  // Chưa đăng nhập -> 401; vai trò khác Quản lý -> 403
  assert.equal((await upload(undefined, { data: validPng, name: 'onion.png', type: 'image/png' })).status, 401);
  assert.equal((await upload(waiterToken, { data: validPng, name: 'onion.png', type: 'image/png' })).status, 403);
  assert.equal((await upload(chefToken, { data: validPng, name: 'onion.png', type: 'image/png' })).status, 403);
  assert.equal((await upload(cashierToken, { data: validPng, name: 'onion.png', type: 'image/png' })).status, 403);

  // Thiếu file, sai định dạng, quá 10 MB hoặc URL ảnh không hợp lệ -> 400
  assert.equal((await upload(managerToken)).status, 400);
  const fakeRes = await upload(managerToken, {
    data: Buffer.from('not an image'),
    name: 'fake.jpg',
    type: 'image/jpeg',
  });
  assert.equal(fakeRes.status, 400);
  assert.match(((await fakeRes.json()) as { error: string }).error, /JPEG, PNG, WebP, GIF, AVIF/);

  const tooLargeRes = await upload(managerToken, {
    data: Buffer.alloc(10 * 1024 * 1024 + 1, 0xff),
    name: 'too-large.png',
    type: 'image/png',
  });
  assert.equal(tooLargeRes.status, 400);
  assert.match(((await tooLargeRes.json()) as { error: string }).error, /10 MB/);

  // Upload hợp lệ -> nén WebP <= 2 MB, lưu vào thư mục ingredients/ và mở lại được qua URL
  const okRes = await upload(managerToken, { data: validPng, name: 'onion.png', type: 'image/png' });
  assert.equal(okRes.status, 201);
  const { image_url: uploadedUrl } = (await okRes.json()) as { image_url: string };
  assert.match(uploadedUrl, new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/uploads/menu/ingredients/[0-9a-f-]+\\.webp$`));

  const localRelative = new URL(uploadedUrl).pathname.replace(/^\/uploads\/menu\//, '');
  t.after(() => unlink(path.join(LOCAL_MENU_UPLOAD_DIR, localRelative)).catch(() => undefined));

  const fetched = await fetch(uploadedUrl);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get('content-type'), 'image/webp');
  const bytes = new Uint8Array(await fetched.arrayBuffer());
  assert.ok(bytes.byteLength > 0 && bytes.byteLength <= 2 * 1024 * 1024);

  // URL ảnh không hợp lệ trên POST / PATCH ingredients bị từ chối 400
  await api('/ingredients', 400, managerToken, {
    code: 'BAD1',
    name: 'Ảnh sai định dạng',
    unit: 'kg',
    image_url: 'ftp://example.com/bad.webp',
  });

  // Tạo mới kèm ảnh, sửa trường khác không gửi image_url vẫn giữ ảnh, thay ảnh và gỡ ảnh (null)
  const created = await api('/ingredients', 201, managerToken, {
    code: 'NL10',
    name: 'Hành tím',
    unit: 'kg',
    safety_qty: '2',
    image_url: uploadedUrl,
  });
  assert.equal(created.image_url, uploadedUrl);

  const chefList1 = await api<any[]>('/ingredients', 200, chefToken);
  assert.equal(chefList1.find((item) => item.id === created.id).image_url, uploadedUrl);

  const kept = await api(`/ingredients/${created.id}`, 200, managerToken, { name: 'Hành tím Lý Sơn' }, 'PATCH');
  assert.equal(kept.image_url, uploadedUrl);

  const secondUrl = 'https://cdn.example.com/menu-images/ingredients/hanh-tim-moi.webp';
  await api(`/ingredients/${created.id}`, 403, chefToken, { image_url: secondUrl }, 'PATCH');
  await api(`/ingredients/${created.id}`, 403, waiterToken, { image_url: secondUrl }, 'PATCH');
  const replaced = await api(`/ingredients/${created.id}`, 200, managerToken, { image_url: secondUrl }, 'PATCH');
  assert.equal(replaced.image_url, secondUrl);

  const removed = await api(`/ingredients/${created.id}`, 200, managerToken, { image_url: null }, 'PATCH');
  assert.equal(removed.image_url, null);
  const chefList2 = await api<any[]>('/ingredients', 200, chefToken);
  assert.equal(chefList2.find((item) => item.id === created.id).image_url, null);
});

test('Inventory · dùng chung bucket Supabase Storage theo thư mục ingredients/ và xử lý lỗi cấu hình/storage', async (t) => {
  const originalFetch = globalThis.fetch;
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_STORAGE_BUCKET: process.env.SUPABASE_STORAGE_BUCKET,
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const storedPaths: string[] = [];
  const { api, base, login } = await setupTestApp(t, {
    menuImageStore: async ({ buffer, contentType, filename }) => {
      storedPaths.push(filename);
      if (filename === 'force-fail') throw new HttpError(502, 'Không thể lưu ảnh lên máy chủ lưu trữ');
      assert.equal(contentType, 'image/webp');
      assert.ok(buffer.length > 0 && buffer.length <= 2 * 1024 * 1024);
      return `https://cdn.example.com/menu-images/${filename}`;
    },
  });
  const managerToken = await login('manager');

  const png = await sharp({
    create: { width: 320, height: 240, channels: 3, background: { r: 90, g: 130, b: 180 } },
  }).png().toBuffer();

  const uploadTo = async (endpoint: string) => {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'sample.png');
    return fetch(`${base}/api${endpoint}`, {
      method: 'POST',
      body: form,
      headers: { Authorization: `Bearer ${managerToken}` },
    });
  };

  // Kiểm tra tiền tố thư mục tách biệt giữa món ăn và nguyên liệu trong cùng bucket
  const menuRes = await uploadTo('/menu-images');
  const ingRes = await uploadTo('/ingredient-images');
  assert.equal(menuRes.status, 201);
  assert.equal(ingRes.status, 201);
  const menuBody = (await menuRes.json()) as { image_url: string };
  const ingBody = (await ingRes.json()) as { image_url: string };
  assert.match(storedPaths[0], /^[0-9a-f-]+\.webp$/);
  assert.match(storedPaths[1], /^ingredients\/[0-9a-f-]+\.webp$/);
  assert.notEqual(menuBody.image_url, ingBody.image_url);

  // Kiểm tra createDefaultStore khi cấu hình Supabase đặt đúng đường dẫn bucket/ingredients/ (không encode '/' thành '%2F')
  const prodApp = await setupTestApp(t);
  const prodManager = await prodApp.login('manager');
  const uploadedSupabaseUrls: string[] = [];
  process.env.NODE_ENV = 'production';
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
  process.env.SUPABASE_STORAGE_BUCKET = 'menu-images';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://example.supabase.co/')) {
      uploadedSupabaseUrls.push(url);
      return new Response(null, { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const supaForm = new FormData();
  supaForm.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'supa.png');
  const supaRes = await originalFetch(`${prodApp.base}/api/ingredient-images`, {
    method: 'POST',
    body: supaForm,
    headers: { Authorization: `Bearer ${prodManager}` },
  });
  assert.equal(supaRes.status, 201);
  const supaJson = (await supaRes.json()) as { image_url: string };
  assert.equal(uploadedSupabaseUrls.length, 1);
  assert.match(uploadedSupabaseUrls[0], /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/menu-images\/ingredients\/[0-9a-f-]+\.webp$/);
  assert.match(supaJson.image_url, /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/public\/menu-images\/ingredients\/[0-9a-f-]+\.webp$/);

  // Khi thiếu cấu hình Supabase ở production -> 503 và không ghi file local
  const ingredientsDir = path.join(LOCAL_MENU_UPLOAD_DIR, 'ingredients');
  const countLocal = async () => {
    try {
      return (await readdir(ingredientsDir)).length;
    } catch {
      return 0;
    }
  };
  const beforeLocal = await countLocal();
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missingKeyForm = new FormData();
  missingKeyForm.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'fail.png');
  const missingKeyRes = await originalFetch(`${prodApp.base}/api/ingredient-images`, {
    method: 'POST',
    body: missingKeyForm,
    headers: { Authorization: `Bearer ${prodManager}` },
  });
  assert.equal(missingKeyRes.status, 503);
  assert.equal(await countLocal(), beforeLocal);
  assert.equal((await api('/ingredients', 200, managerToken)).length, 0);
});

test('Inventory · nâng cấp migration từ 001..003 sang 004 giữ nguyên nguyên liệu cũ', async (t) => {
  const database = await PGlite.create({ extensions: { btree_gist }, parsers: { 20: String, 1700: String } });
  t.after(() => database.close());

  await database.exec(await readFile(new URL('../db/migrations/001_initial.sql', import.meta.url), 'utf8'));
  await database.exec(await readFile(new URL('../db/migrations/002_menu_soft_delete.sql', import.meta.url), 'utf8'));
  await database.exec(await readFile(new URL('../db/migrations/003_order_item_cancel_reason.sql', import.meta.url), 'utf8'));
  await database.query(
    "INSERT INTO ingredients(code, name, unit, stock_qty, safety_qty) VALUES('OLD1', 'Hành lá', 'kg', 3.500, 1.000)",
  );
  const before = (await database.query<Record<string, unknown>>('SELECT * FROM ingredients WHERE code = $1', ['OLD1'])).rows[0];

  await database.exec(await readFile(new URL('../db/migrations/004_ingredient_images.sql', import.meta.url), 'utf8'));
  const after = (await database.query<Record<string, unknown>>('SELECT * FROM ingredients WHERE code = $1', ['OLD1'])).rows[0];
  assert.deepEqual(after, { ...before, image_url: null });
});

test('Inventory · tác vụ dọn ảnh thừa cục bộ giữ ảnh tham chiếu và ảnh mới tải chưa quá ngưỡng', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');

  const category = await api('/menu-categories', 201, managerToken, { name: 'Khác' });
  await api('/menu-items', 201, managerToken, {
    code: 'MA01',
    name: 'Món dùng chung ảnh',
    category_id: category.id,
    sale_price: '45000',
    image_url: 'http://127.0.0.1:3000/uploads/menu/ingredients/used-menu.webp',
  });
  await api('/ingredients', 201, managerToken, {
    code: 'NL50',
    name: 'Hành tây',
    unit: 'kg',
    image_url: 'http://127.0.0.1:3000/uploads/menu/ingredients/used-ing.webp',
  });

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'restohub-cleanup-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const ingredientsDir = path.join(tempRoot, 'ingredients');
  await mkdir(ingredientsDir, { recursive: true });

  const now = Date.now();
  const staleTime = new Date(now - 48 * 60 * 60 * 1000);
  const recentTime = new Date(now - 60 * 60 * 1000);
  for (const [filename, mtime] of [
    ['used-ing.webp', staleTime],
    ['used-menu.webp', staleTime],
    ['fresh-orphan.webp', recentTime],
    ['stale-orphan.webp', staleTime],
  ] as const) {
    const filePath = path.join(ingredientsDir, filename);
    await writeFile(filePath, Buffer.from('webp'));
    await utimes(filePath, mtime, mtime);
  }

  const dry = await cleanupUnusedIngredientImages(db, { uploadDir: tempRoot, now, dryRun: true });
  assert.equal(dry.mode, 'local');
  assert.equal(dry.scanned, 4);
  assert.equal(dry.skippedRecent, 1);
  assert.deepEqual(dry.deleted, ['ingredients/stale-orphan.webp']);
  assert.equal((await readdir(ingredientsDir)).length, 4);

  const applied = await cleanupUnusedIngredientImages(db, { uploadDir: tempRoot, now });
  assert.equal(applied.scanned, 4);
  assert.equal(applied.skippedRecent, 1);
  assert.deepEqual(applied.deleted, ['ingredients/stale-orphan.webp']);
  assert.deepEqual((await readdir(ingredientsDir)).sort(), ['fresh-orphan.webp', 'used-ing.webp', 'used-menu.webp']);
});

test('Inventory · tác vụ dọn ảnh thừa Supabase Storage chỉ xóa tệp cũ không còn tham chiếu', async (t) => {
  const originalFetch = globalThis.fetch;
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_STORAGE_BUCKET: process.env.SUPABASE_STORAGE_BUCKET,
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  await api('/ingredients', 201, managerToken, {
    code: 'NL60',
    name: 'Nghệ tươi',
    unit: 'kg',
    image_url: 'https://example.supabase.co/storage/v1/object/public/menu-images/ingredients/active-ing.webp',
  });

  process.env.NODE_ENV = 'production';
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
  process.env.SUPABASE_STORAGE_BUCKET = 'menu-images';

  const now = Date.now();
  const staleIso = new Date(now - 48 * 60 * 60 * 1000).toISOString();
  const recentIso = new Date(now - 60 * 60 * 1000).toISOString();
  const deleteBodies: unknown[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === 'https://example.supabase.co/storage/v1/object/list/menu-images') {
      return new Response(
        JSON.stringify([
          { id: null, name: 'nested' },
          { id: '1', name: 'active-ing.webp', updated_at: staleIso },
          { id: '2', name: 'recent-orphan.webp', updated_at: recentIso },
          { id: '3', name: 'stale-orphan.webp', updated_at: staleIso },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url === 'https://example.supabase.co/storage/v1/object/menu-images' && init?.method === 'DELETE') {
      deleteBodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify([{ name: 'ingredients/stale-orphan.webp' }]), { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const result = await cleanupUnusedIngredientImages(db, { now });
  assert.equal(result.mode, 'supabase');
  assert.equal(result.scanned, 3);
  assert.equal(result.skippedRecent, 1);
  assert.deepEqual(result.deleted, ['ingredients/stale-orphan.webp']);
  assert.deepEqual(deleteBodies, [{ prefixes: ['ingredients/stale-orphan.webp'] }]);
});
