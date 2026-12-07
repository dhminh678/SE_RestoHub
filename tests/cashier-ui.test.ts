import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

test('POS hiển thị voucher đã lưu khi tra cứu, hỗ trợ hóa đơn cũ và in từ nội dung đang mở', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);
  const token = f.sessions.cashier.token;
  const now = Date.now();
  await ui.api('/vouchers', 201, f.sessions.manager.token, {
    code: 'SALE10', discount_type: 'PERCENT', discount_value: '10',
    valid_from: new Date(now - 3600_000).toISOString(),
    valid_until: new Date(now + 3600_000).toISOString(),
  });
  const visit = f.visits[0];
  const quote = await ui.api(`/visits/${visit.id}/invoice-preview`, 200, token, { voucher: 'SALE10' });
  const paid = await ui.api(`/visits/${visit.id}/checkout`, 201, token, {
    voucher: 'SALE10', quote_key: quote.quote_key, request_id: randomUUID(),
    payment_method: 'CASH', cash_received: '200000', confirm_pending: true,
  });

  for (const scenario of [
    { invoice: paid, legacy: false, expectedVoucher: 'SALE10' },
    { invoice: f.invoice, legacy: false, expectedVoucher: null },
    { invoice: f.invoice, legacy: true, expectedVoucher: null },
  ]) {
    await ui.mount(f.sessions.cashier, async (request) => {
      const response = await request.next();
      if (scenario.legacy && request.url.pathname === `/api/invoices/${scenario.invoice.id}`) {
        const body = await response.json();
        delete body.voucher_code;
        return new Response(JSON.stringify(body), { status: response.status });
      }
      return response;
    });
    await ui.waitFor(() => ui.container.querySelector('.connection.online') !== null);
    await ui.click('Tra cứu hóa đơn');
    await ui.fill('Mã hóa đơn', scenario.invoice.code);
    await ui.click('Tra cứu');
    await ui.waitFor(() => {
      const rows = ui.container.querySelectorAll('tbody tr');
      return rows.length === 1 && rows[0].textContent?.includes(scenario.invoice.code) === true;
    });
    await ui.click('Xem hóa đơn');
    await ui.waitFor(() => ui.container.querySelector('.invoice-receipt h2')?.textContent === scenario.invoice.code);
    const receipt = ui.container.querySelector('.invoice-receipt')!;
    const voucher = receipt.querySelector('.invoice-voucher');
    if (scenario.expectedVoucher) {
      assert.equal(voucher?.textContent, `Mã giảm giá: ${scenario.expectedVoucher}`);
    } else {
      assert.equal(voucher, null);
    }
    const beforePrint = receipt.textContent;
    const requestsBeforePrint = ui.requests.length;
    let printCalls = 0;
    ui.window.print = () => { printCalls++; };
    ui.intercept(async () => { throw new TypeError('Simulated offline'); });
    await ui.click('In hóa đơn');
    assert.equal(printCalls, 1);
    assert.equal(ui.requests.length, requestsBeforePrint);
    assert.equal(receipt.textContent, beforePrint);
    ui.intercept(undefined);
    await ui.act(async () => {
      assert.deepEqual(await ui.api(`/invoices/${scenario.invoice.id}`, 200, token), scenario.invoice);
      const saved = await ui.db.query('SELECT id, status FROM invoices WHERE visit_id = $1', [scenario.invoice.visit_id]);
      assert.deepEqual(saved.rows, [{ id: scenario.invoice.id, status: 'PAID' }]);
    });
  }
});

test('POS giữ bàn đang thanh toán khi request chưa trả về, rồi mở đúng hóa đơn và cho chọn bàn khác',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const path=`/api/visits/${f.visits[0].id}/checkout`;
  let release!:()=>void,started=false;
  const gate=new Promise<void>((resolve)=>{release=resolve;});
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===path && request.init?.method==='POST'){
      started=true;
      await gate;
    }
    return request.next();
  });
  await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
  await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
  try {
    await ui.click('Xác nhận đã nhận tiền');
    await ui.waitFor(()=>started,'The checkout request must remain pending');
    assert.equal(ui.button('Bàn B02',true).disabled,true,'Another table must be disabled while checkout is pending');
    await ui.click('Bàn B02',true);
    assert.equal(ui.container.querySelector('.invoice-heading h3')?.textContent,'Bàn B01');
    assert.equal(ui.button('Bàn B01',true).getAttribute('aria-pressed'),'true');
    assert.equal(ui.button('Bàn B02',true).getAttribute('aria-pressed'),'false');
    await ui.click('Tra cứu hóa đơn');
    await ui.waitFor(()=>ui.container.textContent?.includes(f.invoice.code)===true);
    assert.equal(ui.button('Xem hóa đơn').disabled,true,'Opening history must not replace the pending checkout');
    await ui.click('Xem hóa đơn');await ui.click('Thanh toán');
    assert.equal(ui.container.querySelector('.invoice-heading h3')?.textContent,'Bàn B01');
  } finally {release();}
  await ui.waitFor(()=>ui.container.querySelector('.printable')!==null);
  assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B01/);
  assert.equal(ui.button('Bàn B02',true).disabled,false);
  assert.equal(ui.requests.filter((request)=>request.path===path && request.method==='POST').length,1);
  await ui.click('Bàn B02',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B02');
  assert.equal(ui.container.querySelector('.printable'),null);
  assert.equal(ui.requests.some((request)=>request.path===`/api/visits/${f.visits[1].id}/checkout`),false);
  await ui.unmount();
  const {rows}=await ui.db.query('SELECT visit_id,table_number FROM invoices WHERE visit_id IN ($1,$2)',[f.visits[0].id,f.visits[1].id]);
  assert.deepEqual(rows,[{visit_id:f.visits[0].id,table_number:'B01'}]);
});

test('POS mở lại chọn bàn khi checkout bị từ chối và giữ dữ liệu để xem lại báo giá',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const path=`/api/visits/${f.visits[0].id}/checkout`;
  let release!:()=>void,started=false;
  const gate=new Promise<void>((resolve)=>{release=resolve;});
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===path && request.init?.method==='POST'){
      started=true;
      await gate;
    }
    return request.next();
  });
  await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
  await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
  try {
    await ui.click('Xác nhận đã nhận tiền');
    await ui.waitFor(()=>started);
    assert.equal(ui.button('Bàn B02',true).disabled,true);
    // Change the saved order while the original checkout payload is waiting.
    await ui.act(async()=>{await ui.api(`/visits/${f.visits[0].id}/orders`,201,f.sessions.waiter.token,{
      request_id:randomUUID(),send:true,items:[{menu_item_id:f.drink.id,quantity:1}],
    });});
  } finally {release();}
  await ui.waitFor(()=>ui.container.querySelector('.checkout-panel [role="alert"]')!==null);
  assert.match(ui.container.querySelector('.checkout-panel [role="alert"]')!.textContent!,/Hóa đơn đã thay đổi/);
  assert.equal(ui.container.querySelector('.invoice-heading h3')?.textContent,'Bàn B01');
  assert.equal(ui.button('Bàn B02',true).disabled,false);
  assert.equal(ui.button('Xem hóa đơn').disabled,false);
  await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  assert.equal(ui.field('Tiền khách đưa (VNĐ)').value,'200000');
  await ui.click('Bàn B02',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B02');
  assert.equal(ui.container.querySelector('.printable'),null);
  await ui.unmount();
  const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[0].id]);
  assert.equal(rows[0].n,0);
});

test('POS bỏ qua callback checkout cũ khi yêu cầu mở hóa đơn khác đã thay đổi lựa chọn',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const checkoutPath=`/api/visits/${f.visits[0].id}/checkout`,historyPath=`/api/invoices/${f.invoice.id}`;
  let releaseCheckout!:()=>void,releaseHistory!:()=>void,checkoutStarted=false,historyStarted=false;
  const checkoutGate=new Promise<void>((resolve)=>{releaseCheckout=resolve;});
  const historyGate=new Promise<void>((resolve)=>{releaseHistory=resolve;});
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===checkoutPath && request.init?.method==='POST'){
      checkoutStarted=true;await checkoutGate;
    }
    if(request.url.pathname===historyPath){historyStarted=true;await historyGate;}
    return request.next();
  });
  try {
    await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
    await ui.click('Tra cứu hóa đơn');
    await ui.waitFor(()=>ui.container.textContent?.includes(f.invoice.code)===true);
    // Start history lookup before checkout becomes busy, then delay its result.
    await ui.click('Xem hóa đơn');await ui.waitFor(()=>historyStarted);
    await ui.click('Thanh toán');await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
    await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
    await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
    await ui.click('Xác nhận đã nhận tiền');await ui.waitFor(()=>checkoutStarted);
    releaseHistory();
    await ui.waitFor(()=>ui.container.querySelector('.printable h2')?.textContent===f.invoice.code);
    assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B04/);
    releaseCheckout();
    await ui.waitFor(()=>!ui.button('Bàn B02',true).disabled,'The old checkout must finish and release the shared lock');
    assert.equal(ui.container.querySelector('.printable h2')?.textContent,f.invoice.code,
      'A completed checkout for B01 must not overwrite the newer B04 invoice selection');
    assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B04/);
    await ui.unmount();
    const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[0].id]);
    assert.equal(rows[0].n,1,'The old checkout still completes correctly in the backend');
  } finally {releaseCheckout();releaseHistory();}
});

test('POS giữ nguyên request_id, quote_key và payload khi mất phản hồi rồi chuyển bàn và quay lại thử xác nhận lại',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const path=`/api/visits/${f.visits[0].id}/checkout`;
  let dropped=false;
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===path && request.init?.method==='POST' && !dropped){
      dropped=true;
      const response=await request.next();
      await response.arrayBuffer();
      throw new TypeError('Mất phản hồi sau khi server đã ghi hóa đơn');
    }
    return request.next();
  });
  await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
  await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
  await ui.click('Xác nhận đã nhận tiền');
  await ui.waitFor(()=>ui.container.textContent?.includes('Thử xác nhận lại')===true);
  assert.equal(ui.field('Tiền khách đưa (VNĐ)').disabled,true);
  assert.equal(ui.button('Bàn B02',true).disabled,false);

  // Switch away to B02 so B01's Checkout component unmounts, then return to B01.
  await ui.click('Bàn B02',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B02');
  assert.equal(ui.container.textContent?.includes('Thử xác nhận lại'),false);

  ui.intercept(undefined);
  await ui.click('Bàn B01',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B01'
    && ui.container.textContent?.includes('Thử xác nhận lại')===true);
  assert.equal(ui.field('Tiền khách đưa (VNĐ)').value,'200000');
  assert.equal(ui.field('Tiền khách đưa (VNĐ)').disabled,true);
  const confirmBox=ui.container.querySelector<HTMLInputElement>('input[name="confirm_pending"]');
  assert.equal(confirmBox?.checked,true);
  assert.equal(confirmBox?.disabled,true);

  await ui.click('Thử xác nhận lại');
  await ui.waitFor(()=>ui.container.querySelector('.printable')!==null);
  assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B01/);
  const attempts=ui.requests.filter((request)=>request.path===path && request.method==='POST');
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0].body,attempts[1].body);
  assert.equal(ui.requests.filter((request)=>request.path===`/api/visits/${f.visits[0].id}/invoice-preview`).length,1);
  await ui.unmount();
  const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[0].id]);
  assert.equal(rows[0].n,1);
});

test('POS giữ bàn chờ xác nhận lại sau khi Làm mới danh sách bàn đã chuyển sang CLEANING',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const path=`/api/visits/${f.visits[0].id}/checkout`;
  let dropped=false;
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===path && request.init?.method==='POST' && !dropped){
      dropped=true;
      const response=await request.next();
      await response.arrayBuffer();
      throw new TypeError('Mất phản hồi sau khi server đã ghi hóa đơn');
    }
    return request.next();
  });
  await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
  await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
  await ui.click('Xác nhận đã nhận tiền');
  await ui.waitFor(()=>ui.container.textContent?.includes('Thử xác nhận lại')===true);

  ui.intercept(undefined);
  const tableFetchesBefore=ui.requests.filter((request)=>request.path==='/api/tables' && request.method==='GET').length;
  await ui.click('Làm mới');
  await ui.waitFor(()=>ui.requests.filter((request)=>request.path==='/api/tables' && request.method==='GET').length>tableFetchesBefore
    && ui.container.querySelector('.pos-table-count')?.textContent==='2 bàn đang phục vụ');
  assert.equal(ui.container.querySelectorAll('.pos-table').length,3);
  const b01Button=ui.button('Bàn B01',true);
  assert.match(b01Button.textContent!,/Chờ xác nhận lại giao dịch/);
  assert.match(b01Button.textContent!,/Bấm để thử xác nhận lại/);

  await ui.click('Bàn B02',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B02');

  await ui.click('Bàn B01',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B01'
    && ui.container.textContent?.includes('Thử xác nhận lại')===true);
  await ui.click('Thử xác nhận lại');
  await ui.waitFor(()=>ui.container.querySelector('.printable')!==null);
  assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B01/);
  assert.equal(ui.container.querySelectorAll('.pos-table').length,2);
  const attempts=ui.requests.filter((request)=>request.path===path && request.method==='POST');
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0].body,attempts[1].body);
  await ui.unmount();
  const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[0].id]);
  assert.equal(rows[0].n,1);
});

test('POS giữ trạng thái uncertain và request_id khi đứt kết nối lúc đọc JSON phản hồi',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const path=`/api/visits/${f.visits[0].id}/checkout`;
  let dropped=false;
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===path && request.init?.method==='POST' && !dropped){
      dropped=true;
      const response=await request.next();
      await response.arrayBuffer();
      return new Response('{"id":',{status:201,headers:{'Content-Type':'application/json'}});
    }
    return request.next();
  });
  await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
  await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
  await ui.click('Xác nhận đã nhận tiền');
  await ui.waitFor(()=>ui.container.textContent?.includes('Thử xác nhận lại')===true);
  assert.equal(ui.container.textContent?.includes('Chọn một bàn để bắt đầu'),false);
  assert.equal(ui.field('Tiền khách đưa (VNĐ)').disabled,true);

  await ui.click('Bàn B02',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B02');
  ui.intercept(undefined);
  await ui.click('Bàn B01',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B01'
    && ui.container.textContent?.includes('Thử xác nhận lại')===true);
  await ui.click('Thử xác nhận lại');
  await ui.waitFor(()=>ui.container.querySelector('.printable')!==null);
  assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B01/);
  const attempts=ui.requests.filter((request)=>request.path===path && request.method==='POST');
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0].body,attempts[1].body);
  await ui.unmount();
  const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[0].id]);
  assert.equal(rows[0].n,1);
});

test('POS giữ trạng thái uncertain và request_id khi gặp HTTP 408 timeout',async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const path=`/api/visits/${f.visits[0].id}/checkout`;
  let timedOut=false;
  await ui.mount(f.sessions.cashier,async(request)=>{
    if(request.url.pathname===path && request.init?.method==='POST' && !timedOut){
      timedOut=true;
      const response=await request.next();
      await response.arrayBuffer();
      return Response.json({error:'Quá thời gian chờ phản hồi'},{status:408});
    }
    return request.next();
  });
  await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
  await ui.click('Bàn B01',true);await ui.click('Xem tiền thanh toán');
  await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
  await ui.fill('Tiền khách đưa (VNĐ)','200000');await ui.check('confirm_pending');
  await ui.click('Xác nhận đã nhận tiền');
  await ui.waitFor(()=>ui.container.textContent?.includes('Thử xác nhận lại')===true);
  assert.equal(ui.field('Tiền khách đưa (VNĐ)').disabled,true);

  await ui.click('Bàn B02',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B02');
  ui.intercept(undefined);
  await ui.click('Bàn B01',true);
  await ui.waitFor(()=>ui.container.querySelector('.invoice-heading h3')?.textContent==='Bàn B01'
    && ui.container.textContent?.includes('Thử xác nhận lại')===true);
  await ui.click('Thử xác nhận lại');
  await ui.waitFor(()=>ui.container.querySelector('.printable')!==null);
  assert.match(ui.container.querySelector('.printable')!.textContent!,/Bàn B01/);
  const attempts=ui.requests.filter((request)=>request.path===path && request.method==='POST');
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0].body,attempts[1].body);
  await ui.unmount();
  const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[0].id]);
  assert.equal(rows[0].n,1);
});
