import { fileUrl } from "./client";
import { useState } from "react";
import type { Props } from "./App";
import { Button as B, Field, Select, upload, useClient } from "./ui";
import { check, total, date, title, requirements, Log } from "./model";
import {
  csv,
  download,
  shopify,
  internal,
  inventory,
  validation,
  duplicates,
} from "./formats";
export function ExportPage({ db, ids, commit, go }: Props & { ids: string[] }) {
  const sb = useClient(),
    cfg = db.store.settings,
    [format, F] = useState("Shopify"),
    [group, G] = useState(ids.length ? "selected" : "all"),
    [session, S] = useState(""),
    [location, L] = useState(cfg.location),
    [include, I] = useState(false),
    [msg, M] = useState(""),
    [busy, T] = useState(false),
    [allow, A] = useState(false);
  const json = format === "JSON",
    shop = format === "Shopify",
    stock = format === "Shopify Inventory";
  const ps = db.products.filter(
    (p) =>
      json ||
      (!p.archived &&
        (group === "all" ||
          (group === "selected" && ids.includes(p.id)) ||
          (group === "ready" && !check(p, cfg).missing.length) ||
          (group === "new" && !p.exported) ||
          (group === "changed" && p.exported && p.version !== p.exported) ||
          (group === "session" &&
            db.counts.some(
              (c) => c.product === p.id && c.session === session,
            )))),
  );
  const vs = ps.flatMap((p) => p.variants),
    all = db.products.flatMap((p) => p.variants);
  const dup = duplicates(all.flatMap((v) => v.codes)),
    skus = duplicates(all.map((v) => v.sku.trim().toLowerCase()));
  const shared = [...dup].filter((c) => vs.some((v) => v.codes.includes(c)));
  const errors = ps
    .map((p) => ({ p, issues: validation(p, cfg, skus) }))
    .filter((x) => x.issues.length);
  const rows = (urls: Record<string, string> = {}) =>
    shop
      ? shopify(ps, cfg, include ? new Set() : dup, urls)
      : stock
        ? inventory(ps, location)
        : internal(ps);
  const preview = rows(
    Object.fromEntries(
      ps.flatMap((p) => p.images.map((i) => [i.path, "رابط موقّع عند التنزيل"])),
    ),
  );
  async function run() {
    T(true);
    M("جارٍ تجهيز الملف…");
    try {
      const urls: Record<string, string> = {};
      if (shop) {
        const paths = ps.flatMap((p) => p.images.map((x) => x.path));
        for (let i = 0; i < paths.length; i += 50) {
          const { data, error } = await sb.links(paths.slice(i, i + 50));
          if (error) throw error;
          for (const x of data) {
            if (!x.path || !x.key) throw Error("تعذر إتاحة الصور");
            urls[x.path] = window.location.origin + "/api/image?key=" + x.key;
          }
        }
        if (paths.some((x) => !urls[x])) throw Error("روابط الصور غير مكتملة");
      }
      let blob: Blob,
        ext = "csv";
      if (json) {
        const logs: Log[] = [];
        for (let i = 0; ; i += 500) {
          const { data, error } = await sb.logs({
            store: db.store.id,
            offset: i,
            limit: 500,
          });
          if (error) throw error;
          logs.push(...data);
          if (data.length < 500) break;
        }
        blob = new Blob([JSON.stringify({ ...db, logs }, null, 2)], {
          type: "application/json",
        });
        ext = "json";
      } else if (format === "Excel") {
        const write = (await import("write-excel-file/browser")).default;
        blob = await write(
          preview.map((row) => row.map((value) => ({ value }))),
        ).toBlob();
        ext = "xlsx";
      } else blob = csv(rows(urls));
      const path = await upload(blob, ext);
      M("");
      await commit(
        "export",
        { kind: format, path, ids: ps.map((p) => p.id) },
        () => download(blob, format + "." + ext),
      );
    } catch (e) {
      M("تعذر التصدير " + (e as Error).message);
    } finally {
      T(false);
    }
  }
  return (
    <>
      <article>
        <h2>إعداد الملف</h2>
        <div className="fields">
          <Select
            label="الصيغة"
            value={format}
            on={F}
            options={["Shopify", "Shopify Inventory", "Excel", "CSV", "JSON"]}
          />
          {!json && (
            <Select
              label="المنتجات"
              value={group}
              on={G}
              options={[
                ["all", "الكل"],
                ["selected", "المحددة"],
                ["session", "حسب الجلسة"],
                ["ready", "المكتملة"],
                ["new", "لم تصدّر"],
                ["changed", "المعدلة"],
              ]}
            />
          )}
          {group === "session" && !json && (
            <Select
              label="الجلسة • كميات المخزون الحالية"
              value={session}
              on={S}
              options={[
                ["", "اختر"],
                ...db.sessions.map((s) => [s.id, s.name]),
              ]}
            />
          )}
          {stock && <Field label="الموقع في Shopify" value={location} on={L} />}
        </div>
        {json && (
          <p>
            نسخة لكل بيانات المتجر الحالية وسجل العمليات، تتضمن مسارات الصور
            والملفات دون محتواها.
          </p>
        )}
        {shop && (
          <p>
            المنتجات مسودات. روابط الصور الخاصة متاحة لحامل الرابط لمدة 30 يوماً.
            أعد التصدير بعد انتهاء المدة.{" "}
            {cfg.multi
              ? "صدّر الكميات بشكل منفصل."
              : "الكميات مضمّنة لموقع واحد."}
          </p>
        )}
        {stock && (
          <label className="row">
            <input
              type="checkbox"
              checked={allow}
              onChange={(e) => A(e.target.checked)}
            />
            أفهم أن الملف يستبدل الكميات في الموقع المحدد بلا مقارنة مع الرصيد
            الحالي في Shopify.
          </label>
        )}
        <strong>
          {ps.length} منتج • {vs.length} متغير • {total(vs)} زوج •{" "}
          {ps.filter((x) => !x.images.length).length} بدون صور
        </strong>
        {shop && !!shared.length && (
          <label className="row">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => I(e.target.checked)}
            />
            تضمين الرموز المشتركة بدلاً من استبعادها • {shared.join("، ")}
          </label>
        )}
        {(shop || stock) && !!errors.length && (
          <details open>
            <summary>تعذّر تصدير {errors.length} منتج</summary>
            {errors.map(({ p, issues }) => (
              <B key={p.id} onClick={() => go(9, p)}>
                {title(p)} •{" "}
                {issues
                  .map((k) => requirements[k as keyof typeof requirements] || k)
                  .join("، ")}
              </B>
            ))}
          </details>
        )}
        {!json && (
          <div className="scroll" dir="ltr">
            <table>
              <tbody>
                {preview.slice(0, 8).map((r, i) => (
                  <tr key={i}>
                    {r.map((x, j) => (
                      <td key={j}>{x}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <B
          variant="default"
          disabled={
            busy ||
            (!json && !ps.length) ||
            ((shop || stock) && !!errors.length) ||
            (stock && (!location.trim() || !allow))
          }
          onClick={run}
        >
          تصدير وتنزيل
        </B>
        {msg}
      </article>
      <article>
        <h2>سجل التصدير</h2>
        {!db.exports.length && "لا توجد ملفات بعد"}
        {db.exports.map((e) => (
          <details key={e.id}>
            <summary>
              {e.kind} • {date(e.stamp)} • {e.items.length} منتج •{" "}
              {e.items.reduce((a, x) => a + x.variants, 0)} متغير
            </summary>
            <B
              onClick={async () => {
                const res = await fetch(fileUrl(e.path));
                if (res.ok)
                  download(
                    await res.blob(),
                    e.kind +
                      "." +
                      ({ Excel: "xlsx", JSON: "json" }[e.kind] || "csv"),
                  );
                else alert("تعذر تنزيل الملف");
              }}
            >
              تنزيل الملف
            </B>
            {e.kind === "Shopify" && (
              <B
                disabled={e.items.some(
                  (i) =>
                    db.products.find((p) => p.id === i.product)?.version !==
                    i.version,
                )}
                onClick={() => {
                  if (confirm("تم الاستيراد بنجاح في Shopify؟"))
                    commit("upload", { ids: e.items.map((i) => i.product) });
                }}
              >
                تأكيد نجاح الرفع
              </B>
            )}
            {e.items.map((x) => (
              <small key={x.product}>
                {x.product} • v{x.version}
              </small>
            ))}
          </details>
        ))}
      </article>
    </>
  );
}
