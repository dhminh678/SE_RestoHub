import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { setupTestApp } from './support.js';

test('Reports · phân quyền, validate kỳ báo cáo và múi giờ Asia/Ho_Chi_Minh', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');
  const cashierToken = await login('cashier');

  await api('/reports/revenue?from=2026-05-01&to=2026-05-02', 403, waiterToken);
  await api('/reports/revenue?from=2026-05-01&to=2026-05-02', 403, chefToken);
  await api('/reports/revenue?from=2026-05-01&to=2026-05-02', 403, cashierToken);

  // Kỳ < 1 ngày hoặc > 365 ngày bị 400
  await api('/reports/revenue?from=2026-05-02&to=2026-05-02', 400, managerToken);
  await api('/reports/revenue?from=2025-01-01&to=2026-06-01', 400, managerToken);

  const b01 = await api('/tables', 201, managerToken, { table_number: 'B01', capacity: 4 });
  const b02 = await api('/tables', 201, managerToken, { table_number: 'B02', capacity: 6 });
  const cat = await api('/menu-categories', 201, managerToken, { name: 'Chính' });
  const m1 = await api('/menu-items', 201, managerToken, {
    code: 'M1',
    name: 'Cơm gà',
    category_id: cat.id,
    sale_price: '60000',
  });
  const m2 = await api('/menu-items', 201, managerToken, {
    code: 'M2',
    name: 'Trà đào',
    category_id: cat.id,
    sale_price: '30000',
  });

  // Bàn B02 đang phục vụ (chưa thanh toán) -> đếm vào occupied_tables
  await api(`/tables/${b02.id}/visits`, 201, waiterToken, { guest_count: 3 });

  // Tạo 2 hóa đơn đóng qua DB để kiểm soát chính xác paid_at tại ranh giới ngày Việt Nam (UTC+7)
  // 2026-05-01T16:59:59Z = 2026-05-01 23:59:59+07 (thuộc ngày 2026-05-01)
  // 2026-05-01T17:00:00Z = 2026-05-02 00:00:00+07 (thuộc ngày 2026-05-02)
  const cashier = await api('/auth/me', 200, cashierToken);
  const waiter = await api('/auth/me', 200, waiterToken);

  async function createPaidVisit(paidAt: string, guestCount: number, itemId: string, itemName: string, qty: number, price: string) {
    const v = (
      await db.query<{ id: string }>(
        'INSERT INTO table_visits(table_id, guest_count, opened_by, opened_at, closed_at) VALUES($1, $2, $3, $4, $4) RETURNING id',
        [b01.id, guestCount, waiter.id, paidAt],
      )
    ).rows[0];
    const ord = (
      await db.query<{ id: string }>(
        'INSERT INTO orders(code, request_id, request_hash, visit_id, created_by, created_at, sent_at) VALUES($1, $2, $3, $4, $5, $6, $6) RETURNING id',
        [`ORD-${randomUUID().slice(0, 8)}`, randomUUID(), '0'.repeat(64), v.id, waiter.id, paidAt],
      )
    ).rows[0];
    const oi = (
      await db.query<{ id: string }>(
        "INSERT INTO order_items(order_id, menu_item_id, item_name, quantity, unit_price, status) VALUES($1, $2, $3, $4, $5, 'SERVED') RETURNING id",
        [ord.id, itemId, itemName, qty, price],
      )
    ).rows[0];
    const total = String(BigInt(qty) * BigInt(price));
    const inv = (
      await db.query<{ id: string }>(
        `INSERT INTO invoices(code, visit_id, table_number, subtotal, discount_amount, payment_method, paid_at, paid_by, checkout_request_id, quote_key)
         VALUES($1, $2, 'B01', $3, 0, 'QR', $4, $5, $6, $7) RETURNING id`,
        [`HD-${randomUUID().slice(0, 8)}`, v.id, total, paidAt, cashier.id, randomUUID(), 'a'.repeat(64)],
      )
    ).rows[0];
    await db.query(
      'INSERT INTO invoice_items(invoice_id, order_item_id, item_name, quantity, unit_price) VALUES($1, $2, $3, $4, $5)',
      [inv.id, oi.id, itemName, qty, price],
    );
  }

  await createPaidVisit('2026-05-01T16:59:59Z', 2, m1.id, 'Cơm gà', 2, '60000'); // 120000
  await createPaidVisit('2026-05-01T17:00:00Z', 4, m2.id, 'Trà đào', 5, '30000'); // 150000

  // Kỳ [2026-05-01, 2026-05-02): chỉ gồm hóa đơn 23:59:59+07
  const day1 = await api('/reports/revenue?from=2026-05-01&to=2026-05-02&group=day', 200, managerToken);
  assert.equal(day1.revenue, '120000');
  assert.equal(day1.invoices, 1);
  assert.equal(day1.guests, '2');
  assert.equal(day1.occupied_tables, 1);
  assert.equal(day1.series.length, 1);
  assert.equal(day1.series[0].period, '2026-05-01');

  // Kỳ [2026-05-01, 2026-05-03): gồm cả 2 ngày và xếp top_items theo số suất giảm dần
  const bothDays = await api('/reports/revenue?from=2026-05-01&to=2026-05-03&group=day', 200, managerToken);
  assert.equal(bothDays.revenue, '270000');
  assert.equal(bothDays.invoices, 2);
  assert.equal(bothDays.guests, '6');
  assert.equal(bothDays.series.length, 2);
  assert.equal(bothDays.top_items[0].item_name, 'Trà đào');
  assert.equal(bothDays.top_items[0].quantity, '5');

  // Nhóm theo tháng
  const monthly = await api('/reports/revenue?from=2026-05-01&to=2026-05-31&group=month', 200, managerToken);
  assert.equal(monthly.series.length, 1);
  assert.equal(monthly.series[0].period, '2026-05-01');
});

test('Reports · thống kê khung giờ cao điểm theo giờ Việt Nam, kỳ rỗng và giới hạn 365 ngày', async (t) => {
  const { api, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');
  const cashierToken = await login('cashier');

  await api('/reports/peak-hours?from=2026-05-01&to=2026-05-02', 403, waiterToken);
  await api('/reports/peak-hours?from=2026-05-01&to=2026-05-02', 403, chefToken);
  await api('/reports/peak-hours?from=2026-05-01&to=2026-05-02', 403, cashierToken);

  // Khoảng ngày sai hoặc vượt giới hạn 365 ngày -> 400
  await api('/reports/peak-hours?from=2026-05-02&to=2026-05-02', 400, managerToken);
  await api('/reports/peak-hours?from=2026-05-05&to=2026-05-01', 400, managerToken);
  await api('/reports/peak-hours?from=2025-01-01&to=2026-01-02', 400, managerToken);

  // Kỳ rỗng trả đủ 24 khung giờ với visits = 0
  const empty = await api('/reports/peak-hours?from=2026-06-01&to=2026-06-02', 200, managerToken);
  assert.equal(empty.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal(empty.unit, 'lượt phục vụ');
  assert.equal(empty.hours.length, 24);
  assert.ok(empty.hours.every((h: { hour: number; visits: number }, idx: number) => h.hour === idx && h.visits === 0));

  const table = await api('/tables', 201, managerToken, { table_number: 'B01', capacity: 4 });
  const waiter = await api('/auth/me', 200, waiterToken);

  for (const openedAt of [
    '2026-05-01T05:15:00Z', // 12:15+07 -> 2026-05-01 giờ 12
    '2026-05-01T05:45:00Z', // 12:45+07 -> 2026-05-01 giờ 12
    '2026-05-01T16:59:59Z', // 23:59:59+07 -> 2026-05-01 giờ 23
    '2026-05-01T17:00:00Z', // 00:00:00+07 -> 2026-05-02 giờ 0
  ]) {
    await db.query(
      'INSERT INTO table_visits(table_id, guest_count, opened_by, opened_at, closed_at) VALUES($1, 2, $2, $3, $3)',
      [table.id, waiter.id, openedAt],
    );
  }

  const day1 = await api('/reports/peak-hours?from=2026-05-01&to=2026-05-02', 200, managerToken);
  assert.equal(day1.hours.length, 24);
  assert.equal(day1.hours[0].visits, 0);
  assert.equal(day1.hours[12].visits, 2);
  assert.equal(day1.hours[23].visits, 1);

  const bothDays = await api('/reports/peak-hours?from=2026-05-01&to=2026-05-03', 200, managerToken);
  assert.equal(bothDays.hours[0].visits, 1);
  assert.equal(bothDays.hours[12].visits, 2);
  assert.equal(bothDays.hours[23].visits, 1);
});

test('Reports · xuất báo cáo Excel (.xlsx) và PDF với phân quyền, tiếng Việt và kỳ rỗng', async (t) => {
  const { api, base, db, login } = await setupTestApp(t);
  const managerToken = await login('manager');
  const waiterToken = await login('waiter');
  const chefToken = await login('chef');
  const cashierToken = await login('cashier');

  const exportFile = (token: string | undefined, query: string) =>
    fetch(`${base}/api/reports/export?${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

  // Phân quyền & validate tham số
  assert.equal((await exportFile(undefined, 'format=xlsx&from=2026-05-01&to=2026-05-02')).status, 401);
  assert.equal((await exportFile(waiterToken, 'format=xlsx&from=2026-05-01&to=2026-05-02')).status, 403);
  assert.equal((await exportFile(chefToken, 'format=pdf&from=2026-05-01&to=2026-05-02')).status, 403);
  assert.equal((await exportFile(cashierToken, 'format=pdf&from=2026-05-01&to=2026-05-02')).status, 403);
  assert.equal((await exportFile(managerToken, 'format=csv&from=2026-05-01&to=2026-05-02')).status, 400);
  assert.equal((await exportFile(managerToken, 'format=xlsx&from=2026-05-02&to=2026-05-02')).status, 400);

  // Kỳ rỗng -> cả .xlsx và .pdf đều trả về hợp lệ với thông báo kỳ rỗng
  const emptyXlsxRes = await exportFile(managerToken, 'format=xlsx&from=2026-06-01&to=2026-06-02&group=day');
  assert.equal(emptyXlsxRes.status, 200);
  assert.equal(
    emptyXlsxRes.headers.get('content-type'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.match(emptyXlsxRes.headers.get('content-disposition') ?? '', /bao-cao-doanh-thu-2026-06-01-2026-06-02\.xlsx/);

  const emptyWb = new ExcelJS.Workbook();
  await emptyWb.xlsx.load(await emptyXlsxRes.arrayBuffer());
  const emptySheet = emptyWb.getWorksheet('Doanh thu');
  assert.ok(emptySheet);
  const emptyRows = emptySheet.getSheetValues().flat().map((v) => String(v ?? ''));
  assert.ok(emptyRows.some((v) => v.includes('Báo cáo doanh thu RestoHub')));
  assert.ok(emptyRows.some((v) => v.includes('Không có hóa đơn đã thanh toán trong kỳ đã chọn.')));
  assert.equal(emptyWb.getWorksheet('Khung giờ cao điểm')?.rowCount, 28); // 4 header/meta rows + 24 giờ

  const emptyPdfRes = await exportFile(managerToken, 'format=pdf&from=2026-06-01&to=2026-06-02&group=day');
  assert.equal(emptyPdfRes.status, 200);
  assert.equal(emptyPdfRes.headers.get('content-type'), 'application/pdf');
  const emptyPdfBytes = new Uint8Array(await emptyPdfRes.arrayBuffer());
  assert.equal(Buffer.from(emptyPdfBytes.slice(0, 5)).toString('ascii'), '%PDF-');

  // Nạp dữ liệu thật và đối chiếu với dashboard
  const table = await api('/tables', 201, managerToken, { table_number: 'B01', capacity: 4 });
  const cat = await api('/menu-categories', 201, managerToken, { name: 'Đặc sản' });
  const dish = await api('/menu-items', 201, managerToken, {
    code: 'DS01',
    name: 'Phở bò đặc biệt',
    category_id: cat.id,
    sale_price: '75000',
  });
  const cashier = await api('/auth/me', 200, cashierToken);
  const waiter = await api('/auth/me', 200, waiterToken);

  const paidAt = '2026-05-10T05:00:00Z'; // 12:00+07
  const v = (
    await db.query<{ id: string }>(
      'INSERT INTO table_visits(table_id, guest_count, opened_by, opened_at, closed_at) VALUES($1, 3, $2, $3, $3) RETURNING id',
      [table.id, waiter.id, paidAt],
    )
  ).rows[0];
  const ord = (
    await db.query<{ id: string }>(
      'INSERT INTO orders(code, request_id, request_hash, visit_id, created_by, created_at, sent_at) VALUES($1, $2, $3, $4, $5, $6, $6) RETURNING id',
      [`ORD-${randomUUID().slice(0, 8)}`, randomUUID(), '0'.repeat(64), v.id, waiter.id, paidAt],
    )
  ).rows[0];
  const oi = (
    await db.query<{ id: string }>(
      "INSERT INTO order_items(order_id, menu_item_id, item_name, quantity, unit_price, status) VALUES($1, $2, $3, 2, '75000', 'SERVED') RETURNING id",
      [ord.id, dish.id, dish.name],
    )
  ).rows[0];
  const inv = (
    await db.query<{ id: string }>(
      `INSERT INTO invoices(code, visit_id, table_number, subtotal, discount_amount, payment_method, paid_at, paid_by, checkout_request_id, quote_key)
       VALUES($1, $2, 'B01', 150000, 0, 'QR', $3, $4, $5, $6) RETURNING id`,
      [`HD-${randomUUID().slice(0, 8)}`, v.id, paidAt, cashier.id, randomUUID(), 'b'.repeat(64)],
    )
  ).rows[0];
  await db.query(
    "INSERT INTO invoice_items(invoice_id, order_item_id, item_name, quantity, unit_price) VALUES($1, $2, $3, 2, '75000')",
    [inv.id, oi.id, dish.name],
  );

  const dashboard = await api('/reports/revenue?from=2026-05-10&to=2026-05-11&group=day', 200, managerToken);
  assert.equal(dashboard.revenue, '150000');

  const xlsxRes = await exportFile(managerToken, 'format=xlsx&from=2026-05-10&to=2026-05-11&group=day');
  assert.equal(xlsxRes.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await xlsxRes.arrayBuffer());
  const sheet = wb.getWorksheet('Doanh thu');
  assert.ok(sheet);
  const cells = sheet.getSheetValues().flat();
  assert.ok(cells.includes(150000));
  assert.ok(cells.includes('Phở bò đặc biệt'));
  assert.ok(cells.includes('Tổng doanh thu (VNĐ)'));

  const pdfRes = await exportFile(managerToken, 'format=pdf&from=2026-05-10&to=2026-05-11&group=day');
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
  assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.ok(pdfBytes.byteLength > 1000);
});
