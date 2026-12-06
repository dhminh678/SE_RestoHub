
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupTestApp } from './support.js';

test('Tables · tạo/sửa bàn và bảo vệ sức chứa theo lịch đặt hoặc lượt đang phục vụ', async (t) => {
  const { api, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');

  await api('/tables', 403, chefToken);
  await api('/tables', 403, waiterToken, { table_number: 'B01', capacity: 4 });

  const b01 = await api('/tables', 201, managerToken, { table_number: 'b01', capacity: 4, display_order: 1 });
  assert.equal(b01.table_number, 'B01');
  await api('/tables', 409, managerToken, { table_number: 'B01', capacity: 4 });

  // Tạo lịch đặt bàn 4 khách -> không cho giảm sức chứa xuống 2
  const now = Date.now();
  const booking = await api('/reservations', 201, waiterToken, {
    table_id: b01.id,
    guest_name: 'Anh Minh',
    guest_phone: '0901234567',
    guest_count: 4,
    starts_at: new Date(now + 15 * 60_000).toISOString(),
    ends_at: new Date(now + 90 * 60_000).toISOString(),
  });
  await api(`/tables/${b01.id}`, 409, managerToken, { capacity: 2 }, 'PATCH');

  // Hủy lịch đặt -> có thể giảm sức chứa nếu không còn khách đang ngồi
  await api(`/reservations/${booking.id}`, 200, waiterToken, { status: 'CANCELLED' }, 'PATCH');
  const resized = await api(`/tables/${b01.id}`, 200, managerToken, { capacity: 2 }, 'PATCH');
  assert.equal(resized.capacity, 2);

  // Mở bàn 2 khách -> không cho giảm sức chứa xuống 1
  await api(`/tables/${b01.id}/visits`, 201, waiterToken, { guest_count: 2 });
  await api(`/tables/${b01.id}`, 409, managerToken, { capacity: 1 }, 'PATCH');
});

test('Tables · đặt bàn: chặn trùng giờ, cho phép giờ liền kề và đặt lại sau khi hủy', async (t) => {
  const { api, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const cashierToken = await login('cashier');

  const table = await api('/tables', 201, managerToken, { table_number: 'B02', capacity: 4 });
  await api('/reservations', 403, cashierToken);

  const now = Date.now();
  const start = new Date(now + 20 * 60_000).toISOString();
  const end = new Date(now + 2 * 3_600_000).toISOString();

  // Quá sức chứa hoặc giờ quá khứ bị từ chối
  await api('/reservations', 409, waiterToken, {
    table_id: table.id,
    guest_name: 'Đoàn đông',
    guest_phone: '0901234567',
    guest_count: 6,
    starts_at: start,
    ends_at: end,
  });
  await api('/reservations', 400, waiterToken, {
    table_id: table.id,
    guest_name: 'Quá khứ',
    guest_phone: '0901234567',
    guest_count: 2,
    starts_at: new Date(now - 60_000).toISOString(),
    ends_at: end,
  });

  const first = await api('/reservations', 201, waiterToken, {
    table_id: table.id,
    guest_name: 'Chị Lan',
    guest_phone: '0901234567',
    guest_count: 2,
    starts_at: start,
    ends_at: end,
  });

  // Bàn đang có lịch trong 30 phút tới -> display_status = RESERVED
  const tables = await api('/tables', 200, waiterToken);
  assert.equal(tables[0].status, 'AVAILABLE');
  assert.equal(tables[0].display_status, 'RESERVED');

  // Khoảng giao nhau bị 409, khoảng liền kề được chấp nhận
  await api('/reservations', 409, waiterToken, {
    table_id: table.id,
    guest_name: 'Trùng giờ',
    guest_phone: '0909999999',
    guest_count: 2,
    starts_at: new Date(now + 60 * 60_000).toISOString(),
    ends_at: new Date(now + 3 * 3_600_000).toISOString(),
  });
  await api('/reservations', 201, waiterToken, {
    table_id: table.id,
    guest_name: 'Liền kề',
    guest_phone: '0908888888',
    guest_count: 2,
    starts_at: end,
    ends_at: new Date(now + 3 * 3_600_000).toISOString(),
  });

  // Sửa và hủy lịch đầu tiên -> không thể sửa lịch đã hủy, nhưng có thể đặt lại khung giờ đó
  await api(`/reservations/${first.id}`, 200, waiterToken, {
    table_id: table.id,
    guest_name: 'Chị Lan (đổi số)',
    guest_phone: '0901234567',
    guest_count: 3,
    starts_at: start,
    ends_at: end,
  }, 'PATCH');
  await api(`/reservations/${first.id}`, 200, waiterToken, { status: 'CANCELLED' }, 'PATCH');
  await api(`/reservations/${first.id}`, 409, waiterToken, { status: 'CANCELLED' }, 'PATCH');

  await api('/reservations', 201, waiterToken, {
    table_id: table.id,
    guest_name: 'Khách mới thế chỗ',
    guest_phone: '0907777777',
    guest_count: 2,
    starts_at: start,
    ends_at: end,
  });
});

test('Tables · nhận khách theo phiếu đặt bàn và điều kiện dọn bàn sau thanh toán', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');

  const table = await api('/tables', 201, managerToken, { table_number: 'B03', capacity: 4 });
  const now = Date.now();
  const nearBooking = await api('/reservations', 201, waiterToken, {
    table_id: table.id,
    guest_name: 'Khách hẹn gần',
    guest_phone: '0901234567',
    guest_count: 2,
    starts_at: new Date(now + 10 * 60_000).toISOString(),
    ends_at: new Date(now + 2 * 3_600_000).toISOString(),
  });

  // Đang giữ chỗ trong 30 phút -> bắt buộc truyền đúng reservation_id
  await api(`/tables/${table.id}/visits`, 409, waiterToken, { guest_count: 2 });
  await api(`/tables/${table.id}/visits`, 400, waiterToken, { guest_count: 5, reservation_id: nearBooking.id });

  const visit = await api(`/tables/${table.id}/visits`, 201, waiterToken, {
    guest_count: 2,
    reservation_id: nearBooking.id,
  });
  await api(`/tables/${table.id}/visits`, 409, waiterToken, { guest_count: 2 });
  await api(`/tables/${table.id}/cleaned`, 409, waiterToken, {});

  // Giả lập bàn đang CLEANING nhưng vẫn còn món ở trạng thái QUEUED -> chặn dọn xong
  const cat = await api('/menu-categories', 201, managerToken, { name: 'Món phụ' });
  const item = await api('/menu-items', 201, managerToken, {
    code: 'MP01',
    name: 'Khoai tây chiên',
    category_id: cat.id,
    sale_price: '35000',
  });
  const order = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: crypto.randomUUID(),
    send: true,
    items: [{ menu_item_id: item.id, quantity: 1 }],
  });
  await db.query("UPDATE dining_tables SET status = 'CLEANING' WHERE id = $1", [table.id]);
  await api(`/tables/${table.id}/cleaned`, 409, waiterToken, {});

  // Khi tất cả món đã CANCELLED hoặc SERVED -> cho phép dọn xong về AVAILABLE
  await api(`/order-items/${order.items[0].id}`, 200, waiterToken, {
    version: order.items[0].version,
    action: 'cancel',
    kitchen_approved: true,
  }, 'PATCH');
  await api(`/tables/${table.id}/cleaned`, 204, waiterToken, {});
  const after = await api('/tables', 200, waiterToken);
  assert.equal(after[0].status, 'AVAILABLE');
});

test('Tables · trả bàn khi khách chưa sử dụng dịch vụ và không đóng lượt mới khi retry', async (t) => {
  const { api, db, login } = await setupTestApp(t);

  const managerToken = await login('manager');
  const waiterToken = await login('waiter');

  const table = await api('/tables', 201, managerToken, {
    table_number: 'B04',
    capacity: 4,
  });

  const visit = await api(`/tables/${table.id}/visits`, 201, waiterToken, {
    guest_count: 2,
  });

  await api(`/tables/${table.id}/release`, 204, waiterToken, {
    visit_id: visit.id,
    reason: 'Khách chưa sử dụng dịch vụ',
  });

  const closedVisit = await db.query(
    'SELECT * FROM table_visits WHERE id = $1',
    [visit.id],
  );

  assert.ok(closedVisit.rows[0].closed_at);
  assert.ok(closedVisit.rows[0].closed_by);
  assert.equal(closedVisit.rows[0].close_reason, 'Khách chưa sử dụng dịch vụ');

  const tables = await api('/tables', 200, waiterToken);
  assert.equal(tables.find((row: { id: string }) => row.id === table.id).status, 'AVAILABLE');

  // Tạo lượt mới rồi gửi lại yêu cầu trả bàn của lượt cũ.
  await api(`/tables/${table.id}/visits`, 201, waiterToken, {
    guest_count: 2,
  });

  await api(`/tables/${table.id}/release`, 204, waiterToken, {
    visit_id: visit.id,
  });

  const activeVisits = await db.query(
    'SELECT id FROM table_visits WHERE table_id = $1 AND closed_at IS NULL',
    [table.id],
  );

  assert.equal(activeVisits.rows.length, 1);
});

test('Tables · trả bàn yêu cầu xác nhận bỏ món nháp đã lưu', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');

  const table = await api('/tables', 201, managerToken, {
    table_number: 'B05',
    capacity: 4,
  });
  const visit = await api(`/tables/${table.id}/visits`, 201, waiterToken, {
    guest_count: 2,
  });

  const category = await api('/menu-categories', 201, managerToken, {
    name: 'Món nháp',
  });
  const item = await api('/menu-items', 201, managerToken, {
    code: 'MN01',
    name: 'Món thử',
    category_id: category.id,
    sale_price: '25000',
  });

  await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: crypto.randomUUID(),
    send: false,
    items: [{ menu_item_id: item.id, quantity: 1 }],
  });

  // Không xác nhận bỏ món nháp -> từ chối trả bàn.
  await api(`/tables/${table.id}/release`, 409, waiterToken, {
    visit_id: visit.id,
  });

  const stillOpen = await db.query(
    'SELECT closed_at FROM table_visits WHERE id = $1',
    [visit.id],
  );
  assert.equal(stillOpen.rows[0].closed_at, null);

  // Xác nhận bỏ món nháp -> trả bàn thành công.
  await api(`/tables/${table.id}/release`, 204, waiterToken, {
    visit_id: visit.id,
    discard_drafts: true,
  });

  const cancelledItem = await db.query(
    `SELECT i.status
     FROM order_items i
     JOIN orders o ON o.id = i.order_id
     WHERE o.visit_id = $1`,
    [visit.id],
  );

  assert.equal(cancelledItem.rows.length, 1);
  assert.equal(cancelledItem.rows[0].status, 'CANCELLED');
});

test('Tables · không cho trả bàn khi còn món đã gửi chưa hủy hợp lệ', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');

  const table = await api('/tables', 201, managerToken, {
    table_number: 'B06',
    capacity: 4,
  });
  const visit = await api(`/tables/${table.id}/visits`, 201, waiterToken, {
    guest_count: 2,
  });

  const category = await api('/menu-categories', 201, managerToken, {
    name: 'Món đã gửi',
  });
  const item = await api('/menu-items', 201, managerToken, {
    code: 'MS01',
    name: 'Món đã gửi bếp',
    category_id: category.id,
    sale_price: '30000',
  });

  const order = await api(`/visits/${visit.id}/orders`, 201, waiterToken, {
    request_id: crypto.randomUUID(),
    send: true,
    items: [{ menu_item_id: item.id, quantity: 1 }],
  });

  // Món đã gửi bếp chưa hủy hợp lệ -> từ chối trả bàn.
  await api(`/tables/${table.id}/release`, 409, waiterToken, {
    visit_id: visit.id,
  });

  const stillOpen = await db.query(
    'SELECT closed_at FROM table_visits WHERE id = $1',
    [visit.id],
  );
  assert.equal(stillOpen.rows[0].closed_at, null);

  // Hủy món với xác nhận của bếp -> có thể trả bàn.
  await api(`/order-items/${order.items[0].id}`, 200, waiterToken, {
    version: order.items[0].version,
    action: 'cancel',
    kitchen_approved: true,
  }, 'PATCH');

  await api(`/tables/${table.id}/release`, 204, waiterToken, {
    visit_id: visit.id,
  });

  const closedVisit = await db.query(
    'SELECT closed_at FROM table_visits WHERE id = $1',
    [visit.id],
  );
  assert.ok(closedVisit.rows[0].closed_at);
});
