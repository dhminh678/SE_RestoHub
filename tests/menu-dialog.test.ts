import assert from 'node:assert/strict';
import test from 'node:test';
import { setupWebTest } from './web-support.js';
import { seedRestaurant } from './ui-fixtures.js';

test('Menu editor · modal edit, retained errors, Escape and create without manual image URL',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  await ui.mount(f.sessions.manager);await ui.click('Thực đơn');
  await ui.waitFor(()=>!!ui.container.querySelector(`[aria-label="Sửa ${f.dish.name}"]`));
  const opener=ui.container.querySelector<HTMLButtonElement>(`[aria-label="Sửa ${f.dish.name}"]`)!;
  opener.focus();await ui.act(async()=>opener.click());
  let dialog=ui.container.querySelector<HTMLDialogElement>('dialog')!;
  assert.ok(dialog.open);assert.equal(dialog.getAttribute('aria-modal'),'true');
  assert.equal(ui.window.document.body.style.overflow,'hidden');
  assert.equal(ui.window.document.activeElement,dialog.querySelector('input[name="name"]'));
  assert.equal(ui.field('Tên món').value,f.dish.name);
  await ui.fill('Tên món','Mì cay đổi tên');
  ui.intercept(async request=>request.url.pathname===`/api/menu-items/${f.dish.id}` && request.init?.method==='PATCH'
    ? new Response(JSON.stringify({error:'Lỗi lưu kiểm thử'}),{status:409,headers:{'Content-Type':'application/json'}}) : request.next());
  await ui.click('Lưu món');await ui.waitFor(()=>dialog.textContent!.includes('Lỗi lưu kiểm thử'));
  assert.equal(ui.field('Tên món').value,'Mì cay đổi tên');assert.ok(dialog.open);
  ui.intercept(undefined);await ui.click('Lưu món');await ui.waitFor(()=>!ui.container.querySelector('dialog'));
  assert.equal(ui.window.document.body.style.overflow,'');assert.equal(ui.window.document.activeElement,opener);
  await ui.waitFor(()=>!!ui.container.querySelector('[aria-label="Sửa Mì cay đổi tên"]'));
  await ui.act(async()=>opener.click());dialog=ui.container.querySelector<HTMLDialogElement>('dialog')!;
  await ui.fill('Tên món','Tên chưa lưu');
  const before=ui.requests.length;
  await ui.act(async()=>dialog.dispatchEvent(new ui.window.Event('cancel',{cancelable:true})));
  assert.equal(ui.container.querySelector('dialog'),null);
  assert.equal(ui.requests.slice(before).filter(r=>r.method==='PATCH').length,0);
  await ui.click('Thêm món mới');
  assert.equal(ui.container.querySelector('input[name="image_url"]'),null);
  assert.ok(ui.container.querySelector('input[type="file"]'));
  await ui.fill('Mã món','NO-URL');await ui.fill('Tên món','Món không cần URL');
  await ui.fill('Nhóm món',f.main.id);await ui.fill('Giá bán (VNĐ)','45000');await ui.click('Thêm món');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="code"]'));
  const create=ui.requests.find(r=>r.method==='POST'&&r.path==='/api/menu-items'&&r.body.code==='NO-URL')!;
  assert.equal(create.body.image_url,null);
});
