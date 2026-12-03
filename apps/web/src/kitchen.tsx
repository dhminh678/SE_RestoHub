import { useState } from 'react';
import { dateTime, request, useData } from './api';
import { StockPane } from './inventory';
import type { Ingredient, MenuDetails, OrderItem } from './types';
import { DataState, Feedback, FilterChips, Panel, statusLabels, useAction, type ScreenProps } from './ui';

const columns=[{status:'QUEUED',label:'Món mới'},{status:'COOKING',label:'Đang chế biến'},{status:'DONE',label:'Hoàn thành'}];

export function Kitchen({refresh,reload}: ScreenProps) {
  const queue=useData<OrderItem[]>('/kitchen/queue',refresh);
  const menu=useData<MenuDetails[]>('/menu-items',refresh);
  const [filter,setFilter]=useState('ALL');
  const [category,setCategory]=useState('');
  const [stockOpened,setStockOpened]=useState(false);
  const action=useAction(reload);
  const displayCategory=menu?.error ? '' : category;
  const categoryFor=(item:OrderItem)=>menu?.value?.find((dish)=>dish.id===item.menu_item_id)?.category;
  return <Panel title="Danh sách món" className="kds-panel" description="Ưu tiên món nhận trước ở đầu mỗi danh sách."
    actions={<FilterChips label="Lọc tiến độ bếp" value={filter} change={setFilter} items={[
      {value:'ALL',label:'Tất cả'},...columns.map((column)=>({value:column.status,label:column.label})),
    ]}/>}>
    <div className="kds-summary"><span className="tag">{(queue?.value ?? []).filter((item)=>item.status!=='DONE').length} dòng món chưa hoàn thành</span>
      <details className="kds-stock" onToggle={(event)=>{if(event.currentTarget.open)setStockOpened(true);}}>
        <summary>Tạo phiếu xuất kho</summary>{stockOpened && <KitchenStock refresh={refresh} reload={reload}/>}
      </details></div>
    <FilterChips label="Nhóm món tại bếp" value={displayCategory} change={setCategory} items={[
      {value:'',label:'Tất cả nhóm'},...[...new Set((menu?.value ?? []).map((item)=>item.category))].map((name)=>({value:name,label:name})),
    ]}/>
    {menu?.error && <p className="notice error" role="alert">Không tải được nhóm món. Danh sách bếp vẫn hiển thị tất cả món. <button type="button" className="secondary" onClick={reload}>Tải lại nhóm</button></p>}
    <Feedback busy={action.busy} error={action.error} message={action.message}/>
    <DataState source={queue} empty={queue?.value?.length===0} emptyMessage="Chưa có món chờ xử lý." retry={reload}/>
    <div className={`kds-board ${filter==='ALL' ? '' : 'kds-filtered'}`}>{columns.filter((column)=>filter==='ALL' || column.status===filter).map((column)=>{
      const items=(queue?.value ?? []).filter((item)=>item.status===column.status && (!displayCategory || categoryFor(item)===displayCategory));
      return <section className={`kds-column ${column.status.toLowerCase()}`} key={column.status} aria-label={column.label}>
        <header className="kds-column-heading"><h3>{column.label}</h3><span className="tag">{new Set(items.map((item)=>item.order_id)).size} phiếu · {items.length} món</span></header>
        <div className="kds-column-items">
          {queue?.value && !items.length && <p className="empty">Chưa có món.</p>}
          {items.map((item)=><article key={item.id} className={`kitchen-item ${item.status.toLowerCase()}`}>
            <header><strong>Bàn {item.table_number}</strong><span className="tag">{statusLabels[item.status]}</span></header>
            {menu?.value?.find((dish)=>dish.id===item.menu_item_id)?.image_url && <img className="kds-dish-photo"
              src={menu.value.find((dish)=>dish.id===item.menu_item_id)!.image_url!} alt={item.item_name} onError={(event)=>{event.currentTarget.hidden=true;}}/>}
            <h3>{item.quantity} × {item.item_name}</h3>
            {item.note && <p className="kitchen-note"><small>GHI CHÚ</small>{item.note}</p>}
            <small>{item.sent_at && dateTime(item.sent_at)} · {item.order_code}</small>
            <div className="actions">
              {item.status!=='DONE' ? <button type="button" disabled={action.busy} onClick={()=>void action.run(()=>request(
                `/order-items/${item.id}`,{version:item.version,action:item.status==='QUEUED' ? 'start' : 'done'},'PATCH'))}>
                {item.status==='QUEUED' ? 'Bắt đầu chế biến' : 'Hoàn thành món'}
              </button> : <p className="kitchen-completed">Đã báo cho nhân viên phục vụ</p>}
              <button type="button" className="secondary" disabled={action.busy} onClick={()=>{
                if (window.confirm('Ngừng nhận thêm món này trên thực đơn?')) {
                  void action.run(()=>request(`/menu-items/${item.menu_item_id}/report-unavailable`,{}));
                }
              }}>Báo hết món</button>
            </div>
          </article>)}
        </div>
      </section>;
    })}</div>
  </Panel>;
}

function KitchenStock({refresh,reload}:ScreenProps) {
  const ingredients=useData<Ingredient[]>('/ingredients',refresh);
  return <><DataState source={ingredients} retry={reload}/>{ingredients?.value &&
    <StockPane receiving={false} ingredients={ingredients.value} refresh={refresh} reload={reload} initiallyOpen/>}</>;
}
