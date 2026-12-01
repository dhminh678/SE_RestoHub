import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { apiOrigin, getSession, request } from "./api";
import { MenuAdmin, Reports, roles, Staff } from "./admin";
import { Cashier } from "./cashier";
import { Inventory } from "./inventory";
import { Kitchen } from "./kitchen";
import { Service } from "./service";
import type { Role, Session } from "./types";
import { Feedback, Field, formValues, useAction, type ScreenProps } from "./ui";
import "./style.css";

const views: Record<
  Role,
  { label: string; render: (props: ScreenProps) => React.ReactNode }[]
> = {
  MANAGER: [
    { label: "Tổng quan", render: (p) => <Reports {...p} /> },
    { label: "Thực đơn", render: (p) => <MenuAdmin {...p} /> },
    { label: "Bàn và đặt chỗ", render: (p) => <Service {...p} manage /> },
    { label: "Kho nguyên liệu", render: (p) => <Inventory {...p} manage /> },
    { label: "Nhân viên", render: (p) => <Staff {...p} /> },
  ],
  WAITER: [{ label: "Bàn và ghi món", render: (p) => <Service {...p} /> }],
  CHEF: [
    { label: "Màn hình bếp", render: (p) => <Kitchen {...p} /> },
    { label: "Kho bếp", render: (p) => <Inventory {...p} manage={false} /> },
  ],
  CASHIER: [{ label: "Thu ngân", render: (p) => <Cashier {...p} /> }],
};

function App() {
  const [session, setSession] = useState(getSession);
  const logout = useCallback(() => {
    sessionStorage.removeItem("restohub.session");
    setSession(null);
  }, []);
  useEffect(() => {
    window.addEventListener("restohub.expired", logout);
    return () => window.removeEventListener("restohub.expired", logout);
  }, [logout]);
  if (!session)
    return (
      <Login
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

function Login({ signedIn }: { signedIn: (session: Session) => void }) {
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const action = useAction(() => {});

  const choices: {
    code: Role;
    label: string;
    description: string;
    badge: string;
  }[] = [
    {
      code: "MANAGER",
      label: "Quản lý",
      description: "Tổng quan và vận hành quán",
      badge: "QL",
    },
    {
      code: "CASHIER",
      label: "Thu ngân",
      description: "Thanh toán và tra cứu hóa đơn",
      badge: "TN",
    },
    {
      code: "WAITER",
      label: "Phục vụ",
      description: "Sơ đồ bàn, gọi món và đặt bàn",
      badge: "PV",
    },
    {
      code: "CHEF",
      label: "Bếp / Pha chế",
      description: "Tiếp nhận và chế biến món",
      badge: "BP",
    },
  ];

  return (
    <main className="login">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-intro">
          <span className="brand-mark" aria-hidden="true">
            R
          </span>
          <strong>
            Resto<span>Hub</span>
          </strong>
        </div>

        {selectedRole === null ? (
          <>
            <h1 id="login-title">Chọn vai trò đăng nhập</h1>

            <p className="login-subtitle">
              Chọn khu vực làm việc để tiếp tục vào hệ thống.
            </p>

            <div className="login-roles" aria-label="Vai trò đăng nhập">
              {choices.map((choice) => (
                <button
                  key={choice.code}
                  type="button"
                  className={`login-role login-role-${choice.code.toLowerCase()}`}
                  onClick={() => setSelectedRole(choice.code)}
                >
                  <span className="login-role-badge" aria-hidden="true">
                    {choice.badge}
                  </span>

                  <span className="login-role-copy">
                    <strong>{choice.label}</strong>
                    <small>{choice.description}</small>
                  </span>

                  <span className="login-role-arrow" aria-hidden="true">
                    ›
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="login-back"
              disabled={action.busy}
              onClick={() => setSelectedRole(null)}
            >
              ← Chọn vai trò khác
            </button>

            <h1 id="login-title">Đăng nhập</h1>

            <p className="login-subtitle">Khu vực {roles[selectedRole]}</p>

            <Feedback error={action.error} />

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
                  autoFocus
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
          </>
        )}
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
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            R
          </span>{" "}
          RestoHub
        </div>
        <div className="account">
          <span>
            <strong>{session.user.full_name}</strong>
            <small>{roles[role]}</small>
          </span>
          <button
            type="button"
            className="secondary"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await request("/auth/logout", {});
                logout();
              })
            }
          >
            Đăng xuất
          </button>
        </div>
      </header>
      <div className="workspace">
        <nav aria-label="Phân hệ">
          {pages.map(({ label }, index) => (
            <button
              className="nav-link"
              aria-current={page === index ? "page" : undefined}
              key={label}
              onClick={() => setPage(index)}
            >
              {label}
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
              <button className="secondary" onClick={reload}>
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
          <div key={page}>{pages[page].render({ refresh, reload })}</div>
        </main>
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
