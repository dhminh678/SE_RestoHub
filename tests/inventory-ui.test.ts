import assert from 'node:assert/strict';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { LOCAL_MENU_UPLOAD_DIR } from '../apps/api/src/menu-upload.js';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

const NativeFormData = globalThis.FormData;
const nativeFetch = globalThis.fetch;

function selectUploadFile(input: HTMLInputElement, file: File, eventCtor: typeof Event) {
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new eventCtor('change', { bubbles: true }));
}

test('Inventory UI · Quản lý thêm/thay/gỡ ảnh, giữ biểu mẫu khi lỗi và Kho bếp hiển thị ảnh', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);

  const oldRiceUrl = 'https://cdn.example.com/menu-images/ingredients/gao-cu.webp';

  const validPng = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 220, g: 160, b: 60 } },
  }).png().toBuffer();
  const replacementPng = await sharp({
    create: { width: 320, height: 240, channels: 3, background: { r: 90, g: 160, b: 110 } },
  }).png().toBuffer();
  const garlicFile = new File([new Uint8Array(validPng)], 'garlic.png', { type: 'image/png' });
  const riceFailFile = new File([new Uint8Array(validPng)], 'rice-fail.png', { type: 'image/png' });
  const riceNewFile = new File([new Uint8Array(replacementPng)], 'rice-new.png', { type: 'image/png' });

  let failNextUpload = false;
  let activeUploadFile: File = garlicFile;

  // Chuyển FormData của JSDOM sang FormData gốc của Node để gửi multipart thật tới Express + multer
  await ui.mount(f.sessions.manager, async (req) => {
    if (req.url.pathname === '/api/ingredient-images') {
      if (failNextUpload) {
        return new Response(JSON.stringify({ error: 'Không thể lưu ảnh lên máy chủ lưu trữ' }), { status: 502 });
      }
      assert.ok(req.init?.body instanceof ui.window.FormData);
      const nativeBody = new NativeFormData();
      nativeBody.append('image', activeUploadFile);
      return nativeFetch(req.url, { method: 'POST', headers: req.init?.headers, body: nativeBody });
    }
    return req.next();
  });

  // 1. Mở màn hình Kho nguyên liệu
  await ui.click('Kho nguyên liệu');
  await ui.waitFor(() => ui.container.textContent?.includes('Gạo thơm') === true);

  // Nguyên liệu cũ chưa có ảnh -> hiển thị chữ cái đầu; chưa có thẻ img nào
  assert.equal(ui.container.querySelectorAll('.ingredient-thumbnail img').length, 0);

  // 2. Thêm nguyên liệu mới kèm tải ảnh lên thật qua /api/ingredient-images
  await ui.click('Thêm nguyên liệu');
  await ui.fill('Mã nguyên liệu', 'NL99');
  await ui.fill('Tên nguyên liệu', 'Tỏi Lý Sơn');
  await ui.fill('Đơn vị tính', 'kg');
  await ui.fill('Ngưỡng an toàn', '1');

  const fileInput1 = ui.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  assert.ok(fileInput1);
  await ui.act(async () => {
    selectUploadFile(fileInput1, garlicFile, ui.window.Event);
  });

  await ui.waitFor(() => {
    const preview = ui.container.querySelector<HTMLImageElement>('img.menu-preview');
    return Boolean(preview && preview.src.includes('/uploads/menu/ingredients/'));
  });
  const createdImageUrl = ui.container.querySelector<HTMLImageElement>('img.menu-preview')!.src;
  const createdLocalRelative = new URL(createdImageUrl).pathname.replace(/^\/uploads\/menu\//, '');
  t.after(() => unlink(path.join(LOCAL_MENU_UPLOAD_DIR, createdLocalRelative)).catch(() => undefined));

  const submitNewBtn = [...ui.container.querySelectorAll<HTMLButtonElement>('.ingredient-editor button')].find(
    (btn) => btn.textContent === 'Thêm nguyên liệu',
  )!;
  await ui.act(async () => submitNewBtn.click());
  await ui.waitFor(
    () => ui.container.querySelector('.ingredient-editor') === null
      && ui.container.querySelector(`.ingredient-thumbnail img[src="${createdImageUrl}"]`) !== null
      && ui.container.querySelector<HTMLButtonElement>('button[aria-label="Sửa Gạo thơm"]')?.disabled === false,
  );

  // 3. Sửa Gạo thơm: gắn sẵn ảnh cũ, upload mới thất bại (502) vẫn giữ ảnh cũ; upload thành công rồi lưu lỗi (409 trùng mã) vẫn giữ dữ liệu nhập
  await ui.api(`/ingredients/${f.ingredients[0].id}`, 200, f.sessions.manager.token, { image_url: oldRiceUrl }, 'PATCH');
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>('[aria-label="Làm mới"]')!.click());
  await ui.waitFor(() => ui.container.querySelector(`.ingredient-thumbnail img[src="${oldRiceUrl}"]`) !== null);
  const editRiceBtn = ui.container.querySelector<HTMLButtonElement>('button[aria-label="Sửa Gạo thơm"]')!;
  await ui.act(async () => editRiceBtn.click());
  await ui.waitFor(() => ui.container.querySelector('.ingredient-editor') !== null);
  assert.equal(ui.container.querySelector<HTMLImageElement>('img.menu-preview')?.src, oldRiceUrl);

  failNextUpload = true;
  activeUploadFile = riceFailFile;
  const fileInput2 = ui.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  await ui.act(async () => {
    selectUploadFile(fileInput2, riceFailFile, ui.window.Event);
  });
  await ui.waitFor(() => ui.container.querySelector('[role="alert"]')?.textContent?.includes('Không thể lưu ảnh lên máy chủ lưu trữ') === true);
  assert.equal(ui.container.querySelector<HTMLImageElement>('img.menu-preview')?.src, oldRiceUrl);

  // Tải ảnh thay thế thành công rồi thử lưu với mã trùng NL99 -> API trả 409 nhưng biểu mẫu vẫn giữ nguyên mã và ảnh vừa tải
  failNextUpload = false;
  activeUploadFile = riceNewFile;
  await ui.act(async () => {
    selectUploadFile(fileInput2, riceNewFile, ui.window.Event);
  });
  await ui.waitFor(() => {
    const preview = ui.container.querySelector<HTMLImageElement>('img.menu-preview');
    return Boolean(preview && preview.src !== oldRiceUrl && preview.src.includes('/uploads/menu/ingredients/'));
  });
  const riceNewUrl = ui.container.querySelector<HTMLImageElement>('img.menu-preview')!.src;
  const riceNewRelative = new URL(riceNewUrl).pathname.replace(/^\/uploads\/menu\//, '');
  t.after(() => unlink(path.join(LOCAL_MENU_UPLOAD_DIR, riceNewRelative)).catch(() => undefined));

  await ui.fill('Mã nguyên liệu', 'NL99');
  await ui.click('Lưu nguyên liệu');
  await ui.waitFor(() => ui.container.querySelector('[role="alert"]')?.textContent?.includes('tồn tại') === true);
  assert.equal((ui.field('Mã nguyên liệu') as HTMLInputElement).value, 'NL99');
  assert.equal(ui.container.querySelector<HTMLImageElement>('img.menu-preview')?.src, riceNewUrl);

  // Sửa lại mã đúng và lưu thành công
  await ui.fill('Mã nguyên liệu', 'NL01');
  await ui.click('Lưu nguyên liệu');
  await ui.waitFor(
    () => ui.container.querySelector('.ingredient-editor') === null
      && ui.container.querySelector(`.ingredient-thumbnail img[src="${riceNewUrl}"]`) !== null
      && ui.container.querySelector<HTMLButtonElement>('button[aria-label="Sửa Tỏi Lý Sơn"]')?.disabled === false,
  );

  // 4. Mở sửa Tỏi Lý Sơn, bấm Gỡ ảnh rồi lưu -> ảnh được gỡ khỏi bảng
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>('button[aria-label="Sửa Tỏi Lý Sơn"]')!.click());
  await ui.waitFor(() => ui.container.querySelector('img.menu-preview') !== null);
  await ui.click('Gỡ ảnh');
  assert.equal(ui.container.querySelector('img.menu-preview'), null);
  await ui.click('Lưu nguyên liệu');
  await ui.waitFor(() => ui.container.querySelector('.ingredient-editor') === null && ui.container.querySelector(`img[src="${createdImageUrl}"]`) === null);

  // 5. Tải lại trang (remount Quản lý) vẫn thấy ảnh Gạo thơm; chuyển sang Bếp -> Kho bếp cũng hiển thị đúng ảnh và fallback
  await ui.mount(f.sessions.manager);
  await ui.click('Kho nguyên liệu');
  await ui.waitFor(() => ui.container.querySelector(`img[src="${riceNewUrl}"]`) !== null);
  assert.equal(ui.container.querySelector(`img[src="${createdImageUrl}"]`), null);

  await ui.unmount();
  await ui.mount(f.sessions.chef);
  await ui.click('Kho bếp');
  await ui.waitFor(() => ui.container.querySelector(`.ingredient-thumbnail img[src="${riceNewUrl}"]`) !== null);

  // Khi ảnh tải lỗi trên thẻ <img>, ảnh tự ẩn để hiện chữ cái đầu
  const img = ui.container.querySelector<HTMLImageElement>(`.ingredient-thumbnail img[src="${riceNewUrl}"]`)!;
  await ui.act(async () => {
    img.dispatchEvent(new ui.window.Event('error'));
  });
  assert.equal(img.hidden, true);
  await ui.unmount();
});

test('Inventory UI · khóa nút lưu khi ảnh đang tải và đổi nguyên liệu không gắn nhầm ảnh', async (t) => {
  const ui = await setupWebTest(t);
  const f = await seedRestaurant(ui.api);

  // Đặt sẵn ảnh cũ cho Thịt gà để kiểm tra không bị ghi đè khi đổi nguyên liệu giữa chừng
  const chickenUrl = 'https://cdn.example.com/menu-images/ingredients/thit-ga.webp';
  await ui.api(`/ingredients/${f.ingredients[1].id}`, 200, f.sessions.manager.token, { image_url: chickenUrl }, 'PATCH');

  let releaseUpload: ((res: Response) => void) | undefined;
  await ui.mount(f.sessions.manager, async (req) => {
    if (req.url.pathname === '/api/ingredient-images') {
      return new Promise<Response>((resolve) => {
        releaseUpload = resolve;
      });
    }
    return req.next();
  });

  await ui.click('Kho nguyên liệu');
  await ui.waitFor(() => ui.container.textContent?.includes('Gạo thơm') === true);

  // Bắt đầu tải ảnh cho Gạo thơm
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>('button[aria-label="Sửa Gạo thơm"]')!.click());
  await ui.waitFor(() => ui.container.querySelector('.ingredient-editor') !== null);

  const fileInput = ui.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const mockPng = new File([new Uint8Array([1, 2, 3])], 'slow.png', { type: 'image/png' });
  await ui.act(async () => {
    selectUploadFile(fileInput, mockPng, ui.window.Event);
  });

  await ui.waitFor(() => Boolean(releaseUpload));
  // Khi đang tải ảnh -> nút Lưu nguyên liệu phải bị khóa
  assert.equal(ui.button('Lưu nguyên liệu').disabled, true);
  assert.match(ui.container.querySelector('.ingredient-editor')!.textContent!, /Đang tải ảnh lên/);

  // Đổi sang sửa Thịt gà trong lúc ảnh của Gạo thơm chưa tải xong
  await ui.act(async () => ui.container.querySelector<HTMLButtonElement>('button[aria-label="Sửa Thịt gà"]')!.click());
  await ui.waitFor(() => ui.container.querySelector<HTMLImageElement>('img.menu-preview')?.src === chickenUrl);
  assert.equal(ui.button('Lưu nguyên liệu').disabled, false);

  // Upload cũ hoàn tất sau khi đã đổi sang Thịt gà -> KHÔNG được ghi đè ảnh của Thịt gà
  await ui.act(async () => {
    releaseUpload!(new Response(JSON.stringify({ image_url: 'https://cdn.example.com/menu-images/ingredients/gao-slow.webp' }), { status: 201 }));
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

  assert.equal(ui.container.querySelector<HTMLImageElement>('img.menu-preview')?.src, chickenUrl);
  await ui.unmount();
});

test('Inventory UI · dialog, six units, one decimal, no prices and ingredient deletion',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');
  await ui.waitFor(()=>ui.container.textContent?.includes('Gạo thơm')===true);
  assert.ok(ui.container.textContent?.includes('12,0'));
  assert.ok(!/Đơn giá|GIÁ TRỊ TỒN KHO/.test(ui.container.textContent!));
  const opener=ui.button('Thêm nguyên liệu');opener.focus();await ui.click('Thêm nguyên liệu');
  assert.ok(ui.container.querySelector<HTMLDialogElement>('dialog')?.open);
  const unit=ui.field('Đơn vị tính') as HTMLSelectElement;
  assert.deepEqual([...unit.options].filter(option=>option.value).map(option=>option.value),['kg','g','chai','l','vỉ','bịch']);
  await ui.fill('Tên nguyên liệu','Gạo thử');assert.equal(unit.value,'');
  await ui.fill('Mã nguyên liệu','NL88');await ui.fill('Đơn vị tính','vỉ');
  await ui.act(async()=>ui.container.querySelector<HTMLFormElement>('.ingredient-editor')!.requestSubmit());
  await ui.waitFor(()=>!ui.container.querySelector('dialog') && ui.container.textContent?.includes('Gạo thử')===true);
  assert.ok(ui.window.document.activeElement===opener,'Focus returns to opener');
  const item=(await ui.api('/ingredients',200,f.sessions.manager.token)).find((i:any)=>i.code==='NL88');
  const clickDelete=async()=>{await ui.act(async()=>ui.container.querySelector<HTMLButtonElement>('[aria-label="Xóa Gạo thử"]')!.click());};
  ui.window.confirm=()=>false;await clickDelete();assert.ok(ui.container.textContent?.includes('Gạo thử'));
  ui.window.confirm=()=>true;await clickDelete();
  await ui.waitFor(()=>!ui.container.querySelector('[aria-label="Xóa Gạo thử"]'));
  assert.ok((await ui.db.query('SELECT deleted_at FROM ingredients WHERE id=$1',[item.id])).rows[0].deleted_at);
  await ui.click('Phiếu nhập');await ui.click('Tạo phiếu nhập');
  assert.ok(!ui.container.textContent?.includes('Đơn giá'));
  await ui.fill('Nhà cung cấp','NCC không giá');await ui.fill('Nguyên liệu',f.ingredients[0].id);await ui.fill('Số lượng','1.25');
  await ui.click('Ghi nhận phiếu');await ui.waitFor(()=>ui.field('Số lượng').value==='');
  const sent=ui.requests.find(r=>r.path==='/api/stock-receipts' && r.body?.supplier_name==='NCC không giá');
  assert.ok(sent);assert.ok(!('unit_cost' in sent.body.items[0]));
});

test('Inventory UI · Kitchen updates stock and rejects a selected ingredient removed by Manager',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);
  const manager=f.sessions.manager.token;
  const temporary=await ui.api('/ingredients',201,manager,{code:'TEMP',name:'Nấm tạm',unit:'bịch'});
  await ui.mount(f.sessions.chef);await ui.click('Kho bếp');
  await ui.waitFor(()=>ui.container.textContent?.includes('Nấm tạm')===true);
  assert.ok(ui.container.textContent?.includes('12,0'));
  assert.ok(!ui.container.querySelector('[aria-label="Xóa Nấm tạm"]'));
  await ui.api('/stock-receipts',201,manager,{request_id:crypto.randomUUID(),supplier_name:'Đồng bộ',items:[{ingredient_id:f.ingredients[0].id,quantity:'0.5'}]});
  await ui.waitFor(()=>ui.container.textContent?.includes('12,5')===true);
  await ui.click('Phiếu xuất');await ui.click('Tạo phiếu xuất');
  await ui.fill('Lý do xuất','Đang soạn');await ui.fill('Nguyên liệu',temporary.id);await ui.fill('Số lượng','1');
  await ui.api(`/ingredients/${temporary.id}`,204,manager,undefined,'DELETE');
  await ui.waitFor(()=>ui.container.textContent?.includes('Phiếu có nguyên liệu đã bị xóa')===true);
  assert.equal(ui.button('Ghi nhận phiếu').disabled,true);
  assert.equal(ui.field('Lý do xuất').value,'Đang soạn');assert.equal(ui.field('Số lượng').value,'1');
  await ui.fill('Nguyên liệu',f.ingredients[0].id);await ui.click('Ghi nhận phiếu');
  await ui.waitFor(()=>ui.field('Số lượng').value==='');
  await ui.click('Tồn kho');await ui.waitFor(()=>ui.container.textContent?.includes('11,5')===true);
  assert.ok(!ui.container.querySelector('[aria-label="Sửa Nấm tạm"]'));
});

test('Inventory UI · show exact fractional stock and history in Manager and Kitchen',async t=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);const manager=f.sessions.manager.token;
  const tiny=await ui.api('/ingredients',201,manager,{code:'TINY',name:'Tiêu lẻ',unit:'g'});
  const fraction=await ui.api('/ingredients',201,manager,{code:'FRACTION',name:'Bột lẻ',unit:'kg'});
  await ui.api('/stock-receipts',201,manager,{request_id:crypto.randomUUID(),supplier_name:'NCC phần lẻ',items:[
    {ingredient_id:tiny.id,quantity:'0.005'},{ingredient_id:fraction.id,quantity:'1.234'},
  ]});
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');
  await ui.waitFor(()=>ui.container.textContent?.includes('Tiêu lẻ')===true);
  const row=(name:string)=>[...ui.container.querySelectorAll('tbody tr')].find(item=>item.textContent?.includes(name));
  assert.match(row('Tiêu lẻ')!.textContent!,/0,005/);
  assert.match(row('Bột lẻ')!.textContent!,/1,234/);
  assert.match(row('Gạo thơm')!.textContent!,/12,0/);
  ui.window.confirm=()=>true;
  await ui.act(async()=>ui.container.querySelector<HTMLButtonElement>('[aria-label="Xóa Tiêu lẻ"]')!.click());
  await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')?.textContent?.includes('còn tồn kho')===true);
  assert.match(row('Tiêu lẻ')!.textContent!,/0,005/);
  await ui.click('Phiếu nhập');
  await ui.waitFor(()=>ui.container.textContent?.includes('Tiêu lẻ: 0,005 g')===true);
  assert.ok(ui.container.textContent?.includes('Bột lẻ: 1,234 kg'));
  await ui.mount(f.sessions.chef);await ui.click('Kho bếp');
  await ui.waitFor(()=>ui.container.textContent?.includes('Tiêu lẻ')===true);
  assert.match(row('Tiêu lẻ')!.textContent!,/0,005/);assert.match(row('Bột lẻ')!.textContent!,/1,234/);
  await ui.click('Phiếu xuất');await ui.click('Tạo phiếu xuất');
  await ui.fill('Lý do xuất','Dùng hết phần lẻ');await ui.fill('Nguyên liệu',tiny.id);await ui.fill('Số lượng','0.005');
  await ui.click('Ghi nhận phiếu');await ui.waitFor(()=>ui.field('Số lượng').value==='');
  await ui.waitFor(()=>ui.container.textContent?.includes('Tiêu lẻ: 0,005 g')===true);
  await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');
  await ui.waitFor(()=>row('Tiêu lẻ')?.textContent?.includes('0,0')===true);
  await ui.act(async()=>ui.container.querySelector<HTMLButtonElement>('[aria-label="Xóa Tiêu lẻ"]')!.click());
  await ui.waitFor(()=>!ui.container.querySelector('[aria-label="Xóa Tiêu lẻ"]'));
});
