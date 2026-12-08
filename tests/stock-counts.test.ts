import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { setupTestApp } from './support.js';

test('Stock counts · permissions, partial counts, validation, draft editing and create idempotency',async t=>{
  const {api,db,login}=await setupTestApp(t);const manager=await login('manager'),chef=await login('chef');
  const ingredient=await api('/ingredients',201,manager,{code:'C1',name:'Gạo',unit:'kg'});
  const items=[{ingredient_id:ingredient.id,actual_qty:'0.005',stock_version:ingredient.stock_version}];
  for(const role of ['waiter','cashier']) {
    const token=await login(role);await api('/stock-counts',403,token);
    await api('/stock-counts',403,token,{request_id:randomUUID(),items});
  }
  for(const bad of [[],[items[0],items[0]],[{...items[0],actual_qty:''}],[{...items[0],actual_qty:'-1'}],
    [{...items[0],actual_qty:'1.2345'}],[{ingredient_id:ingredient.id,stock_version:ingredient.stock_version}],
    [{...items[0],stock_version:'bad'}],[{...items[0],stock_version:'9223372036854775808'}],[{...items[0],ingredient_id:'bad'}]])
    await api('/stock-counts',400,chef,{request_id:randomUUID(),items:bad});
  await api('/stock-counts/bad',400,chef);
  const body={request_id:randomUUID(),note:'Kiểm cuối ca',items};
  const draft=await api('/stock-counts',201,chef,body);
  assert.equal(draft.status,'DRAFT');assert.equal(draft.version,1);assert.equal(draft.items.length,1);
  assert.equal(draft.items[0].actual_qty,'0.005');assert.equal(draft.items[0].difference_qty,'0.005');
  assert.equal((await api('/ingredients',200,chef))[0].stock_qty,'0.000');
  assert.equal((await api('/stock-counts',200,chef,body)).id,draft.id);
  await api('/stock-counts',409,chef,{...body,note:'Khác'});
  await api('/stock-counts',409,manager,body);
  await db.query("INSERT INTO employees(username,full_name,password_hash,role_code) SELECT 'chef2','Bếp 2',password_hash,'CHEF' FROM employees WHERE username='chef'");
  const chef2=await login('chef2');
  await api(`/stock-counts/${draft.id}`,403,chef2,{note:'Sửa hộ',version:1,items},'PATCH');
  const edited=await api(`/stock-counts/${draft.id}`,200,manager,{note:'Kiểm lại',version:1,items},'PATCH');
  assert.equal(edited.version,2);assert.equal(edited.note,'Kiểm lại');
  await api(`/stock-counts/${draft.id}`,409,chef,{note:'Ghi đè',version:1,items},'PATCH');
  const list=await api('/stock-counts',200,chef);assert.equal(list[0].item_count,1);assert.equal(list[0].changed_count,1);
});

test('Stock counts · manager confirms exact adjustments once, records snapshots and locks confirmed history',async t=>{
  const {api,db,login}=await setupTestApp(t);const manager=await login('manager'),chef=await login('chef');
  const rice=await api('/ingredients',201,manager,{code:'A',name:'Gạo',unit:'kg'});
  const chicken=await api('/ingredients',201,manager,{code:'B',name:'Gà',unit:'kg'});
  const pepper=await api('/ingredients',201,manager,{code:'C',name:'Tiêu',unit:'g'});
  await api('/stock-receipts',201,manager,{request_id:randomUUID(),supplier_name:'NCC',items:[{ingredient_id:rice.id,quantity:'10'},{ingredient_id:chicken.id,quantity:'5'}]});
  const stock=await api('/ingredients',200,chef);
  const body={request_id:randomUUID(),items:stock.map((item:any)=>({ingredient_id:item.id,stock_version:item.stock_version,
    actual_qty:item.id===rice.id?'9.5':item.id===chicken.id?'5.25':'0',reason:item.id===pepper.id?'':'Hao hụt / đếm lại'}))};
  const draft=await api('/stock-counts',201,chef,body);const confirm={request_id:randomUUID(),version:draft.version};
  for(const role of ['chef','waiter','cashier'])await api(`/stock-counts/${draft.id}/confirm`,403,await login(role),confirm);
  const saved=await api(`/stock-counts/${draft.id}/confirm`,200,manager,confirm);
  assert.equal(saved.status,'CONFIRMED');assert.equal(saved.version,2);assert.ok(saved.confirmed_at);assert.ok(saved.confirmed_by_name);
  assert.equal(saved.items[0].expected_qty,'10.000');assert.equal(saved.items[0].actual_qty,'9.500');assert.equal(saved.items[0].difference_qty,'-0.500');
  assert.equal(saved.items[1].difference_qty,'0.250');
  const once=await api('/ingredients',200,chef);
  await api(`/stock-counts/${draft.id}/confirm`,200,manager,confirm);
  assert.deepEqual(await api('/ingredients',200,chef),once);
  await api(`/stock-counts/${draft.id}/confirm`,409,manager,{...confirm,request_id:randomUUID()});
  await api(`/stock-counts/${draft.id}`,409,manager,{version:2,items:body.items},'PATCH');
  for(const sql of ["UPDATE stock_counts SET note='Changed' WHERE id=$1",'DELETE FROM stock_counts WHERE id=$1',
    'UPDATE stock_count_items SET actual_qty=0 WHERE count_id=$1','DELETE FROM stock_count_items WHERE count_id=$1'])
    await assert.rejects(db.query(sql,[draft.id]),{code:'23514'});
  await api(`/ingredients/${pepper.id}`,409,manager,{unit:'kg'},'PATCH');
  await api(`/ingredients/${pepper.id}`,204,manager,undefined,'DELETE');
  await api('/ingredients',201,manager,{code:'C',name:'Tiêu mới',unit:'kg'});
  await api(`/ingredients/${rice.id}`,200,manager,{name:'Gạo đổi tên'},'PATCH');
  const history=await api(`/stock-counts/${draft.id}`,200,chef);
  assert.equal(history.items[0].ingredient_name,'Gạo');assert.equal(history.items[2].ingredient_name,'Tiêu');assert.equal(history.items[2].unit,'g');
});

test('Stock counts · changed stock including net-zero movements rejects stale drafts without partial updates',async t=>{
  const {api,db,login}=await setupTestApp(t);const manager=await login('manager'),chef=await login('chef');
  const a=await api('/ingredients',201,manager,{code:'A',name:'Gạo',unit:'kg'});
  const b=await api('/ingredients',201,manager,{code:'B',name:'Gà',unit:'kg'});
  await api('/stock-receipts',201,manager,{request_id:randomUUID(),supplier_name:'NCC',items:[{ingredient_id:a.id,quantity:'10'},{ingredient_id:b.id,quantity:'5'}]});
  const original=await api('/ingredients',200,chef);
  const body={request_id:randomUUID(),note:'Kiểm kê',items:original.map((item:any)=>({ingredient_id:item.id,stock_version:item.stock_version,actual_qty:item.id===a.id?'2':'6'}))};
  const draft=await api('/stock-counts',201,chef,body);
  await api('/stock-receipts',201,manager,{request_id:randomUUID(),supplier_name:'NCC',items:[{ingredient_id:b.id,quantity:'1'}]});
  await api('/stock-issues',201,chef,{request_id:randomUUID(),reason:'Chế biến',items:[{ingredient_id:b.id,quantity:'1'}]});
  const before=await api('/ingredients',200,chef);assert.equal(before[1].stock_qty,original[1].stock_qty);assert.notEqual(before[1].stock_version,original[1].stock_version);
  await api(`/stock-counts/${draft.id}/confirm`,409,manager,{request_id:randomUUID(),version:1});
  assert.deepEqual(await api('/ingredients',200,chef),before);
  assert.equal((await api(`/stock-counts/${draft.id}`,200,chef)).status,'DRAFT');
  await api('/stock-counts',409,chef,{...body,request_id:randomUUID()});
  assert.equal((await api('/stock-counts',200,chef)).length,1);
  const updated=await api(`/stock-counts/${draft.id}`,200,chef,{version:1,note:'Kiểm đếm lại',items:before.map((item:any)=>({ingredient_id:item.id,stock_version:item.stock_version,actual_qty:item.id===a.id?'2':'6'}))},'PATCH');
  await api(`/stock-counts/${draft.id}/confirm`,200,manager,{request_id:randomUUID(),version:updated.version});
  assert.deepEqual((await api('/ingredients',200,chef)).map((item:any)=>item.stock_qty),['2.000','6.000']);
  assert.equal((await db.query('SELECT count(*) AS count FROM stock_counts')).rows[0].count,'1');
});

test('Stock counts · require discrepancy reasons, reject deleted/unit-changed stock and roll back failures',async t=>{
  const {api,db,login}=await setupTestApp(t);const manager=await login('manager'),chef=await login('chef');
  const a=await api('/ingredients',201,manager,{code:'A',name:'Gạo',unit:'kg'});
  const b=await api('/ingredients',201,manager,{code:'B',name:'Gà',unit:'kg'});
  const items=[a,b].map(item=>({ingredient_id:item.id,stock_version:item.stock_version,actual_qty:'1'}));
  const noReason=await api('/stock-counts',201,chef,{request_id:randomUUID(),items});
  await api(`/stock-counts/${noReason.id}/confirm`,400,manager,{request_id:randomUUID(),version:1});
  assert.equal((await api('/ingredients',200,chef))[0].stock_qty,'0.000');
  const draft=await api(`/stock-counts/${noReason.id}`,200,chef,{version:1,note:'Đếm lại',items},'PATCH');
  await db.query(`CREATE FUNCTION fail_count_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id=${b.id} THEN RAISE EXCEPTION 'forced'; END IF; RETURN NEW; END; $$`);
  await db.query('CREATE TRIGGER fail_count BEFORE UPDATE OF stock_qty ON ingredients FOR EACH ROW EXECUTE FUNCTION fail_count_update()');
  const confirm={request_id:randomUUID(),version:draft.version};
  await api(`/stock-counts/${draft.id}/confirm`,500,manager,confirm);
  assert.deepEqual((await api('/ingredients',200,chef)).map((item:any)=>item.stock_qty),['0.000','0.000']);
  assert.equal((await api(`/stock-counts/${draft.id}`,200,chef)).status,'DRAFT');
  await db.query('DROP TRIGGER fail_count ON ingredients');await db.query('DROP FUNCTION fail_count_update()');
  await api(`/ingredients/${b.id}`,200,manager,{unit:'g'},'PATCH');
  await api(`/stock-counts/${draft.id}/confirm`,409,manager,confirm);
  await api(`/ingredients/${b.id}`,204,manager,undefined,'DELETE');
  await api(`/stock-counts/${draft.id}/confirm`,409,manager,confirm);
});

test('Stock counts · concurrent confirmations and retries cannot apply a discrepancy twice',async t=>{
  const {api,base,db,login}=await setupTestApp(t);const manager=await login('manager');
  const ingredient=await api('/ingredients',201,manager,{code:'A',name:'Gạo',unit:'kg'});
  const body={request_id:randomUUID(),note:'Đếm',items:[{ingredient_id:ingredient.id,stock_version:ingredient.stock_version,actual_qty:'3.25'}]};
  const a=await api('/stock-counts',201,manager,body);
  const b=await api('/stock-counts',201,manager,{...body,request_id:randomUUID()});
  const headers={Authorization:`Bearer ${manager}`,'Content-Type':'application/json'};
  const confirm={request_id:randomUUID(),version:1};
  const same=await Promise.all([0,1].map(()=>fetch(`${base}/api/stock-counts/${a.id}/confirm`,{method:'POST',headers,body:JSON.stringify(confirm)})));
  assert.deepEqual(same.map(response=>response.status),[200,200]);
  await api(`/stock-counts/${b.id}/confirm`,409,manager,{request_id:randomUUID(),version:1});
  assert.equal((await api('/ingredients',200,manager))[0].stock_qty,'3.250');
  assert.equal((await api('/ingredients',200,manager))[0].stock_version,'1');
  assert.equal((await db.query("SELECT count(*) AS count FROM stock_counts WHERE status='CONFIRMED'")).rows[0].count,'1');
});

test('Stock counts · migration 007 preserves existing stock and tracks subsequent stock/unit/deletion revisions',async t=>{
  const db=await PGlite.create({extensions:{btree_gist},parsers:{20:String,1700:String}});t.after(()=>db.close());
  for(const name of ['001_initial','002_menu_soft_delete','003_order_item_cancel_reason','004_ingredient_images','005_ingredient_soft_delete','006_ingredient_active_code_unique'])
    await db.exec(await readFile(new URL(`../db/migrations/${name}.sql`,import.meta.url),'utf8'));
  await db.query("INSERT INTO ingredients(code,name,unit,stock_qty,safety_qty,image_url) VALUES('OLD','Trứng cũ','quả',0.005,0.001,'https://example.com/old.webp')");
  const before=(await db.query('SELECT * FROM ingredients')).rows[0];
  await db.exec(await readFile(new URL('../db/migrations/007_stock_counts.sql',import.meta.url),'utf8'));
  assert.deepEqual((await db.query('SELECT * FROM ingredients')).rows[0],{...(before as object),stock_version:'0'});
  await db.query('UPDATE ingredients SET stock_qty=stock_qty+1');
  await db.query('UPDATE ingredients SET stock_qty=stock_qty');
  assert.equal((await db.query<{stock_version:string}>('SELECT stock_version FROM ingredients')).rows[0].stock_version,'1');
  await db.query("UPDATE ingredients SET unit='g'");
  await db.query('UPDATE ingredients SET deleted_at=now()');
  assert.equal((await db.query<{stock_version:string}>('SELECT stock_version FROM ingredients')).rows[0].stock_version,'3');
});
