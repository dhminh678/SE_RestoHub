import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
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
  await api(`/ingredients/${rice.id}`, 409, managerToken, { unit: 'bao' }, 'PATCH');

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
  assert.equal((await api('/stock-receipts', 200, chefToken))[0].items.length, 2);
});
