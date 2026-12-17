import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test, type TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { setupTestApp } from './support.js';

async function fixture(t: TestContext) {
  const context = await setupTestApp(t);
  const { api, login } = context;
  const manager = await login('manager'), waiter = await login('waiter');
  const chef = await login('chef'), cashier = await login('cashier');
  const group = await api('/menu-categories', 201, manager, { name: 'Mì cay' });
  const dish = await api('/menu-items', 201, manager, {
    code: 'MC01', name: 'Mì cay hải sản', category_id: group.id, sale_price: '55000',
  });
  let sequence = 0;
  async function seat() {
    const table = await api('/tables', 201, manager, { table_number: `B${++sequence}`, capacity: 4 });
    const visit = await api(`/tables/${table.id}/visits`, 201, waiter, { guest_count: 2 });
    return { table, visit };
  }
  function order(visitId: string, send = false) {
    return api(`/visits/${visitId}/orders`, 201, waiter, {
      request_id: randomUUID(), send, items: [{ menu_item_id: dish.id, quantity: 1 }],
    });
  }
  return { ...context, manager, waiter, chef, cashier, seat, order, dish };
}

test('Table release · permissions, reason validation, audit, realtime, replay and next visit isolation', async t => {
  const f = await fixture(t);
  const { api, db, manager, waiter, chef, cashier } = f;
  const { table, visit } = await f.seat();
  const path = `/visits/${visit.id}/release`;
  const body = { reason: '  Xếp nhầm bàn  ' };
  await api(path, 401, undefined, body);
  for (const token of [chef, cashier]) await api(path, 403, token, body);
  for (const invalid of [{}, { reason: ' ' }, { reason: 'x'.repeat(501) }, { reason: 'Sai', discard_drafts: 'yes' }]) {
    await api(path, 400, waiter, invalid);
  }
  await api('/visits/bad/release', 400, waiter, body);
  await api('/visits/999999/release', 404, waiter, body);
  const sockets = await Promise.all([waiter, manager, cashier].map(token => f.connectSocket(token)));
  const events = sockets.map(socket => new Promise<unknown>(resolve => socket.once('TABLE_UPDATED_EVENT', resolve)));
  const released = await api(path, 200, waiter, body);
  for (const event of events) assert.deepEqual(await event, { id: table.id });
  assert.equal(released.visit_id, visit.id);
  assert.equal(released.release_reason, 'Xếp nhầm bàn');
  const stored = (await db.query('SELECT * FROM table_visits WHERE id=$1', [visit.id])).rows[0];
  assert.ok(stored.closed_at);
  assert.equal(stored.released_by, (await db.query("SELECT id FROM employees WHERE username='waiter'")).rows[0].id);
  assert.deepEqual(await api(path, 200, manager, { reason: 'Không được ghi đè' }), released);
  let tables = await api('/tables', 200, waiter);
  assert.equal(tables[0].status, 'AVAILABLE');
  assert.equal(tables[0].visit_id, null);
  const next = await api(`/tables/${table.id}/visits`, 201, waiter, { guest_count: 1 });
  assert.notEqual(next.id, visit.id);
  assert.deepEqual(await api(path, 200, waiter, body), released);
  tables = await api('/tables', 200, waiter);
  assert.equal(tables[0].status, 'OCCUPIED');
  assert.equal(tables[0].visit_id, next.id);
  assert.equal((await db.query('SELECT count(*) AS count FROM table_visits WHERE table_id=$1 AND closed_at IS NULL', [table.id])).rows[0].count, '1');
  await api(`/visits/${visit.id}/orders`, 409, waiter, {
    request_id: randomUUID(), send: true, items: [{ menu_item_id: f.dish.id, quantity: 1 }],
  });
  await api(`/visits/${visit.id}/invoice-preview`, 409, cashier, {});
  assert.equal((await db.query('SELECT count(*) AS count FROM invoices')).rows[0].count, '0');
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  const report = await api(`/reports/revenue?from=${today}&to=${tomorrow}`, 200, manager);
  assert.equal(report.revenue, '0'); assert.equal(report.invoices, 0); assert.equal(report.guests, '0');
  await api(`/visits/${next.id}/release`, 200, manager, { reason: 'Khách rời đi' });
});

test('Table release · explicit draft consent, cancelled history and rollback keep all-or-nothing state', async t => {
  const f = await fixture(t);
  const { api, db, waiter } = f;
  const { visit, table } = await f.seat();
  const draft = await f.order(visit.id);
  const lines = await api(`/visits/${visit.id}/order-items`, 200, waiter);
  const path = `/visits/${visit.id}/release`;
  assert.match((await api(path, 409, waiter, { reason: 'Khách chưa gọi món' })).error, /xác nhận bỏ/);
  assert.deepEqual(await api(`/visits/${visit.id}/order-items`, 200, waiter), lines);
  const queued = await f.order(visit.id, true);
  await api(path, 409, waiter, { reason: 'Khách rời đi', discard_drafts: true });
  assert.equal((await api(`/visits/${visit.id}/order-items`, 200, waiter))[0].status, 'DRAFT');
  const cancelled = await api(`/order-items/${queued.items[0].id}`, 200, waiter,
    { action: 'cancel', version: queued.items[0].version }, 'PATCH');

  await db.query(`CREATE FUNCTION reject_release_test() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.status='AVAILABLE' THEN RAISE EXCEPTION 'test rollback' USING ERRCODE='23514'; END IF; RETURN NEW; END $$`);
  await db.query('CREATE TRIGGER reject_release_test BEFORE UPDATE ON dining_tables FOR EACH ROW EXECUTE FUNCTION reject_release_test()');
  await api(path, 400, waiter, { reason: 'Khách rời đi', discard_drafts: true });
  assert.equal((await db.query('SELECT closed_at FROM table_visits WHERE id=$1', [visit.id])).rows[0].closed_at, null);
  assert.equal((await db.query('SELECT status FROM dining_tables WHERE id=$1', [table.id])).rows[0].status, 'OCCUPIED');
  assert.equal((await api(`/visits/${visit.id}/order-items`, 200, waiter))[0].status, 'DRAFT');
  await db.query('DROP TRIGGER reject_release_test ON dining_tables');
  await db.query('DROP FUNCTION reject_release_test()');

  await api(path, 200, waiter, { reason: 'Khách rời đi', discard_drafts: true });
  const after = await api(`/visits/${visit.id}/order-items`, 200, waiter);
  const abandoned = after.find((item: any) => item.order_id === draft.id);
  assert.equal(abandoned.status, 'CANCELLED');
  assert.equal(abandoned.version, lines[0].version + 1);
  assert.match(abandoned.cancel_reason, /Bỏ món nháp khi trả bàn: Khách rời đi/);
  assert.equal(after.find((item: any) => item.id === cancelled.id).version, cancelled.version);
  await api(`/orders/${draft.id}/send`, 409, waiter, {});
  assert.equal((await db.query('SELECT count(*) AS count FROM invoices')).rows[0].count, '0');
  const onlyCancelled = await f.seat();
  const order = await f.order(onlyCancelled.visit.id, true);
  await api(`/order-items/${order.items[0].id}`, 200, waiter, { action: 'cancel', version: order.items[0].version }, 'PATCH');
  await api(`/visits/${onlyCancelled.visit.id}/release`, 200, waiter, { reason: 'Toàn bộ món đã hủy' });
});

test('Table release · QUEUED/COOKING/DONE/SERVED and paid visits cannot bypass checkout or cleaning', async t => {
  const f = await fixture(t);
  const { api, db, waiter, chef, cashier } = f;
  const { visit, table } = await f.seat();
  const order = await f.order(visit.id, true);
  let item = order.items[0];
  for (const action of [null, 'start', 'done', 'served']) {
    if (action) item = await api(`/order-items/${item.id}`, 200, action === 'served' ? waiter : chef,
      { version: item.version, action }, 'PATCH');
    const error = await api(`/visits/${visit.id}/release`, 409, waiter, { reason: 'Không được bỏ qua thanh toán', discard_drafts: true });
    assert.match(error.error, /Còn món chưa hủy/);
    assert.equal((await db.query('SELECT closed_at FROM table_visits WHERE id=$1', [visit.id])).rows[0].closed_at, null);
    assert.equal((await db.query('SELECT status FROM dining_tables WHERE id=$1', [table.id])).rows[0].status, 'OCCUPIED');
  }
  const quote = await api(`/visits/${visit.id}/invoice-preview`, 200, cashier, {});
  const invoice = await api(`/visits/${visit.id}/checkout`, 201, cashier, {
    request_id: randomUUID(), quote_key: quote.quote_key, payment_method: 'CASH', cash_received: '100000',
  });
  assert.match((await api(`/visits/${visit.id}/release`, 409, waiter, { reason: 'Bàn đã trả tiền' })).error, /Đã dọn xong/);
  assert.deepEqual(await api(`/invoices/${invoice.id}`, 200, cashier), invoice);
  assert.equal((await db.query('SELECT released_by FROM table_visits WHERE id=$1', [visit.id])).rows[0].released_by, null);
  await api(`/tables/${table.id}/cleaned`, 204, waiter, {});
});

test('Table release · simultaneous create/send/release and duplicate releases preserve a single consistent outcome', async t => {
  const f = await fixture(t);
  const headers = { Authorization: `Bearer ${f.waiter}`, 'Content-Type': 'application/json' };
  const post = (path: string, body: object) => fetch(`${f.base}/api${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  for (const mode of ['create', 'send']) {
    for (const releaseFirst of [false, true]) {
      const { visit, table } = await f.seat();
      const draft = mode === 'send' ? await f.order(visit.id) : null;
      const release = () => post(`/visits/${visit.id}/release`, { reason: 'Khách rời đi', discard_drafts: true });
      const send = () => post(draft ? `/orders/${draft.id}/send` : `/visits/${visit.id}/orders`, draft ? {} : {
        request_id: randomUUID(), send: true, items: [{ menu_item_id: f.dish.id, quantity: 1 }],
      });
      const responses = await Promise.all((releaseFirst ? [release, send] : [send, release]).map(run => run()));
      const released = responses[releaseFirst ? 0 : 1], sent = responses[releaseFirst ? 1 : 0];
      assert.ok((released.status === 200 && sent.status === 409) || (released.status === 409 && sent.ok),
        `release=${released.status}, send=${sent.status}`);
      const stored = (await f.db.query('SELECT * FROM table_visits WHERE id=$1', [visit.id])).rows[0];
      const items = await f.api(`/visits/${visit.id}/order-items`, 200, f.waiter);
      assert.equal(Boolean(stored.closed_at), released.ok);
      assert.equal((await f.db.query('SELECT status FROM dining_tables WHERE id=$1', [table.id])).rows[0].status, released.ok ? 'AVAILABLE' : 'OCCUPIED');
      assert.ok(items.every((item: any) => item.status === (released.ok ? 'CANCELLED' : 'QUEUED')));
    }
  }
  const { visit } = await f.seat();
  const duplicates = await Promise.all(['Lần đầu', 'Lần hai'].map(reason => post(`/visits/${visit.id}/release`, { reason })));
  assert.deepEqual(duplicates.map(response => response.status), [200, 200]);
  assert.deepEqual(await duplicates[0].json(), await duplicates[1].json());
  assert.equal((await f.db.query('SELECT count(*) AS count FROM invoices')).rows[0].count, '0');
});

test('Table release migration · upgrade preserves existing open/closed visits and requires complete release audit', async t => {
  const db = await PGlite.create({ extensions: { btree_gist }, parsers: { 20: String } });
  t.after(() => db.close());
  const directory = new URL('../db/migrations/', import.meta.url);
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql') && name < '008').sort()) {
    await db.exec(await readFile(new URL(name, directory), 'utf8'));
  }
  await db.exec(`INSERT INTO employees(username,full_name,password_hash,role_code) VALUES('old','Cũ','test','WAITER');
    INSERT INTO dining_tables(table_number,capacity) VALUES('OLD',4);
    INSERT INTO table_visits(table_id,guest_count,opened_by,closed_at) VALUES(1,2,1,now());
    INSERT INTO table_visits(table_id,guest_count,opened_by) VALUES(1,1,1)`);
  const before = (await db.query<Record<string, unknown>>('SELECT * FROM table_visits ORDER BY id')).rows;
  await db.exec(await readFile(new URL('008_release_unused_visit.sql', directory), 'utf8'));
  assert.deepEqual((await db.query('SELECT * FROM table_visits ORDER BY id')).rows,
    before.map(visit => ({ ...visit, released_by: null, release_reason: null })));
  for (const change of ["released_by=1", "release_reason='Lý do'", "released_by=1,release_reason=' '", "released_by=1,release_reason='Khách rời đi'"]) {
    await assert.rejects(db.query(`UPDATE table_visits SET ${change} WHERE id=2`), { code: '23514' });
  }
  await db.query("UPDATE table_visits SET closed_at=now(),released_by=1,release_reason='Khách rời đi' WHERE id=2");
});
