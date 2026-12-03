import { useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { apiOrigin, getSession, request } from "./api";
import { MenuAdmin, Reports, roles, Staff } from "./admin";
import { Cashier } from "./cashier";
import { Inventory } from "./inventory";
import { Kitchen } from "./kitchen";
import { Service } from "./service";
import { Vouchers } from "./vouchers";
import { Icon, type IconName } from "./icons";
import type { Role, Session } from "./types";
import { Feedback, Field, formValues, Panel, useAction, type ScreenProps } from "./ui";

const views: Record<
  Role,
  { label: string; icon: IconName; render: (props: ScreenProps & {profile:React.ReactNode}) => React.ReactNode }[]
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
    { label: "Màn hình bếp", icon: "kitchen", render: (p) => <Kitchen {...p} /> },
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

        <h1 id="login-title">Đăng nhập</h1>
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
  const [refresh, setRefresh] = useState(0);
  const [connected, setConnected] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  const action = useAction(reload);
  const role = session.user.role_code;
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
      "TABLE_UPDATED_EVENT",
      "NEW_ORDER_EVENT",
      "ORDER_ITEM_UPDATED_EVENT",
      "DISH_COMPLETED_EVENT",
    ]) {
      socket.on(event, (item) => {
        if (role === "WAITER" && event === "DISH_COMPLETED_EVENT")
          setAnnouncement(
            `Bàn ${item.table_number} · ${item.item_name} đã xong`,
          );
        reload();
      });
    }
    const interval = window.setInterval(() => {
      if (active) reload();
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      socket.disconnect();
    };
  }, [session.token, reload, role]);
  const pages = views[role];
  const signOut=()=>void action.run(async()=>{await request('/auth/logout',{});logout();});
  const profile=<Panel title="Tài khoản của tôi">
    <dl className="account-details"><div><dt>Họ tên</dt><dd>{session.user.full_name}</dd></div>
      <div><dt>Vai trò</dt><dd>{roles[role]}</dd></div></dl>
    <button type="button" className="secondary" disabled={action.busy} onClick={signOut}>Đăng xuất</button>
  </Panel>;
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <img
            className="brand-logo"
            src="/restohub_logo_horizontal_transparent.png"
            alt="RestoHub"
            width={1654}
            height={460}
          />
        </div>
        <div className="topbar-date"><small>HÔM NAY</small><time>{new Intl.DateTimeFormat("vi-VN", {
          dateStyle: "full", timeZone: "Asia/Ho_Chi_Minh",
        }).format(new Date())}</time></div>
        <div className="account">
          <span className="account-avatar" aria-hidden="true">{session.user.full_name.trim().split(/\s+/).slice(-2).map((part) => part[0]).join("").toLocaleUpperCase('vi')}</span>
          <span>
            <strong>{session.user.full_name}</strong>
            <small>{roles[role]}</small>
          </span>
          <button
            type="button"
            className="secondary"
            disabled={action.busy}
            onClick={signOut}
          >
            Đăng xuất
          </button>
        </div>
      </header>
      <div className={`workspace role-${role.toLowerCase()}`}>
        <nav aria-label="Phân hệ">
          {pages.map(({ label, icon }, index) => (
            <button
              className="nav-link"
              aria-current={page === index ? "page" : undefined}
              key={label}
              onClick={() => setPage(index)}
            >
              <Icon name={icon}/>{label}
            </button>
          ))}
        </nav>
        <main>
          <div className="page-heading">
            <h1>{pages[page].label}</h1>
            <div className="actions">
              <span
                className={connected ? "connection online" : "connection"}
                role="status"
              >
                {connected ? "Đã kết nối" : "Đang kết nối lại"}
              </span>
              <button type="button" className="secondary" onClick={reload}>
                Làm mới
              </button>
            </div>
          </div>
          <Feedback error={action.error} />
          {announcement && (
            <div className="notice" role="status">
              {announcement}{" "}
              <button className="secondary" onClick={() => setAnnouncement("")}>
                Đóng
              </button>
            </div>
          )}
          <div key={page}>{pages[page].render({ refresh, reload, profile })}</div>
        </main>
      </div>
    </>
  );
}
