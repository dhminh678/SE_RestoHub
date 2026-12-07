import { useState } from 'react';
import { dateTime, request, useData } from './api';
import { calendarDate, dateKey, dateOnly, parseDate, timeOnly, reservationTimes } from './date-time';
import type { Booking, Table } from './types';
import { Feedback, Field, formValues, Grid, useAction, type ScreenProps } from './ui';

function BookingTime({booking}:{booking:Booking}) {
  if (dateKey(booking.starts_at)!==dateKey(booking.ends_at)) return <span className="booking-time">
    {dateTime(booking.starts_at)}<small>Đến {dateTime(booking.ends_at)}</small>
    <small className="legacy-booking">Lịch cũ qua ngày — cần điều chỉnh khi sửa</small>
  </span>;
  return <span className="booking-time">{dateOnly(booking.starts_at)}<small>{timeOnly(booking.starts_at)} – {timeOnly(booking.ends_at)}</small></span>;
}

export function Reservations({tables,table,refresh,reload}:ScreenProps & {tables:Table[];table?:Table}) {
  const bookings=useData<Booking[]>(table ? `/reservations?table_id=${table.id}` : '/reservations',refresh);
  const [edit,setEdit]=useState<Booking | null>(null);
  const [open,setOpen]=useState(false);
  const action=useAction(reload);
  const legacy=!!edit && dateKey(edit.starts_at)!==dateKey(edit.ends_at);
  return <section className="reservations" aria-label={table ? `Lịch đặt bàn ${table.table_number}` : 'Quản lý đặt bàn'}>
    <div className="section-title"><h3>{table ? 'Lịch đặt bàn' : 'Danh sách đặt bàn'}</h3>
      <button type="button" className="secondary" disabled={action.busy} onClick={()=>{setEdit(null);setOpen(!open);}}>
        {open ? 'Đóng biểu mẫu' : 'Tạo đặt bàn'}</button></div>
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    {open && legacy && <p className="notice error" role="alert">Lịch cũ: {dateTime(edit.starts_at)} – {dateTime(edit.ends_at)}.
      Hãy sửa ngày hoặc giờ để xác nhận điều chỉnh về cùng ngày trước khi lưu. Dữ liệu cũ chưa bị thay đổi.</p>}
    {open && <form key={edit?.id ?? table?.id ?? 'new'} className="fields" aria-busy={action.busy} onSubmit={(event)=>{
      event.preventDefault();const body=formValues(event.currentTarget);
      void action.run(async()=>{
        const bookingDate=parseDate(body.booking_date);
        const unchangedLegacy=legacy && edit
          && bookingDate===dateKey(edit.starts_at)
          && body.from_time.trim()===timeOnly(edit.starts_at)
          && body.to_time.trim()===timeOnly(edit.ends_at);
        if (unchangedLegacy) throw new Error('Hãy chủ động sửa ngày hoặc giờ của lịch cũ qua ngày trước khi lưu');
        const times=reservationTimes(body.booking_date,body.from_time,body.to_time,edit && !legacy ? edit : undefined);
        const {booking_date,from_time,to_time,...details}=body;
        await request(edit ? `/reservations/${edit.id}` : '/reservations',{
          ...details,guest_count:Number(body.guest_count),...times,
        },edit ? 'PATCH' : 'POST');
        setEdit(null);setOpen(false);
      });
    }}>
      <Field label="Tên khách"><input name="guest_name" defaultValue={edit?.guest_name} required disabled={action.busy}/></Field>
      <Field label="Điện thoại"><input name="guest_phone" type="tel" defaultValue={edit?.guest_phone} required disabled={action.busy}/></Field>
      <Field label="Số khách"><input name="guest_count" type="number" min="1" defaultValue={edit?.guest_count ?? 1} required disabled={action.busy}/></Field>
      <Field label="Bàn"><select name="table_id" aria-label="Bàn" defaultValue={edit?.table_id ?? table?.id ?? ''} required disabled={action.busy}>
        <option value="">Chọn bàn</option>{tables.map((item)=><option key={item.id} value={item.id}>{item.table_number} · {item.capacity} chỗ</option>)}
      </select></Field>
      <Field label="Ngày đặt bàn"><input name="booking_date" type="text" inputMode="text" placeholder="dd/mm/yyyy" maxLength={10}
        aria-required="true" defaultValue={edit ? dateOnly(edit.starts_at) : ''} onBlur={(event)=>{
          try {event.currentTarget.value=calendarDate(parseDate(event.currentTarget.value));}
          catch { /* Keep incomplete/invalid input for correction and submit-time validation. */ }
        }} disabled={action.busy}/></Field>
      <Field label="Từ giờ"><input name="from_time" type="text" inputMode="text" placeholder="HH:mm" maxLength={5}
        aria-required="true" defaultValue={edit ? timeOnly(edit.starts_at) : ''} disabled={action.busy}/></Field>
      <Field label="Đến giờ"><input name="to_time" type="text" inputMode="text" placeholder="HH:mm" maxLength={5}
        aria-required="true" defaultValue={edit ? timeOnly(edit.ends_at) : ''} disabled={action.busy}/></Field>
      <Field label="Ghi chú đặt bàn"><input name="note" defaultValue={edit?.note ?? ''} maxLength={1000} disabled={action.busy}/></Field>
      <button disabled={action.busy}>Lưu đặt bàn</button>
    </form>}
    <Grid source={bookings} emptyMessage="Chưa có lịch đặt bàn."
      columns={['Khách','Bàn','Thời gian','Trạng thái','Thao tác']} rows={(bookings?.value ?? []).map((booking)=>{
        const active=booking.status==='ACTIVE' && Date.parse(booking.ends_at)>Date.now();
        return [<>{booking.guest_name}<small>{booking.guest_count} khách · {booking.guest_phone}</small></>,booking.table_number,
          <BookingTime booking={booking}/>,
          !active && booking.status==='ACTIVE' ? 'Hết hạn' : booking.status==='ACTIVE' ? 'Đang đặt' : booking.status==='CANCELLED' ? 'Đã hủy' : 'Đã nhận khách',
          active && <div className="actions"><button type="button" className="secondary" disabled={action.busy} onClick={()=>{setEdit(booking);setOpen(true);}}>Sửa đặt bàn</button>
            <button type="button" className="secondary" disabled={action.busy} onClick={()=>{
              if(window.confirm('Hủy phiếu đặt bàn này?'))void action.run(()=>request(`/reservations/${booking.id}`,{status:'CANCELLED'},'PATCH'));
            }}>Hủy đặt bàn</button></div>];
      })}/>
  </section>;
}
