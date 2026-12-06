import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDate,dateOnly,dateTime,parseDate,parseDateTime,reservationTimes,timeOnly } from '../apps/web/src/date-time.js';
import { setupTestApp,TEST_PASSWORD } from './support.js';
import { setupWebTest } from './web-support.js';

test('Date/time · flexible day/month input, leap years, 24h and Vietnam timezone independent of device',()=>{
  const previous=process.env.TZ;
  try {
    for(const timezone of ['UTC','America/Los_Angeles','Asia/Tokyo']) {
      process.env.TZ=timezone;
      assert.equal(parseDate('03/12/2027'),'2027-12-03');
      for(const input of ['2/2/2027','2/02/2027','02/2/2027','02/02/2027']) {
        assert.equal(parseDate(input),'2027-02-02');
        assert.equal(calendarDate(parseDate(input)),'02/02/2027');
      }
      assert.equal(parseDate('3/12/2027'),'2027-12-03');
      assert.equal(parseDateTime('2/2/2027 15:30'),'2027-02-02T08:30:00.000Z');
      assert.equal(parseDate('29/2/2028'),'2028-02-29');
      assert.throws(()=>parseDate('29/2/2027'));
      assert.throws(()=>parseDate('31/2/2027'));
      assert.equal(parseDate('29/02/2028'),'2028-02-29');
      for(const invalid of ['','31/02/2027','29/02/2027','12/31/2027','2027/2/2','2/2/27','0/2/2027','32/1/2027']) assert.throws(()=>parseDate(invalid));
      const times=reservationTimes('03/12/2027','15:30','17:00');
      assert.equal(times.starts_at,'2027-12-03T08:30:00.000Z');
      assert.equal(dateTime(times.starts_at),'03/12/2027 15:30');
      assert.equal(dateOnly(times.ends_at),'03/12/2027');
      assert.equal(timeOnly(times.ends_at),'17:00');
      assert.equal(dateTime('2027-12-02T17:00:00Z'),'03/12/2027 00:00');
      assert.equal(calendarDate('2027-12-03'),'03/12/2027');
      assert.equal(parseDateTime('03/12/2027 15:30'),times.starts_at);
      const original={starts_at:'2027-12-03T15:30:10.123+07:00',ends_at:'2027-12-03T15:30:20.456+07:00'};
      assert.deepEqual(reservationTimes('3/12/2027','15:30','15:30',original),original);
      assert.deepEqual(reservationTimes('03/12/2027','15:30','15:31',original),{
        starts_at:original.starts_at,ends_at:'2027-12-03T08:31:00.000Z',
      });
      assert.deepEqual(reservationTimes('04/12/2027','15:30','15:31',original),{
        starts_at:'2027-12-04T08:30:00.000Z',ends_at:'2027-12-04T08:31:00.000Z',
      });
      assert.throws(()=>reservationTimes('03/12/2027','15:31','15:30',original));
      assert.throws(()=>reservationTimes('03/12/2027','15:30','15:30'));

      for(const [from,to] of [['23:00','01:00'],['15:30','15:30'],['15:30','14:30'],['24:30','23:59'],['','17:00'],['3:30','17:00']]) {
        assert.throws(()=>reservationTimes('03/12/2027',from,to));
      }
    }
  } finally {if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});

test('Reservations · API enforces Vietnam day on create/edit, preserves legacy data and existing conflicts',async(t)=>{
  const {api,db,login}=await setupTestApp(t);
  const manager=await login('manager'),waiter=await login('waiter');
  const table=await api('/tables',201,manager,{table_number:'DATE01',capacity:4});
  const body={table_id:table.id,guest_name:'Khách ngày giờ',guest_phone:'0901234567',guest_count:2,
    starts_at:'2100-01-02T00:15:00+07:00',ends_at:'2100-01-02T08:15:00+07:00'};
  // These timestamps have different UTC dates, but the same Vietnam date.
  const saved=await api('/reservations',201,waiter,body);
  assert.equal(Date.parse(saved.starts_at),Date.parse(body.starts_at));
  const cross={...body,starts_at:'2100-01-02T16:30:00Z',ends_at:'2100-01-02T17:30:00Z'};
  for(const invalid of [cross,{...body,ends_at:body.starts_at},{...body,ends_at:'2100-01-01T23:30:00+07:00'},
    {...body,starts_at:'2100-02-29T15:30:00+07:00',ends_at:'2100-02-29T17:30:00+07:00'}]) {
    await api('/reservations',400,waiter,invalid);
    await api(`/reservations/${saved.id}`,400,waiter,invalid,'PATCH');
  }
  let rows=await api('/reservations',200,waiter);assert.equal(rows.length,1);
  assert.equal(Date.parse(rows[0].ends_at),Date.parse(body.ends_at),'Failed edit must not change stored timestamps');
  await api('/reservations',409,waiter,body);
  await api(`/reservations/${saved.id}`,409,waiter,{...body,guest_count:5},'PATCH');
  const changed={...body,starts_at:'2100-01-02T09:00:00+07:00',ends_at:'2100-01-02T10:00:00+07:00'};
  await api(`/reservations/${saved.id}`,200,waiter,changed,'PATCH');
  // Simulate a pre-existing record, not a newly allowed cross-day reservation.
  await db.query('UPDATE reservations SET ends_at=$2 WHERE id=$1',[saved.id,'2100-01-03T01:00:00+07:00']);
  rows=await api('/reservations',200,waiter);
  assert.equal(dateOnly(rows[0].ends_at),'03/01/2100');
  await api(`/reservations/${saved.id}`,400,waiter,{...changed,ends_at:rows[0].ends_at},'PATCH');
  await api(`/reservations/${saved.id}`,200,waiter,{status:'CANCELLED'},'PATCH');
});

test('Reservations · UI one date, create/reload/edit, invalid input retention and explicit legacy correction',async(t)=>{
  const ui=await setupWebTest(t);
  const session=await ui.api('/auth/login',200,undefined,{username:'waiter',password:TEST_PASSWORD});
  const manager=await ui.login('manager');
  const table=await ui.api('/tables',201,manager,{table_number:'UI-DATE',capacity:4});
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));
  await ui.click('Đặt bàn');await ui.click('Tạo đặt bàn');
  assert.equal(ui.container.querySelectorAll('input[name="booking_date"]').length,1);
  assert.equal(ui.container.querySelectorAll('input[type="datetime-local"]').length,0);
  await ui.fill('Tên khách','Khách kiểm tra ngày');await ui.fill('Điện thoại','0901234567');await ui.fill('Bàn',table.id);
  await ui.fill('Ngày đặt bàn','31/02/2100');await ui.fill('Từ giờ','15:30');await ui.fill('Đến giờ','17:00');
  await ui.click('Lưu đặt bàn');await ui.waitFor(()=>!!ui.container.querySelector('[role="alert"]'));
  assert.equal(ui.field('Ngày đặt bàn').value,'31/02/2100');
  assert.equal(ui.requests.filter(r=>r.path==='/api/reservations'&&r.method==='POST').length,0);
  await ui.fill('Ngày đặt bàn','03/12/2100');await ui.fill('Từ giờ','23:00');await ui.fill('Đến giờ','01:00');
  await ui.click('Lưu đặt bàn');await ui.waitFor(()=>ui.container.textContent!.includes('không đặt qua ngày'));
  assert.equal(ui.field('Từ giờ').value,'23:00');
  await ui.fill('Từ giờ','15:30');await ui.fill('Đến giờ','17:00');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  await ui.waitFor(()=>ui.container.textContent!.includes('15:30 – 17:00'));
  const cell=ui.container.querySelector('.reservations tbody tr td:nth-child(3)')!;
  assert.equal(cell.textContent,'03/12/210015:30 – 17:00');
  let saved:any;await ui.act(async()=>{[saved]=await ui.api('/reservations',200,session.token);});
  assert.equal(Date.parse(saved.starts_at),Date.parse('2100-12-03T15:30:00+07:00'));
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));await ui.click('Đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('15:30 – 17:00'));
  await ui.click('Sửa đặt bàn');assert.equal(ui.field('Ngày đặt bàn').value,'03/12/2100');
  assert.equal(ui.field('Từ giờ').value,'15:30');assert.equal(ui.field('Đến giờ').value,'17:00');
  await ui.fill('Đến giờ','18:00');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  await ui.waitFor(()=>ui.container.textContent!.includes('15:30 – 18:00'));
  // Editing a note on an old same-day record must not round existing seconds away.
  await ui.act(async()=>{await ui.db.query('UPDATE reservations SET starts_at=$2 WHERE id=$1',[saved.id,'2100-12-03T15:30:45+07:00']);});
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));await ui.click('Đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('15:30 – 18:00'));await ui.click('Sửa đặt bàn');
  await ui.fill('Ghi chú đặt bàn','Giữ nguyên thời điểm cũ');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  let unchanged:any;await ui.act(async()=>{[unchanged]=await ui.api('/reservations',200,session.token);});
  assert.equal(Date.parse(unchanged.starts_at),Date.parse('2100-12-03T15:30:45+07:00'));
  await ui.act(async()=>{await ui.db.query('UPDATE reservations SET ends_at=$2 WHERE id=$1',[saved.id,'2100-12-04T17:00:00+07:00']);});
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));await ui.click('Đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('Lịch cũ qua ngày'));
  assert.match(ui.container.textContent!,/04\/12\/2100/);
  await ui.click('Sửa đặt bàn');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('Hãy chủ động sửa'));
  await ui.fill('Đến giờ','19:00');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  await ui.waitFor(()=>ui.container.textContent!.includes('15:30 – 19:00'));
});

test('Date/time · report filters keep ISO API dates and vouchers use Vietnam time',async(t)=>{
  const ui=await setupWebTest(t);
  const session=await ui.api('/auth/login',200,undefined,{username:'manager',password:TEST_PASSWORD});
  await ui.mount(session);
  await ui.waitFor(()=>!!ui.container.querySelector('.metrics'));
  await ui.act(async()=>{ui.container.querySelector<HTMLDetailsElement>('.report-options')!.open=true;});
  await ui.fill('Từ ngày','2/2/2027');await ui.fill('Đến trước ngày','3/2/2027');
  for(const label of ['Từ ngày','Đến trước ngày']) {
    await ui.act(async()=>{ui.field(label).dispatchEvent(new ui.window.FocusEvent('focusout',{bubbles:true}));});
  }
  assert.equal(ui.field('Từ ngày').value,'02/02/2027');
  assert.equal(ui.field('Đến trước ngày').value,'03/02/2027');
  await ui.fill('Từ ngày','31/2/2027');
  await ui.act(async()=>{ui.field('Từ ngày').dispatchEvent(new ui.window.FocusEvent('focusout',{bubbles:true}));});
  assert.equal(ui.field('Từ ngày').value,'31/2/2027');
  const queries:string[]=[];
  ui.intercept(async request=>{if(request.url.pathname==='/api/reports/revenue')queries.push(request.url.search);return request.next();});
  await ui.fill('Từ ngày','03/12/2027');await ui.fill('Đến trước ngày','04/12/2027');
  // Initial Socket.IO connection can refresh the dashboard after the first metrics render.
  await ui.waitFor(()=>!ui.button('Xem báo cáo').disabled);await ui.click('Xem báo cáo');
  await ui.waitFor(()=>queries.some(q=>q.includes('from=2027-12-03')&&q.includes('to=2027-12-04')));
  await ui.waitFor(()=>!ui.button('Xem báo cáo').disabled);
  await ui.fill('Đến trước ngày','05/12/2027');await ui.click('Xem báo cáo');
  await ui.waitFor(()=>queries.some(q=>q.includes('from=2027-12-03')&&q.includes('to=2027-12-05')));
  await ui.waitFor(()=>!ui.button('Xem báo cáo').disabled);
  await ui.fill('Từ ngày','31/02/2027');await ui.click('Xem báo cáo');
  await ui.waitFor(()=>!!ui.container.querySelector('[role="alert"]'));
  assert.equal(ui.field('Từ ngày').value,'31/02/2027');
  await ui.click('Mã giảm giá');await ui.waitFor(()=>!!ui.container.querySelector('input[name="valid_from"]'));
  assert.doesNotMatch(ui.container.textContent!,/Ngày giờ dd\/mm\/yyyy HH:mm · Hệ 24 giờ/);
  await ui.fill('Mã giảm giá','DATETEST');await ui.fill('Giá trị (VNĐ)','1000');
  await ui.fill('Hiệu lực từ','03/12/2100 15:30');await ui.fill('Hết hạn lúc','04/12/2100 00:00');
  await ui.click('Tạo mã giảm giá');await ui.waitFor(()=>ui.container.textContent!.includes('Đã tạo mã giảm giá'));
  await ui.waitFor(()=>ui.container.textContent!.includes('03/12/2100 15:30'));
  const sent=ui.requests.find(r=>r.path==='/api/vouchers'&&r.method==='POST')!.body;
  assert.equal(sent.valid_from,'2100-12-03T08:30:00.000Z');
  assert.equal(sent.valid_until,'2100-12-03T17:00:00.000Z');
});

test('Reservations · sub-minute legacy booking keeps both timestamps when editing only its note',async(t)=>{
  const ui=await setupWebTest(t);
  const session=await ui.api('/auth/login',200,undefined,{username:'waiter',password:TEST_PASSWORD});
  const manager=await ui.login('manager');
  const table=await ui.api('/tables',201,manager,{table_number:'SUBMINUTE',capacity:4});
  const original={starts_at:'2100-12-03T15:30:10+07:00',ends_at:'2100-12-03T15:30:20+07:00'};
  const saved=await ui.api('/reservations',201,session.token,{
    table_id:table.id,guest_name:'Khách lịch dưới một phút',guest_phone:'0901234567',guest_count:2,...original,
  });
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));await ui.click('Đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('Khách lịch dưới một phút'));await ui.click('Sửa đặt bàn');
  assert.equal(ui.field('Từ giờ').value,'15:30');assert.equal(ui.field('Đến giờ').value,'15:30');
  await ui.fill('Ghi chú đặt bàn','Chỉ thay đổi ghi chú');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  const sent=ui.requests.find(r=>r.path===`/api/reservations/${saved.id}`&&r.method==='PATCH')!.body;
  assert.equal(Date.parse(sent.starts_at),Date.parse(original.starts_at));
  assert.equal(Date.parse(sent.ends_at),Date.parse(original.ends_at));
  let result:any;await ui.act(async()=>{[result]=await ui.api('/reservations',200,session.token);});
  assert.equal(result.note,'Chỉ thay đổi ghi chú');
  assert.equal(Date.parse(result.starts_at),Date.parse(original.starts_at));
  assert.equal(Date.parse(result.ends_at),Date.parse(original.ends_at));
});

test('Reservations · legacy cross-day edit rejects retyping original values without changing stored dates',async(t)=>{
  const ui=await setupWebTest(t);
  const session=await ui.api('/auth/login',200,undefined,{username:'waiter',password:TEST_PASSWORD});
  const manager=await ui.login('manager');
  const table=await ui.api('/tables',201,manager,{table_number:'LEGACY-DATE',capacity:4});
  const original={starts_at:'2100-12-03T01:00:00+07:00',ends_at:'2100-12-04T22:00:00+07:00'};
  const saved=await ui.api('/reservations',201,session.token,{
    table_id:table.id,guest_name:'Khách lịch cũ qua ngày',guest_phone:'0901234567',guest_count:2,
    starts_at:original.starts_at,ends_at:'2100-12-03T22:00:00+07:00',note:'Ghi chú ban đầu',
  });
  await ui.db.query('UPDATE reservations SET ends_at=$2 WHERE id=$1',[saved.id,original.ends_at]);
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));await ui.click('Đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('Lịch cũ qua ngày'));await ui.click('Sửa đặt bàn');
  // All three fields fire change events, but the final values still match the original form.
  for(const [label,value] of [['Ngày đặt bàn','3/12/2100'],['Từ giờ','01:00'],['Đến giờ','22:00']]) {
    await ui.fill(label,'');await ui.fill(label,value);
  }
  await ui.fill('Ghi chú đặt bàn','Chỉ muốn sửa ghi chú');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('Hãy chủ động sửa'));
  assert.equal(ui.field('Ghi chú đặt bàn').value,'Chỉ muốn sửa ghi chú');
  assert.equal(ui.field('Ngày đặt bàn').value,'3/12/2100');
  assert.equal(ui.field('Từ giờ').value,'01:00');assert.equal(ui.field('Đến giờ').value,'22:00');
  const updates=()=>ui.requests.filter(r=>r.path===`/api/reservations/${saved.id}`&&r.method==='PATCH');
  assert.equal(updates().length,0,'Unchanged final date/time must not send an update');
  let result:any;await ui.act(async()=>{[result]=await ui.api('/reservations',200,session.token);});
  assert.equal(result.note,'Ghi chú ban đầu');
  assert.equal(Date.parse(result.starts_at),Date.parse(original.starts_at));
  assert.equal(Date.parse(result.ends_at),Date.parse(original.ends_at));
  // A real change must still satisfy the same-day ordering rule.
  await ui.fill('Từ giờ','23:00');await ui.fill('Đến giờ','01:00');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>ui.container.textContent!.includes('không đặt qua ngày'));
  assert.equal(updates().length,0);
  assert.equal(ui.field('Từ giờ').value,'23:00');
  await ui.fill('Từ giờ','01:00');await ui.fill('Đến giờ','21:30');await ui.click('Lưu đặt bàn');
  await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  assert.equal(updates().length,1);
  await ui.act(async()=>{[result]=await ui.api('/reservations',200,session.token);});
  assert.equal(result.note,'Chỉ muốn sửa ghi chú');
  assert.equal(Date.parse(result.starts_at),Date.parse(original.starts_at));
  assert.equal(Date.parse(result.ends_at),Date.parse('2100-12-03T21:30:00+07:00'));
});

test('Reservations · short dates normalize on blur and save without the visible format guide',async(t)=>{
  const ui=await setupWebTest(t);
  const session=await ui.api('/auth/login',200,undefined,{username:'waiter',password:TEST_PASSWORD});
  const manager=await ui.login('manager');
  const table=await ui.api('/tables',201,manager,{table_number:'SHORT-DATE',capacity:4});
  await ui.mount(session);await ui.waitFor(()=>!!ui.container.querySelector('.table-card'));await ui.click('Đặt bàn');
  await ui.click('Tạo đặt bàn');
  assert.doesNotMatch(ui.container.textContent!,/Ngày dd\/mm\/yyyy · Giờ HH:mm/);
  await ui.fill('Tên khách','Khách nhập ngày ngắn');await ui.fill('Điện thoại','0901234567');await ui.fill('Bàn',table.id);
  await ui.fill('Ngày đặt bàn','2/2/2100');
  await ui.act(async()=>{ui.field('Ngày đặt bàn').dispatchEvent(new ui.window.FocusEvent('focusout',{bubbles:true}));});
  assert.equal(ui.field('Ngày đặt bàn').value,'02/02/2100');
  await ui.fill('Ngày đặt bàn','31/2/2100');
  await ui.act(async()=>{ui.field('Ngày đặt bàn').dispatchEvent(new ui.window.FocusEvent('focusout',{bubbles:true}));});
  assert.equal(ui.field('Ngày đặt bàn').value,'31/2/2100','Invalid input must remain available for correction');
  // Submitting without blur must also accept the abbreviated date.
  await ui.fill('Ngày đặt bàn','2/2/2100');await ui.fill('Từ giờ','15:30');await ui.fill('Đến giờ','17:00');
  await ui.click('Lưu đặt bàn');await ui.waitFor(()=>!ui.container.querySelector('input[name="guest_name"]'));
  await ui.waitFor(()=>ui.container.textContent!.includes('15:30 – 17:00'));
  const cell=ui.container.querySelector('.reservations tbody tr td:nth-child(3)')!;
  assert.equal(cell.textContent,'02/02/210015:30 – 17:00');
  const sent=ui.requests.find(r=>r.path==='/api/reservations'&&r.method==='POST')!.body;
  assert.equal(Date.parse(sent.starts_at),Date.parse('2100-02-02T15:30:00+07:00'));
  await ui.click('Sửa đặt bàn');assert.equal(ui.field('Ngày đặt bàn').value,'02/02/2100');
});
