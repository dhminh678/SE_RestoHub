import { useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { dateOnly } from "./date-time";
import { apiOrigin, getSession, request } from "./api";
import { MenuAdmin, Reports, roles, Staff } from "./admin";
import { Cashier } from "./cashier";
import { Inventory } from "./inventory";
import { Kitchen } from "./kitchen";
import { Service } from "./service";
import { Vouchers } from "./vouchers";
import { Icon, type IconName } from "./icons";
import { useKdsAlerts, type KdsAlertController } from "./kds-alerts";
import type { Role, Session } from "./types";
import { Feedback, Field, formValues, HeaderSlot, Panel, useAction, type ScreenProps } from "./ui";

const views: Record<
  Role,
  {
    label: string;
    icon: IconName;
    render: (props: ScreenProps & { profile: React.ReactNode; kdsAlerts: KdsAlertController }) => React.ReactNode;
  }[]
> = {
  MANAGER: [
    { label: "Tổng quan", icon: "overview", render: (p) => <Reports {...p} /> },
    { label: "Thực đơn", icon: "menu", render: (p) => <MenuAdmin {...p} /> },
    { label: "Mã giảm giá", icon: "cashier", render: (p) => <Vouchers {...p} /> },
    { label: "Bàn và đặt chỗ", icon: "tables", render: (p) => <Service {...p} manage /> },
    { label: "Kho nguyên liệu", icon: "inventory", render: (p) => <Inventory {...p} manage /> },
    { label: "Nhân viên", icon: "staff", render: (p) => <Staff {...p} /> },
  ],
  WAITER: [{ label: "Bàn và ghi món", icon: "tables", render: (p) => <Service {...p} profile={p.profile} /> }],
  CHEF: [
    { label: "Màn hình bếp", icon: "kitchen", render: (p) => <Kitchen {...p} kdsAlerts={p.kdsAlerts} /> },
    { label: "Kho bếp", icon: "inventory", render: (p) => <Inventory {...p} manage={false} /> },
  ],
  CASHIER: [{ label: "Thu ngân", icon: "cashier", render: (p) => <Cashier {...p} /> }],
};

export function App() {
  const [session, setSession] = useState(getSession);
  const [notice, setNotice] = useState("");
  const logout = useCallback(() => {
    sessionStorage.removeItem("restohub.session");
    setSession(null);
    setNotice("");
  }, []);
  useEffect(() => {
    const expired = () => {
      logout();
      setNotice("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    };
    window.addEventListener("restohub.expired", expired);
    return () => window.removeEventListener("restohub.expired", expired);
  }, [logout]);
  if (!session)
    return (
      <Login
        notice={notice}
        signedIn={(newSession) => {
          sessionStorage.setItem(
            "restohub.session",
            JSON.stringify(newSession),
          );
          setSession(newSession);
        }}
      />
    );
  return <Workspace key={session.user.id} session={session} logout={logout} />;
}

function Login({ signedIn, notice }: { signedIn: (session: Session) => void; notice?: string }) {
  const action = useAction(() => {});

  return (
    <main className="login">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-intro">
          <img
            className="login-logo"
            src="/restohub_logo_horizontal_transparent.png"
            alt="RestoHub"
            width={1654}
            height={460}
          />
        </div>

        <p className="eyebrow">CHÀO MỪNG BẠN</p>
        <h1 id="login-title">Đăng nhập</h1>
        <p className="login-description">Đăng nhập tài khoản được cấp để bắt đầu ca làm việc.</p>
        <Feedback error={action.error || notice} />

        <form
          aria-busy={action.busy}
          onSubmit={(event) => {
            event.preventDefault();
            const body = formValues(event.currentTarget);

            void action.run(async () => {
              const session = await request<Session>("/auth/login", body);
              signedIn(session);
            });
          }}
        >
          <Field label="Tên đăng nhập">
            <input
              name="username"
              autoComplete="username"
              required
              maxLength={60}
            />
          </Field>

          <Field label="Mật khẩu">
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={72}
            />
          </Field>

          <button
            type="submit"
            className="login-submit"
            disabled={action.busy}
          >
            {action.busy ? "Đang đăng nhập…" : "Đăng nhập"}
          </button>
        </form>
        <footer className="login-footer">RestoHub · Hệ thống quản lý vận hành nhà hàng</footer>
      </section>
    </main>
  );
}

function Workspace({
  session,
  logout,
}: {
  session: Session;
  logout: () => void;
}) {
  const [page, setPage] = useState(0);
  const [headerTarget, setHeaderTarget] = useState<HTMLDivElement | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [connected, setConnected] = useState(false);
  const [announcements, setAnnouncements] = useState<{ id: string; text: string; tone: "info" | "warning" }[]>([]);
  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  const pushAnnouncement = useCallback((text: string, tone: "info" | "warning" = "info") => {
    setAnnouncements((current) => {
      if (current.some((item) => item.text === text && item.tone === tone)) return current;
      return [...current.slice(-4), { id: `${Date.now()}-${Math.random()}`, text, tone }];
    });
  }, []);
  const action = useAction(reload);
  const role = session.user.role_code;
  const kdsAlerts = useKdsAlerts();
  const notifyIncomingOrder = kdsAlerts.notifyIncomingOrder;
  useEffect(() => {
    let active = true;
    const socket = io(apiOrigin || window.location.origin, {
      auth: { token: session.token },
    });
    socket.on("connect", () => {
      setConnected(true);
      reload();
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", (error) => {
      setConnected(false);
      if (error.message === "UNAUTHORIZED")
        void request("/auth/me").catch(() => {});
    });
    for (const event of [
      "MENU_UPDATED_EVENT",
      "INVENTORY_UPDATED_EVENT",
      "TABLE_UPDATED_EVENT",
      "NEW_ORDER_EVENT",
      "ORDER_ITEM_UPDATED_EVENT",
      "DISH_COMPLETED_EVENT",
    ]) {
      socket.on(event, (item) => {
        if (role === "WAITER" && event === "DISH_COMPLETED_EVENT")
          pushAnnouncement(`Bàn ${item.table_number} · ${item.item_name} đã xong`);
        if (
          role === "WAITER" &&
          event === "MENU_UPDATED_EVENT" &&
          item?.reason === "UNAVAILABLE_REPORTED" &&
          item?.is_available === false &&
          item?.name
        )
          pushAnnouncement(
            item.cancelled_count
              ? `Món ${item.name} đã hết · Đã hủy ${item.cancelled_count} món đang chờ`
              : `Món ${item.name} đã hết`,
            "warning",
          );
        if (role === "CHEF" && event === "NEW_ORDER_EVENT" && item?.id)
          notifyIncomingOrder(String(item.id));
        reload();
      });
    }
    const interval = window.setInterval(() => {
      if (active) reload();
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [session.token, reload, role, notifyIncomingOrder, pushAnnouncement]);
  const pages = views[role];
  const signOut=()=>void action.run(async()=>{await request('/auth/logout',{});logout();});
  const profile=<Panel title="Tài khoản của tôi">
    <dl className="account-details"><div><dt>Họ tên</dt><dd>{session.user.full_name}</dd></div>
      <div><dt>Vai trò</dt><dd>{roles[role]}</dd></div></dl>
    <button type="button" className="secondary" disabled={action.busy} onClick={signOut}>Đăng xuất</button>
  </Panel>;
  const avatar=session.user.full_name.trim().split(/\s+/).slice(-2).map((part)=>part[0]).join('').toLocaleUpperCase('vi');
  const brand=<img className="brand-logo" src="/restohub_logo_horizontal_transparent.png" alt="RestoHub" width={1654} height={460}/>;
  const navigation=<nav aria-label="Phân hệ">{pages.map(({label,icon},index)=><button type="button"
    className="nav-link" aria-current={page===index ? 'page' : undefined} key={label} onClick={()=>setPage(index)}>
    <Icon name={icon}/><span>{label}</span>
  </button>)}</nav>;
  const descriptions:Record<string,string>={
    'Tổng quan':'Theo dõi tình hình kinh doanh hôm nay',
    'Thực đơn':'Quản lý món ăn và trạng thái phục vụ',
    'Kho nguyên liệu':'Kiểm soát tồn kho và lịch sử nhập xuất',
    'Bàn và đặt chỗ':'Theo dõi sơ đồ bàn và lịch đặt chỗ',
    'Nhân viên':'Quản lý tài khoản và quyền truy cập',
    'Mã giảm giá':'Quản lý chương trình giảm giá',
  };
  return <HeaderSlot.Provider value={headerTarget}>
    <div className={`app-shell app-${role.toLowerCase()}`}>
      {role==='MANAGER' && <aside className="workspace-sidebar">
        <div className="sidebar-brand">{brand}</div><small className="nav-caption">ĐIỀU HƯỚNG</small>
        {navigation}
        <div className="sidebar-account"><div className="sidebar-profile">
          <span className="account-avatar" aria-hidden="true">{avatar}</span>
          <div><strong>{session.user.full_name}</strong><small>{roles[role]}</small></div>
        </div><button className="logout-link" type="button" disabled={action.busy} onClick={signOut}><Icon name="logout"/>Đăng xuất</button></div>
      </aside>}
      <header className="topbar">
        {role!=='MANAGER' && role!=='WAITER' && <div className="brand">{brand}</div>}
        <div className="page-heading"><h1>{pages[page].label}</h1>
          {descriptions[pages[page].label] && <small>{descriptions[pages[page].label]}</small>}
        </div>
        <div className="workspace-header-slot" ref={setHeaderTarget}/>
        <div className="workspace-status">
          <span className={connected ? 'connection online' : 'connection'} role="status"><span aria-hidden="true" className="connection-dot"/>{connected ? 'Đã kết nối' : 'Đang kết nối lại'}</span>
          <button type="button" className="secondary refresh-button" aria-label="Làm mới" title="Làm mới" onClick={reload}><Icon name="refresh"/><span className="sr-only">Làm mới</span></button>
        </div>
        {role==='MANAGER' && <div className="topbar-date"><small>HÔM NAY</small><time>{dateOnly(new Date().toISOString())}</time></div>}
        <div className="account"><span className="account-avatar" aria-hidden="true">{avatar}</span>
          <span className="account-name"><strong>{session.user.full_name}</strong><small>{roles[role]}</small></span>
          {role!=='MANAGER' && <button type="button" className="secondary logout-button" disabled={action.busy} onClick={signOut}><Icon name="logout"/><span>Đăng xuất</span></button>}
        </div>
      </header>
      <div className={`workspace role-${role.toLowerCase()}`}>
        {role!=='MANAGER' && navigation}
        <main>
          <Feedback error={action.error}/>
          {announcements.map((item)=><div key={item.id} className={`notice ${item.tone === "warning" ? "warning" : ""}`} role="status">{item.text} <button type="button" className="secondary" onClick={()=>setAnnouncements((current)=>current.filter((entry)=>entry.id!==item.id))}>Đóng</button></div>)}
          <div key={page}>{pages[page].render({refresh,reload,profile,kdsAlerts})}</div>
        </main>
      </div>
    </div>
  </HeaderSlot.Provider>;
}
