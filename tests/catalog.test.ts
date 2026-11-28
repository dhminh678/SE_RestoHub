import assert from 'node:assert/strict';
import { test } from 'node:test';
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

  await api(`/menu-items/${item.id}/report-unavailable`, 403, managerToken, {});
  await api(`/menu-items/${item.id}/report-unavailable`, 403, waiterToken, {});

  const waiterSocket = await connectSocket(waiterToken);
  const updatedEvent = new Promise<{ id: string }>((resolve) => waiterSocket.once('MENU_UPDATED_EVENT', resolve));

  const reported = await api(`/menu-items/${item.id}/report-unavailable`, 200, chefToken, {});
  assert.equal(reported.id, item.id);
  assert.equal((await updatedEvent).id, item.id);

  const items = await api('/menu-items', 200, waiterToken);
  assert.equal(items[0].is_available, false);
});
