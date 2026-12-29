"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import { api, User } from "./client";
import {
  ScanBarcode,
  LayoutDashboard,
  Boxes,
  History,
  Settings,
  PanelRight,
  ClipboardList,
  FileOutput,
  ClipboardCheck,
  Plus,
  Store as Shop,
  LogOut,
} from "lucide-react";
import { useClient, Button as B, Field, PhotoView } from "./ui";
import {
  Action,
  Snapshot,
  Commit,
  Product,
  uid,
  blank,
  active,
  Config,
} from "./model";
import { Dashboard, Catalog, Details, HistoryPage, Sessions } from "./Views";
import { Editor, Preferences } from "./Editor";
import { Scanner } from "./Scanner";
import { ExportPage } from "./Export";
const pages = [
  "الرئيسية",
  "المنتجات",
  "مسح الباركود",
  "سجل الجرد",
  "الإعدادات",
  "جلسات الجرد",
  "التصدير",
  "استكمال البيانات",
  "تفاصيل المنتج",
  "تحرير المنتج",
  "متجر جديد",
];
const icons = [
  LayoutDashboard,
  Boxes,
  ScanBarcode,
  History,
  Settings,
  ClipboardList,
  FileOutput,
  ClipboardCheck,
];
export type Nav = (
  page: number,
  p?: Product,
  ids?: string[],
  code?: string,
) => void;
export type Props = { db: Snapshot; commit: Commit; go: Nav };
export default function App() {
  const [user, U] = useState<User | null>(),
    [reset, R] = useState(""),
    [err, E] = useState("");
  useEffect(() => {
    const hash = new URLSearchParams(location.hash.slice(1)).get("reset");
    if (hash) {
      R(hash);
      history.replaceState(null, "", "/");
      U(null);
    } else
      api<User | null>("session").then((r) => {
        if (r.error) E(r.error.message);
        U(r.data);
      });
    const expired = () => {
      U(null);
      E("انتهت الجلسة. سجّل الدخول مجدداً");
    };
    const change = (e: Event) => U((e as CustomEvent<User>).detail);
    window.addEventListener("sessionexpired", expired);
    window.addEventListener("stockuser", change);
    return () => {
      window.removeEventListener("sessionexpired", expired);
      window.removeEventListener("stockuser", change);
    };
  }, []);
  return user === undefined ? (
    <main>جارٍ التحميل…</main>
  ) : user ? (
    <Workspace key={user.id} user={user} />
  ) : (
    <Login
      reset={reset}
      error={err}
      done={(u) => {
        U(u);
        R("");
        E("");
      }}
    />
  );
}
function Logo() {
  return (
    <strong className="logo" dir="ltr">
      <ScanBarcode />
      StockScan
    </strong>
  );
}
function Login({
  reset,
  error,
  done,
}: {
  reset: string;
  error: string;
  done: (user: User) => void;
}) {
  const [email, E] = useState(""),
    [password, P] = useState(""),
    [msg, M] = useState(""),
    [busy, T] = useState(false);
  async function run(forgot = false) {
    T(true);
    M("");
    try {
      const { error, data } = await api<User>(
        forgot ? "forgot" : reset ? "reset" : "login",
        forgot ? { email } : reset ? { reset, password } : { email, password },
      );
      if (error)
        M("تعذرت العملية. تحقق من البيانات والاتصال. " + error.message);
      else if (forgot) M("تحقق من بريدك لرابط استعادة الحساب");
      else if (data) done(data);
    } finally {
      T(false);
    }
  }
  return (
    <main className="login">
      <article>
        <Logo />
        <h1>{reset ? "تعيين كلمة مرور جديدة" : "تسجيل الدخول"}</h1>
        <p>إدارة مخزون الأحذية والجرد</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          {!reset && (
            <Field
              label="البريد الإلكتروني"
              type="email"
              required
              value={email}
              on={E}
            />
          )}
          <Field
            label="كلمة المرور"
            minLength={reset ? 12 : 1}
            type="password"
            required
            value={password}
            on={P}
          />
          <B type="submit" variant="default" disabled={busy}>
            {reset ? "حفظ" : "دخول"}
          </B>
          {!reset && (
            <B disabled={!email || busy} onClick={() => run(true)}>
              نسيت كلمة المرور؟
            </B>
          )}
        </form>
        {msg || error}
      </article>
    </main>
  );
}
function Workspace({ user }: { user: User }) {
  const sb = useClient(),
    [stores, S] = useState<{ name: string; id: string }[]>(),
    [id, I] = useState(""),
    [db, D] = useState<Snapshot>(),
    [page, G] = useState(0),
    [product, P] = useState<Product>(),
    [ids, L] = useState<string[]>([]),
    [code, C] = useState(""),
    [collapsed, H] = useState(false),
    [status, T] = useState(""),
    [sync, Y] = useState(""),
    [error, E] = useState(""),
    [retry, F] = useState<() => void>(),
    [busy, W] = useState(false);
  const lock = useRef(false),
    seq = useRef(0),
    [serial, J] = useState(0),
    [editRev, RV] = useState(-1);
  const refresh = useCallback(
    async (target: string, force = false) => {
      if (lock.current && !force) return;
      const n = ++seq.current;
      try {
        const { data: list, error } = await sb.stores();
        if (error) throw error;
        if (n !== seq.current) return;
        S(list);
        const store = list.find((x) => x.id === target) || list[0];
        if (!store) {
          D(undefined);
          I("");
          T("متصل");
          return true;
        }
        if (force || store.id !== db?.store.id || store.rev !== db?.store.rev) {
          const res = await sb.read(store.id);
          if (res.error || !res.data) throw res.error;
          if (n !== seq.current) return;
          if (target && target !== store.id) route(0);
          D(res.data);
          I(store.id);
        }
        Y(new Date().toLocaleTimeString("ar-EG"));
        T((old) => (old === "تم الحفظ" ? old : "متصل"));
        return true;
      } catch {
        T("انقطع الاتصال");
      }
    },
    [sb, db?.store.rev, db?.store.id],
  );
  useEffect(() => {
    refresh(id);
    const timer = setInterval(() => {
      if (!document.hidden) refresh(id);
    }, 4000);
    const focus = () => refresh(id);
    window.addEventListener("online", focus);
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(timer);

      window.removeEventListener("online", focus);
      window.removeEventListener("focus", focus);
    };
  }, [id, refresh, sb]);
  const editing = [4, 9, 10].includes(page);
  useEffect(() => {
    function stop(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    if (editing || busy || retry || !db)
      window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [editing, busy, retry, db]);
  function route(
    i: number,
    p?: Product,
    selected: string[] = [],
    barcode = "",
  ) {
    RV(db?.store.rev ?? -1);
    G(i);
    P(p);
    L(selected);
    C(barcode);
    J((x) => x + 1);
    E("");
    F(undefined);
    window.scrollTo(0, 0);
  }
  const leave = () =>
    !lock.current &&
    (!(editing || retry) ||
      confirm("مغادرة الصفحة وترك التغييرات غير المحفوظة؟"));
  const go: Nav = (...args) => {
    if (leave()) route(...args);
  };
  const commit: Commit = async (
    a,
    d,
    after,
    rev = db?.store.rev ?? -1,
    key = uid(),
  ) => {
    if (lock.current) return;
    lock.current = true;
    seq.current++;
    W(true);
    E("");
    F(undefined);
    T("جارٍ الحفظ");
    const target = rev === -1 ? key : id;
    try {
      const res = await sb.write({
        s: target,
        r: rev,
        k: key,
        a,
        d,
      });
      if (res.error) throw res.error;
      const refreshed = await refresh(a === "deleteStore" ? "" : target, true);
      lock.current = false;
      after?.();
      T(refreshed ? "تم الحفظ" : "انقطع الاتصال");
      setTimeout(() => T((old) => (old === "تم الحفظ" ? "متصل" : old)), 2800);
    } catch (e) {
      const m = (e as Error)?.message || "";
      T("تعذر الحفظ");
      E(
        m.includes("stale")
          ? "تغيّرت البيانات من جهاز آخر. راجع أحدث القيم ثم أعد فتح النموذج."
          : m.includes("unique_sku")
            ? "SKU مكرر، اختر رمزاً آخر"
            : m.includes("unique_option")
              ? "اللون والمقاس مكرران"
              : m.includes("variant in use")
                ? "المتغير مرتبط بجرد مفتوح أو به مخزون"
                : m.includes("unsafe undo")
                  ? "تم تعديل الكمية لاحقاً، تعذر التراجع"
                  : m.includes("export first")
                    ? "صدّر النسخة الحالية أولاً"
                    : "تعذر الحفظ • " + m,
      );
      if (m.includes("stale")) refresh(id, true);
      else if (!("code" in Object(e)) || !(e as { code: string }).code)
        F(() => () => commit(a, d, after, rev, key));
    } finally {
      lock.current = false;
      W(false);
    }
  };
  const common = { db: db!, go, commit },
    cfg = db?.store.settings,
    current = db?.products.find((x) => x.id === product?.id);
  const settings = (create: boolean) => (
    <Preferences
      key={serial}
      config={create ? undefined : cfg}
      user={user}
      save={(v: Config) =>
        commit("store", v, () => route(0), create ? -1 : editRev)
      }
      remove={() => commit("deleteStore", {}, () => route(0))}
      go={go}
    />
  );
  return (
    <div className={(collapsed ? "small " : "") + (cfg?.dark ? "dark" : "")}>
      {db && (
        <aside>
          <Logo />
          <B onClick={() => H(!collapsed)}>
            <PanelRight />
          </B>
        </aside>
      )}
      {db && (
        <nav>
          {icons.map((Icon, i) => (
            <button
              key={i}
              title={pages[i]}
              className={page === i ? "selected" : ""}
              onClick={() => go(i)}
            >
              <Icon />
              <span>{pages[i]}</span>
            </button>
          ))}
        </nav>
      )}
      <main className={!db ? "initial" : ""}>
        <header>
          {db ? (
            <>
              <div className="store">
                {cfg?.logo ? <PhotoView path={cfg.logo} /> : <Shop />}
                <select
                  aria-label="المتجر"
                  value={id}
                  onChange={(e) => {
                    if (leave()) {
                      const s = e.target.value;
                      route(0);
                      D(undefined);
                      I(s);
                    }
                  }}
                >
                  {stores?.map((x) => (
                    <option value={x.id} key={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
              <B aria-label="متجر جديد" onClick={() => go(10)}>
                <Plus />
              </B>
            </>
          ) : (
            <Logo />
          )}
          <small className="sync" title={sync}>
            {status}
          </small>
          <B aria-label="خروج" onClick={() => leave() && sb.logout()}>
            <LogOut />
          </B>
        </header>
        {error && (
          <div role="alert">
            {error} {retry && <B onClick={retry}>إعادة المحاولة</B>}{" "}
            <B
              onClick={() => {
                E("");
                F(undefined);
              }}
            >
              إغلاق
            </B>
          </div>
        )}
        {status === "انقطع الاتصال" && (
          <B onClick={() => refresh(id, true)}>إعادة الاتصال</B>
        )}
        <fieldset disabled={busy || !!retry} key={id + serial}>
          {!stores || (!db && stores.length) ? (
            "جارٍ تحميل البيانات…"
          ) : !db ? (
            settings(true)
          ) : (
            <>
              <div className="row heading">
                <h1>{pages[page]}</h1>
                {active(db) && (
                  <B onClick={() => go(5)}>
                    <i />
                    {active(db)?.name}
                  </B>
                )}
              </div>
              {page === 0 ? (
                <Dashboard {...common} sync={sync} />
              ) : page === 1 ? (
                <Catalog {...common} />
              ) : page === 2 ? (
                <Scanner
                  key={active(db)?.id || "direct"}
                  {...common}
                  initial={code}
                />
              ) : page === 3 ? (
                <HistoryPage {...common} />
              ) : page === 4 ? (
                settings(false)
              ) : page === 5 ? (
                <Sessions {...common} />
              ) : page === 6 ? (
                <ExportPage {...common} ids={ids} />
              ) : page === 7 ? (
                <Catalog {...common} incomplete />
              ) : page === 8 && current ? (
                <Details {...common} product={current} />
              ) : page === 9 ? (
                <Editor
                  {...common}
                  initial={product || blank()}
                  scan={code}
                  queue={ids}
                  done={route}
                />
              ) : page === 10 ? (
                settings(true)
              ) : (
                "المنتج غير متاح"
              )}
            </>
          )}
        </fieldset>
      </main>
    </div>
  );
}
