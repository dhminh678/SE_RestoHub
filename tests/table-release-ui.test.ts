import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

type WebTest = Awaited<ReturnType<typeof setupWebTest>>;
async function reason(ui: WebTest, value: string) {
  const field = ui.container.querySelector<HTMLTextAreaElement>('dialog textarea[name="reason"]');
  assert.ok(field);
  await ui.act(async () => {
    Object.getOwnPropertyDescriptor(ui.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new ui.window.Event('input', { bubbles: true }));
  });
}
async function consent(ui: WebTest) {
  const checkbox = ui.container.querySelector<HTMLInputElement>('dialog input[type="checkbox"]');
  assert.ok(checkbox);
  await ui.act(async () => checkbox.click());
}

test('Table release UI · cancel preserves cart, explicit consent, failed requests and duplicate-submit lock', async t => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6);
  await ui.click('B03', true);
  await ui.waitFor(() => !!ui.container.querySelector(`[aria-label="Thêm ${f.dish.name}"]`) && !ui.button('Trả bàn về trống').disabled);
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>(`[aria-label="Thêm ${f.dish.name}"]`)!.click());
  await ui.click('Trả bàn về trống');
  assert.equal(ui.container.querySelector('dialog')?.getAttribute('aria-modal'), 'true');
  await reason(ui, 'Khách đổi ý');
  assert.equal(ui.button('Xác nhận trả bàn').disabled, true);
  await consent(ui);
  assert.equal(ui.button('Xác nhận trả bàn').disabled, false);
  await ui.click('Quay lại');
  assert.equal(ui.container.querySelector('dialog'), null);
  assert.equal(ui.container.querySelectorAll('.cart-line').length, 1);
  assert.equal(ui.requests.filter(request => request.path.endsWith('/release')).length, 0);

  await ui.click('Trả bàn về trống');
  await reason(ui, 'Khách rời đi');
  assert.equal(ui.button('Xác nhận trả bàn').disabled, true, 'Reopening must require fresh consent');
  await consent(ui);
  ui.intercept(async request => request.url.pathname.endsWith('/release')
    ? new Response(JSON.stringify({ error: 'Không thể lưu lúc này' }), { status: 503 }) : request.next());
  await ui.click('Xác nhận trả bàn');
  await ui.waitFor(() => !!ui.container.querySelector('dialog [role="alert"]'));
  assert.equal(ui.container.querySelectorAll('[role="alert"]').length, 1, 'The release error must be announced only inside the open dialog');
  assert.match(ui.container.querySelector('dialog [role="alert"]')!.textContent!, /Không thể lưu lúc này/);
  assert.equal(ui.container.querySelector<HTMLTextAreaElement>('dialog textarea')!.value, 'Khách rời đi');
  assert.equal(ui.container.querySelectorAll('.cart-line').length, 1);
  assert.equal(ui.container.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!.checked, true);
  await ui.waitFor(() => !ui.button('Xác nhận trả bàn').disabled);
  await ui.click('Quay lại');
  assert.equal(ui.container.querySelector('dialog'), null);
  assert.equal(ui.container.querySelectorAll('[role="alert"]').length, 1, 'Closing the dialog must keep a single error in the shared feedback area');
  assert.match(ui.container.querySelector('[role="alert"]')!.textContent!, /Không thể lưu lúc này/);
  assert.equal(ui.container.querySelectorAll('.cart-line').length, 1);
  await ui.click('Trả bàn về trống');
  assert.equal(ui.container.querySelectorAll('[role="alert"]').length, 1, 'Reopening must move the error back into the dialog without duplication');
  assert.ok(ui.container.querySelector('dialog [role="alert"]'));
  await reason(ui, 'Khách rời đi');
  await consent(ui);
  await ui.waitFor(() => !ui.button('Xác nhận trả bàn').disabled);

  let unblock!: () => void, started = false;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  ui.intercept(async request => {
    if (request.url.pathname.endsWith('/release')) { started = true; await gate; }
    return request.next();
  });
  try {
    const before = ui.requests.filter(request => request.path.endsWith('/release')).length;
    await ui.click('Xác nhận trả bàn');
    await ui.waitFor(() => started);
    assert.equal(ui.button('Xác nhận trả bàn').disabled, true);
    assert.equal(ui.button('Quay lại').disabled, true);
    const form = ui.container.querySelector<HTMLFormElement>('dialog form')!;
    await ui.act(async () => form.dispatchEvent(new ui.window.Event('submit', { bubbles: true, cancelable: true })));
    assert.equal(ui.requests.filter(request => request.path.endsWith('/release')).length, before + 1);
    await ui.act(async () => unblock());
    await ui.waitFor(() => !ui.container.querySelector('dialog') && ui.container.querySelectorAll('.cart-line').length === 0 &&
      ui.container.querySelector('.table-card[aria-pressed="true"]')?.classList.contains('available') === true);
    const request = ui.requests.filter(request => request.path.endsWith('/release')).at(-1)!;
    assert.deepEqual(request.body, { reason: 'Khách rời đi', discard_drafts: true });
    assert.equal((await ui.api('/invoices', 200, f.sessions.cashier.token)).length, 1, 'Releasing must not add an invoice');
    await ui.click('Xếp khách');
    await ui.waitFor(() => !!ui.container.querySelector('.order-desk') && !ui.button('Trả bàn về trống').disabled);
    assert.equal(ui.container.querySelectorAll('.cart-line').length, 0);
    const next = (await ui.api('/tables', 200, f.sessions.waiter.token)).find((table: any) => table.id === f.tables[2].id);
    assert.notEqual(next.visit_id, f.visits[2].id);
  } finally { unblock(); }
});

test('Table release UI · manager confirms saved drafts, waiter sees blockers and remote releases refresh the table', async t => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const draft = await ui.api(`/visits/${f.visits[2].id}/orders`, 201, f.sessions.waiter.token, {
    request_id: randomUUID(), send: false, items: [{ menu_item_id: f.dish.id, quantity: 1 }],
  });
  await ui.mount(f.sessions.manager);
  await ui.click('Bàn và đặt chỗ');
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6);
  await ui.click('B03', true);
  await ui.waitFor(() => !ui.button('Trả bàn về trống').disabled);
  await ui.click('Trả bàn về trống');
  await reason(ui, 'Bỏ phiếu nháp do khách không dùng dịch vụ');
  assert.ok(ui.container.querySelector('dialog input[type="checkbox"]'));
  assert.equal(ui.button('Xác nhận trả bàn').disabled, true);
  await consent(ui);
  await ui.click('Xác nhận trả bàn');
  await ui.waitFor(() => !ui.container.querySelector('dialog') && ui.container.querySelector('.table-card[aria-pressed="true"]')?.classList.contains('available') === true);
  const items = await ui.api(`/visits/${f.visits[2].id}/order-items`, 200, f.sessions.waiter.token);
  assert.equal(items.find((item: any) => item.order_id === draft.id).status, 'CANCELLED');

  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6);
  await ui.click('B01', true);
  await ui.waitFor(() => !ui.button('Trả bàn về trống').disabled);
  await ui.click('Trả bàn về trống');
  await reason(ui, 'Còn món đang xử lý');
  assert.match(ui.container.querySelector('dialog')!.textContent!, /Còn món chưa hủy/);
  assert.equal(ui.button('Xác nhận trả bàn').disabled, true);
  await ui.click('Quay lại');
  // Another device releases a different occupied table. Socket.IO must refresh
  // the waiter map without a manual reload or creating a duplicate visit.
  let visit: {id:string};
  await ui.act(async () => {
    const emptyTable = await ui.api('/tables', 201, f.sessions.manager.token, { table_number: 'SYNC', capacity: 2 });
    visit = await ui.api(`/tables/${emptyTable.id}/visits`, 201, f.sessions.waiter.token, { guest_count: 1 });
  });
  await ui.waitFor(() => [...ui.container.querySelectorAll('.table-card')].some(card => card.textContent!.includes('SYNC') && card.classList.contains('occupied')));
  await ui.act(async () => { await ui.api(`/visits/${visit!.id}/release`, 200, f.sessions.manager.token, { reason: 'Xếp nhầm' }); });
  await ui.waitFor(() => [...ui.container.querySelectorAll('.table-card')].some(card => card.textContent!.includes('SYNC') && card.classList.contains('available')));
});

test('Table release UI · a dish sent by another device after opening the dialog is rejected and preserves the cart', async t => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  await ui.mount(f.sessions.waiter);
  await ui.waitFor(() => ui.container.querySelectorAll('.table-card').length === 6);
  await ui.click('B03', true);
  await ui.waitFor(() => !!ui.container.querySelector(`[aria-label="Thêm ${f.dish.name}"]`) && !ui.button('Trả bàn về trống').disabled);
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>(`[aria-label="Thêm ${f.dish.name}"]`)!.click());
  await ui.click('Trả bàn về trống'); await reason(ui, 'Xếp nhầm'); await consent(ui);
  let injected = false;
  ui.intercept(async request => {
    if (request.url.pathname.endsWith('/release') && !injected) {
      injected = true;
      await ui.api(`/visits/${f.visits[2].id}/orders`, 201, f.sessions.waiter.token, {
        request_id: randomUUID(), send: true, items: [{ menu_item_id: f.drink.id, quantity: 1 }],
      });
    }
    return request.next();
  });
  await ui.click('Xác nhận trả bàn');
  await ui.waitFor(() => !!ui.container.querySelector('dialog [role="alert"]'));
  assert.match(ui.container.querySelector('dialog')!.textContent!, /Còn món chưa hủy/);
  assert.equal(ui.container.querySelector<HTMLTextAreaElement>('dialog textarea')!.value, 'Xếp nhầm');
  assert.equal(ui.container.querySelectorAll('.cart-line').length, 1);
  assert.equal((await ui.api('/tables', 200, f.sessions.waiter.token)).find((table: any) => table.id === f.tables[2].id).status, 'OCCUPIED');
});
