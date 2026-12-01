import { useRef,useState } from 'react';
import { currency,dateTime,request,useData } from './api';
import type { Booking,Menu,OrderItem,Table } from './types';
import { Feedback,Field,formValues,Grid,Panel,statusLabels,useAction,type ScreenProps } from './ui';
const local = (value: string) => new Date(Date.parse(value) + 7*3_600_000).toISOString().slice(0,16);
const vietnamTime = (value: string) => new Date(`${value}:00+07:00`).toISOString();

export function Service({ refresh,reload,manage = false }: ScreenProps & { manage?:boolean }) {
  const tables = useData<Table[]>('/tables',refresh);
  const [selected,setSelected] = useState('');
  const current = tables?.value?.find((table) => table.id === selected);
  const [editBooking,setEditBooking] = useState<Booking | null>(null);
  const [showBooking,setShowBooking] = useState(false);
  const bookings = useData<Booking[]>(current ? `/reservations?table_id=${current.id}` : null,refresh);
  const action = useAction(reload);
  return <>
    <Feedback error={tables?.error ?? bookings?.error ?? action.error} message={action.message}/>
    <Panel title="Sơ đồ bàn">
      <div className="table-grid">{tables?.value?.map((table) => <button key={table.id} type="button"
        aria-pressed={table.id===selected} className={`table-card ${table.display_status.toLowerCase()}`}
        onClick={() => { setSelected(table.id); setEditBooking(null); setShowBooking(false); }}>
        <strong>{table.table_number}</strong><span>{table.capacity} chỗ</span><span>{statusLabels[table.display_status]}</span>
      </button>)}</div>
      {manage && <form className="fields" onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(() => request('/tables',{ ...b,capacity:Number(b.capacity),display_order:Number(b.display_order) }));
      }}>
        <Field label="Số bàn"><input name="table_number" required maxLength={16}/></Field>
        <Field label="Số chỗ"><input name="capacity" type="number" min="1" required/></Field>
        <Field label="Thứ tự hiển thị"><input name="display_order" type="number" min="0" defaultValue="0" required/></Field>
        <button disabled={action.busy}>Thêm bàn</button>
      </form>}
    </Panel>
    {current && <Panel title={`Bàn ${current.table_number}`}>
      {manage && <form key={current.id} className="fields" onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(() => request(`/tables/${current.id}`,{ ...b,capacity:Number(b.capacity),display_order:Number(b.display_order) },'PATCH'));
      }}>
        <Field label="Số bàn"><input name="table_number" defaultValue={current.table_number} required/></Field>
        <Field label="Số chỗ"><input name="capacity" type="number" min="1" defaultValue={current.capacity} required/></Field>
        <Field label="Thứ tự hiển thị"><input name="display_order" type="number" min="0" defaultValue={current.display_order} required/></Field>
        <button disabled={action.busy}>Lưu bàn</button>
      </form>}
      {current.status==='AVAILABLE' && <form className="fields" key={current.id} onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(() => request(`/tables/${current.id}/visits`,{ guest_count:Number(b.guest_count),reservation_id:b.reservation_id || undefined }),'Đã xếp bàn');
      }}>
        <Field label="Số khách thực tế"><input type="number" name="guest_count" min="1" max={current.capacity} defaultValue="1" required/></Field>
        <Field label="Phiếu đặt bàn"><select name="reservation_id"><option value="">Khách đến trực tiếp</option>
          {bookings?.value?.filter((b) => b.status==='ACTIVE' && Date.parse(b.ends_at)>Date.now() && Date.parse(b.starts_at)-Date.now()<=30*60_000)
            .map((b) => <option key={b.id} value={b.id}>{b.guest_name} · {dateTime(b.starts_at)}</option>)}
        </select></Field>
        <button disabled={action.busy}>Xếp khách</button>
      </form>}
      {current.status==='CLEANING' && <button disabled={action.busy} onClick={() => void action.run(
        () => request(`/tables/${current.id}/cleaned`,{}),'Đã chuyển bàn về Trống')}>Đã dọn xong</button>}
      {current.visit_id && <OrderDesk key={current.visit_id} visitId={current.visit_id} canOrder={!manage && current.status==='OCCUPIED'}
        canEdit={!manage && current.status==='OCCUPIED'} canServe={!manage} refresh={refresh} reload={reload}/>}
      <div className="section-title"><h3>Lịch đặt bàn</h3><button className="secondary" onClick={() => {setEditBooking(null);setShowBooking(!showBooking);}}>
        {showBooking ? 'Đóng biểu mẫu' : 'Đặt bàn'}
      </button></div>
      {showBooking && <form key={editBooking?.id ?? 'new'} className="fields" onSubmit={(e) => {
        e.preventDefault(); const b=formValues(e.currentTarget);
        void action.run(async () => {
          await request(editBooking ? `/reservations/${editBooking.id}` : '/reservations',
            { ...b,table_id:b.table_id,guest_count:Number(b.guest_count),starts_at:vietnamTime(b.starts_at),ends_at:vietnamTime(b.ends_at) },
            editBooking ? 'PATCH' : 'POST');
          setShowBooking(false); setEditBooking(null);
        });
      }}>
        <Field label="Tên khách"><input name="guest_name" defaultValue={editBooking?.guest_name} required/></Field>
        <Field label="Điện thoại"><input name="guest_phone" type="tel" defaultValue={editBooking?.guest_phone} required/></Field>
        <Field label="Số khách"><input name="guest_count" type="number" min="1" defaultValue={editBooking?.guest_count ?? 1} required/></Field>
        <Field label="Bàn"><select name="table_id" defaultValue={editBooking?.table_id ?? current.id}>{tables?.value?.map(
          (table) => <option key={table.id} value={table.id}>{table.table_number} · {table.capacity} chỗ</option>)}</select></Field>
        <Field label="Từ giờ Việt Nam"><input name="starts_at" type="datetime-local" defaultValue={editBooking ? local(editBooking.starts_at) : undefined} required/></Field>
        <Field label="Đến giờ Việt Nam"><input name="ends_at" type="datetime-local" defaultValue={editBooking ? local(editBooking.ends_at) : undefined} required/></Field>
        <Field label="Ghi chú"><input name="note" defaultValue={editBooking?.note ?? ''}/></Field>
        <button disabled={action.busy}>Lưu đặt bàn</button>
      </form>}
      <Grid columns={['Khách','Thời gian','Trạng thái','Thao tác']} rows={(bookings?.value ?? []).map((b) => {
        const active = b.status==='ACTIVE' && Date.parse(b.ends_at)>Date.now();
        return [<>{b.guest_name}<small>{b.guest_count} khách · {b.guest_phone}</small></>,
          <>{dateTime(b.starts_at)}<small>Đến {dateTime(b.ends_at)}</small></>,!active && b.status==='ACTIVE' ? 'Hết hạn' : statusLabels[b.status],
          active && <div className="actions"><button className="secondary" onClick={() => {setEditBooking(b);setShowBooking(true);}}>Sửa</button>
            <button className="secondary" disabled={action.busy} onClick={() => {
              if (window.confirm('Hủy phiếu đặt bàn này?')) void action.run(() => request(`/reservations/${b.id}`,{status:'CANCELLED'},'PATCH'));
            }}>Hủy</button></div>];
      })}/>
    </Panel>}
  </>;
}

function OrderDesk({ visitId,canOrder,canEdit,canServe,refresh,reload }: ScreenProps & {
  visitId:string; canOrder:boolean; canEdit:boolean; canServe:boolean;
}) {
  const menu = useData<Menu[]>(canOrder ? '/menu-items' : null,refresh);
  const items = useData<OrderItem[]>(`/visits/${visitId}/order-items`,refresh);
  const [cart,setCart] = useState<{ menu_item_id:string; quantity:number; note:string }[]>([]);
  const [edit,setEdit] = useState<OrderItem | null>(null);
  const requestId = useRef<string | null>(null);
  const action = useAction(reload);
  function changeItem(item: OrderItem, patch: object) {
    return request(`/order-items/${item.id}`,{ version:item.version,...patch },'PATCH');
  }
  return <>
    <Feedback error={menu?.error ?? items?.error ?? action.error} message={action.message}/>
    {canOrder && <><h3>Ghi món</h3><form className="fields" onSubmit={(e) => {
      e.preventDefault(); const b=formValues(e.currentTarget);
      requestId.current=null;
      setCart([...cart,{ menu_item_id:b.menu_item_id,quantity:Number(b.quantity),note:b.note }]);
    }}>
      <Field label="Món"><select name="menu_item_id" required><option value="">Chọn món</option>
        {menu?.value?.filter((m) => m.is_available).map((m) => <option key={m.id} value={m.id}>{m.name} · {currency(m.sale_price)}</option>)}
      </select></Field>
      <Field label="Số lượng"><input name="quantity" type="number" min="1" defaultValue="1" required/></Field>
      <Field label="Ghi chú"><input name="note" maxLength={1000}/></Field>
      <button className="secondary" disabled={action.busy}>Thêm vào phiếu</button>
    </form>
    {cart.length > 0 && <div className="cart"><ul>{cart.map((line,index) => <li key={index}>
      {line.quantity} × {menu?.value?.find((m) => m.id===line.menu_item_id)?.name ?? line.menu_item_id} {line.note && ` · ${line.note}`}
      <button className="secondary" type="button" disabled={action.busy} onClick={() => {requestId.current=null;setCart(cart.filter((_,i) => i!==index));}}>Bỏ</button>
    </li>)}</ul><button disabled={action.busy} onClick={() => {
      requestId.current ??= crypto.randomUUID();
      void action.run(async () => {
        await request(`/visits/${visitId}/orders`,{ items:cart,request_id:requestId.current,send:true });
        requestId.current=null; setCart([]);
      },'Đã gửi bếp');
    }}>Gửi bếp</button></div>}</>}
    <h3>Món trong lượt</h3>
    {edit && <form key={edit.id} className="fields" onSubmit={(e) => {
      e.preventDefault(); const b=formValues(e.currentTarget);
      void action.run(async () => {
        await changeItem(edit,{action:'edit',quantity:Number(b.quantity),note:b.note,kitchen_approved:b.approved==='on'});
        setEdit(null);
      });
    }}><Field label={`Số lượng · ${edit.item_name}`}><input name="quantity" type="number" min="1" defaultValue={edit.quantity} required/></Field>
    <Field label="Ghi chú"><input name="note" defaultValue={edit.note ?? ''}/></Field>
    {edit.status!=='DRAFT' && <label className="check"><input name="approved" type="checkbox" required/> Bếp đã đồng ý</label>}
    <button disabled={action.busy}>Lưu món</button><button type="button" className="secondary" onClick={() => setEdit(null)}>Đóng</button></form>}
    <Grid columns={['Món','SL','Đơn giá','Trạng thái','Thao tác']} rows={(items?.value ?? []).map((item) => [
      <>{item.item_name}<small>{item.note}</small></>,item.quantity,currency(item.unit_price),statusLabels[item.status],
      <div className="actions">
        {canServe && item.status==='DONE' && <button disabled={action.busy} onClick={() => void action.run(() => changeItem(item,{action:'served'}))}>Đã phục vụ</button>}
        {canEdit && !['CANCELLED','SERVED'].includes(item.status) && <>
          <button className="secondary" onClick={() => setEdit(item)}>Sửa</button>
          <button className="secondary" disabled={action.busy} onClick={() => {
            if (window.confirm(item.status==='DRAFT' ? 'Bỏ món nháp này?' : 'Bếp đã đồng ý hủy món này?')) {
              void action.run(() => changeItem(item,{action:'cancel',kitchen_approved:true}));
            }
          }}>Hủy món</button>
        </>}
      </div>,
    ])}/>
  </>;
}
