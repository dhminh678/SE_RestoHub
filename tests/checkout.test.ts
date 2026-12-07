import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setupTestApp } from './support.js';

async function prepareCheckoutContext(t: Parameters<typeof setupTestApp>[0]) {
  const ctx = await setupTestApp(t);
  const managerToken = await ctx.login('manager');
  const waiterToken = await ctx.login('waiter');
  const chefToken = await ctx.login('chef');
  const cashierToken = await ctx.login('cashier');

  const table = await ctx.api('/tables', 201, managerToken, { table_number: 'B01', capacity: 4 });
  const cat = await ctx.api('/menu-categories', 201, managerToken, { name: 'Món chính' });
  const item = await ctx.api('/menu-items', 201, managerToken, {
    code: 'C01',
    name: 'Bún chả',
    category_id: cat.id,
    sale_price: '50000',
  });
  const visit = await ctx.api(`/tables/${table.id}/visits`, 201, waiterToken, { guest_count: 2 });

  return { ...ctx, managerToken, waiterToken, chefToken, cashierToken, table, item, visit };
}

test('Checkout · xem trước hóa đơn, voucher, giảm giá và điều kiện món nháp', async (t) => {
  const { api, managerToken, waiterToken, cashierToken, item, visit } = await prepareCheckoutContext(t);

  // Chưa có món -> 409
  await api(`/visits/${visit.id}/invoice-preview`, 409, cashierToken, {});
  await api(`/visits/${visit.id}/invoice-preview`, 403, waiterToken, {});

  // Tạo đơn nháp -> chặn xem trước hóa đơn
  const draft = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: false,
    items: [{ menu_item_id: item.id, quantity: 2 }],
  });
  await api(`/visits/${visit.id}/invoice-preview`, 409, cashierToken, {});

  await api(`/orders/${draft.id}/send`, 200, waiterToken, {});

  // Tạo voucher hợp lệ, hết hạn và chưa đủ tối thiểu
  const now = Date.now();
  await api('/vouchers', 403, cashierToken, {
    code: 'FAIL',
    discount_type: 'FIXED',
    discount_value: '10000',
    valid_from: new Date(now - 3600_000).toISOString(),
    valid_until: new Date(now + 3600_000).toISOString(),
  });
  await api('/vouchers', 201, managerToken, {
    code: 'fixed20',
    discount_type: 'FIXED',
    discount_value: '20000',
    min_subtotal: '80000',
    valid_from: new Date(now - 3600_000).toISOString(),
    valid_until: new Date(now + 3600_000).toISOString(),
  });
  await api('/vouchers', 201, managerToken, {
    code: 'HIGHMIN',
    discount_type: 'PERCENT',
    discount_value: '20',
    min_subtotal: '500000',
    valid_from: new Date(now - 3600_000).toISOString(),
    valid_until: new Date(now + 3600_000).toISOString(),
  });
  await api('/vouchers', 201, managerToken, {
    code: 'EXPIRED',
    discount_type: 'PERCENT',
    discount_value: '10',
    valid_from: new Date(now - 7200_000).toISOString(),
    valid_until: new Date(now - 3600_000).toISOString(),
  });

  // Không cho dùng đồng thời voucher và discount_amount, hoặc giảm vượt subtotal
  await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'FIXED20', discount_amount: '5000' });
  await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { discount_amount: '200000' });
  await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'HIGHMIN' });
  await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'EXPIRED' });

  const quote = await api(`/visits/${visit.id}/invoice-preview`, 200, cashierToken, { voucher: 'fixed20' });
  assert.equal(quote.subtotal, '100000');
  assert.equal(quote.discount_amount, '20000');
  assert.equal(quote.total_amount, '80000');
  assert.equal(quote.pending, true);
});

test('Checkout · xác nhận thanh toán, kiểm tra quote_key, confirm_pending, idempotency và tính bất biến', async (t) => {
  const { api, db, waiterToken, chefToken, cashierToken, table, item, visit } = await prepareCheckoutContext(t);

  const order = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: item.id, quantity: 2 }],
  });
  const quotePending = await api(`/visits/${visit.id}/invoice-preview`, 200, cashierToken, {});

  // Thiếu confirm_pending khi còn món đang chờ -> 409
  await api(`/visits/${visit.id}/checkout`, 409, cashierToken, {
    quote_key: quotePending.quote_key,
    request_id: randomUUID(),
    payment_method: 'QR',
  });

  // Sai phương thức / tiền khách đưa thiếu -> 400
  await api(`/visits/${visit.id}/checkout`, 400, cashierToken, {
    quote_key: quotePending.quote_key,
    request_id: randomUUID(),
    payment_method: 'QR',
    cash_received: '100000',
    confirm_pending: true,
  });
  await api(`/visits/${visit.id}/checkout`, 400, cashierToken, {
    quote_key: quotePending.quote_key,
    request_id: randomUUID(),
    payment_method: 'CASH',
    cash_received: '50000',
    confirm_pending: true,
  });

  // Bếp làm xong món -> quote_key thay đổi (pending chuyển từ true sang false)
  const itemRow = order.items[0];
  const cooking = await api(`/order-items/${itemRow.id}`, 200, chefToken, { version: itemRow.version, action: 'start' }, 'PATCH');
  await api(`/order-items/${itemRow.id}`, 200, chefToken, { version: cooking.version, action: 'done' }, 'PATCH');

  await api(`/visits/${visit.id}/checkout`, 409, cashierToken, {
    quote_key: quotePending.quote_key,
    request_id: randomUUID(),
    payment_method: 'QR',
    confirm_pending: true,
  });

  const discount = { discount_amount: '10000' };
  const finalQuote = await api(`/visits/${visit.id}/invoice-preview`, 200, cashierToken, discount);
  assert.equal(finalQuote.pending, false);

  const checkoutBody = {
    ...discount,
    quote_key: finalQuote.quote_key,
    request_id: randomUUID(),
    payment_method: 'CASH',
    cash_received: '150000',
  };
  const paid = await api(`/visits/${visit.id}/checkout`, 201, cashierToken, checkoutBody);
  assert.equal(paid.discount_amount, '10000');
  assert.equal(paid.total_amount, '90000');

  // Idempotency khi gửi lại y hệt -> 200; khác request_id hoặc khác số tiền -> 409
  assert.equal((await api(`/visits/${visit.id}/checkout`, 200, cashierToken, checkoutBody)).id, paid.id);
  await api(`/visits/${visit.id}/checkout`, 409, cashierToken, { ...checkoutBody, cash_received: '200000' });
  await api(`/visits/${visit.id}/checkout`, 409, cashierToken, { ...checkoutBody, request_id: randomUUID() });

  // Hóa đơn bất biến dưới tầng DB, bàn chuyển sang CLEANING, tra cứu được theo mã
  await assert.rejects(db.query('UPDATE invoices SET total_amount = 0 WHERE id = $1', [paid.id]));
  await assert.rejects(db.query('DELETE FROM invoice_items WHERE invoice_id = $1', [paid.id]));

  const tables = await api('/tables', 200, cashierToken);
  assert.equal(tables.find((x: { id: string }) => x.id === table.id).status, 'CLEANING');

  const list = await api(`/invoices?code=${paid.code.toLowerCase()}`, 200, cashierToken);
  assert.equal(list.length, 1);
  // Every reprint reads the same stored receipt and does not change the visit.
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.deepEqual(await api(`/invoices/${paid.id}`, 200, cashierToken), paid);
  }
  assert.deepEqual((await db.query('SELECT id, status FROM invoices WHERE visit_id = $1', [visit.id])).rows,
    [{ id: paid.id, status: 'PAID' }]);
  await api('/invoices', 403, waiterToken);
});

test('Checkout · quản lý danh sách voucher, phân quyền và áp dụng tại POS', async (t) => {
  const { api, db, managerToken, waiterToken, chefToken, cashierToken, item, visit } = await prepareCheckoutContext(t);

  // Chỉ Quản lý mới được xem danh sách quản trị mã giảm giá
  await api('/vouchers', 401);
  await api('/vouchers', 403, cashierToken);
  await api('/vouchers', 403, waiterToken);
  await api('/vouchers', 403, chefToken);
  assert.deepEqual(await api('/vouchers', 200, managerToken), []);

  const now = Date.now();
  const fixed = await api('/vouchers', 201, managerToken, {
    code: 'giam20k',
    discount_type: 'FIXED',
    discount_value: '20000',
    min_subtotal: '50000',
    valid_from: new Date(now - 60_000).toISOString(),
    valid_until: new Date(now + 3_600_000).toISOString(),
  });
  const percent = await api('/vouchers', 201, managerToken, {
    code: 'vip15',
    discount_type: 'PERCENT',
    discount_value: '15',
    min_subtotal: '100000',
    valid_from: new Date(now - 60_000).toISOString(),
    valid_until: new Date(now + 3_600_000).toISOString(),
  });
  await api('/vouchers', 201, managerToken, {
    code: 'expired10',
    discount_type: 'PERCENT',
    discount_value: '10',
    min_subtotal: '0',
    valid_from: new Date(now - 7_200_000).toISOString(),
    valid_until: new Date(now - 3_600_000).toISOString(),
  });

  await api('/vouchers', 201, managerToken, {
    code: 'future10',
    discount_type: 'PERCENT',
    discount_value: '10',
    min_subtotal: '0',
    valid_from: new Date(now + 3_600_000).toISOString(),
    valid_until: new Date(now + 7_200_000).toISOString(),
  });
  const inactive = await api('/vouchers', 201, managerToken, {
    code: 'inactive10',
    discount_type: 'FIXED',
    discount_value: '10000',
    min_subtotal: '0',
    valid_from: new Date(now - 60_000).toISOString(),
    valid_until: new Date(now + 3_600_000).toISOString(),
  });
  await db.query('UPDATE vouchers SET is_active = false WHERE id = $1', [inactive.id]);
  await api('/vouchers', 201, managerToken, {
    code: 'min200k',
    discount_type: 'FIXED',
    discount_value: '30000',
    min_subtotal: '200000',
    valid_from: new Date(now - 60_000).toISOString(),
    valid_until: new Date(now + 3_600_000).toISOString(),
  });

  const vouchers = await api('/vouchers', 200, managerToken);
  assert.equal(vouchers.length, 6);
  assert.equal(vouchers.find((v: { code: string }) => v.code === percent.code).discount_type, 'PERCENT');
  assert.equal(vouchers.find((v: { code: string }) => v.code === fixed.code).min_subtotal, '50000');

  // Tạo đơn 2 món = 100.000đ và kiểm tra thông báo từ chối cho từng trường hợp
  await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: randomUUID(),
    send: true,
    items: [{ menu_item_id: item.id, quantity: 2 }],
  });

  const missingErr = await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'KHONGTONTAI' });
  assert.equal(missingErr.error, 'Mã giảm giá không tồn tại');

  const inactiveErr = await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'INACTIVE10' });
  assert.equal(inactiveErr.error, 'Mã giảm giá đã bị vô hiệu hóa');

  const futureErr = await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'FUTURE10' });
  assert.equal(futureErr.error, 'Mã giảm giá chưa đến thời gian áp dụng');

  const expiredErr = await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'EXPIRED10' });
  assert.equal(expiredErr.error, 'Mã giảm giá đã hết hạn');

  const minErr = await api(`/visits/${visit.id}/invoice-preview`, 400, cashierToken, { voucher: 'MIN200K' });
  assert.equal(minErr.error, 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá');

  // Checkout phải kiểm tra lại tính hợp lệ của voucher trước khi thanh toán
  const fixedQuote = await api(`/visits/${visit.id}/invoice-preview`, 200, cashierToken, { voucher: 'giam20k' });
  await db.query('UPDATE vouchers SET is_active = false WHERE id = $1', [fixed.id]);
  const recheckErr = await api(`/visits/${visit.id}/checkout`, 400, cashierToken, {
    voucher: 'giam20k',
    quote_key: fixedQuote.quote_key,
    request_id: randomUUID(),
    payment_method: 'QR',
    confirm_pending: true,
  });
  assert.equal(recheckErr.error, 'Mã giảm giá đã bị vô hiệu hóa');

  const quote = await api(`/visits/${visit.id}/invoice-preview`, 200, cashierToken, { voucher: 'vip15' });
  assert.equal(quote.subtotal, '100000');
  assert.equal(quote.discount_amount, '15000');
  assert.equal(quote.total_amount, '85000');

  const paid = await api(`/visits/${visit.id}/checkout`, 201, cashierToken, {
    voucher: 'vip15',
    quote_key: quote.quote_key,
    request_id: randomUUID(),
    payment_method: 'QR',
    confirm_pending: true,
  });
  assert.equal(paid.discount_amount, '15000');
  assert.equal(paid.total_amount, '85000');
  assert.equal(paid.voucher_code, 'VIP15');

  // Ngừng kích hoạt voucher sau thanh toán không làm thay đổi hóa đơn đã chốt
  await db.query('UPDATE vouchers SET is_active = false WHERE id = $1', [percent.id]);
  const stored = await api(`/invoices/${paid.id}`, 200, cashierToken);
  assert.equal(stored.discount_amount, '15000');
  assert.equal(stored.total_amount, '85000');
  assert.equal(stored.voucher_code, 'VIP15');
});
