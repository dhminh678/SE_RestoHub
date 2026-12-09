import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const NOTICE_AUTO_DISMISS_MS = 5_000;

export const HeaderSlot = createContext<HTMLElement | null>(null);

// Screens keep ownership of their controls while placing them in the shared header.
export function HeaderActions({ children }: { children: ReactNode }) {
  const target = useContext(HeaderSlot);
  return target ? createPortal(children, target) : <>{children}</>;
}

export function ModalDialog({title,busy,onClose,children,initialFocus='input,select,button',className=''}: {
  title:string; busy:boolean; onClose:()=>void; children:ReactNode; initialFocus?:string; className?:string;
}) {
  const dialogRef=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=dialogRef.current;
    if (!dialog) return;
    const opener=document.activeElement as HTMLElement | null;
    const previousOverflow=document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector<HTMLElement>(initialFocus)?.focus({preventScroll:true});
    document.body.style.overflow='hidden';
    return ()=>{
      if (dialog.open) dialog.close();
      document.body.style.overflow=previousOverflow;
      if (opener?.isConnected) opener.focus({preventScroll:true});
    };
  },[initialFocus]);
  return <dialog ref={dialogRef} className={`modal-dialog menu-editor-dialog ${className}`} aria-label={title} aria-modal="true"
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <Panel title={title}>{children}</Panel>
  </dialog>;
}

export type ScreenProps = { refresh: number; reload: () => void };

export const statusLabels: Record<string, string> = {
  AVAILABLE: 'Trống', RESERVED: 'Đã đặt trước', OCCUPIED: 'Đang phục vụ', CLEANING: 'Chờ dọn',
  ACTIVE: 'Còn hiệu lực', SEATED: 'Đã nhận khách', CANCELLED: 'Đã hủy', DRAFT: 'Nháp',
  QUEUED: 'Chờ chế biến', COOKING: 'Đang chế biến', DONE: 'Hoàn thành', SERVED: 'Đã phục vụ',
};

export type TimedNotice = { id: string; text: string; tone: 'info' | 'warning' };

export function useTimedMessage(durationMs = NOTICE_AUTO_DISMISS_MS) {
  const [state, setState] = useState<{ text: string; key: number } | null>(null);
  const seq = useRef(0);
  const timer = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const clear = useCallback(() => {
    clearTimer();
    setState(null);
  }, [clearTimer]);

  const show = useCallback((text: string) => {
    clearTimer();
    if (!text) {
      setState(null);
      return;
    }
    const key = ++seq.current;
    setState({ text, key });
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setState((current) => (current?.key === key ? null : current));
    }, durationMs);
  }, [clearTimer, durationMs]);

  return { message: state?.text ?? '', show, clear };
}

export function useTimedNotices(durationMs = NOTICE_AUTO_DISMISS_MS, maxItems = 5) {
  const [state, setState] = useState<{ visible: TimedNotice[]; queue: TimedNotice[] }>({
    visible: [],
    queue: [],
  });
  const timers = useRef(new Map<string, number>());
  const seq = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setState(({ visible, queue }) => {
      const nextVisible = visible.filter((entry) => entry.id !== id);
      const slots = maxItems - nextVisible.length;
      if (slots <= 0 || queue.length === 0) {
        return nextVisible.length === visible.length ? { visible, queue } : { visible: nextVisible, queue };
      }
      return {
        visible: [...nextVisible, ...queue.slice(0, slots)],
        queue: queue.slice(slots),
      };
    });
  }, [maxItems]);

  useEffect(() => {
    for (const item of state.visible) {
      if (timers.current.has(item.id)) continue;
      const timer = window.setTimeout(() => {
        timers.current.delete(item.id);
        dismiss(item.id);
      }, durationMs);
      timers.current.set(item.id, timer);
    }
  }, [state.visible, durationMs, dismiss]);

  useEffect(() => () => {
    for (const timer of timers.current.values()) window.clearTimeout(timer);
    timers.current.clear();
  }, []);

  const push = useCallback((text: string, tone: 'info' | 'warning' = 'info') => {
    const entry: TimedNotice = { id: `${Date.now()}-${++seq.current}`, text, tone };
    setState(({ visible, queue }) => {
      if (visible.length < maxItems) {
        return { visible: [...visible, entry], queue };
      }
      return { visible, queue: [...queue, entry] };
    });
  }, [maxItems]);

  return { items: state.visible, push, dismiss };
}

export function useAction(reload: () => void) {
  const running = useRef(false);
  const [busy,setBusy] = useState(false);
  const { message, show: showMessage, clear: clearMessage } = useTimedMessage();
  const [error,setError] = useState('');
  async function run(work: () => Promise<unknown>, success = 'Đã lưu thay đổi') {
    if (running.current) return;
    running.current = true;
    setBusy(true); clearMessage(); setError('');
    try { await work(); showMessage(success); reload(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Có lỗi khi gửi yêu cầu'); }
    finally { running.current = false; setBusy(false); }
  }
  return { run,busy,message,error };
}

export function Feedback({ error, message, busy }: { error?: string; message?: string; busy?: boolean }) {
  if (error) return <p className="notice error" role="alert">{error}</p>;
  if (busy) return <p className="notice loading" role="status">Đang xử lý yêu cầu…</p>;
  if (message) return <p className="notice" role="status">{message}</p>;
  return null;
}

type DataResult = { loading?: boolean; error?: string } | null;

export function DataState({ source, empty, emptyMessage = 'Chưa có dữ liệu.', retry }: {
  source: DataResult; empty?: boolean; emptyMessage?: string; retry?: () => void;
}) {
  if (!source || source.loading) return <p className="notice loading" role="status">Đang tải dữ liệu…</p>;
  if (source.error) return <div className="data-error"><Feedback error={source.error}/>
    {retry && <button type="button" className="secondary" onClick={retry}>Thử lại</button>}</div>;
  if (empty) return <p className="empty">{emptyMessage}</p>;
  return null;
}

export function Grid({ columns, rows, source, emptyMessage = 'Chưa có dữ liệu.' }: {
  columns: string[]; rows: ReactNode[][]; source?: DataResult; emptyMessage?: string;
}) {
  if (source?.error) return <Feedback error={source.error}/>;
  if (!rows.length) return source === null || source?.loading
    ? <p className="notice loading" role="status">Đang tải dữ liệu…</p>
    : <p className="empty">{emptyMessage}</p>;
  return <div className="table-scroll" tabIndex={0} aria-label="Bảng dữ liệu" aria-busy={source?.loading}>
    <table><thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
    <tbody>{rows.map((row,i) => <tr key={i}>{row.map((value,j) => <td key={j}>{value}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function Field({ label,children }: { label: string; children: ReactNode }) {
  return <label><span>{label}</span>{children}</label>;
}

export function Panel({ title, children, className = '', description, actions }: {
  title: string; children: ReactNode; className?: string; description?: string; actions?: ReactNode;
}) {
  return <section className={`panel ${className}`} aria-label={title}>
    <div className="panel-heading"><div><h2>{title}</h2>{description && <small>{description}</small>}</div>{actions}</div>
    {children}</section>;
}

export function FilterChips({ label, value, items, change }: {
  label: string; value: string; items: { value: string; label: string }[]; change: (value: string) => void;
}) {
  return <div className="filter-chips" role="group" aria-label={label}>{items.map((item) =>
    <button type="button" key={item.value} className="filter-chip" aria-pressed={value === item.value}
      onClick={() => change(item.value)}>{item.label}</button>)}</div>;
}

export function formValues(form: HTMLFormElement) {
  return Object.fromEntries([...new FormData(form)].map(([key,value]) => [key,String(value)]));
}
