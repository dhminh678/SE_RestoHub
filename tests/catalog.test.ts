import { installDialogSupport } from './dialog-support.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import React from 'react';
import sharp from 'sharp';
import { HttpError } from '../apps/api/src/http.js';
import { LOCAL_MENU_UPLOAD_DIR } from '../apps/api/src/menu-upload.js';
import { setupTestApp } from './support.js';

test('Catalog · quản lý nhóm món, món ăn, tìm kiếm và đồng bộ sự kiện', async (t) => {
  const { api, login, connectSocket } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');

  // Chỉ Quản lý mới được tạo danh mục và món ăn
  await api('/menu-categories', 403, waiterToken, { name: 'Khai vị' });
  const catMain = await api('/menu-categories', 201, managerToken, { name: 'Món chính' });
  await api('/menu-categories', 201, managerToken, { name: 'Đồ uống' });
  await api('/menu-categories', 409, managerToken, { name: 'Món chính' });

  const categories = await api('/menu-categories', 200, waiterToken);
  assert.equal(categories.length, 2);

  // Validate dữ liệu món ăn
  await api('/menu-items', 400, managerToken, {
    code: 'mc01',
    name: 'Cơm tấm',
    category_id: catMain.id,
    sale_price: '0',
  });
  await api('/menu-items', 400, managerToken, {
    code: 'mc01',
    name: 'Cơm tấm',
    category_id: catMain.id,
    sale_price: '55000',
    image_url: 'not-a-valid-url',
  });

  const waiterSocket = await connectSocket(waiterToken);
  const createdEvent = new Promise<{ id: string }>((resolve) => waiterSocket.once('MENU_UPDATED_EVENT', resolve));

  const created = await api('/menu-items', 201, managerToken, {
    code: 'mc01',
    name: 'Cơm tấm sườn',
    category_id: catMain.id,
    sale_price: '55000',
    description: 'Phần tiêu chuẩn',
    image_url: 'https://example.com/com-tam.jpg',
  });
  assert.equal(created.code, 'MC01');
  assert.equal((await createdEvent).id, created.id);

  // Tìm kiếm theo mã hoặc tên không phân biệt hoa thường
  const foundByCode = await api('/menu-items?q=mc01', 200, waiterToken);
  assert.equal(foundByCode.length, 1);
  const foundByName = await api('/menu-items?q=sườn', 200, waiterToken);
  assert.equal(foundByName.length, 1);
  assert.equal(foundByName[0].category, 'Món chính');

  // Cho phép xóa description và image_url về null
  const patched = await api(
    `/menu-items/${created.id}`,
    200,
    managerToken,
    { description: null, image_url: null, sale_price: '60000' },
    'PATCH',
  );
  assert.equal(patched.description, null);
  assert.equal(patched.image_url, null);
  assert.equal(patched.sale_price, '60000');

  await api('/menu-items/999', 404, managerToken, { name: 'Không tồn tại' }, 'PATCH');
});

test('Catalog · chỉ Bếp được báo hết món và phát MENU_UPDATED_EVENT', async (t) => {
  const { api, login, connectSocket } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');

  const cat = await api('/menu-categories', 201, managerToken, { name: 'Đồ nướng' });
  const item = await api('/menu-items', 201, managerToken, {
    code: 'DN01',
    name: 'Gà nướng',
    category_id: cat.id,
    sale_price: '120000',
  });

  const table = await api('/tables', 201, managerToken, { table_number: 'B99', capacity: 4, display_order: 99 });
  const visit = await api(`/tables/${table.id}/visits`, 201, waiterToken, { guest_count: 2 });
  const order = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: item.id, quantity: 1 }],
  });
  const queuedItem = order.items[0];

  await api(`/menu-items/${item.id}/report-unavailable`, 403, managerToken, {
    order_item_id: queuedItem.id,
    version: queuedItem.version,
  });
  await api(`/menu-items/${item.id}/report-unavailable`, 403, waiterToken, {
    order_item_id: queuedItem.id,
    version: queuedItem.version,
  });
  await api(`/menu-items/${item.id}/report-unavailable`, 400, chefToken, {});

  const waiterSocket = await connectSocket(waiterToken);
  const updatedEvent = new Promise<{ id: string }>((resolve) => waiterSocket.once('MENU_UPDATED_EVENT', resolve));

  const reported = await api(`/menu-items/${item.id}/report-unavailable`, 200, chefToken, {
    order_item_id: queuedItem.id,
    version: queuedItem.version,
  });
  assert.equal(reported.id, item.id);
  assert.equal((await updatedEvent).id, item.id);

  const items = await api('/menu-items', 200, waiterToken);
  assert.equal(items[0].is_available, false);
});

test('Catalog · tải lên, nén ảnh món ăn, phân quyền và giữ ảnh cũ khi lỗi', async (t) => {
  const { api, base, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');

  const upload = async (token: string | undefined, file?: { data: Uint8Array; name: string; type: string }) => {
    const form = new FormData();
    if (file) form.append('image', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);
    return fetch(`${base}/api/menu-images`, {
      method: 'POST',
      body: form,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  };

  const validPng = await sharp({
    create: { width: 2000, height: 1500, channels: 3, background: { r: 210, g: 120, b: 60 } },
  }).png().toBuffer();

  // Chưa đăng nhập -> 401; vai trò khác Quản lý -> 403
  assert.equal((await upload(undefined, { data: validPng, name: 'dish.png', type: 'image/png' })).status, 401);
  assert.equal((await upload(waiterToken, { data: validPng, name: 'dish.png', type: 'image/png' })).status, 403);
  assert.equal((await upload(chefToken, { data: validPng, name: 'dish.png', type: 'image/png' })).status, 403);

  // Thiếu file hoặc sai định dạng -> 400
  assert.equal((await upload(managerToken)).status, 400);
  const fakeRes = await upload(managerToken, {
    data: Buffer.from('not an image'),
    name: 'fake.jpg',
    type: 'image/jpeg',
  });
  assert.equal(fakeRes.status, 400);

  // Upload ảnh hợp lệ -> 201, nén <= 2 MB và mở lại được URL
  const okRes = await upload(managerToken, { data: validPng, name: 'dish.png', type: 'image/png' });
  assert.equal(okRes.status, 201);
  const { image_url } = (await okRes.json()) as { image_url: string };
  assert.ok(image_url.startsWith(`${base}/uploads/menu/`));

  const uploadedFilename = path.basename(new URL(image_url).pathname);
  t.after(() => unlink(path.join(LOCAL_MENU_UPLOAD_DIR, uploadedFilename)).catch(() => undefined));

  const fetched = await fetch(image_url);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get('content-type'), 'image/webp');
  const storedBytes = new Uint8Array(await fetched.arrayBuffer());
  assert.ok(storedBytes.byteLength > 0 && storedBytes.byteLength <= 2 * 1024 * 1024);

  // Món đã có URL ảnh cũ: khi upload mới thất bại hoặc không gửi lại thì giữ nguyên ảnh cũ
  const cat = await api('/menu-categories', 201, managerToken, { name: 'Hải sản' });
  const oldUrl = 'https://example.com/old-dish.jpg';
  const dish = await api('/menu-items', 201, managerToken, {
    code: 'HS01',
    name: 'Tôm hấp',
    category_id: cat.id,
    sale_price: '150000',
    image_url: oldUrl,
  });

  // Cập nhật thông tin khác của món mà không gửi image_url vẫn giữ nguyên ảnh cũ
  const kept = await api(`/menu-items/${dish.id}`, 200, managerToken, { name: 'Tôm hấp bia' }, 'PATCH');
  assert.equal(kept.image_url, oldUrl);

  // Cập nhật sang URL ảnh mới vừa upload và đọc lại
  const updated = await api(`/menu-items/${dish.id}`, 200, managerToken, { image_url }, 'PATCH');
  assert.equal(updated.image_url, image_url);
  const list = await api('/menu-items?q=HS01', 200, waiterToken);
  assert.equal(list[0].image_url, image_url);
});

test('Catalog · storage adapter thành công và thất bại không làm mất ảnh cũ', async (t) => {
  let shouldFail = false;
  let receivedContentType = '';
  let receivedBytes = 0;
  const { api, base, login } = await setupTestApp(t, {
    menuImageStore: async ({ buffer, contentType, filename }) => {
      receivedContentType = contentType;
      receivedBytes = buffer.length;
      if (shouldFail) throw new HttpError(502, 'Không thể lưu ảnh lên máy chủ lưu trữ');
      return `https://cdn.example.com/menu-images/${filename}`;
    },
  });
  const managerToken = await login('manager');

  const png = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 80, g: 160, b: 120 } },
  }).png().toBuffer();

  const upload = async () => {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'dish.png');
    return fetch(`${base}/api/menu-images`, {
      method: 'POST',
      body: form,
      headers: { Authorization: `Bearer ${managerToken}` },
    });
  };

  // Adapter thành công: nhận buffer WebP <= 2 MB và trả URL từ storage adapter
  const okRes = await upload();
  assert.equal(okRes.status, 201);
  assert.equal(receivedContentType, 'image/webp');
  assert.ok(receivedBytes > 0 && receivedBytes <= 2 * 1024 * 1024);
  const okBody = (await okRes.json()) as { image_url: string };
  assert.ok(okBody.image_url.startsWith('https://cdn.example.com/menu-images/'));

  // Món đã có ảnh cũ: khi storage upload thất bại, endpoint trả lỗi và ảnh cũ của món vẫn nguyên vẹn
  const cat = await api('/menu-categories', 201, managerToken, { name: 'Lẩu' });
  const oldUrl = 'https://cdn.example.com/menu-images/existing.webp';
  const dish = await api('/menu-items', 201, managerToken, {
    code: 'LAU01',
    name: 'Lẩu thái',
    category_id: cat.id,
    sale_price: '250000',
    image_url: oldUrl,
  });

  shouldFail = true;
  const failRes = await upload();
  assert.equal(failRes.status, 502);
  const failBody = (await failRes.json()) as { error: string };
  assert.equal(failBody.error, 'Không thể lưu ảnh lên máy chủ lưu trữ');

  const items = await api('/menu-items?q=LAU01', 200, managerToken);
  assert.equal(items[0].image_url, oldUrl);
});

test('Catalog · production thiếu cấu hình Supabase không fallback local', async (t) => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_STORAGE_BUCKET: process.env.SUPABASE_STORAGE_BUCKET,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const { base, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const png = await sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 200, g: 50, b: 50 } },
  }).png().toBuffer();

  const upload = async () => {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'prod.png');
    return fetch(`${base}/api/menu-images`, {
      method: 'POST',
      body: form,
      headers: { Authorization: `Bearer ${managerToken}` },
    });
  };

  const countLocalFiles = async () => {
    try {
      return (await readdir(LOCAL_MENU_UPLOAD_DIR)).length;
    } catch {
      return 0;
    }
  };
  const beforeCount = await countLocalFiles();

  // Production thiếu toàn bộ cấu hình Supabase -> 503 và không tạo file local
  process.env.NODE_ENV = 'production';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missingAll = await upload();
  assert.equal(missingAll.status, 503);
  assert.equal(await countLocalFiles(), beforeCount);

  // Production thiếu một phần cấu hình (chỉ có URL, thiếu service-role key) -> 503 và không tạo file local
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missingKey = await upload();
  assert.equal(missingKey.status, 503);
  assert.equal(await countLocalFiles(), beforeCount);
});

test('Catalog · FR-MENU-01 món tạm ngưng không gọi mới được nhưng giữ nguyên hóa đơn cũ', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const cashierToken = await login('cashier');

  const table = await api('/tables', 201, managerToken, { table_number: 'B01', capacity: 4 });
  const table2 = await api('/tables', 201, managerToken, { table_number: 'B02', capacity: 4 });
  const cat = await api('/menu-categories', 201, managerToken, { name: 'Món kho' });
  const dish = await api('/menu-items', 201, managerToken, {
    code: 'MK01',
    name: 'Cá kho tộ',
    category_id: cat.id,
    sale_price: '85000',
  });

  // Lượt 1: gọi món và thanh toán hóa đơn trước khi món tạm ngưng / đổi giá
  const visit1 = await api(`/tables/${table.id}/visits`, 201, waiterToken, { guest_count: 2 });
  await api(`/visits/${visit1.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 2 }],
  });
  const quote = await api(`/visits/${visit1.id}/invoice-preview`, 200, cashierToken, {});
  const invoice = await api(`/visits/${visit1.id}/checkout`, 201, cashierToken, {
    quote_key: quote.quote_key,
    request_id: randomUUID(),
    payment_method: 'QR',
    confirm_pending: true,
  });

  // Quản lý chuyển món sang tạm ngưng và đổi tên + giá
  await api(`/menu-items/${dish.id}`, 200, managerToken, {
    is_available: false,
    name: 'Cá kho niêu đất',
    sale_price: '99000',
  }, 'PATCH');

  // Lượt 2: không thể gọi món đang tạm ngưng vào đơn mới
  const visit2 = await api(`/tables/${table2.id}/visits`, 201, waiterToken, { guest_count: 2 });
  await api(`/visits/${visit2.id}/orders`, 409, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: dish.id, quantity: 1 }],
  });

  // Hóa đơn cũ vẫn giữ nguyên tên và đơn giá đã chốt
  const { rows } = await db.query(
    'SELECT item_name, unit_price, quantity FROM invoice_items WHERE invoice_id=$1',
    [invoice.id],
  );
  assert.deepEqual(rows, [{ item_name: 'Cá kho tộ', unit_price: '85000', quantity: 2 }]);
});

test('Catalog · UI giữ ảnh cũ, báo lỗi và vẫn lưu được món khi upload ảnh thất bại', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost:5173',
  });
  const win = dom.window;
  installDialogSupport(win);
  const prevGlobals = {
    React: (globalThis as Record<string, unknown>).React,
    window: globalThis.window,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
    fetch: globalThis.fetch,
    Event: globalThis.Event,
    FormData: globalThis.FormData,
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
  };

  Object.assign(globalThis, {
    React,
    window: win,
    document: win.document,
    sessionStorage: win.sessionStorage,
    Event: win.Event,
    FormData: win.FormData,
  });
  URL.createObjectURL = () => 'blob:http://localhost:5173/mock-preview';
  URL.revokeObjectURL = () => undefined;

  win.sessionStorage.setItem(
    'restohub.session',
    JSON.stringify({ token: 'test-token', user: { id: '1', full_name: 'Quản lý', role_code: 'MANAGER' } }),
  );

  const oldUrl = 'https://cdn.example.com/old-dish.webp';
  let patchPayload: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/menu-categories')) {
      return new Response(JSON.stringify([{ id: '10', name: 'Hải sản' }]), { status: 200 });
    }
    if (url.includes('/api/menu-items?')) {
      return new Response(
        JSON.stringify([
          {
            id: '1',
            code: 'HS01',
            name: 'Tôm hấp',
            category: 'Hải sản',
            category_id: '10',
            sale_price: '150000',
            is_available: true,
            description: null,
            image_url: oldUrl,
          },
        ]),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/menu-images') && init?.method === 'POST') {
      return new Response(JSON.stringify({ error: 'Không thể lưu ảnh lên máy chủ lưu trữ' }), { status: 502 });
    }
    if (url.endsWith('/api/menu-items/1') && init?.method === 'PATCH') {
      patchPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: '1', ...patchPayload }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  const adminModulePath = '../apps/web/src/admin.tsx';
  const { MenuAdmin } = (await import(adminModulePath)) as {
    MenuAdmin: React.ComponentType<{ refresh: number; reload: () => void }>;
  };
  const container = win.document.getElementById('root')!;
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(container);

  const flush = () => new Promise((resolve) => setTimeout(resolve, 40));
  const waitFor = async <T>(probe: () => T | null | undefined | false): Promise<T> => {
    const deadline = Date.now() + 3000;
    while (true) {
      const value = probe();
      if (value) return value;
      if (Date.now() >= deadline) throw new Error('Timed out waiting for UI update');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  t.after(async () => {
    root.unmount();
    await flush();
    dom.window.close();
    Object.assign(globalThis, {
      React: prevGlobals.React,
      window: prevGlobals.window,
      document: prevGlobals.document,
      sessionStorage: prevGlobals.sessionStorage,
      fetch: prevGlobals.fetch,
      Event: prevGlobals.Event,
      FormData: prevGlobals.FormData,
    });
    URL.createObjectURL = prevGlobals.createObjectURL;
    URL.revokeObjectURL = prevGlobals.revokeObjectURL;
  });

  root.render(React.createElement(MenuAdmin, { refresh: 0, reload: () => undefined }));

  // Mở form sửa món đang có ảnh cũ
  const editButton = await waitFor(() =>
    Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Sửa'),
  );
  editButton.click();

  await waitFor(() => container.querySelector<HTMLImageElement>('img.menu-preview')?.src === oldUrl);
  assert.equal(container.querySelector('input[name="image_url"]'), null);

  // Chọn ảnh mới -> upload thất bại (502)
  const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement | null;
  assert.ok(fileInput);
  const badFile = new win.File([new Uint8Array([1, 2, 3])], 'new.png', { type: 'image/png' });
  Object.defineProperty(fileInput, 'files', { value: [badFile], configurable: true });
  fileInput.dispatchEvent(new win.Event('change', { bubbles: true }));

  // UI hiển thị đúng thông báo lỗi và giữ nguyên ảnh cũ
  const alertText = await waitFor(() => {
    const text = container.querySelector('[role="alert"]')?.textContent ?? '';
    return text.includes('Không thể lưu ảnh lên máy chủ lưu trữ') ? text : null;
  });
  assert.match(alertText, /Không thể lưu ảnh lên máy chủ lưu trữ/);
  assert.equal(container.querySelector('input[name="image_url"]'), null);
  assert.equal((container.querySelector('img.menu-preview') as HTMLImageElement | null)?.src, oldUrl);

  // Người dùng vẫn lưu được món bằng URL ảnh cũ
  const saveButton = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Lưu món');
  assert.ok(saveButton);
  assert.equal(saveButton.disabled, false);
  const form = saveButton.closest('form');
  assert.ok(form);
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => patchPayload);

  assert.ok(patchPayload);
  assert.equal((patchPayload as Record<string, unknown>).image_url, oldUrl);
});
