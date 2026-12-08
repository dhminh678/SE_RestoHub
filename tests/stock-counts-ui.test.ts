import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setupWebTest } from './web-support.js';
import { seedRestaurant } from './ui-fixtures.js';

type UI=Awaited<ReturnType<typeof setupWebTest>>;
async function fillCount(ui:UI,name:string,value:string) {
  const input=ui.container.querySelector<HTMLInputElement>(`input[aria-label="Thực đếm ${name}"]`);assert.ok(input);
  await ui.act(async()=>{
    Object.getOwnPropertyDescriptor(ui.window.HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
  });
}
async function openCount(ui:UI,code:string) {
  await ui.waitFor(()=>!!ui.container.querySelector(`[aria-label="Xem kiểm kê ${code}"]`));
  await ui.act(async()=>ui.container.querySelector<HTMLButtonElement>(`[aria-label="Xem kiểm kê ${code}"]`)!.click());
  await ui.waitFor(()=>ui.container.textContent?.includes(`Chi tiết kiểm kê · ${code}`)===true && !!ui.container.querySelector('.stock-count-meta'));
}

test('Stock count UI · Manager draft, blanks excluded, confirm retry and Kitchen sees exact updated stock/history',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');
  await ui.waitFor(()=>!ui.button('Kiểm kê kho').disabled);
  const opener=ui.button('Kiểm kê kho');opener.focus();await ui.click('Kiểm kê kho');
  const dialog=ui.container.querySelector<HTMLDialogElement>('dialog')!;assert.ok(dialog.open);
  assert.ok(ui.window.document.activeElement===dialog.querySelector('input[aria-label="Thực đếm Gạo thơm"]'));
  await ui.click('Lưu nháp kiểm kê');await ui.waitFor(()=>dialog.textContent?.includes('ít nhất một nguyên liệu')===true);
  assert.equal(ui.requests.filter(r=>r.path==='/api/stock-counts' && r.method==='POST').length,0);
  await fillCount(ui,'Gạo thơm','11.5');await fillCount(ui,'Thịt gà','7.005');
  await ui.fill('Ghi chú kiểm kê','Cuối ca, kiểm đếm lại');await ui.click('Lưu nháp kiểm kê');
  await ui.waitFor(()=>!ui.container.querySelector('dialog') && !!ui.container.querySelector('.stock-count-meta'));
  const sent=ui.requests.find(r=>r.path==='/api/stock-counts' && r.method==='POST')!;assert.equal(sent.body.items.length,2);
  assert.ok(sent.body.items.every((item:any)=>item.ingredient_id!==f.ingredients[2].id));
  const draft=(await ui.api('/stock-counts',200,f.sessions.manager.token))[0];
  assert.equal((await ui.api('/ingredients',200,f.sessions.chef.token))[0].stock_qty,'12.000');
  ui.window.confirm=()=>false;await ui.waitFor(()=>!ui.button('Xác nhận kiểm kê').disabled);await ui.click('Xác nhận kiểm kê');
  assert.equal(ui.requests.filter(r=>r.path.endsWith('/confirm')).length,0);
  let failed=false;ui.intercept(async req=>{
    if(req.url.pathname.endsWith('/confirm') && !failed){failed=true;throw new Error('Mất kết nối thử nghiệm');}
    return req.next();
  });
  ui.window.confirm=()=>true;await ui.click('Xác nhận kiểm kê');
  await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')?.textContent?.includes('Mất kết nối')===true);
  await ui.click('Xác nhận kiểm kê');
  await ui.waitFor(()=>!ui.container.querySelector('button')?.disabled && ![...ui.container.querySelectorAll('button')].some(button=>button.textContent==='Xác nhận kiểm kê'));
  const confirmations=ui.requests.filter(r=>r.path.endsWith('/confirm'));
  assert.equal(confirmations.length,2);assert.equal(confirmations[0].body.request_id,confirmations[1].body.request_id);
  assert.deepEqual((await ui.api('/ingredients',200,f.sessions.manager.token)).map((item:any)=>item.stock_qty),['11.500','7.005','0.500']);
  await ui.mount(f.sessions.chef);await ui.click('Kho bếp');
  await ui.waitFor(()=>ui.container.textContent?.includes('7,005')===true);
  await ui.click('Kiểm kê');await openCount(ui,draft.code);
  assert.ok(![...ui.container.querySelectorAll('button')].some(button=>button.textContent==='Xác nhận kiểm kê' || button.textContent==='Sửa phiếu kiểm kê'));
  assert.ok(ui.container.textContent?.includes('Cuối ca, kiểm đếm lại'));
});

test('Stock count UI · Chef saves draft, Manager rejects stale stock then recounts only changed rows',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);const manager=f.sessions.manager.token;
  await ui.mount(f.sessions.chef);await ui.click('Kho bếp');await ui.waitFor(()=>!ui.button('Kiểm kê kho').disabled);
  await ui.click('Kiểm kê kho');await fillCount(ui,'Gạo thơm','11');await fillCount(ui,'Thịt gà','6.5');
  await ui.fill('Ghi chú kiểm kê','Bếp kiểm cuối ca');await ui.click('Lưu nháp kiểm kê');
  await ui.waitFor(()=>!ui.container.querySelector('dialog') && !!ui.container.querySelector('.stock-count-meta'));
  const draft=(await ui.api('/stock-counts',200,manager))[0];
  assert.ok(![...ui.container.querySelectorAll('button')].some(button=>button.textContent==='Xác nhận kiểm kê'));
  await ui.act(async()=>{await ui.api('/stock-receipts',201,manager,{request_id:randomUUID(),supplier_name:'Nhập trong lúc kiểm kê',items:[{ingredient_id:f.ingredients[0].id,quantity:'1'}]});});
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');await ui.click('Kiểm kê');await openCount(ui,draft.code);
  await ui.waitFor(()=>!ui.button('Xác nhận kiểm kê').disabled);ui.window.confirm=()=>true;await ui.click('Xác nhận kiểm kê');
  await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')?.textContent?.includes('kiểm đếm lại')===true);
  await ui.click('Sửa phiếu kiểm kê');await ui.waitFor(()=>!!ui.container.querySelector('dialog'));
  assert.equal(ui.container.querySelector<HTMLInputElement>('[aria-label="Thực đếm Gạo thơm"]')!.value,'11.000');
  await ui.click('Lấy tồn mới để kiểm đếm lại');
  await ui.waitFor(()=>ui.container.querySelector<HTMLInputElement>('[aria-label="Thực đếm Gạo thơm"]')!.value==='');
  assert.equal(ui.container.querySelector<HTMLInputElement>('[aria-label="Thực đếm Thịt gà"]')!.value,'6.500');
  assert.equal(ui.field('Ghi chú kiểm kê').value,'Bếp kiểm cuối ca');
  await fillCount(ui,'Gạo thơm','12');await ui.click('Lưu nháp kiểm kê');
  await ui.waitFor(()=>!ui.container.querySelector('dialog'));
  await ui.waitFor(()=>!ui.button('Xác nhận kiểm kê').disabled);await ui.click('Xác nhận kiểm kê');
  await ui.waitFor(()=>![...ui.container.querySelectorAll('button')].some(button=>button.textContent==='Xác nhận kiểm kê'));
  assert.deepEqual((await ui.api('/ingredients',200,manager)).map((item:any)=>item.stock_qty),['12.000','6.500','0.500']);
});

test('Stock count UI · stock changing while editor is open rejects save and preserves count inputs',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);const manager=f.sessions.manager.token;
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');await ui.waitFor(()=>!ui.button('Kiểm kê kho').disabled);
  await ui.click('Kiểm kê kho');await fillCount(ui,'Gạo thơm','11');await ui.fill('Ghi chú kiểm kê','Giữ nội dung');
  await ui.act(async()=>{await ui.api('/stock-receipts',201,manager,{request_id:randomUUID(),supplier_name:'Nhập bổ sung',items:[{ingredient_id:f.ingredients[0].id,quantity:'1'}]});});
  await ui.click('Lưu nháp kiểm kê');await ui.waitFor(()=>ui.container.querySelector('dialog [role="alert"]')?.textContent?.includes('kiểm đếm lại')===true);
  assert.equal(ui.container.querySelector<HTMLInputElement>('[aria-label="Thực đếm Gạo thơm"]')!.value,'11');
  assert.equal(ui.field('Ghi chú kiểm kê').value,'Giữ nội dung');
  assert.equal((await ui.api('/stock-counts',200,manager)).length,0);
  await ui.click('Đóng');assert.equal(ui.container.querySelector('dialog'),null);
});

test('Stock count UI · deleted blank rows disappear after removal or stock refresh without losing counted rows',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);const manager=f.sessions.manager.token;
  const rice=(await ui.api('/ingredients',200,manager)).find((item:any)=>item.id===f.ingredients[0].id);
  const temporary=await ui.api('/ingredients',201,manager,{code:'TEMP',name:'Nguyên liệu bỏ',unit:'g'});
  const draft=await ui.api('/stock-counts',201,manager,{request_id:randomUUID(),note:'Giữ ghi chú',items:[
    {ingredient_id:rice.id,stock_version:rice.stock_version,actual_qty:'11'},
    {ingredient_id:temporary.id,stock_version:temporary.stock_version,actual_qty:'0'},
  ]});
  await ui.api(`/ingredients/${temporary.id}`,204,manager,undefined,'DELETE');
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');await ui.click('Kiểm kê');await openCount(ui,draft.code);
  await ui.waitFor(()=>!ui.button('Sửa phiếu kiểm kê').disabled);await ui.click('Sửa phiếu kiểm kê');
  const removedInput=()=>ui.container.querySelector<HTMLInputElement>('dialog [aria-label="Thực đếm Nguyên liệu bỏ"]');
  assert.equal(removedInput()?.disabled,true);assert.equal(removedInput()?.value,'0.000');
  await ui.click('Bỏ dòng đã xóa');assert.equal(removedInput(),null);
  assert.equal(ui.container.querySelector<HTMLInputElement>('dialog [aria-label="Thực đếm Gạo thơm"]')!.value,'11.000');
  await ui.click('Đóng');await ui.click('Sửa phiếu kiểm kê');assert.ok(removedInput());
  await ui.click('Lấy tồn mới để kiểm đếm lại');await ui.waitFor(()=>!removedInput());
  assert.equal(ui.field('Ghi chú kiểm kê').value,'Giữ ghi chú');
  assert.equal(ui.container.querySelector<HTMLInputElement>('dialog [aria-label="Thực đếm Gạo thơm"]')!.value,'11.000');
  assert.equal((await ui.api(`/stock-counts/${draft.id}`,200,manager)).items.length,2,'Refreshing the form does not write the draft');
  await ui.click('Lưu nháp kiểm kê');await ui.waitFor(()=>!ui.container.querySelector('dialog'));
  const saved=await ui.api(`/stock-counts/${draft.id}`,200,manager);
  assert.equal(saved.items.length,1);assert.equal(saved.items[0].ingredient_id,rice.id);assert.equal(saved.items[0].actual_qty,'11.000');
});

test('Stock count UI · missing reasons block confirmation until a line reason, common note or zero difference resolves it',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);const manager=f.sessions.manager.token;
  const rice=(await ui.api('/ingredients',200,manager)).find((item:any)=>item.id===f.ingredients[0].id);
  const draft=await ui.api('/stock-counts',201,manager,{request_id:randomUUID(),note:'   ',items:[
    {ingredient_id:rice.id,stock_version:rice.stock_version,actual_qty:'11',reason:'   '},
  ]});
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');await ui.click('Kiểm kê');await openCount(ui,draft.code);
  const confirm=()=>ui.button('Xác nhận kiểm kê');
  const hint=()=>ui.container.querySelector('[id="'+confirm().getAttribute('aria-describedby')+'"]');
  assert.equal(confirm().disabled,true);assert.match(hint()?.textContent ?? '',/Sửa phiếu kiểm kê/);
  let prompts=0;ui.window.confirm=()=>{prompts++;return true;};await ui.click('Xác nhận kiểm kê');
  assert.equal(prompts,0);assert.equal(ui.requests.filter(request=>request.path.endsWith('/confirm')).length,0);
  const edit=async()=>{await ui.waitFor(()=>!ui.button('Sửa phiếu kiểm kê').disabled);await ui.click('Sửa phiếu kiểm kê');};
  const reason=async(value:string)=>{
    const input=ui.container.querySelector<HTMLInputElement>('dialog [aria-label="Nguyên nhân Gạo thơm"]')!;
    await ui.act(async()=>{
      Object.getOwnPropertyDescriptor(ui.window.HTMLInputElement.prototype,'value')!.set!.call(input,value);
      input.dispatchEvent(new ui.window.Event('input',{bubbles:true}));
    });
  };
  const save=async()=>{await ui.click('Lưu nháp kiểm kê');await ui.waitFor(()=>!ui.container.querySelector('dialog'));};
  await edit();await reason('Hao hụt sơ chế');await save();await ui.waitFor(()=>!confirm().disabled);
  assert.equal(confirm().hasAttribute('aria-describedby'),false);
  await edit();await reason('');await ui.fill('Ghi chú kiểm kê','Kiểm kê cuối ca');await save();
  await ui.waitFor(()=>ui.container.querySelector('.stock-count-meta')?.textContent?.includes('Kiểm kê cuối ca')===true && !confirm().disabled);
  await edit();await reason('   ');await ui.fill('Ghi chú kiểm kê','   ');await save();
  await ui.waitFor(()=>confirm().disabled && !!hint());
  await edit();await fillCount(ui,'Gạo thơm','12');await save();await ui.waitFor(()=>!confirm().disabled);
  assert.equal(confirm().hasAttribute('aria-describedby'),false);
  await ui.click('Xác nhận kiểm kê');await ui.waitFor(()=>![...ui.container.querySelectorAll('button')].some(button=>button.textContent==='Xác nhận kiểm kê'));
  assert.equal(prompts,1);assert.equal((await ui.api('/ingredients',200,manager))[0].stock_qty,'12.000');
});
