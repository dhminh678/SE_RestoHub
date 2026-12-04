import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import React from 'react';
import { createRoot } from 'react-dom/client';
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

test('Reports · UI biểu đồ và bảng khung giờ cao điểm đủ 24 giờ, khớp dữ liệu và cập nhật khi đổi ngày', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost:5173',
  });
  const win = dom.window;
  const prevGlobals = {
    React: (globalThis as Record<string, unknown>).React,
    window: globalThis.window,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
    fetch: globalThis.fetch,
    Event: globalThis.Event,
    FormData: globalThis.FormData,
  };

  Object.assign(globalThis, {
    React,
    window: win,
    document: win.document,
    sessionStorage: win.sessionStorage,
    Event: win.Event,
    FormData: win.FormData,
  });

  win.sessionStorage.setItem(
    'restohub.session',
    JSON.stringify({ token: 'test-token', user: { id: '1', full_name: 'Quản lý', role_code: 'MANAGER' } }),
  );

  const makeHours = (overrides: Record<number, number>) =>
    Array.from({ length: 24 }, (_, hour) => ({ hour, visits: overrides[hour] ?? 0 }));

  let useUpdatedRange = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/reports/revenue?')) {
      return new Response(
        JSON.stringify({
          revenue: '150000',
          invoices: 1,
          guests: '2',
          occupied_tables: 0,
          series: [],
          top_items: [],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/api/reports/peak-hours?')) {
      if (url.includes('from=2026-05-01')) useUpdatedRange = true;
      const hours = useUpdatedRange
        ? makeHours({ 9: 4, 19: 7 })
        : makeHours({ 12: 3, 20: 5 });
      return new Response(
        JSON.stringify({
          from: useUpdatedRange ? '2026-05-01' : '2026-05-02',
          to: useUpdatedRange ? '2026-05-02' : '2026-05-03',
          timezone: 'Asia/Ho_Chi_Minh',
          unit: 'lượt phục vụ',
          hours,
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  const adminModulePath = '../apps/web/src/admin.tsx';
  const { Reports } = (await import(adminModulePath)) as {
    Reports: React.ComponentType<{ refresh: number; reload: () => void }>;
  };

  const container = win.document.getElementById('root')!;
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
  });

  root.render(React.createElement(Reports, { refresh: 0, reload: () => undefined }));
  await waitFor(() => container.querySelectorAll('.peak-chart .peak-col').length === 24);

  const assertChartAndTableMatch = (expected: Record<number, number>) => {
    const cols = Array.from(container.querySelectorAll('.peak-chart .peak-col'));
    assert.equal(cols.length, 24);
    const tables = Array.from(container.querySelectorAll('table'));
    const peakTable = tables[tables.length - 1];
    assert.ok(peakTable);
    const rows = Array.from(peakTable.querySelectorAll('tbody tr'));
    assert.equal(rows.length, 24);

    for (let hour = 0; hour < 24; hour++) {
      const colCount = cols[hour].querySelector('.peak-count')?.textContent?.trim();
      const rowCells = Array.from(rows[hour].querySelectorAll('td'));
      const tableCount = rowCells[1]?.textContent?.trim();
      const expectedCount = String(expected[hour] ?? 0);
      assert.equal(colCount, expectedCount);
      assert.equal(tableCount, expectedCount);
    }
  };

  // Kỳ ban đầu: biểu đồ 24 cột và bảng 24 dòng khớp nhau
  assertChartAndTableMatch({ 12: 3, 20: 5 });

  // Đổi khoảng ngày và bấm Xem báo cáo -> cả biểu đồ lẫn bảng cùng cập nhật
  const fromInput = container.querySelector('input[name="from"]') as HTMLInputElement;
  const toInput = container.querySelector('input[name="to"]') as HTMLInputElement;
  fromInput.value = '2026-05-01';
  toInput.value = '2026-05-02';
  const form = fromInput.closest('form');
  assert.ok(form);
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => container.querySelectorAll('.peak-chart .peak-count')[9]?.textContent?.trim() === '4');

  assertChartAndTableMatch({ 9: 4, 19: 7 });
});
