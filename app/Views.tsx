import { useState, useEffect } from "react";
import {
  ScanBarcode,
  Plus,
  ClipboardList,
  FileOutput,
  Search,
  LayoutGrid,
  List,
  Boxes,
  Footprints,
  Layers,
  Wallet,
  ArrowLeft,
  ClipboardCheck,
} from "lucide-react";
import { Button as B, Field, PhotoView, Select, useClient } from "./ui";
import type { Props } from "./App";
import {
  Snapshot,
  Product,
  Log,
  total,
  check,
  amount,
  requirements,
  active,
  date,
  title,
  blank,
  variant,
  duplicate,
  uniq,
  findV,
  uid,
} from "./model";
import { download, csv } from "./formats";
const flat = (ps: Product[]) => ps.flatMap((p) => p.variants);
const today = (stamp: string) => new Date(stamp).toLocaleDateString("sv-SE");
function Row({ p, open }: { p: Product; open: () => void }) {
  return (
    <button className="item" onClick={open}>
      <PhotoView path={p.images[0]?.path} />
      <span>
        <b>{title(p)}</b>
        <small>
          {p.brand} {p.model}
        </small>
      </span>
      <strong>{total(p.variants)} زوج</strong>
      <ArrowLeft />
    </button>
  );
}
export function Dashboard({ db, go, sync }: Props & { sync: string }) {
  const c = db.store.settings,
    ps = db.products.filter((p) => !p.archived),
    vs = flat(ps),
    missing = ps.filter((p) => check(p, c).missing.length),
    session = active(db);
  const [count, N] = useState<number>(),
    sb = useClient();
  useEffect(() => {
    let live = true;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    async function run() {
      let n = 0;
      for (let i = 0; ; i += 500) {
        const { data } = await sb.logs({
          store: db.store.id,
          counts: true,
          start: start.toISOString(),
          limit: 500,
          offset: i,
        });
        if (!live || !data) return;
        n += data.reduce((a, l) => a + l.delta, 0);
        if (data.length < 500) break;
      }
      N(n);
    }
    run();
    return () => {
      live = false;
    };
  }, [db, sb]);
  const cards = [
    ["إجمالي الموديلات", ps.length],
    ["إجمالي الأزواج", total(vs)],
    ["الألوان والمقاسات", vs.length],
    ["جرد اليوم", count ?? "…"],
    [
      "قيمة البيع",
      ps.reduce((a, p) => a + amount(p, "price"), 0).toFixed(2) +
        " " +
        c.currency,
    ],
    [
      "تكلفة المخزون",
      ps.reduce((a, p) => a + amount(p, "cost"), 0).toFixed(2) +
        " " +
        c.currency,
    ],
    ["غير مكتملة", missing.length],
    ["جاهزة للتصدير", ps.length - missing.length],
    ["مرفوعة على Shopify", ps.filter((p) => p.uploaded === p.version).length],
  ];
  return (
    <>
      <section className="hero">
        <div>
          <small>{c.name} / نظرة عامة</small>
          <h2>{session ? session.name : "جرد المخزون"}</h2>
          <p>
            {session
              ? "قيد الجرد • " +
                total(db.counts.filter((x) => x.session === session.id)) +
                " زوج"
              : "لا توجد جلسة نشطة"}
          </p>
        </div>
        <B variant="success" onClick={() => go(2)}>
          <ScanBarcode /> مسح باركود
        </B>
      </section>
      <div className="actions">
        <B onClick={() => go(9, { ...blank(), variants: [variant(c.system)] })}>
          <Plus />
          إضافة منتج يدوي
        </B>
        <B onClick={() => go(5)}>
          <ClipboardList />
          {session ? "مراجعة الجلسة" : "بدء جلسة جرد"}
        </B>
        <B onClick={() => go(6)}>
          <FileOutput />
          تصدير إلى Shopify
        </B>
        <B onClick={() => go(7)}>
          <ClipboardCheck />
          استكمال البيانات
        </B>
      </div>
      <div className="stats">
        {cards.map(([l, n], i) => {
          const Icon = [
            Boxes,
            Footprints,
            Layers,
            ScanBarcode,
            Wallet,
            Wallet,
            ClipboardList,
            ClipboardCheck,
            FileOutput,
          ][i];
          return (
            <article key={l}>
              <Icon />
              <small>{l}</small>
              <strong dir="ltr">{n.toLocaleString("en-US")}</strong>
            </article>
          );
        })}
      </div>
      <div className="split">
        <article>
          <h2>آخر المنتجات الممسوحة</h2>
          {uniq(db.logs.filter((x) => x.kind === "مسح").map((x) => x.product))
            .slice(0, 4)
            .map((id) => {
              const p = ps.find((x) => x.id === id);
              return p && <Row key={id} p={p} open={() => go(8, p)} />;
            })}
          {!db.logs.some((x) => x.kind === "مسح") && (
            <p>لا توجد عمليات مسح حديثة</p>
          )}
        </article>
        <article>
          <h2>أحدث العمليات</h2>
          <Logs logs={db.logs.slice(0, 4)} db={db} />
        </article>
        <article>
          <h2>منتجات تحتاج إلى استكمال</h2>
          {missing.slice(0, 4).map((p) => (
            <Row key={p.id} p={p} open={() => go(9, p)} />
          ))}
          {!missing.length && "لا توجد منتجات ناقصة"}
        </article>
      </div>
      <small>آخر مزامنة ناجحة {sync}</small>
    </>
  );
}
export function Catalog({
  db,
  go,
  commit,
  incomplete = false,
}: Props & { incomplete?: boolean }) {
  const [q, Q] = useState(""),
    [filters, F] = useState<Record<string, string>>({}),
    [sort, S] = useState("الأحدث"),
    [table, T] = useState(false),
    [page, N] = useState(0),
    [ids, I] = useState<string[]>([]);
  const ps = db.products,
    c = db.store.settings,
    vs = flat(ps),
    f = filters;
  const list = ps
    .filter((p) => {
      const s = check(p, c),
        v = p.variants;
      return (
        !!p.archived === (f.state === "الأرشيف") &&
        (!incomplete || s.missing.length) &&
        [
          p.name,
          p.brand,
          p.model,
          p.internal,
          ...v.flatMap((x) => [x.color, x.size, x.sku, ...x.codes]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()) &&
        (["brand", "category", "gender"] as const).every(
          (k) => !f[k] || f[k] === p[k],
        ) &&
        ((!f.color && !f.size && !f.min && !f.max) ||
          v.some(
            (x) =>
              (!f.size || x.size === f.size) &&
              (!f.color || x.color === f.color) &&
              (!f.min || +(x.price || p.price) >= +f.min) &&
              (!f.max || +(x.price || p.price) <= +f.max),
          )) &&
        (!f.session ||
          db.counts.some(
            (x) => x.session === f.session && x.product === p.id,
          )) &&
        (!f.state ||
          f.state === "الأرشيف" ||
          s.status === f.state ||
          (
            {
              "دون صور": !p.images.length,
              "دون سعر": !p.price && (!v.length || v.some((x) => !x.price)),
              "دون باركود": !v.length || v.some((x) => !x.codes.length),
              "نفد المخزون": !total(v),
              "غير مكتمل": s.missing.length > 0,
            } as Record<string, boolean>
          )[f.state])
      );
    })
    .sort((a, b) =>
      sort === "الاسم"
        ? title(a).localeCompare(title(b))
        : sort === "الكمية"
          ? total(b.variants) - total(a.variants)
          : sort === "السعر"
            ? +a.price - +b.price
            : 0,
    );
  const set = (k: string, x: string) => {
    F({ ...f, [k]: x });
    N(0);
  };
  const pick = (k: string, l: string, x: string[]) => (
    <Select
      label={l}
      value={f[k] || ""}
      on={(v) => set(k, v)}
      options={[["", "الكل"], ...uniq(x)]}
    />
  );
  const bulk = (patch: object) => commit("bulk", { ids, patch }, () => I([]));
  return (
    <>
      <article>
        <div className="row">
          <Search />
          <input
            placeholder="اسم، باركود، SKU أو مقاس"
            value={q}
            onChange={(e) => {
              Q(e.target.value);
              N(0);
            }}
          />
          <B onClick={() => T(!table)}>{table ? <LayoutGrid /> : <List />}</B>
          <B variant="default" onClick={() => go(9, blank())}>
            <Plus />
            منتج
          </B>
        </div>
        <details>
          <summary>التصفية والترتيب • {list.length}</summary>
          <div className="fields">
            <Select
              label="ترتيب"
              value={sort}
              on={S}
              options={["الأحدث", "الاسم", "الكمية", "السعر"]}
            />
            {pick(
              "brand",
              "الماركة",
              ps.map((p) => p.brand),
            )}
            {pick(
              "category",
              "التصنيف",
              ps.map((p) => p.category),
            )}
            {pick(
              "gender",
              "الفئة",
              ps.map((p) => p.gender),
            )}
            {pick(
              "color",
              "اللون",
              vs.map((v) => v.color),
            )}
            {pick(
              "size",
              "المقاس",
              vs.map((v) => v.size),
            )}
            {pick("state", "الحالة", [
              "دون صور",
              "دون سعر",
              "دون باركود",
              "غير مكتمل",
              "جاهز للتصدير",
              "تم التصدير",
              "تم الرفع على Shopify",
              "تم التعديل بعد التصدير",
              "نفد المخزون",
              "الأرشيف",
            ])}
            <Select
              label="الجلسة"
              value={f.session || ""}
              options={sessionOptions(db)}
              on={(x) => set("session", x)}
            />
            {["min", "max"].map((k, i) => (
              <Field
                key={k}
                label={i ? "إلى سعر" : "من سعر"}
                value={f[k] || ""}
                on={(v) => set(k, v)}
                type="number"
              />
            ))}
          </div>
          <B
            onClick={() => {
              F({});
              Q("");
              N(0);
            }}
          >
            مسح التصفية
          </B>
        </details>
        <div className="row">
          <B onClick={() => I(ids.length ? [] : list.map((p) => p.id))}>
            {ids.length ? "إلغاء التحديد " + ids.length : "تحديد الكل"}
          </B>
          {!!ids.length && (
            <>
              <B onClick={() => go(6, undefined, ids)}>تصدير</B>
              {["brand", "category"].map((k, i) => (
                <B
                  key={k}
                  onClick={() => {
                    const v = prompt("القيمة الجديدة");
                    if (v) bulk({ [k]: v });
                  }}
                >
                  {i ? "تغيير التصنيف" : "تغيير الماركة"}
                </B>
              ))}
              <B
                onClick={() => {
                  if (confirm("تأكيد نجاح استيراد النسخ الحالية في Shopify؟"))
                    commit("upload", { ids });
                }}
              >
                تأكيد الرفع
              </B>
            </>
          )}
        </div>
      </article>
      <div className={table ? "tableList" : "gridCards"}>
        {list.slice(page * 24, page * 24 + 24).map((p) => {
          const s = check(p, c);
          return (
            <article key={p.id}>
              <label className="row">
                <input
                  type="checkbox"
                  checked={ids.includes(p.id)}
                  onChange={(e) =>
                    I(
                      e.target.checked
                        ? [...ids, p.id]
                        : ids.filter((x) => x !== p.id),
                    )
                  }
                />
                {s.status} • {s.percent}%
              </label>
              <Row p={p} open={() => go(8, p)} />
              <p>
                {p.price || "—"} {c.currency} •{" "}
                {uniq(p.variants.map((v) => v.color)).join("، ")} •{" "}
                {uniq(p.variants.map((v) => v.size)).join(" / ")}
              </p>
              <small>
                {s.missing
                  .map((k) => requirements[k as keyof typeof requirements])
                  .join(" • ")}
              </small>
              <B
                onClick={() =>
                  go(
                    9,
                    p,
                    incomplete
                      ? list
                          .slice(list.indexOf(p) + 1)
                          .map((x) => x.id)
                          .concat("end")
                      : [],
                  )
                }
              >
                تعديل
              </B>
            </article>
          );
        })}
      </div>
      {!list.length && <article>لا توجد منتجات مطابقة</article>}
      <div className="row">
        <B disabled={!page} onClick={() => N(page - 1)}>
          السابق
        </B>
        {page + 1}
        <B
          disabled={(page + 1) * 24 >= list.length}
          onClick={() => N(page + 1)}
        >
          التالي
        </B>
      </div>
    </>
  );
}
export function Details({
  db,
  go,
  commit,
  product: p,
}: Props & { product: Product }) {
  const vs = p.variants,
    sizes = uniq(vs.map((x) => x.system + " " + x.size)),
    cfg = db.store.settings;
  return (
    <>
      <article>
        <h2>
          {title(p)} • {check(p, cfg).status}
        </h2>
        <div className="gallery">
          {p.images.map((i) => (
            <PhotoView key={i.path} path={i.path} />
          ))}
        </div>
        <p>
          {[
            p.brand,
            p.model,
            p.factory,
            p.internal,
            p.category,
            p.gender,
            p.description,
            p.notes,
          ]
            .filter(Boolean)
            .join(" • ")}
        </p>
        <p>
          البيع {p.price} • التكلفة {p.cost} • القيمة{" "}
          {amount(p, "price").toFixed(2)} {cfg.currency}
        </p>
        <div className="row">
          <B variant="default" onClick={() => go(9, p)}>
            تعديل وإضافة صور ومقاسات
          </B>
          <B
            onClick={() => {
              const v = variant(cfg.system);
              go(9, { ...p, variants: [...p.variants, v] });
            }}
          >
            متغير جديد
          </B>
          <B onClick={() => go(9, duplicate(p))}>نسخ</B>
          <B onClick={() => go(6, undefined, [p.id])}>تصدير</B>
          <B
            onClick={() =>
              commit(
                "archive",
                { ids: [p.id], patch: { archived: !p.archived } },
                () => go(1),
              )
            }
          >
            {p.archived ? "استرجاع" : "أرشفة"}
          </B>
          <B
            variant="destructive"
            onClick={() => {
              if (confirm("حذف المنتج من المخزون؟"))
                commit("delete", { ids: [p.id] }, () => go(1));
            }}
          >
            حذف
          </B>
        </div>
      </article>
      <article className="scroll">
        <h2>تعديل المخزون الأساسي</h2>
        <table>
          <thead>
            <tr>
              <th>اللون</th>
              {sizes.map((x) => (
                <th key={x}>{x}</th>
              ))}
              <th>المجموع</th>
            </tr>
          </thead>
          <tbody>
            {uniq(vs.map((v) => v.color || "—")).map((color) => {
              const row = vs.filter((v) => (v.color || "—") === color);
              return (
                <tr key={color}>
                  <th>{color}</th>
                  {sizes.map((size) => {
                    const v = row.find((x) => x.system + " " + x.size === size);
                    return (
                      <td key={size}>
                        {v && (
                          <B
                            onClick={() => {
                              const x = prompt(
                                v.sku +
                                  " • " +
                                  v.codes.join(", ") +
                                  " • الكمية الجديدة",
                                String(v.qty),
                              );
                              if (x && /^\d+$/.test(x))
                                commit("save", {
                                  ...p,
                                  shared: true,
                                  variants: vs.map((y) =>
                                    y === v ? { ...v, qty: +x } : y,
                                  ),
                                });
                            }}
                          >
                            {v.qty}
                          </B>
                        )}
                      </td>
                    );
                  })}
                  <td>{total(row)}</td>
                </tr>
              );
            })}
            <tr>
              <th>الإجمالي</th>
              {sizes.map((x) => (
                <td key={x}>
                  {total(vs.filter((v) => v.system + " " + v.size === x))}
                </td>
              ))}
              <td>{total(vs)}</td>
            </tr>
          </tbody>
        </table>
        {vs.map((v) => (
          <p key={v.id}>
            {v.color} {v.size} • <bdi>{v.sku}</bdi> • {v.codes.join(" / ")} •{" "}
            {v.price || p.price}
          </p>
        ))}
      </article>
      <HistoryPage db={db} go={go} commit={commit} product={p.id} />
    </>
  );
}
function sessionOptions(db: Snapshot) {
  return [["", "الكل"], ...db.sessions.map((x) => [x.id, x.name])];
}
function Logs({
  logs,
  db,
  undo,
}: {
  logs: Log[];
  db: Snapshot;
  undo?: (id: number) => void;
}) {
  return (
    <>
      {!logs.length && "لا توجد عمليات"}
      {logs.map((l) => (
        <div className="log" key={l.id}>
          <strong>
            {(
              {
                export: "تصدير",
                delete: "حذف",
                archive: "أرشفة",
                bulk: "تعديل جماعي",
                upload: "تأكيد الرفع",
              } as Record<string, string>
            )[l.kind] || l.kind}
          </strong>{" "}
          {l.snapshot?.name ||
            db.products.find((p) => p.id === l.product)?.name}{" "}
          {l.snapshot?.color} {l.snapshot?.size} {l.barcode}{" "}
          {l.next != null && (
            <bdi>
              {l.prev} → {l.next}
            </bdi>
          )}
          <small>
            {date(l.stamp)} •{" "}
            {db.sessions.find((x) => x.id === l.session)?.name} {l.notes}
          </small>
          {undo &&
            ["مسح", "إضافة"].includes(l.kind) &&
            !logs.some((x) => x.reversal === l.id) && (
              <B onClick={() => undo(l.id)}>تراجع</B>
            )}
        </div>
      ))}
    </>
  );
}
export function HistoryPage({
  db,
  commit,
  product = "",
}: Props & { product?: string }) {
  const sb = useClient(),
    [pid, P] = useState(product),
    [sid, S] = useState(""),
    [day, D] = useState(""),
    [page, N] = useState(0),
    [logs, L] = useState<Log[]>(),
    [error, E] = useState("");
  useEffect(() => {
    let live = true;
    let from: string | undefined, to: string | undefined;
    if (day) {
      const start = new Date(day + "T00:00:00"),
        end = new Date(start);
      end.setDate(start.getDate() + 1);
      from = start.toISOString();
      to = end.toISOString();
    }
    sb.logs({
      store: db.store.id,
      product: pid || undefined,
      session: sid || undefined,
      desc: true,
      start: from,
      end: to,
      offset: page * 50,
      limit: 50,
    }).then(({ data, error }) => {
      if (live) {
        E(error?.message || "");
        L(data || []);
      }
    });
    return () => {
      live = false;
    };
  }, [db, day, pid, sid, page, sb]);
  return (
    <article>
      <h2>سجل العمليات</h2>
      <div className="fields">
        {!product && (
          <Select
            label="المنتج"
            value={pid}
            on={(x) => {
              P(x);
              N(0);
            }}
            options={[
              ["", "الكل"],
              ...db.products.map((p) => [p.id, title(p)]),
            ]}
          />
        )}
        <Select
          label="الجلسة"
          value={sid}
          on={(x) => {
            S(x);
            N(0);
          }}
          options={sessionOptions(db)}
        />
        <Field
          label="التاريخ"
          type="date"
          value={day}
          on={(x) => {
            D(x);
            N(0);
          }}
        />
      </div>
      {error ||
        (!logs ? (
          "جارٍ التحميل…"
        ) : (
          <Logs
            db={db}
            logs={logs}
            undo={(id) => commit("undo", { transaction: id })}
          />
        ))}
      <B disabled={!page} onClick={() => N(page - 1)}>
        السابق
      </B>
      <B disabled={logs?.length !== 50} onClick={() => N(page + 1)}>
        التالي
      </B>
    </article>
  );
}
export function Sessions({ db, go, commit }: Props) {
  const [name, A] = useState(""),
    [location, L] = useState(""),
    [notes, N] = useState(""),
    [additive, T] = useState(false);
  return (
    <>
      {!active(db) && (
        <article>
          <h2>جلسة جديدة</h2>
          <div className="fields">
            <Field label="الاسم" value={name} on={A} />
            <Field label="الموقع" value={location} on={L} />
            <Field label="ملاحظات" value={notes} on={N} />
          </div>
          <Select
            label="نوع الجرد"
            value={additive ? "add" : "full"}
            on={(x) => T(x === "add")}
            options={[
              ["full", "جرد كامل • استبدال كميات المتغيرات المعدودة فقط"],
              ["add", "إضافة إلى المخزون الحالي"],
            ]}
          />
          <B
            variant="default"
            disabled={!name.trim()}
            onClick={() =>
              commit(
                "start",
                { id: uid(), name, location, notes, additive },
                () => go(2),
              )
            }
          >
            بدء الجرد
          </B>
        </article>
      )}
      {db.sessions.map((s) => {
        const counts = db.counts.filter((x) => x.session === s.id),
          open = s.status === "active";
        const rows = counts.map((x) => {
          const v = x.snapshot,
            old = findV(db, x.variant)?.qty || 0;
          return [
            v.name,
            v.color,
            v.size,
            v.sku,
            x.qty,
            ...(s.status === "done"
              ? []
              : [
                  old,
                  s.additive ? old + x.qty : x.qty,
                  s.additive ? x.qty : x.qty - old,
                ]),
          ];
        });
        const data = [
          [
            "الموديل",
            "اللون",
            "المقاس",
            "SKU",
            "العد",
            ...(s.status === "done" ? [] : ["الحالي", "الجديد", "الفرق"]),
          ],
          ...rows,
        ];
        return (
          <article key={s.id}>
            <h2>
              {s.name} •{" "}
              {
                { active: "قيد الجرد", paused: "متوقفة مؤقتاً", done: "مكتملة" }[
                  s.status
                ]
              }
            </h2>
            <p>
              {s.additive ? "إضافي" : "كامل"} • {s.location} {s.notes} •{" "}
              {date(s.started)} {s.ended && date(s.ended)}
            </p>
            <strong>
              {total(counts)} زوج • {uniq(counts.map((x) => x.product)).length}{" "}
              موديل • {counts.length} متغير
            </strong>
            <details>
              <summary>مراجعة الكميات والفروقات</summary>
              <div className="scroll">
                <table>
                  <tbody>
                    {data.map((row, i) => (
                      <tr key={i}>
                        {row.map((x, j) => (
                          <td key={j}>{x}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {open && (
                <B
                  variant="success"
                  disabled={!counts.length}
                  onClick={() => {
                    if (
                      confirm(
                        s.additive
                          ? "إضافة الكميات المعدودة إلى المخزون؟"
                          : "استبدال كميات المتغيرات المعدودة فقط؟",
                      )
                    )
                      commit("finish", { session: s.id });
                  }}
                >
                  تأكيد التسوية وإنهاء الجلسة
                </B>
              )}
            </details>
            <div className="row">
              {open ? (
                <>
                  <B onClick={() => go(2)}>المسح</B>
                  <B onClick={() => commit("pause", { session: s.id })}>
                    إيقاف مؤقت
                  </B>
                </>
              ) : (
                s.status === "paused" &&
                !active(db) && (
                  <B onClick={() => commit("resume", { session: s.id })}>
                    استئناف
                  </B>
                )
              )}
              <B onClick={() => download(csv(data), "session.csv")}>
                تنزيل العد CSV
              </B>
            </div>
          </article>
        );
      })}
    </>
  );
}
