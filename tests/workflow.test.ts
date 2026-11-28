import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import bcrypt from 'bcryptjs';
import { io as socketClient } from 'socket.io-client';
import { createApp } from '../apps/api/src/app.js';
import { createDatabase,type Connection,type Database } from '../apps/api/src/db.js';

async function createTestDatabase() {
  if (process.env.TEST_DATABASE_URL) {
    const database = createDatabase(process.env.TEST_DATABASE_URL);
    return { database, close:database.close };
  }
  const pg = await PGlite.create({
    extensions:{ btree_gist }, parsers:{ 20:String,1700:String },
  });
  const adapter = (handle:Pick<PGlite,'query'>):Connection['query'] => (async (sql: string, params?: unknown[]) => {
    const result = await handle.query(sql,params?.map((value)=>value===undefined ? null : value));
    return { rows:result.rows,rowCount:result.rows.length || result.affectedRows };
  }) as Connection['query'];
  const database: Database = {
    query: adapter(pg),
    transaction: (run) => pg.transaction((tx)=>run({query:adapter(tx)})),
  };
  await pg.exec(await readFile(new URL('../db/migrations/001_initial.sql',import.meta.url),'utf8'));
  return { database, close:() => pg.close() };
}

test('RestoHub · đặt bàn, gọi món, KDS, hóa đơn, kho và phân quyền', {timeout:60_000}, async (t) => {
  const {database:db,close}=await createTestDatabase();
  t.after(close);
  const password = 'test-account-local-only';
  const hash = await bcrypt.hash(password,10);
  for (const [name,role] of [['manager','MANAGER'],['waiter','WAITER'],['chef','CHEF'],['cashier','CASHIER']]) {
    await db.query('INSERT INTO employees(username,full_name,password_hash,role_code) VALUES($1,$1,$2,$3)',[name,hash,role]);
  }
  const fixtures = [
    "INSERT INTO menu_categories(name) VALUES('Chính')",
    "INSERT INTO menu_items(code,name,category_id,sale_price) VALUES('M1','Cơm gà',1,65000),('M2','Trà',1,25000)",
    "INSERT INTO dining_tables(table_number,capacity) VALUES('B01',4)",
    "INSERT INTO ingredients(code,name,unit) VALUES('G1','Gạo','kg'),('G2','Thịt gà','kg')",
    `INSERT INTO vouchers(code,discount_type,discount_value,min_subtotal,valid_from,valid_until)
      VALUES('SALE10','PERCENT',10,50000,now()-interval '1 day',now()+interval '1 day')`,
  ];
  for (const fixture of fixtures) await db.query(fixture);
  const { server,io } = createApp(db,{secret:'restohub-integration-secret-only-local',origins:[],proxyHops:0});
  t.after(()=>io.close());
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  assert.ok(address && typeof address==='object');
  const base=`http://127.0.0.1:${address.port}`;
  async function api(path:string,status:number,token?:string,body?:object,method=body?'POST':'GET') {
    const response=await fetch(`${base}/api${path}`,{
      method, body:body ? JSON.stringify(body) : undefined,
      headers:{ ...(body && { 'Content-Type':'application/json' }),...(token && { Authorization:`Bearer ${token}` }) },
    });
    const result=response.status===204 ? null : await response.json();
    assert.equal(response.status,status,`${method} ${path}: ${JSON.stringify(result)}`);
    return result;
  }
  await api('/health',200);
  await api('/tables',401);
  const {token:manager}=await api('/auth/login',200,undefined,{username:'manager',password});
  const {token:waiter}=await api('/auth/login',200,undefined,{username:'waiter',password});
  const {token:chef}=await api('/auth/login',200,undefined,{username:'chef',password});
  const {token:cashier}=await api('/auth/login',200,undefined,{username:'cashier',password});
  await api('/employees',403,waiter);

  const now=Date.now();
  const booking={table_id:'1',guest_name:'Khách thử',guest_phone:'0900000000',guest_count:2,
    starts_at:new Date(now+20*60_000).toISOString(),ends_at:new Date(now+2*3_600_000).toISOString()};
  const first=await api('/reservations',201,waiter,booking);
  await api('/reservations',409,waiter,booking);
  await api('/reservations',201,waiter,{...booking,starts_at:booking.ends_at,ends_at:new Date(now+3*3_600_000).toISOString()});
  await api('/tables/1/visits',409,waiter,{guest_count:2});
  const visit=await api('/tables/1/visits',201,waiter,{guest_count:2,reservation_id:first.id});

  const socket=socketClient(base,{ auth:{token:chef},transports:['websocket'],reconnection:false });
  t.after(()=>{ socket.disconnect(); });
  await new Promise<void>((resolve,reject)=>{ socket.once('connect',resolve);socket.once('connect_error',reject); });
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
