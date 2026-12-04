import { useEffect, useState } from 'react';
import { dateTime, request, useData } from './api';
import { Icon } from './icons';
import { StockPane } from './inventory';
import type { Ingredient, MenuDetails, OrderItem } from './types';
import { DataState, Feedback, FilterChips, HeaderActions, Panel, useAction, type ScreenProps } from './ui';

const columns=[{status:'QUEUED',label:'Món mới',icon:'cashier'},{status:'COOKING',label:'Đang chế biến',icon:'kitchen'},{status:'DONE',label:'Hoàn thành',icon:'check'}] as const;

export function Kitchen({refresh,reload}: ScreenProps) {
  const queue=useData<OrderItem[]>('/kitchen/queue',refresh);
  const menu=useData<MenuDetails[]>('/menu-items',refresh);
  const [filter,setFilter]=useState('ALL');
  const [category,setCategory]=useState('');
  const [stockOpened,setStockOpened]=useState(false);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const timer=window.setInterval(()=>setNow(Date.now()),30_000);
    return ()=>window.clearInterval(timer);
  },[]);
  const action=useAction(reload);
  const displayCategory=menu?.error ? '' : category;
  const dishFor=(item:OrderItem)=>menu?.value?.find((dish)=>dish.id===item.menu_item_id);
  const pending=queue?.value?.filter((item)=>item.status!=='DONE').length;
  const pendingLabel=!queue || queue.loading ? 'Đang tải món chờ…'
    : queue.error ? 'Không tải được số món'
    : <><strong>{pending ?? 0}</strong> món đang chờ</>;
  const stockControl=<details className="kds-stock" onToggle={(event)=>{if(event.currentTarget.open)setStockOpened(true);}}>
    <summary>Tạo phiếu xuất kho</summary>{stockOpened && <div className="kds-stock-popover"><KitchenStock refresh={refresh} reload={reload}/></div>}
  </details>;
  return <>
    <HeaderActions><span className="kds-header-count"><Icon name="bell"/>{pendingLabel}</span>{stockControl}</HeaderActions>
    <Panel title="Danh sách món" className="kds-panel" description="Ưu tiên món chờ lâu nhất ở đầu mỗi danh sách."
      actions={<div className="kds-toolbar-actions"><FilterChips label="Nhóm món tại bếp" value={displayCategory} change={setCategory} items={[
        {value:'',label:'Tất cả nhóm'},...[...new Set((menu?.value ?? []).map((item)=>item.category))].map((name)=>({value:name,label:name})),
      ]}/><details className="kds-state-filter"><summary>Lọc trạng thái</summary>
        <FilterChips label="Lọc tiến độ bếp" value={filter} change={setFilter} items={[
          {value:'ALL',label:'Tất cả'},...columns.map((column)=>({value:column.status,label:column.label})),
        ]}/>
      </details></div>}>
      {menu?.error && <p className="notice error" role="alert">Không tải được nhóm món. Danh sách bếp vẫn hiển thị tất cả món. <button type="button" className="secondary" onClick={reload}>Tải lại nhóm</button></p>}
      <Feedback busy={action.busy} error={action.error} message={action.message}/>
      <DataState source={queue} empty={queue?.value?.length===0} emptyMessage="Chưa có món chờ xử lý." retry={reload}/>
      <div className={`kds-board ${filter==='ALL' ? '' : 'kds-filtered'}`}>{columns.filter((column)=>filter==='ALL' || column.status===filter).map((column)=>{
        const items=(queue?.value ?? []).filter((item)=>item.status===column.status && (!displayCategory || dishFor(item)?.category===displayCategory));
        return <section className={`kds-column ${column.status.toLowerCase()}`} key={column.status} aria-label={column.label}>
          <header className="kds-column-heading"><h3><span className="kds-column-icon"><Icon name={column.icon}/></span>{column.label}</h3>
            <span className="tag" title={`${new Set(items.map((item)=>item.order_id)).size} phiếu · ${items.length} dòng món`}>{items.length}</span></header>
          <div className="kds-column-items">
            {(queue?.value?.length ?? 0)>0 && !items.length && <p className="empty">Chưa có món.</p>}
            {items.map((item)=>{
              const minutes=item.sent_at ? Math.max(0,Math.floor((now-Date.parse(item.sent_at))/60_000)) : null;
              const image=dishFor(item)?.image_url;
              return <article key={item.id} className={`kitchen-item ${item.status.toLowerCase()}`}>
                <header><strong>Bàn {item.table_number}</strong><span className={`kitchen-wait ${minutes!==null && minutes>=10 ? 'overdue' : ''}`}
                  title={item.sent_at ? dateTime(item.sent_at) : undefined}><Icon name="clock"/>{minutes===null ? 'Chưa có giờ gửi' : `${minutes} phút`}</span></header>
                <div className="kitchen-dish">
                  {image ? <img className="kds-dish-photo" src={image} alt="" onError={(event)=>{event.currentTarget.hidden=true;}}/>
                    : <span className="kds-dish-fallback" aria-hidden="true"><Icon name="menu"/></span>}
                  <h3>{item.item_name}</h3><span className="kitchen-quantity" aria-label={`${item.quantity} phần`}>×{item.quantity}</span>
                </div>
                {item.note && <div className="kitchen-note"><Icon name="note"/><div><small>GHI CHÚ</small>{item.note}</div></div>}
                <div className="actions">
                  {item.status!=='DONE' ? <button type="button" className="kitchen-progress" disabled={action.busy} onClick={()=>void action.run(()=>request(
                    `/order-items/${item.id}`,{version:item.version,action:item.status==='QUEUED' ? 'start' : 'done'},'PATCH'))}>
                    <Icon name={item.status==='QUEUED' ? 'play' : 'check'}/>{item.status==='QUEUED' ? 'Bắt đầu chế biến' : 'Hoàn thành món'}
                  </button> : <p className="kitchen-completed"><Icon name="check"/>Đã báo cho nhân viên phục vụ</p>}
                  <button type="button" className="secondary report-unavailable" disabled={action.busy} onClick={()=>{
                    if(window.confirm('Ngừng nhận thêm món này trên thực đơn?'))void action.run(()=>request(`/menu-items/${item.menu_item_id}/report-unavailable`,{}));
                  }}>Báo hết món</button>
                </div>
                <small className="kitchen-order-code">{item.order_code}</small>
              </article>;
            })}
          </div>
        </section>;
      })}</div>
    </Panel>
  </>;
}

function KitchenStock({refresh,reload}:ScreenProps) {
  const ingredients=useData<Ingredient[]>('/ingredients',refresh);
  return <><DataState source={ingredients} retry={reload}/>{ingredients?.value &&
    <StockPane receiving={false} ingredients={ingredients.value} refresh={refresh} reload={reload} initiallyOpen/>}</>;
}
