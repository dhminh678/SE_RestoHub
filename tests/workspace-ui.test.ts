import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

test('Workspace UI · quản lý, kho, phục vụ, bếp và POS', async(t)=>{
  const ui=await setupWebTest(t);
  const f=await seedRestaurant(ui.api);
  const manager=f.sessions.manager.token,waiter=f.sessions.waiter.token,chef=f.sessions.chef.token;

  await t.test('dashboard hiển thị số liệu thật, biểu đồ và món bán chạy',async()=>{
    await ui.mount(f.sessions.manager);
    await ui.waitFor(()=>ui.container.querySelectorAll('.metrics article').length===4);
    let metrics:any;
    await ui.act(async()=>{metrics=await ui.api('/reports/revenue?from='+new Date(Date.now()+7*3_600_000).toISOString().slice(0,10)+
      '&to='+new Date(Date.now()+7*3_600_000+86_400_000).toISOString().slice(0,10)+'&group=day',200,manager);});
    assert.equal(metrics.revenue,'70000');
    assert.match(ui.container.querySelector('.metrics')!.textContent!,/70\.000/);
    await ui.waitFor(()=>ui.container.querySelectorAll('.metrics article')[3]?.textContent?.includes('3 / 6')===true);
    assert.match(ui.container.querySelectorAll('.metrics article')[3]!.textContent!,/50% công suất/);
    assert.ok(ui.container.querySelector('svg[aria-label="Biểu đồ doanh thu theo kỳ đã chọn"]'));
    assert.match(ui.container.querySelector('.top-items')!.textContent!,/Nước cam/);
    const period=metrics.series[0].period.split('-').reverse().join('/');
    assert.equal(ui.container.querySelector('[aria-label="Chi tiết doanh thu"] tbody td')?.textContent,period);
    assert.ok(ui.container.querySelector('.chart-dot title')?.textContent?.startsWith(period+' · '));
    await ui.unmount();
  });

  await t.test('quản lý lọc nhóm món và lỗi lưu giữ nguyên biểu mẫu',async()=>{
    // Menu items and categories load independently; exercise categories arriving last.
    let releaseCategories!:()=>void;
    const categoriesReady=new Promise<void>((resolve)=>{releaseCategories=resolve;});
    await ui.mount(f.sessions.manager,async(request)=>{
      if(request.url.pathname==='/api/menu-categories')await categoriesReady;
      return request.next();
    });
    try {
      await ui.click('Thực đơn');
      await ui.waitFor(()=>ui.container.querySelectorAll('.menu-card').length===4);
      assert.equal([...ui.container.querySelectorAll('.filter-chip')].some((button)=>button.textContent==='Đồ uống'),false);
    } finally {releaseCategories();}
    await ui.waitFor(()=>[...ui.container.querySelectorAll<HTMLButtonElement>('.filter-chip')].some(
      (button)=>button.textContent?.trim()==='Đồ uống' && !button.disabled,
    ),'Nhóm món phải tải xong trước khi chọn bộ lọc Đồ uống');
    await ui.click('Đồ uống');
    assert.equal(ui.container.querySelectorAll('.menu-card').length,2);
    await ui.click('Thêm món mới');
    await ui.fill('Mã món','DU02');await ui.fill('Tên món','Bản nháp vẫn còn');
    await ui.fill('Nhóm món',f.drinks.id);await ui.fill('Giá bán (VNĐ)','45000');
    await ui.click('Thêm món');
    await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')!==null);
    assert.equal(ui.field('Tên món').value,'Bản nháp vẫn còn');
    assert.equal(ui.field('Mã món').value,'DU02');
    assert.equal(ui.field('Giá bán (VNĐ)').value,'45000');
    await ui.unmount();
  });

  await t.test('bàn phân biệt đang tải, lỗi và cho phép thử lại',async()=>{
    let release!:()=>void;
    const gate=new Promise<void>((resolve)=>{release=resolve;});
    await ui.mount(f.sessions.waiter,async(request)=>{
      if(request.url.pathname==='/api/tables')await gate;
      return request.next();
    });
    assert.match(ui.container.textContent!,/Đang tải dữ liệu/);
    release();
    await ui.waitFor(()=>ui.container.querySelectorAll('.table-card').length===6);
    await ui.click('Trống',true);
    assert.equal(ui.container.querySelectorAll('.table-card').length,1);
    ui.intercept(async(request)=>{
      if(request.url.pathname==='/api/tables')throw new TypeError('Mạng kiểm thử bị ngắt');
      return request.next();
    });
    await ui.click('Làm mới');
    await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')!==null);
    ui.intercept(undefined);await ui.click('Thử lại');
    await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')===null);
    assert.equal(ui.container.querySelectorAll('.table-card').length,1);
    await ui.unmount();
  });

  await t.test('phục vụ chỉnh số lượng, ghi chú và giữ phiếu gọi món khi mất mạng',async()=>{
    const requestStart=ui.requests.length;
    const dishImage='https://example.com/com-ga.webp';
    await ui.api(`/menu-items/${f.dish.id}`,200,f.sessions.manager.token,{image_url:dishImage},'PATCH');
    await ui.mount(f.sessions.waiter);
    await ui.waitFor(()=>ui.container.querySelectorAll('.table-card').length===6);
    await ui.click('B01',true);
    await ui.waitFor(()=>ui.container.querySelectorAll('.order-menu-item').length===4);
    const add=[...ui.container.querySelectorAll<HTMLButtonElement>('button')].find((button)=>button.getAttribute('aria-label')==='Thêm Cơm gà xối mỡ')!;
    const dishImg=add.querySelector<HTMLImageElement>('.dish-initial img')!;
    assert.equal(dishImg.src,dishImage);
    assert.equal(dishImg.hidden,false);
    await ui.act(async()=>{
      dishImg.dispatchEvent(new ui.window.Event('error'));
    });
    assert.equal(dishImg.hidden,true);
    assert.equal(add.querySelector('.dish-initial span')?.textContent,'C');
    const noImageDish=[...ui.container.querySelectorAll<HTMLButtonElement>('.order-menu-item')].find(
      (button)=>button.getAttribute('aria-label')!=='Thêm Cơm gà xối mỡ',
    )!;
    assert.equal(noImageDish.querySelector('.dish-initial img'),null);
    assert.equal(noImageDish.querySelector('.dish-initial span')?.textContent?.trim().length,1);
    await ui.act(async()=>add.click());await ui.click('+');
    await ui.fill('Ghi chú Cơm gà xối mỡ','Không hành, ít cay');
    assert.equal(ui.container.querySelector('.quantity-control output')?.textContent,'2');
    const path=`/api/visits/${f.visits[0].id}/orders`;
    ui.intercept(async(request)=>{
      if(request.url.pathname===path || request.url.pathname==='/api/tables')throw new TypeError('Mạng kiểm thử bị ngắt');
      return request.next();
    });
    await ui.click('Gửi bếp');await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')!==null);
    await ui.click('Làm mới');
    await ui.waitFor(()=>ui.container.textContent?.includes('Mạng kiểm thử bị ngắt')===true);
    assert.equal(ui.field('Ghi chú Cơm gà xối mỡ').value,'Không hành, ít cay');
    assert.equal(ui.container.querySelector('.quantity-control output')?.textContent,'2');
    ui.intercept(undefined);await ui.click('Gửi bếp');
    await ui.waitFor(()=>ui.container.querySelectorAll('.cart-line').length===0);
    const sent=ui.requests.slice(requestStart).filter((request)=>request.path===path && request.method==='POST');
    assert.equal(sent.length,2);assert.deepEqual(sent[0].body,sent[1].body);
    let items:any;await ui.act(async()=>{items=await ui.api(`/visits/${f.visits[0].id}/order-items`,200,waiter);});
    assert.equal(items.filter((item:any)=>item.note==='Không hành, ít cay').length,1);
    await ui.unmount();
  });

  await t.test('phục vụ sửa/hủy món đang chờ không cần bếp đồng ý và khóa khi đang chế biến',async()=>{
    const chef=await ui.login('chef');
    const created=await ui.api(`/visits/${f.visits[0].id}/orders`,201,waiter,{
      request_id:randomUUID(),
      send:true,
      items:[{menu_item_id:f.dish.id,quantity:2,note:'Gốc'}],
    });
    const queuedItem=created.items[0];
    await ui.mount(f.sessions.waiter);
    await ui.waitFor(()=>ui.container.querySelectorAll('.table-card').length===6);
    await ui.click('B01',true);
    await ui.waitFor(()=>ui.container.textContent?.includes('Gốc')===true);
    const editButtons=[...ui.container.querySelectorAll<HTMLButtonElement>('tbody button')].filter((b)=>b.textContent==='Sửa');
    await ui.act(async()=>editButtons[editButtons.length-1].click());
    assert.equal(ui.container.querySelector('input[name="approved"]'),null);
    await ui.fill(`Số lượng · ${queuedItem.item_name}`,'4');
    await ui.fill('Ghi chú','Thêm hành');
    await ui.click('Lưu món');
    await ui.waitFor(()=>ui.container.querySelector('input[name="quantity"]')===null && ui.container.textContent?.includes('Thêm hành')===true);

    // Bếp bắt đầu chế biến trong lúc Phục vụ đang mở form sửa -> từ chối, giữ dữ liệu đã nhập và ẩn nút sửa/hủy khi tải lại
    const updatedItems=await ui.api(`/visits/${f.visits[0].id}/order-items`,200,waiter);
    const latest=updatedItems.find((i:any)=>i.id===queuedItem.id);
    const editButtons2=[...ui.container.querySelectorAll<HTMLButtonElement>('tbody button')].filter((b)=>b.textContent==='Sửa');
    await ui.act(async()=>editButtons2[editButtons2.length-1].click());
    await ui.fill(`Số lượng · ${queuedItem.item_name}`,'5');
    await ui.fill('Ghi chú','Giữ nội dung lỗi');
    await ui.act(async()=>{await ui.api(`/order-items/${latest.id}`,200,chef,{version:latest.version,action:'start'},'PATCH');});
    await ui.click('Lưu món');
    await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')!==null);
    assert.equal((ui.container.querySelector('input[name="quantity"]') as HTMLInputElement).value,'5');
    assert.equal((ui.container.querySelector('input[name="note"]') as HTMLInputElement).value,'Giữ nội dung lỗi');
    await ui.click('Đóng');
    await ui.click('Làm mới');
    await ui.waitFor(()=>{
      const row=[...ui.container.querySelectorAll('tbody tr')].find((r)=>r.textContent?.includes('Thêm hành'));
      return Boolean(row && row.textContent?.includes('Đang chế biến') && row.querySelectorAll('button').length===0);
    });

    // Hủy món đang chờ (QUEUED) sau xác nhận của Phục vụ
    const cancelItem=await ui.api(`/visits/${f.visits[0].id}/order-items`,200,waiter);
    const queuedRowCount=cancelItem.filter((i:any)=>i.status==='QUEUED').length;
    assert.ok(queuedRowCount>=1);
    const prevConfirm=globalThis.window.confirm;
    globalThis.window.confirm=()=>true;
    try {
      const cancelButtons=[...ui.container.querySelectorAll<HTMLButtonElement>('tbody button')].filter((b)=>b.textContent==='Hủy món');
      await ui.act(async()=>cancelButtons[cancelButtons.length-1].click());
      await ui.waitFor(()=>[...ui.container.querySelectorAll<HTMLButtonElement>('tbody button')].filter((b)=>b.textContent==='Hủy món').length===cancelButtons.length-1);
      const after=await ui.api(`/visits/${f.visits[0].id}/order-items`,200,waiter);
      assert.equal(after.filter((i:any)=>i.status==='QUEUED').length,queuedRowCount-1);
    } finally {
      globalThis.window.confirm=prevConfirm;
    }
    await ui.unmount();
  });

  await t.test('kho có bộ lọc rỗng và lỗi xuất kho giữ nội dung để sửa lại',async()=>{
    await ui.mount(f.sessions.manager);await ui.click('Kho nguyên liệu');
    await ui.waitFor(()=>ui.container.querySelectorAll('tbody tr').length===3);
    await ui.fill('Tìm nguyên liệu','không tồn tại');
    await ui.waitFor(()=>ui.container.textContent?.includes('Không có nguyên liệu phù hợp')===true);
    await ui.fill('Tìm nguyên liệu','');await ui.click('Phiếu xuất');await ui.click('Tạo phiếu xuất');
    await ui.waitFor(()=>ui.container.querySelector('input[name="context"]')!==null);
    await ui.fill('Lý do xuất','Kiểm thử vượt tồn');await ui.fill('Nguyên liệu',f.ingredients[0].id);await ui.fill('Số lượng','1000');
    assert.ok(ui.container.textContent?.includes('vượt tồn'));
    await ui.click('Ghi nhận phiếu');await ui.waitFor(()=>ui.container.querySelector('[role="alert"]')!==null);
    assert.equal(ui.field('Lý do xuất').value,'Kiểm thử vượt tồn');assert.equal(ui.field('Số lượng').value,'1000');
    await ui.fill('Số lượng','1');
    assert.ok(ui.container.textContent?.includes('Sau xuất: 11'));
    await ui.click('Ghi nhận phiếu');
    await ui.waitFor(()=>ui.field('Số lượng').value==='' && ui.container.textContent?.includes('Đã ghi nhận phiếu xuất kho')===true);
    assert.ok(ui.container.textContent?.includes(f.sessions.manager.user.full_name));
    await ui.fill('Tìm phiếu','không có');
    await ui.waitFor(()=>ui.container.textContent?.includes('Không có phiếu phù hợp')===true);
    await ui.fill('Tìm phiếu','Kiểm thử vượt tồn');
    await ui.waitFor(()=>ui.container.querySelectorAll('tbody tr').length>=1);
    let ingredients:any;await ui.act(async()=>{ingredients=await ui.api('/ingredients',200,manager);});
    assert.equal(Number(ingredients.find((item:any)=>item.id===f.ingredients[0].id).stock_qty),11);
    await ui.click('Phiếu nhập');await ui.click('Tạo phiếu nhập');
    assert.equal(ui.container.textContent?.includes('Đơn giá nhập'),false);
    await ui.fill('Nhà cung cấp','NCC Mới');await ui.fill('Ghi chú','Giao sáng');
    await ui.fill('Nguyên liệu',f.ingredients[0].id);await ui.fill('Số lượng','2');
    await ui.click('Ghi nhận phiếu');
    await ui.waitFor(()=>ui.container.textContent?.includes('Đã ghi nhận phiếu nhập kho')===true
      && ui.container.textContent?.includes('Giao sáng')===true);
    await ui.unmount();
  });

  await t.test('POS tính tiền thối và yêu cầu xem lại khi báo giá cũ bị từ chối',async()=>{
    await ui.mount(f.sessions.cashier);
    await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
    await ui.click('Bàn B02',true);
    await ui.waitFor(()=>ui.container.querySelector('.bill')?.textContent?.includes('Bò lúc lắc')===true);
    assert.match(ui.container.querySelector('.bill')!.textContent!,/95\.000/);
    assert.match(ui.container.querySelector('.bill')!.textContent!,/Tạm tính chưa giảm/);
    assert.equal(ui.container.querySelector('.checkout-confirmation'),null,'Saved order lines do not authorize payment without a fresh quote');
    assert.equal(ui.button('Xác nhận thanh toán').disabled,true);
    await ui.fill('Hoặc số tiền giảm (VNĐ)','1000');await ui.click('Xem tiền thanh toán');
    await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
    await ui.fill('Tiền khách đưa (VNĐ)','100000');
    assert.match(ui.container.querySelector('.cash-change')!.textContent!,/6\.000/);
    await ui.act(async()=>{await ui.api(`/visits/${f.visits[1].id}/orders`,201,waiter,{request_id:randomUUID(),send:true,items:[{menu_item_id:f.drink.id,quantity:1}]});});
    await ui.click('Xác nhận đã nhận tiền');
    await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')===null,'A rejected stale quote must be invalidated');
    assert.match(ui.container.textContent!,/Hãy xem lại tiền thanh toán/);
    await ui.click('Xem tiền thanh toán');await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
    assert.equal(ui.field('Tiền khách đưa (VNĐ)').value,'100000');
    assert.match(ui.container.querySelector('.cash-change')!.textContent!,/19\.000/);
    assert.equal(ui.button('Xác nhận đã nhận tiền').disabled,true);
    await ui.click('Làm mới');
    await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')===null);
    await ui.unmount();
  });

  await t.test('POS mất phản hồi sau khi đã thanh toán vẫn thử lại cùng giao dịch, không tạo hóa đơn trùng',async()=>{
    await ui.api(`/visits/${f.visits[2].id}/orders`,201,waiter,{request_id:randomUUID(),send:true,items:[{menu_item_id:f.dish.id,quantity:1}]});
    await ui.mount(f.sessions.cashier);
    await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table').length===3 && ui.container.querySelector('.connection.online')!==null);
    await ui.click('Bàn B03',true);await ui.click('Xem tiền thanh toán');
    await ui.waitFor(()=>ui.container.querySelector('.checkout-confirmation')!==null);
    await ui.fill('Tiền khách đưa (VNĐ)','100000');await ui.check('confirm_pending');
    const path=`/api/visits/${f.visits[2].id}/checkout`;
    let dropped=false;
    ui.intercept(async(request)=>{
      const response=await request.next();
      if(request.url.pathname===path && !dropped){dropped=true;await response.arrayBuffer();throw new TypeError('Mất phản hồi sau khi server đã ghi hóa đơn');}
      return response;
    });
    await ui.click('Xác nhận đã nhận tiền');
    await ui.waitFor(()=>ui.container.textContent?.includes('Thử xác nhận lại')===true);
    assert.equal(ui.field('Tiền khách đưa (VNĐ)').disabled,true);
    assert.ok(ui.container.querySelector('.checkout-confirmation'));
    ui.intercept(undefined);await ui.click('Thử xác nhận lại');
    await ui.waitFor(()=>ui.container.querySelector('.printable')!==null);
    const attempts=ui.requests.filter((request)=>request.path===path && request.method==='POST');
    assert.equal(attempts.length,2);assert.deepEqual(attempts[0].body,attempts[1].body);
    await ui.unmount();
    const {rows}=await ui.db.query('SELECT count(*)::int AS n FROM invoices WHERE visit_id=$1',[f.visits[2].id]);
    assert.equal(rows[0].n,1);
  });

  await t.test('KDS hiển thị ba cột và thao tác chuyển trạng thái bằng API',async()=>{
    await ui.mount(f.sessions.chef);
    await ui.waitFor(()=>ui.container.querySelectorAll('.kitchen-item').length>0);
    assert.equal(ui.container.querySelectorAll('.kds-column').length,3);
    assert.match(ui.container.querySelector('.kds-column.queued')!.textContent!,/Ít cay, không hành/);
    const before=ui.container.querySelectorAll('.kds-column.cooking .kitchen-item').length;
    await ui.click('Bắt đầu chế biến');
    await ui.waitFor(()=>ui.container.querySelectorAll('.kds-column.cooking .kitchen-item').length===before+1);
    const patched=ui.requests.filter((request)=>request.path.startsWith('/api/order-items/') && request.method==='PATCH').at(-1)!;
    let queue:any;await ui.act(async()=>{queue=await ui.api('/kitchen/queue',200,chef);});
    assert.equal(queue.find((item:any)=>patched.path.endsWith('/'+item.id)).status,'COOKING');
    await ui.unmount();
  });

  await t.test('KDS queue rỗng chỉ có một thông báo chung, không lặp trong ba cột',async()=>{
    await ui.mount(f.sessions.chef,async(request)=>request.url.pathname==='/api/kitchen/queue'
      ? Response.json([]) : request.next());
    await ui.waitFor(()=>ui.container.querySelector('.kds-panel > .empty')?.textContent==='Chưa có món chờ xử lý.');
    assert.equal(ui.container.querySelectorAll('.kds-column').length,3);
    assert.equal(ui.container.querySelectorAll('.kds-panel > .empty').length,1);
    assert.equal(ui.container.querySelectorAll('.kds-column .empty').length,0);
    assert.equal(ui.container.querySelectorAll('.kitchen-item').length,0);
    await ui.unmount();
  });

  await t.test('KDS queue có dữ liệu vẫn hiển thị Empty cho cột trống và khi lọc nhóm không có món',async()=>{
    ui.intercept(undefined);
    let queue:any[]=[],menu:any[]=[];
    await ui.act(async()=>{
      queue=await ui.api('/kitchen/queue',200,chef);
      menu=await ui.api('/menu-items',200,chef);
    });
    const item=queue.find((entry)=>['QUEUED','COOKING','DONE'].includes(entry.status));assert.ok(item);
    await ui.mount(f.sessions.chef,async(request)=>request.url.pathname==='/api/kitchen/queue'
      ? Response.json([item]) : request.next());
    await ui.waitFor(()=>ui.container.querySelectorAll('.kitchen-item').length===1);
    assert.equal(ui.container.querySelectorAll('.kds-panel > .empty').length,0);
    assert.equal(ui.container.querySelectorAll(`.kds-column.${item.status.toLowerCase()} .empty`).length,0);
    assert.equal(ui.container.querySelectorAll('.kds-column .empty').length,2);
    const categoryId=menu.find((dish)=>dish.id===item.menu_item_id)?.category_id;assert.ok(categoryId);
    const other=[f.main,f.drinks].find((category)=>category.id!==categoryId)!;
    await ui.waitFor(()=>[...ui.container.querySelectorAll('.filter-chip')].some((button)=>button.textContent===other.name));
    await ui.click(other.name);
    assert.equal(ui.container.querySelectorAll('.kitchen-item').length,0);
    assert.equal(ui.container.querySelectorAll('.kds-column .empty').length,3);
    assert.equal(ui.container.querySelectorAll('.kds-panel > .empty').length,0);
    await ui.unmount();
  });

  await t.test('KDS bộ đếm phân biệt tải/lỗi, cho thử lại và báo lỗi khi Làm mới dữ liệu đã tải',async()=>{
    let release!:()=>void,failing=true;
    let gate=new Promise<void>((resolve)=>{release=resolve;});
    const header=()=>ui.container.querySelector('.kds-header-count')!;
    await ui.mount(f.sessions.chef,async(request)=>{
      if(request.url.pathname==='/api/kitchen/queue'){
        await gate;
        if(failing)return Response.json({error:'Lỗi tải hàng đợi bếp'},{status:500});
      }
      return request.next();
    });
    try {
      assert.match(header().textContent!,/Đang tải món chờ…/);
      await ui.waitFor(()=>ui.container.querySelector('.connection.online')!==null);
      await ui.act(async()=>release());
      await ui.waitFor(()=>ui.container.querySelector('.kds-panel .data-error')!==null);
      assert.match(header().textContent!,/Không tải được số món/);
      assert.doesNotMatch(header().textContent!,/Đang tải món chờ…/);
      assert.equal(header().querySelector('strong'),null);
      assert.match(ui.container.querySelector('.kds-panel [role="alert"]')!.textContent!,/Lỗi tải hàng đợi bếp/);
      assert.equal(ui.button('Thử lại').disabled,false);

      failing=false;await ui.click('Thử lại');
      await ui.waitFor(()=>header().querySelector('strong')!==null);
      let queue:any[]=[];
      await ui.act(async()=>{queue=await ui.api('/kitchen/queue',200,chef);});
      const expected=String(queue.filter((item)=>item.status!=='DONE').length);
      assert.equal(header().querySelector('strong')?.textContent,expected);
      assert.equal(ui.container.querySelector('.kds-panel .data-error'),null);

      failing=true;gate=new Promise<void>((resolve)=>{release=resolve;});
      await ui.click('Làm mới');
      assert.match(header().textContent!,/Đang tải món chờ…/);
      await ui.act(async()=>release());
      await ui.waitFor(()=>ui.container.querySelector('.kds-panel .data-error')!==null);
      assert.match(header().textContent!,/Không tải được số món/);
      assert.doesNotMatch(header().textContent!,/Đang tải món chờ…/);
      assert.equal(header().querySelector('strong'),null,'A stale queue must not hide a refresh error');
      assert.equal(ui.button('Thử lại').disabled,false);

      failing=false;await ui.click('Thử lại');
      await ui.waitFor(()=>header().querySelector('strong')?.textContent===expected);
      assert.equal(ui.container.querySelector('.kds-panel .data-error'),null);
    } finally {release();await ui.unmount();}
  });

  await t.test('phiên bị thu hồi quay lại đăng nhập và giải thích lý do',async()=>{
    await ui.mount(f.sessions.manager);await ui.waitFor(()=>ui.container.querySelector('.metrics')!==null);
    await ui.act(async()=>{await ui.api('/auth/logout',204,manager,{});});
    // A pending dashboard request can already receive 401 after revocation,
    // especially on PostgreSQL; the app then leaves before Refresh is clicked.
    if (!ui.container.querySelector('.login-card')) await ui.click('Làm mới');
    await ui.waitFor(()=>ui.container.querySelector('.login-card')!==null);
    assert.match(ui.container.querySelector('[role="alert"]')!.textContent!,/Phiên đăng nhập đã hết hạn/);
    assert.equal(ui.window.sessionStorage.getItem('restohub.session'),null);
    await ui.unmount();
  });
});
