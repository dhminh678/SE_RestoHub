import assert from 'node:assert/strict';
import test from 'node:test';
import { dateOnly,timeOnly } from '../apps/web/src/date-time.js';
import { keyboardGeometry } from '../apps/web/src/mobile-viewport.js';
import { seedRestaurant } from './ui-fixtures.js';
import { setupWebTest } from './web-support.js';

test('Mobile · nút cố định tính đúng vùng bàn phím phủ và không dùng độ cao âm',()=>{
  assert.equal(keyboardGeometry(844,520,0),324);
  assert.equal(keyboardGeometry(844,520,20),304);
  assert.equal(keyboardGeometry(520,520,0),0);
  assert.equal(keyboardGeometry(768,800,0),0);
});

test('RH-04 review · điều hướng riêng theo tác vụ và tái sử dụng nghiệp vụ',async(t)=>{
  const ui=await setupWebTest(t);const f=await seedRestaurant(ui.api);

  await t.test('Phục vụ có ba mục điều hướng, chi tiết riêng và giữ phiếu khi quay lại',async()=>{
    await ui.mount(f.sessions.waiter);
    await ui.waitFor(()=>ui.container.querySelectorAll('.table-card').length===6);
    assert.equal(ui.container.querySelectorAll('.waiter-bottom-nav button').length,3);
    await ui.click('B01',true);
    await ui.waitFor(()=>ui.container.querySelectorAll('.order-menu-item').length===4);
    const detail=ui.container.querySelector<HTMLElement>('.table-detail')!;
    const map=ui.container.querySelector('.table-grid')!.closest<HTMLElement>('[hidden]');assert.ok(map);
    const add=ui.container.querySelector<HTMLButtonElement>('[aria-label="Thêm Cơm gà xối mỡ"]')!;
    await ui.act(async()=>add.click());await ui.fill('Ghi chú Cơm gà xối mỡ','Giữ phiếu khi đổi mục');
    await ui.click('Tài khoản');assert.ok(detail.hidden);
    assert.match(ui.container.querySelector('.account-details')!.textContent!,/Phục vụ/);
    await ui.click('Sơ đồ bàn');assert.equal(detail.hidden,false);
    assert.equal(ui.field('Ghi chú Cơm gà xối mỡ').value,'Giữ phiếu khi đổi mục');
    await ui.click('← Sơ đồ bàn');assert.equal(detail.hidden,true);
    ui.window.confirm=()=>false;await ui.click('B02',true);
    assert.equal(detail.hidden,true,'Cancelling table change must keep the current draft');
    await ui.click('B01',true);assert.equal(detail.hidden,false);
    assert.equal(ui.field('Ghi chú Cơm gà xối mỡ').value,'Giữ phiếu khi đổi mục');
    await ui.unmount();
  });

  await t.test('Đặt bàn dùng endpoint hiện có, lỗi trùng lịch giữ form rồi sửa và lưu được',async()=>{
    await ui.mount(f.sessions.waiter);await ui.waitFor(()=>ui.container.querySelectorAll('.table-card').length===6);
    await ui.click('Đặt bàn');await ui.click('Tạo đặt bàn');
    let booked:any[]=[];await ui.act(async()=>{booked=await ui.api('/reservations',200,f.sessions.waiter.token);});
    await ui.fill('Tên khách','Khách kiểm thử giữ form');await ui.fill('Điện thoại','0900000001');await ui.fill('Số khách','2');
    await ui.fill('Bàn',f.tables[5].id);await ui.fill('Ngày đặt bàn',dateOnly(booked[0].starts_at));await ui.fill('Từ giờ',timeOnly(booked[0].starts_at));
    await ui.fill('Đến giờ',timeOnly(booked[0].ends_at));await ui.fill('Ghi chú đặt bàn','Gần cửa sổ');
    await ui.click('Lưu đặt bàn');await ui.waitFor(()=>!!ui.container.querySelector('[role="alert"]'));
    assert.equal(ui.field('Tên khách').value,'Khách kiểm thử giữ form');assert.equal(ui.field('Ghi chú đặt bàn').value,'Gần cửa sổ');
    await ui.fill('Bàn',f.tables[4].id);await ui.click('Lưu đặt bàn');
    await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
    await ui.waitFor(()=>ui.container.querySelector('.reservations')?.textContent?.includes('Khách kiểm thử giữ form') ?? false);
    let rows:any[]=[];await ui.act(async()=>{rows=await ui.api('/reservations',200,f.sessions.waiter.token);});
    assert.equal(rows.filter((row)=>row.guest_name==='Khách kiểm thử giữ form').length,1);
    await ui.unmount();
  });

  await t.test('KDS lọc theo nhóm thật và tạo phiếu xuất qua cùng nghiệp vụ kho',async()=>{
    const from=ui.requests.length;await ui.mount(f.sessions.chef);
    await ui.waitFor(()=>ui.container.querySelectorAll('.kitchen-item').length>0 && !![...ui.container.querySelectorAll('button')].find((button)=>button.textContent==='Đồ uống'));
    await ui.click('Đồ uống');assert.doesNotMatch(ui.container.querySelector('.kds-board')!.textContent!,/Cơm gà/);
    assert.match(ui.container.querySelector('.kds-board')!.textContent!,/Trà tắc/);
    const details=ui.container.querySelector<HTMLDetailsElement>('.kds-stock')!;
    await ui.act(async()=>{details.open=true;details.dispatchEvent(new ui.window.Event('toggle'));});
    await ui.waitFor(()=>!!ui.container.querySelector('input[name="context"]'));
    await ui.fill('Lý do xuất','Pha chế tại KDS');await ui.fill('Nguyên liệu',f.ingredients[2].id);await ui.fill('Số lượng','0.1');
    await ui.click('Ghi nhận phiếu');await ui.waitFor(()=>ui.field('Số lượng').value==='');
    let saved:any[]=[];await ui.act(async()=>{saved=await ui.api('/ingredients',200,f.sessions.chef.token);});
    assert.equal(Number(saved.find((item)=>item.id===f.ingredients[2].id).stock_qty),0.4);
    assert.equal(ui.requests.slice(from).filter((request)=>request.path==='/api/stock-issues' && request.method==='POST').length,1);
    await ui.unmount();
  });

  await t.test('Thu ngân chuyển tra cứu/thanh toán không mất form, tiền món tạm tính từ đơn đã lưu',async()=>{
    await ui.mount(f.sessions.cashier);
    await ui.waitFor(()=>ui.container.querySelectorAll('.pos-table-amount').length===3 && !!ui.container.querySelector('.connection.online'));
    assert.match(ui.container.querySelector('.pos-table')!.textContent!,/155\.000/);
    await ui.click('Bàn B02',true);await ui.click('Xem tiền thanh toán');
    await ui.waitFor(()=>!!ui.container.querySelector('.checkout-confirmation'));await ui.fill('Tiền khách đưa (VNĐ)','200000');
    await ui.click('Tra cứu hóa đơn');assert.equal(ui.container.querySelector<HTMLElement>('.pos-layout')!.hidden,true);
    await ui.click('Thanh toán');assert.equal(ui.container.querySelector<HTMLElement>('.pos-layout')!.hidden,false);
    assert.equal(ui.field('Tiền khách đưa (VNĐ)').value,'200000');
    await ui.unmount();
  });
});
