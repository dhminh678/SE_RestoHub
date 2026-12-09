import assert from 'node:assert/strict';
import test from 'node:test';
import { setupWebTest } from './web-support.js';
import { seedRestaurant } from './ui-fixtures.js';

test('Menu editor · modal edit, retained errors, Escape and create without manual image URL',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  await ui.mount(f.sessions.manager);await ui.click('Thực đơn');
  await ui.waitFor(()=>!!ui.container.querySelector(`[aria-label="Sửa ${f.dish.name}"]`)
    && !!ui.container.querySelector(`[aria-label="Sửa nhóm ${f.main.name}"]`));
  const opener=ui.container.querySelector<HTMLButtonElement>(`[aria-label="Sửa ${f.dish.name}"]`)!;
  opener.focus();await ui.act(async()=>opener.click());
  let dialog=ui.container.querySelector<HTMLDialogElement>('dialog')!;
  assert.ok(dialog.open);assert.equal(dialog.getAttribute('aria-modal'),'true');
  assert.equal(ui.window.document.body.style.overflow,'hidden');
  assert.ok(ui.window.document.activeElement===dialog.querySelector('input[name="name"]'),'Focus enters the name input');
  assert.equal(ui.field('Tên món').value,f.dish.name);
  assert.equal(dialog.querySelector('input[name="image_url"]'),null);
  assert.ok(dialog.querySelector('input[type="file"]'));
  await ui.fill('Tên món','Mì cay đổi tên');
  ui.intercept(async request=>request.url.pathname===`/api/menu-items/${f.dish.id}` && request.init?.method==='PATCH'
    ? new Response(JSON.stringify({error:'Lỗi lưu kiểm thử'}),{status:409,headers:{'Content-Type':'application/json'}}) : request.next());
  await ui.click('Lưu món');await ui.waitFor(()=>dialog.textContent!.includes('Lỗi lưu kiểm thử'));
  assert.equal(ui.field('Tên món').value,'Mì cay đổi tên');assert.ok(dialog.open);
  ui.intercept(undefined);await ui.click('Lưu món');await ui.waitFor(()=>!ui.container.querySelector('dialog'));
  assert.equal(ui.window.document.body.style.overflow,'');assert.ok(ui.window.document.activeElement===opener,'Focus returns to the edit button');
  await ui.waitFor(()=>!!ui.container.querySelector('[aria-label="Sửa Mì cay đổi tên"]'));
  await ui.act(async()=>opener.click());dialog=ui.container.querySelector<HTMLDialogElement>('dialog')!;
  await ui.fill('Tên món','Tên chưa lưu');
  const before=ui.requests.length;
  await ui.act(async()=>dialog.dispatchEvent(new ui.window.Event('cancel',{cancelable:true})));
  assert.equal(ui.container.querySelector('dialog'),null);
  assert.equal(ui.requests.slice(before).filter(r=>r.method==='PATCH').length,0);
  ui.button('Thêm món mới').focus();
  await ui.click('Thêm món mới');
  dialog=ui.container.querySelector<HTMLDialogElement>('dialog')!;
  assert.ok(dialog.open);assert.equal(dialog.getAttribute('aria-label'),'Thêm món mới');
  const beforeCreate=ui.requests.length;
  await ui.act(async()=>dialog.dispatchEvent(new ui.window.Event('cancel',{cancelable:true})));
  assert.equal(ui.container.querySelector('dialog'),null);
  assert.equal(ui.requests.slice(beforeCreate).filter(request=>request.method==='POST').length,0);
  assert.ok(ui.window.document.activeElement===ui.button('Thêm món mới'),'Focus returns to the create button');
  await ui.click('Thêm món mới');
  assert.ok(ui.container.querySelector<HTMLDialogElement>('dialog')!.open);
  assert.equal(ui.container.querySelector('input[name="image_url"]'),null);
  assert.ok(ui.container.querySelector('input[type="file"]'));
  await ui.fill('Mã món','NO-URL');await ui.fill('Tên món','Món không cần URL');
  await ui.fill('Nhóm món',f.main.id);await ui.fill('Giá bán (VNĐ)','45000');await ui.click('Thêm món');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="code"]'));
  const create=ui.requests.find(r=>r.method==='POST'&&r.path==='/api/menu-items'&&r.body.code==='NO-URL')!;
  assert.equal(create.body.image_url,null);
});

test('Menu editor · remove existing image, cancel removal and retry saving null image URL',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  const oldImage='https://example.com/original-dish.webp';
  await ui.api(`/menu-items/${f.dish.id}`,200,f.sessions.manager.token,{image_url:oldImage},'PATCH');
  await ui.mount(f.sessions.manager);await ui.click('Thực đơn');
  await ui.waitFor(()=>!!ui.container.querySelector(`[aria-label="Sửa ${f.dish.name}"]`)
    && !!ui.container.querySelector(`[aria-label="Sửa nhóm ${f.main.name}"]`));
  const openEditor=async()=>{
    const button=ui.container.querySelector<HTMLButtonElement>(`[aria-label="Sửa ${f.dish.name}"]`)!;
    await ui.act(async()=>button.click());
  };
  await openEditor();
  const image=()=>ui.container.querySelector<HTMLImageElement>('dialog img.menu-preview');
  assert.equal(image()?.src,oldImage);
  const before=ui.requests.length;
  await ui.click('Xóa ảnh hiện tại');assert.equal(image(),null);
  assert.equal(ui.requests.slice(before).filter(r=>r.method==='PATCH').length,0);
  await ui.click('Đóng');await openEditor();assert.equal(image()?.src,oldImage);
  await ui.click('Xóa ảnh hiện tại');
  ui.intercept(async request=>request.url.pathname===`/api/menu-items/${f.dish.id}` && request.init?.method==='PATCH'
    ? new Response(JSON.stringify({error:'Lưu ảnh thất bại'}),{status:409,headers:{'Content-Type':'application/json'}}) : request.next());
  await ui.click('Lưu món');await ui.waitFor(()=>ui.container.querySelector('dialog')?.textContent?.includes('Lưu ảnh thất bại') ?? false);
  assert.equal(image(),null);
  assert.equal(ui.requests.filter(request=>request.path===`/api/menu-items/${f.dish.id}` && request.method==='PATCH').at(-1)?.body.image_url,null);
  ui.intercept(undefined);await ui.click('Lưu món');await ui.waitFor(()=>!ui.container.querySelector('dialog'));
  let saved:any;await ui.act(async()=>{[saved]=await ui.api(`/menu-items?q=${f.dish.code}`,200,f.sessions.manager.token);});
  assert.equal(saved.image_url,null);
  await ui.waitFor(()=>!ui.container.querySelector(`.menu-card img[alt="${f.dish.name}"]`));
  await openEditor();assert.equal(image(),null);
  assert.ok(![...ui.container.querySelectorAll('dialog button')].some(button=>button.textContent==='Xóa ảnh hiện tại'));
});
