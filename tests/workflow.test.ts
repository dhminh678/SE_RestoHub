import { nearReservationWindow } from './reservation-fixtures.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setupTestApp } from './support.js';

test('RestoHub · đặt bàn, gọi món, KDS, hóa đơn, kho và phân quyền', {timeout:60_000}, async (t) => {
  const { db, api, login, connectSocket } = await setupTestApp(t);
  const fixtures = [
    "INSERT INTO menu_categories(name) VALUES('Chính')",
    "INSERT INTO menu_items(code,name,category_id,sale_price) VALUES('M1','Cơm gà',1,65000),('M2','Trà',1,25000)",
    "INSERT INTO dining_tables(table_number,capacity) VALUES('B01',4)",
    "INSERT INTO ingredients(code,name,unit) VALUES('G1','Gạo','kg'),('G2','Thịt gà','kg')",
    `INSERT INTO vouchers(code,discount_type,discount_value,min_subtotal,valid_from,valid_until)
      VALUES('SALE10','PERCENT',10,50000,now()-interval '1 day',now()+interval '1 day')`,
  ];
  for (const fixture of fixtures) await db.query(fixture);
  await api('/health',200);
  await api('/tables',401);
  const manager=await login('manager');
  const waiter=await login('waiter');
  const chef=await login('chef');
  const cashier=await login('cashier');
  await api('/employees',403,waiter);

  const window=nearReservationWindow();
  const booking={table_id:'1',guest_name:'Khách thử',guest_phone:'0900000000',guest_count:2,
    starts_at:window.start,ends_at:window.end};
  const first=await api('/reservations',201,waiter,booking);
  await api('/reservations',409,waiter,booking);
  await api('/reservations',201,waiter,{...booking,starts_at:booking.ends_at,ends_at:window.adjacentEnd});
  await api('/tables/1/visits',409,waiter,{guest_count:2});
  const visit=await api('/tables/1/visits',201,waiter,{guest_count:2,reservation_id:first.id});

  const socket=await connectSocket(chef);
  const incoming=new Promise<{id:string}>((resolve)=>socket.once('NEW_ORDER_EVENT',resolve));
  const orderInput={request_id:randomUUID(),send:true,items:[
    {menu_item_id:'1',quantity:2,note:'Ít cay'},{menu_item_id:'2',quantity:1},
  ]};
  const order=await api(`/visits/${visit.id}/orders`,201,waiter,orderInput);
  assert.equal((await incoming).id,order.id);
  assert.equal((await api(`/visits/${visit.id}/orders`,200,waiter,orderInput)).id,order.id);
  await api(`/visits/${visit.id}/orders`,409,waiter,{...orderInput,send:false});
  await api('/menu-items/1',200,manager,{sale_price:'99000'},'PATCH');
  let queue=await api('/kitchen/queue',200,chef);
  assert.equal(queue.length,2);
  assert.equal(queue[0].unit_price,'65000');
  await api(`/order-items/${queue[1].id}`,409,waiter,{version:queue[1].version,action:'cancel'},'PATCH');
  await api(`/order-items/${queue[1].id}`,200,waiter,{version:queue[1].version,action:'cancel',kitchen_approved:true},'PATCH');
  const started=await api(`/order-items/${queue[0].id}`,200,chef,{version:queue[0].version,action:'start'},'PATCH');
  await api(`/order-items/${queue[0].id}`,409,chef,{version:queue[0].version,action:'done'},'PATCH');
  const done=await api(`/order-items/${queue[0].id}`,200,chef,{version:started.version,action:'done'},'PATCH');
  await api(`/order-items/${queue[0].id}`,200,waiter,{version:done.version,action:'served'},'PATCH');

  const quote=await api(`/visits/${visit.id}/invoice-preview`,200,cashier,{voucher:'SALE10'});
  assert.equal(quote.total_amount,'117000');
  const payload={quote_key:quote.quote_key,voucher:'SALE10',request_id:randomUUID(),payment_method:'CASH',cash_received:'120000'};
  const invoice=await api(`/visits/${visit.id}/checkout`,201,cashier,payload);
  assert.equal(invoice.items.length,1);
  assert.equal(invoice.total_amount,quote.total_amount);
  assert.equal((await api(`/visits/${visit.id}/checkout`,200,cashier,payload)).id,invoice.id);
  await api(`/visits/${visit.id}/checkout`,409,cashier,{ ...payload,request_id:randomUUID() });
  await assert.rejects(db.query('UPDATE invoices SET subtotal=0 WHERE id=$1',[invoice.id]));
  assert.equal((await api('/tables',200,waiter))[0].status,'CLEANING');
  await api('/tables/1/cleaned',204,waiter,{});
  assert.equal((await api('/tables',200,waiter))[0].status,'AVAILABLE');

  const day = new Date(Date.now()+7*3_600_000).toISOString().slice(0,10);
  const tomorrow = new Date(Date.now()+7*3_600_000+86_400_000).toISOString().slice(0,10);
  const report=await api(`/reports/revenue?from=${day}&to=${tomorrow}`,200,manager);
  assert.equal(report.revenue,'117000');
  assert.equal(report.guests,'2');

  const receipt={request_id:randomUUID(),supplier_name:'Nhà cung cấp',
    items:[{ingredient_id:'1',quantity:'2.5',unit_cost:'1000'},{ingredient_id:'2',quantity:'1',unit_cost:'2000'}]};
  await api('/stock-receipts',403,chef,receipt);
  const added=await api('/stock-receipts',201,manager,receipt);
  assert.equal((await api('/stock-receipts',200,manager,receipt)).id,added.id);
  const issue={request_id:randomUUID(),reason:'Chế biến',items:[
    {ingredient_id:'1',quantity:'1.5'},{ingredient_id:'2',quantity:'3'},
  ]};
  await api('/stock-issues',409,chef,issue);
  assert.equal(Number((await api('/ingredients',200,chef))[0].stock_qty),2.5);
  await api('/stock-issues',201,chef,{...issue,items:issue.items.slice(0,1)});
  assert.equal(Number((await api('/ingredients',200,chef))[0].stock_qty),1);
  await api('/auth/logout',204,chef,{});
  await api('/kitchen/queue',401,chef);
});
