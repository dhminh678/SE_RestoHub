import { useRef, useState, type ReactNode } from 'react';

export type ScreenProps = { refresh: number; reload: () => void };

export const statusLabels: Record<string, string> = {
  AVAILABLE: 'Trống', RESERVED: 'Đã đặt trước', OCCUPIED: 'Đang phục vụ', CLEANING: 'Chờ dọn',
  ACTIVE: 'Còn hiệu lực', SEATED: 'Đã nhận khách', CANCELLED: 'Đã hủy', DRAFT: 'Nháp',
  QUEUED: 'Chờ chế biến', COOKING: 'Đang chế biến', DONE: 'Hoàn thành', SERVED: 'Đã phục vụ',
};

export function useAction(reload: () => void) {
  const running = useRef(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  async function run(work: () => Promise<unknown>, success = 'Đã lưu thay đổi') {
    if (running.current) return;
    running.current = true;
    setBusy(true); setMessage(''); setError('');
    try { await work(); setMessage(success); reload(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Có lỗi khi gửi yêu cầu'); }
    finally { running.current = false; setBusy(false); }
  }
  return { run,busy,message,error };
}

export function Feedback({ error, message }: { error?: string; message?: string }) {
  if (error) return <p className="notice error" role="alert">{error}</p>;
  if (message) return <p className="notice" role="status">{message}</p>;
  return null;
}

export function Grid({ columns,rows }: { columns: string[]; rows: ReactNode[][] }) {
  if (!rows.length) return <p className="empty">Chưa có dữ liệu.</p>;
  return <div className="table-scroll"><table><thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
    <tbody>{rows.map((row,i) => <tr key={i}>{row.map((value,j) => <td key={j}>{value}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function Field({ label,children }: { label: string; children: ReactNode }) {
  return <label><span>{label}</span>{children}</label>;
}

export function Panel({ title,children }: { title: string; children: ReactNode }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>;
}

export function formValues(form: HTMLFormElement) {
  return Object.fromEntries([...new FormData(form)].map(([key,value]) => [key,String(value)]));
}
