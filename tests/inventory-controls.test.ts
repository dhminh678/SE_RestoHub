import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { setupTestApp } from './support.js';

test('Inventory · six unit codes, legacy units remain unchanged and realtime follows commit',async t=>{
  const {api,db,login,connectSocket}=await setupTestApp(t);
  const manager=await login('manager'),chef=await login('chef');
  const socket=await connectSocket(chef);
  const event=new Promise<{ingredient_id:string}>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Missing inventory event')),5000);
    socket.once('INVENTORY_UPDATED_EVENT',data=>{clearTimeout(timer);resolve(data);});
  });
  const rice=await api('/ingredients',201,manager,{code:'UNIT0',name:'Gạo',unit:'kg'});
  assert.equal((await event).ingredient_id,rice.id);
  assert.equal((await db.query('SELECT name FROM ingredients WHERE id=$1',[rice.id])).rows[0].name,'Gạo');
  for(const [i,unit]of ['g','chai','l','vỉ','bịch'].entries()) {
    const item=await api('/ingredients',201,manager,{code:`UNIT${i+1}`,name:'Tên tùy chọn',unit});
    assert.equal(item.unit,unit);
  }
  for(const unit of ['bao','KG','ml','kg – Gạo','']) {
    await api('/ingredients',400,manager,{code:'BAD',name:'Không hợp lệ',unit});
    await api(`/ingredients/${rice.id}`,400,manager,{unit},'PATCH');
  }
  await db.query("INSERT INTO ingredients(code,name,unit) VALUES('OLD','Trứng cũ','quả')");
  const old=(await api('/ingredients',200,manager)).find((item:any)=>item.code==='OLD');
  const saved=await api(`/ingredients/${old.id}`,200,manager,{unit:'quả',name:'Trứng cũ sửa tên'},'PATCH');
  assert.equal(saved.unit,'quả');
  await api(`/ingredients/${old.id}`,400,manager,{unit:'hộp'},'PATCH');
});

test('Inventory · price-free movements, soft deletion preserves history and rejects stale lines atomically',async t=>{
  const {api,db,login}=await setupTestApp(t);
  const manager=await login('manager'),chef=await login('chef');
  const rice=await api('/ingredients',201,manager,{code:'DEL1',name:'Gạo',unit:'kg'});
  for(const role of ['chef','waiter','cashier'])
    await api(`/ingredients/${rice.id}`,403,await login(role),undefined,'DELETE');
  const receipt={request_id:randomUUID(),supplier_name:'NCC',items:[{ingredient_id:rice.id,quantity:'1.234'}]};
  const saved=await api('/stock-receipts',201,manager,receipt);
  await api('/stock-receipts',200,manager,receipt);
  await api(`/ingredients/${rice.id}`,409,manager,undefined,'DELETE');
  const issue={request_id:randomUUID(),reason:'Dùng hết',items:receipt.items};
  await api('/stock-issues',201,chef,issue);
  await api(`/ingredients/${rice.id}`,204,manager,undefined,'DELETE');
  const first=(await db.query('SELECT * FROM ingredients WHERE id=$1',[rice.id])).rows[0];
  await api(`/ingredients/${rice.id}`,204,manager,undefined,'DELETE');
  assert.deepEqual((await db.query('SELECT * FROM ingredients WHERE id=$1',[rice.id])).rows[0],first);
  assert.equal((await api('/ingredients',200,chef)).length,0);
  // A retry of an already committed movement remains safe even after deletion.
  assert.equal((await api('/stock-receipts',200,manager,receipt)).id,saved.id);
  await api('/stock-issues',200,chef,issue);
  for(const path of ['/stock-receipts','/stock-issues']) {
    const history=await api(path,200,chef);
    assert.equal(history[0].items[0].ingredient_name,'Gạo');
    assert.equal(history[0].items[0].unit,'kg');
    assert.equal(Number(history[0].items[0].quantity),1.234);
    assert.ok(!('unit_cost' in history[0].items[0]));
  }
  await api(`/ingredients/${rice.id}`,404,manager,{name:'Sửa đã xóa'},'PATCH');
  const active=await api('/ingredients',201,manager,{code:'DEL2',name:'Muối',unit:'g'});
  await api('/stock-receipts',409,manager,{request_id:randomUUID(),supplier_name:'NCC',items:[
    {ingredient_id:active.id,quantity:'1'},{ingredient_id:rice.id,quantity:'1'},
  ]});
  await api('/stock-issues',409,chef,{request_id:randomUUID(),reason:'Phiếu cũ',items:[{ingredient_id:rice.id,quantity:'1'}]});
  assert.equal((await api('/ingredients',200,manager))[0].stock_qty,'0.000');
  assert.equal((await api('/stock-receipts',200,manager)).length,1);
});

test('Inventory · delete racing receipt cannot leave hidden stock',async t=>{
  const {api,base,db,login}=await setupTestApp(t);const token=await login('manager');
  const item=await api('/ingredients',201,token,{code:'RACE',name:'Nấm',unit:'bịch'});
  const headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
  const [remove,receive]=await Promise.all([
    fetch(`${base}/api/ingredients/${item.id}`,{method:'DELETE',headers}),
    fetch(`${base}/api/stock-receipts`,{method:'POST',headers,body:JSON.stringify({request_id:randomUUID(),supplier_name:'NCC',items:[{ingredient_id:item.id,quantity:'2'}]})}),
  ]);
  assert.ok((remove.status===204 && receive.status===409)||(remove.status===409 && receive.status===201));
  const saved=(await db.query('SELECT * FROM ingredients WHERE id=$1',[item.id])).rows[0];
  assert.ok(!saved.deleted_at || Number(saved.stock_qty)===0);
});

test('Inventory · migration 005 preserves old units, quantities, costs and image references',async t=>{
  const db=await PGlite.create({extensions:{btree_gist},parsers:{20:String,1700:String}});t.after(()=>db.close());
  for(const name of ['001_initial','002_menu_soft_delete','003_order_item_cancel_reason','004_ingredient_images'])
    await db.exec(await readFile(new URL(`../db/migrations/${name}.sql`,import.meta.url),'utf8'));
  await db.query("INSERT INTO ingredients(code,name,unit,stock_qty,image_url) VALUES('OLD','Trứng','quả',0.125,'https://example.com/egg.webp')");
  await db.exec(`INSERT INTO employees(username,full_name,password_hash,role_code) VALUES('old','Manager','unused','MANAGER');
    INSERT INTO stock_receipts(code,request_id,created_by,supplier_name) VALUES('OLD', '${randomUUID()}',1,'NCC cũ');
    INSERT INTO stock_receipt_items(receipt_id,ingredient_id,quantity,unit_cost) VALUES(1,1,0.125,23000);`);
  const before=(await db.query<Record<string,unknown>>('SELECT * FROM ingredients')).rows[0];
  const costBefore=(await db.query('SELECT * FROM stock_receipt_items')).rows;
  await db.exec(await readFile(new URL('../db/migrations/005_ingredient_soft_delete.sql',import.meta.url),'utf8'));
  assert.deepEqual((await db.query('SELECT * FROM ingredients')).rows[0],{...before,deleted_at:null});
  assert.deepEqual((await db.query('SELECT * FROM stock_receipt_items')).rows,costBefore);
});
