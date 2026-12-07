import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setupTestApp } from './support.js';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

test('Catalog · rename/delete permissions, soft deletion, drafts, KDS and historical invoices',async t=>{
  const {api,db,connectSocket}=await setupTestApp(t);
  const f=await seedRestaurant(api);
  const manager=f.sessions.manager.token,waiter=f.sessions.waiter.token,chef=f.sessions.chef.token;
  const group=await api('/menu-categories',201,manager,{name:'Nhóm thử xóa'});
  for(const session of [f.sessions.waiter,f.sessions.chef,f.sessions.cashier]) {
    await api(`/menu-categories/${group.id}`,403,session.token,{name:'Không được sửa'},'PATCH');
    await api(`/menu-categories/${group.id}`,403,session.token,undefined,'DELETE');
    await api(`/menu-items/${f.dish.id}`,403,session.token,undefined,'DELETE');
  }
  await api(`/menu-categories/${group.id}`,400,manager,{name:'  '},'PATCH');
  await api(`/menu-categories/${group.id}`,400,manager,{name:'a'.repeat(81)},'PATCH');
  await api(`/menu-categories/${group.id}`,409,manager,{name:f.main.name},'PATCH');
  const socket=await connectSocket(waiter);
  const renamed=new Promise<any>(resolve=>socket.once('MENU_UPDATED_EVENT',resolve));
  await api(`/menu-categories/${group.id}`,200,manager,{name:'Nhóm mới'},'PATCH');
  assert.equal((await renamed).category_id,group.id);
  await api(`/menu-items/${f.dish.id}`,200,manager,{category_id:group.id},'PATCH');
  assert.equal((await api('/menu-items',200,waiter)).find((row:any)=>row.id===f.dish.id).category,'Nhóm mới');
  await api(`/menu-categories/${group.id}`,409,manager,undefined,'DELETE');
  const draft=await api(`/visits/${f.visits[0].id}/orders`,201,waiter,{
    request_id:randomUUID(),send:false,items:[{menu_item_id:f.dish.id,quantity:1},{menu_item_id:f.drink.id,quantity:1}],
  });
  const today=new Date(Date.now()+7*3_600_000).toISOString().slice(0,10);
  const tomorrow=new Date(Date.parse(today)+86_400_000).toISOString().slice(0,10);
  const reportPath=`/reports/revenue?from=${today}&to=${tomorrow}`;
  const beforeReport=await api(reportPath,200,manager);
  const beforeInvoice=await api(`/invoices/${f.invoice.id}`,200,f.sessions.cashier.token);
  const deleted=new Promise<any>(resolve=>socket.once('MENU_UPDATED_EVENT',resolve));
  await api(`/menu-items/${f.dish.id}`,204,manager,undefined,'DELETE');assert.equal((await deleted).id,f.dish.id);
  const stored=(await db.query('SELECT * FROM menu_items WHERE id=$1',[f.dish.id])).rows[0];
  assert.ok(stored.deleted_at);assert.equal(stored.is_available,false);
  await api(`/menu-items/${f.dish.id}`,204,manager,undefined,'DELETE');
  assert.equal(new Date((await db.query('SELECT deleted_at FROM menu_items WHERE id=$1',[f.dish.id])).rows[0].deleted_at).getTime(),new Date(stored.deleted_at).getTime());
  assert.ok(!(await api('/menu-items',200,waiter)).some((row:any)=>row.id===f.dish.id));
  await api(`/menu-items/${f.dish.id}`,404,manager,{is_available:true},'PATCH');
  await api(`/visits/${f.visits[0].id}/orders`,409,waiter,{request_id:randomUUID(),send:false,items:[{menu_item_id:f.dish.id,quantity:1}]});
  await api(`/orders/${draft.id}/send`,409,waiter,{});
  let lines=await api(`/visits/${f.visits[0].id}/order-items`,200,waiter);
  const rejected=lines.find((line:any)=>line.order_id===draft.id && line.menu_item_id===f.dish.id);
  assert.equal(rejected.status,'DRAFT');
  await api(`/order-items/${rejected.id}`,200,waiter,{version:rejected.version,action:'cancel'},'PATCH');
  await api(`/orders/${draft.id}/send`,200,waiter,{});
  const queued=(await api('/kitchen/queue',200,chef)).find((line:any)=>line.id===f.order1.items[0].id);
  assert.ok(queued);assert.equal(queued.category,'Nhóm mới');
  await api(`/order-items/${queued.id}`,200,chef,{version:queued.version,action:'start'},'PATCH');
  await api(`/menu-categories/${group.id}`,204,manager,undefined,'DELETE');
  await api(`/menu-categories/${group.id}`,204,manager,undefined,'DELETE');
  await api(`/menu-items/${f.beef.id}`,409,manager,{category_id:group.id},'PATCH');
  await api('/menu-items',409,manager,{code:'BAD-GROUP',name:'Không được tạo',category_id:group.id,sale_price:'10000'});
  assert.ok(!(await api('/menu-categories',200,waiter)).some((row:any)=>row.id===group.id));
  await api(`/menu-items/${f.orange.id}`,204,manager,undefined,'DELETE');
  assert.deepEqual(await api(`/invoices/${f.invoice.id}`,200,f.sessions.cashier.token),beforeInvoice);
  assert.deepEqual(await api(reportPath,200,manager),beforeReport);
  assert.equal((await db.query('SELECT count(*) AS count FROM invoices WHERE id=$1',[f.invoice.id])).rows[0].count,'1');
  lines=await api(`/visits/${f.visits[0].id}/order-items`,200,waiter);
  assert.equal(lines.find((line:any)=>line.id===queued.id).item_name,f.dish.name);
});

test('Catalog · concurrent create/move/delete keeps active items out of deleted groups',async t=>{
  const {api,db,login,base}=await setupTestApp(t);const token=await login('manager');
  const headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
  const source=await api('/menu-categories',201,token,{name:'Nguồn'});
  const item=await api('/menu-items',201,token,{code:'RACE',name:'Món thử',category_id:source.id,sale_price:'10000'});
  for(const operation of ['create','move']) {
    const group=await api('/menu-categories',201,token,{name:`Đích ${operation}`});
    const [write,remove]=await Promise.all([
      fetch(`${base}/api/menu-items${operation==='move'?`/${item.id}`:''}`,{headers,method:operation==='move'?'PATCH':'POST',body:JSON.stringify(operation==='move'?{category_id:group.id}:{code:'RACE-NEW',name:'Món mới',category_id:group.id,sale_price:'10000'})}),
      fetch(`${base}/api/menu-categories/${group.id}`,{headers,method:'DELETE'}),
    ]);
    assert.ok((write.ok && remove.status===409)||(write.status===409 && remove.status===204));
    assert.equal((await db.query(`SELECT count(*) AS count FROM menu_items m JOIN menu_categories c ON c.id=m.category_id WHERE m.deleted_at IS NULL AND c.deleted_at IS NOT NULL`)).rows[0].count,'0');
  }
  const waiter=await login('waiter');
  const table=await api('/tables',201,token,{table_number:'RACE',capacity:4});
  const visit=await api(`/tables/${table.id}/visits`,201,waiter,{guest_count:1});
  const draft=await api(`/visits/${visit.id}/orders`,201,waiter,{request_id:randomUUID(),send:false,items:[{menu_item_id:item.id,quantity:1}]});
  const [send,remove]=await Promise.all([
    fetch(`${base}/api/orders/${draft.id}/send`,{method:'POST',headers:{Authorization:`Bearer ${waiter}`,'Content-Type':'application/json'},body:'{}'}),
    fetch(`${base}/api/menu-items/${item.id}`,{headers,method:'DELETE'}),
  ]);
  assert.equal(remove.status,204);assert.ok(send.ok||send.status===409);
  const lines=await api(`/visits/${visit.id}/order-items`,200,waiter);
  assert.equal(lines[0].status,send.ok?'QUEUED':'DRAFT');
});

test('Catalog UI · category editing/deletion, confirmation and waiter cart survives deleted dish',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  await ui.mount(f.sessions.manager);await ui.click('Thực đơn');
  await ui.waitFor(()=>!!ui.container.querySelector('.menu-card') && !!ui.container.querySelector('[aria-label="Sửa nhóm Món chính"]'));
  await ui.act(async()=>{ui.container.querySelector<HTMLDetailsElement>('.category-management')!.open=true;});
  const clickNamed=async(name:string)=>{const button=ui.container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);assert.ok(button);await ui.act(async()=>button.click());};
  await clickNamed('Sửa nhóm Món chính');await ui.fill('Tên nhóm món','Đồ uống');await ui.click('Lưu nhóm');
  await ui.waitFor(()=>!!ui.container.querySelector('[role="alert"]'));assert.equal(ui.field('Tên nhóm món').value,'Đồ uống');
  await ui.fill('Tên nhóm món','Món chính đổi tên');await ui.click('Lưu nhóm');
  await ui.waitFor(()=>!ui.container.querySelector('button')?.disabled && ui.container.textContent!.includes('Món chính đổi tên'));
  await ui.waitFor(()=>!!ui.container.querySelector('[aria-label="Sửa nhóm Món chính đổi tên"]'));
  ui.window.confirm=()=>true;await clickNamed('Xóa nhóm Món chính đổi tên');
  await ui.waitFor(()=>ui.container.textContent!.includes('Nhóm còn món'));
  const before=ui.requests.length;ui.window.confirm=()=>false;await clickNamed(`Xóa món ${f.dish.name}`);
  assert.equal(ui.requests.slice(before).filter(r=>r.method==='DELETE').length,0);
  await ui.fill('Tên nhóm món mới','Nhóm trống để xóa');await ui.click('Thêm nhóm');
  await ui.waitFor(()=>!!ui.container.querySelector('[aria-label="Xóa nhóm Nhóm trống để xóa"]'));
  ui.window.confirm=()=>true;await clickNamed('Xóa nhóm Nhóm trống để xóa');
  await ui.waitFor(()=>!ui.container.querySelector('[aria-label="Xóa nhóm Nhóm trống để xóa"]'));
  await clickNamed(`Xóa món ${f.orange.name}`);
  await ui.waitFor(()=>!ui.container.querySelector(`[aria-label="Xóa món ${f.orange.name}"]`));
  await ui.mount(f.sessions.waiter);await ui.waitFor(()=>ui.container.querySelectorAll('.table-card').length===6);await ui.click('B01',true);
  await ui.waitFor(()=>!!ui.container.querySelector(`[aria-label="Thêm ${f.dish.name}"]`));
  await clickNamed(`Thêm ${f.dish.name}`);await clickNamed(`Thêm ${f.drink.name}`);
  await ui.act(async()=>{await ui.api(`/menu-items/${f.dish.id}`,204,f.sessions.manager.token,undefined,'DELETE');});
  await ui.click('Làm mới',true);
  await ui.waitFor(()=>ui.container.textContent!.includes('Hãy bấm Bỏ'));
  assert.equal(ui.button('Gửi bếp').disabled,true);
  assert.equal(ui.container.querySelectorAll('.cart-line').length,2);
  await clickNamed(`Bỏ ${f.dish.name}`);assert.equal(ui.container.querySelectorAll('.cart-line').length,1);
  assert.equal(ui.button('Gửi bếp').disabled,false);
});


test('Catalog migration · upgrading existing menu preserves rows and adds nullable deletion markers',async t=>{
  const database=await PGlite.create({extensions:{btree_gist},parsers:{20:String}});
  t.after(()=>database.close());
  await database.exec(await readFile(new URL('../db/migrations/001_initial.sql',import.meta.url),'utf8'));
  await database.exec("INSERT INTO menu_categories(name) VALUES('Nhóm cũ'); INSERT INTO menu_items(code,name,category_id,sale_price) VALUES('OLD','Món cũ',1,45000)");
  const before=(await database.query<Record<string,unknown>>('SELECT * FROM menu_items')).rows[0];
  await database.exec(await readFile(new URL('../db/migrations/002_menu_soft_delete.sql',import.meta.url),'utf8'));
  assert.deepEqual((await database.query('SELECT * FROM menu_items')).rows[0],{...before,deleted_at:null});
  assert.equal((await database.query<{deleted_at:null}>('SELECT deleted_at FROM menu_categories')).rows[0].deleted_at,null);
});
