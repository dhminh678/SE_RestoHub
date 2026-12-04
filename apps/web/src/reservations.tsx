import { useState } from 'react';
import { dateTime, request, useData } from './api';
import type { Booking, Table } from './types';
import { Feedback, Field, formValues, Grid, useAction, type ScreenProps } from './ui';

const local=(value:string)=>new Date(Date.parse(value)+7*3_600_000).toISOString().slice(0,16);
const vietnamTime=(value:string)=>new Date(`${value}:00+07:00`).toISOString();

export function Reservations({tables,table,refresh,reload}:ScreenProps & {tables:Table[];table?:Table}) {
  const bookings=useData<Booking[]>(table ? `/reservations?table_id=${table.id}` : '/reservations',refresh);
  const [edit,setEdit]=useState<Booking | null>(null);
  const [open,setOpen]=useState(false);
  const action=useAction(reload);
  return <section className="reservations" aria-label={table ? `Lịch đặt bàn ${table.table_number}` : 'Quản lý đặt bàn'}>
    <div className="section-title"><h3>{table ? 'Lịch đặt bàn' : 'Danh sách đặt bàn'}</h3>
      <button type="button" className="secondary" disabled={action.busy} onClick={()=>{setEdit(null);setOpen(!open);}}>
        {open ? 'Đóng biểu mẫu' : 'Tạo đặt bàn'}</button></div>
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    {open && <form key={edit?.id ?? table?.id ?? 'new'} className="fields" aria-busy={action.busy} onSubmit={(event)=>{
      event.preventDefault();const body=formValues(event.currentTarget);
      void action.run(async()=>{
        await request(edit ? `/reservations/${edit.id}` : '/reservations',{
          ...body,guest_count:Number(body.guest_count),starts_at:vietnamTime(body.starts_at),ends_at:vietnamTime(body.ends_at),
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
      <Field label="Từ giờ Việt Nam"><input name="starts_at" type="datetime-local" defaultValue={edit ? local(edit.starts_at) : undefined} required disabled={action.busy}/></Field>
      <Field label="Đến giờ Việt Nam"><input name="ends_at" type="datetime-local" defaultValue={edit ? local(edit.ends_at) : undefined} required disabled={action.busy}/></Field>
      <Field label="Ghi chú đặt bàn"><input name="note" defaultValue={edit?.note ?? ''} maxLength={1000} disabled={action.busy}/></Field>
      <button disabled={action.busy}>Lưu đặt bàn</button>
    </form>}
    <Grid source={bookings} emptyMessage="Chưa có lịch đặt bàn."
      columns={['Khách','Bàn','Thời gian','Trạng thái','Thao tác']} rows={(bookings?.value ?? []).map((booking)=>{
        const active=booking.status==='ACTIVE' && Date.parse(booking.ends_at)>Date.now();
        return [<>{booking.guest_name}<small>{booking.guest_count} khách · {booking.guest_phone}</small></>,booking.table_number,
          <>{dateTime(booking.starts_at)}<small>Đến {dateTime(booking.ends_at)}</small></>,
          !active && booking.status==='ACTIVE' ? 'Hết hạn' : booking.status==='ACTIVE' ? 'Đang đặt' : booking.status==='CANCELLED' ? 'Đã hủy' : 'Đã nhận khách',
          active && <div className="actions"><button type="button" className="secondary" disabled={action.busy} onClick={()=>{setEdit(booking);setOpen(true);}}>Sửa đặt bàn</button>
            <button type="button" className="secondary" disabled={action.busy} onClick={()=>{
              if(window.confirm('Hủy phiếu đặt bàn này?'))void action.run(()=>request(`/reservations/${booking.id}`,{status:'CANCELLED'},'PATCH'));
            }}>Hủy đặt bàn</button></div>];
      })}/>
  </section>;
}
