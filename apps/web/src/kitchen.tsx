import { dateTime, request, useData } from './api';
import type { OrderItem } from './types';
import { Feedback, Panel, statusLabels, useAction, type ScreenProps } from './ui';

export function Kitchen({ refresh, reload }: ScreenProps) {
  const queue = useData<OrderItem[]>('/kitchen/queue', refresh);
  const action = useAction(reload);
  return <Panel title="Món đang xử lý">
    <Feedback error={queue?.error ?? action.error} message={action.message}/>
    {queue?.value?.length === 0 && <p className="empty">Chưa có món chờ xử lý.</p>}
    <div className="kitchen-grid">{queue?.value?.map((item) => <article key={item.id} className={`kitchen-item ${item.status.toLowerCase()}`}>
      <header><strong>Bàn {item.table_number}</strong><span className="tag">{statusLabels[item.status]}</span></header>
      <h3>{item.quantity} × {item.item_name}</h3>{item.note && <p>{item.note}</p>}
      <small>{item.sent_at && dateTime(item.sent_at)} · {item.order_code}</small>
      <div className="actions">
        {item.status !== 'DONE' && <button disabled={action.busy} onClick={() => void action.run(() => request(
          `/order-items/${item.id}`, { version: item.version, action: item.status === 'QUEUED' ? 'start' : 'done' }, 'PATCH'))}>
          {item.status === 'QUEUED' ? 'Bắt đầu chế biến' : 'Hoàn thành'}
        </button>}
        <button className="secondary" disabled={action.busy} onClick={() => {
          if (window.confirm('Ngừng nhận thêm món này trên thực đơn?')) {
            void action.run(() => request(`/menu-items/${item.menu_item_id}/report-unavailable`, {}));
          }
        }}>Báo hết món</button>
      </div>
    </article>)}</div>
  </Panel>;
}
