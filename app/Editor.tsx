import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { User } from "./client";
import { ScanBarcode, Plus, Minus, Trash2 } from "lucide-react";
import type { Nav, Props } from "./App";
import {
  Button as B,
  PhotoView,
  Uploader,
  Select,
  Field,
  useClient,
} from "./ui";
import {
  Config,
  Product,
  Variant,
  defaults,
  brandOptions,
  requirements,
  amount,
  sku,
  split,
  uniq,
  variant,
  total,
  active,
  check,
  uid,
} from "./model";
import { Camera } from "./Scanner";
export function Preferences({
  config,
  user,
  save,
  remove,
  go,
}: {
  config?: Config;
  user: User;
  save: (v: Config) => void;
  remove: () => void;
  go: Nav;
}) {
  const [names, changeNames] = useState(() => brandOptions(config || defaults));
  const cleaned = names.map((x) => x.trim()).filter(Boolean);
  const invalid =
    !cleaned.length ||
    cleaned.some((x) => /[,،]/.test(x)) ||
    new Set(cleaned.map((x) => x.toLowerCase())).size !== cleaned.length;
  const [v, V] = useState(config || defaults),
    sb = useClient();
  const fields = (labels: Partial<Record<keyof Config, string>>) => (
    <div className="fields">
      {Object.entries(labels).map(([k, label]) => (
        <Field
          key={k}
          label={label}
          value={String(v[k as keyof Config])}
          on={(x) => V({ ...v, [k]: x })}
        />
      ))}
    </div>
  );
  return (
    <>
      <article>
        <h2>{config ? "بيانات المتجر" : "إنشاء متجر"}</h2>
        {fields({
          name: "اسم المتجر",
          owner: "المالك",
          phone: "الهاتف",
          address: "العنوان",
          currency: "العملة",
        })}
        <PhotoView path={v.logo} />
        <Uploader
          quality={v.quality}
          on={(paths) => V((x) => ({ ...x, logo: paths[0] }))}
        />
      </article>
      {config && (
        <>
          <article>
            <h2>الحساب</h2>
            <p>{user.email}</p>
            <B
              onClick={async () => {
                const name = prompt("الاسم", user.user_metadata.name || "");
                if (name) {
                  const res = await sb.profile(name);
                  alert(res.error?.message || "تم الحفظ");
                }
              }}
            >
              {user.user_metadata.name || "تعديل الاسم"}
            </B>{" "}
            <B onClick={() => go(10)}>متجر جديد</B>{" "}
            <B onClick={() => go(6)}>النسخ الاحتياطي والتصدير</B>
          </article>
          <article>
            <h2>الماركات</h2>
            <p>
              عدّل الأسماء أو أضف ماركة، ثم اضغط «حفظ المتجر». المنتجات السابقة
              تحتفظ بأسمائها.
            </p>
            {names.map((name, i) => (
              <div className="row" key={i}>
                <input
                  aria-label={"ماركة " + (i + 1)}
                  value={name}
                  dir="auto"
                  placeholder="اسم الماركة"
                  maxLength={120}
                  onChange={(e) =>
                    changeNames(
                      names.map((x, j) => (j === i ? e.target.value : x)),
                    )
                  }
                />
                <B
                  aria-label={"حذف " + name}
                  variant="destructive"
                  onClick={() => changeNames(names.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </B>
              </div>
            ))}
            <B onClick={() => changeNames([...names, ""])}>
              <Plus /> إضافة ماركة
            </B>
            {invalid && (
              <p role="alert">
                أدخل ماركة واحدة على الأقل، بدون تكرار أو فواصل.
              </p>
            )}
          </article>
          <article>
            <h2>المقاسات والأصناف</h2>
            <p>
              افصل القيم بفواصل. متغيرات SKU المتاحة{" "}
              <bdi>{"{model} {color} {size} {id}"}</bdi>
            </p>
            {fields({
              men: "رجالي",
              women: "نسائي",
              kids: "أطفال",
              prefix: "بادئة SKU",
              format: "صيغة SKU",

              colors: "الألوان",
              categories: "التصنيفات",
              location: "اسم موقع Shopify بالضبط",
            })}
            <Field
              label="جودة ضغط الصور"
              type="range"
              min={40}
              max={98}
              value={v.quality}
              on={(x) => V({ ...v, quality: +x })}
            />
          </article>
          <article>
            <h2>تفضيلات الجرد</h2>
            {Object.entries({
              dark: "الوضع الليلي",
              sound: "صوت المسح",
              vibrate: "الاهتزاز",
              back: "العودة للكاميرا تلقائياً",
              auto: "تسجيل زوج تلقائياً للرمز الفريد بعد التحقق من نظام المتجر",
              multi: "عدة مواقع في Shopify • فصل الكميات",
            }).map(([k, label]) => (
              <label className="row" key={k}>
                <input
                  type="checkbox"
                  checked={!!v[k as keyof Config]}
                  onChange={(e) => V({ ...v, [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </article>
          <article>
            <h2>حقول التصدير المطلوبة</h2>
            <div className="row">
              {Object.entries(requirements)
                .slice(4)
                .map(([k, label]) => (
                  <label className="row" key={k}>
                    <input
                      type="checkbox"
                      checked={v.required.includes(k)}
                      onChange={(e) =>
                        V({
                          ...v,
                          required: e.target.checked
                            ? [...v.required, k]
                            : v.required.filter((x) => x !== k),
                        })
                      }
                    />
                    {label}
                  </label>
                ))}
            </div>
          </article>
          <B
            variant="destructive"
            onClick={() => {
              if (confirm("حذف المتجر وإخفاء كل بياناته؟")) remove();
            }}
          >
            حذف المتجر
          </B>
        </>
      )}
      <footer>
        <B
          variant="default"
          disabled={
            invalid || !v.name.trim() || !v.currency.trim() || !v.format.trim()
          }
          onClick={() => {
            if (!document.querySelector("progress"))
              save({ ...v, brands: cleaned.join(","), customBrands: true });
            else alert("انتظر اكتمال رفع الصور");
          }}
        >
          حفظ المتجر
        </B>
      </footer>
    </>
  );
}
const money = z.string().regex(/^(?:\d{1,12}(?:\.\d{1,2})?)?$/);
const schema = z.object({
  price: money,
  cost: money,
  compare: money,
  variants: z.array(
    z.object({
      price: money,
      cost: money,
      qty: z.number().int().min(0).max(2147483647),
      sku: z.string().trim().min(1),
    }),
  ),
});
export function Editor({
  db,
  commit,
  initial,
  scan,
  queue,
  done,
}: Props & { initial: Product; scan: string; queue: string[]; done: Nav }) {
  const cfg = db.store.settings,
    quick = !!scan;
  const [rev] = useState(db.store.rev),
    [p, P] = useState(initial),
    [camera, C] = useState(""),
    [msg, M] = useState(""),
    [shared, S] = useState(false);
  const { register, watch, getValues } = useForm<Product>({
    defaultValues: initial,
  });
  const vs = p.variants,
    products = db.products,
    session = active(db);
  const set = (id: string, patch: Partial<Variant>) =>
    P((old) => ({
      ...old,
      variants: old.variants.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    }));
  const add = (list: Variant[]) => P({ ...p, variants: [...vs, ...list] });
  const known = products.flatMap((x) => x.variants),
    other = products.filter((x) => x.id !== p.id).flatMap((x) => x.variants);
  const fields = (labels: Partial<Record<keyof Product, string>>) => (
    <div className="fields">
      {Object.entries(labels).map(([k, l]) => (
        <label key={k}>
          {l}
          <input
            dir="auto"
            inputMode={
              ["price", "cost", "compare"].includes(k) ? "decimal" : "text"
            }
            list={k + "List"}
            {...register(k as keyof Product)}
          />
        </label>
      ))}
    </div>
  );
  const model = {
    ...p,
    model: watch("model"),
    internal: watch("internal"),
    price: watch("price"),
    cost: watch("cost"),
  };
  const price = Number(model.price),
    profit = price - Number(model.cost);
  const codes = [...vs, ...other].flatMap((v) => v.codes),
    conflicts = uniq(
      vs
        .flatMap((v) => v.codes)
        .filter((c) => codes.indexOf(c) !== codes.lastIndexOf(c)),
    );
  const colors = uniq(vs.map((x) => x.color)),
    next = queue.find((id) =>
      products.some((x) => x.id === id && check(x, cfg).missing.length),
    );
  function save(advance = false) {
    if (document.querySelector("progress")) return M("انتظر اكتمال رفع الصور");
    if (
      initial.version &&
      db.products.find((x) => x.id === p.id)?.version !== initial.version
    )
      return M("عُدّل المنتج على جهاز آخر. أعد فتحه قبل الحفظ.");
    const data = {
      ...initial,
      ...getValues(),
      variants: vs.map((v) => ({
        ...v,
        codes: uniq(v.codes.map((x) => x.trim())),
        sku: (v.sku || sku(model, v, cfg)).trim(),
      })),
      images: p.images,
      shared,
    };
    if (!schema.safeParse(data).success)
      return M(
        "تحقق من الكميات والأسعار. استخدم رقماً موجباً أو صفراً وبحد أقصى منزلتين للأسعار.",
      );
    const keys = [...data.variants, ...other].map((x) =>
      x.sku.trim().toLowerCase(),
    );
    if (new Set(keys).size !== keys.length)
      return M("SKU مكرر • عدّل الرمز يدوياً");
    if (conflicts.length && !shared)
      return M("راجع الباركود المشترك ووافق على الربط");
    commit(
      "save",
      data,
      () => {
        if (scan) done(2, undefined, [], scan);
        else if (advance && next)
          done(
            9,
            products.find((x) => x.id === next),
            queue.slice(queue.indexOf(next) + 1),
          );
        else done(advance ? 7 : 8, data);
      },
      db.products.find((x) => x.id === p.id)?.version === initial.version ||
        !initial.version
        ? db.store.rev
        : rev,
    );
  }
  return (
    <>
      {Object.entries({
        category: uniq([
          ...split(cfg.categories),
          ...products.map((x) => x.category),
        ]),
        color: uniq([...known.map((v) => v.color), ...split(cfg.colors)]),
        size: uniq([
          ...known.map((v) => v.size),
          ...split(cfg.men + "," + cfg.women + "," + cfg.kids),
        ]),
      }).map(([k, list]) => (
        <datalist id={k + "List"} key={k}>
          {list.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </datalist>
      ))}
      <article>
        <h2>بيانات الموديل</h2>
        <label>
          الماركة
          <select {...register("brand")}>
            <option value="">اختر الماركة</option>
            {brandOptions(cfg, initial.brand).map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        {fields({ name: "اسم المنتج", model: "رقم الموديل" })}
        <details open={!quick}>
          <summary>التصنيف والتسعير</summary>
          {fields({
            category: "التصنيف",
            description: "الوصف",
          })}
          <label>
            الفئة
            <select {...register("gender")}>
              {["", "رجالي", "نسائي", "أطفال", "للجنسين"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {fields({
            price: "سعر البيع • " + cfg.currency,
            cost: "التكلفة",
            compare: "السعر قبل الخصم",
          })}
          <p>
            ربح الزوج {profit.toFixed(2)} • الهامش{" "}
            {price ? ((100 * profit) / price).toFixed(1) : 0}% • القيمة{" "}
            {amount(model, "price").toFixed(2)} • التكلفة{" "}
            {amount(model, "cost").toFixed(2)}
          </p>
        </details>
      </article>
      <article>
        <h2>صور المنتج</h2>
        <Uploader
          quality={cfg.quality}
          on={(paths) =>
            P((x) => ({
              ...x,
              images: [
                ...x.images,
                ...paths.map((path) => ({ path, color: "" })),
              ],
            }))
          }
        />
        <div className="gridCards">
          {p.images.map((im, i) => (
            <div key={im.path}>
              <PhotoView path={im.path} />
              <Select
                label={i ? "اللون" : "الرئيسية"}
                value={im.color}
                options={["", ...colors]}
                on={(color) =>
                  P({
                    ...p,
                    images: p.images.map((x) =>
                      x === im ? { ...x, color } : x,
                    ),
                  })
                }
              />
              <B
                disabled={!i}
                onClick={() => {
                  const a = [...p.images];
                  a.splice(i, 1);
                  a.splice(i - 1, 0, im);
                  P({ ...p, images: a });
                }}
              >
                تقديم
              </B>
              <B
                onClick={() =>
                  P({ ...p, images: [im, ...p.images.filter((x) => x !== im)] })
                }
              >
                رئيسية
              </B>
              <B
                variant="destructive"
                onClick={() => {
                  if (confirm("إزالة الصورة؟"))
                    P({ ...p, images: p.images.filter((x) => x !== im) });
                }}
              >
                إزالة
              </B>
            </div>
          ))}
        </div>
      </article>
      <article>
        <h2>المقاسات • {total(vs)} زوج</h2>
        {session && (
          <p>الكميات هنا للمخزون الأساسي. سجّل عدّ الجلسة في الماسح بعد الحفظ.</p>
        )}
        {colors.map((color) => (
          <div className="row" key={color}>
            <b>
              {color} • {total(vs.filter((v) => v.color === color))}
            </b>
            <B
              onClick={() => {
                const c = prompt("اللون الجديد");
                if (c)
                  add(
                    vs
                      .filter((v) => v.color === color)
                      .map((v) => variant(v.system, c, v.size)),
                  );
              }}
            >
              نسخ المقاسات
            </B>
          </div>
        ))}
        {vs.map((v) => (
          <details
            className="variant"
            open={!quick || v.codes.includes(scan)}
            key={v.id}
          >
            <summary>
              {v.color || "لون"} • {v.size || "نمرة"} × {v.qty}
            </summary>
            <div className="fields">
              {(["color", "size"] as const).map((k, i) => (
                <Field
                  key={k}
                  label={["اللون", "النمرة"][i]}
                  list={k + "List"}
                  value={v[k]}
                  on={(x) => set(v.id, { [k]: x })}
                />
              ))}
            </div>
            <div className="row">
              <B
                disabled={!!scan || !v.qty}
                onClick={() => set(v.id, { qty: v.qty - 1 })}
              >
                <Minus />
              </B>
              <input
                aria-label="الكمية"
                type="number"
                disabled={!!scan}
                min={0}
                inputMode="numeric"
                value={v.qty}
                onChange={(e) =>
                  set(v.id, { qty: Math.max(0, +e.target.value) })
                }
              />
              <B
                disabled={!!scan}
                onClick={() => set(v.id, { qty: v.qty + 1 })}
              >
                <Plus />
              </B>
              <B onClick={() => C(v.id)}>
                <ScanBarcode />
              </B>
              <B
                variant="destructive"
                disabled={v.qty > 0}
                onClick={() => P({ ...p, variants: vs.filter((x) => x !== v) })}
              >
                <Trash2 />
              </B>
            </div>
            {camera === v.id && (
              <Camera
                close={() => C("")}
                on={(x) => {
                  set(v.id, { codes: uniq([...v.codes, x]) });
                  C("");
                }}
              />
            )}
            <textarea
              aria-label="الباركود"
              placeholder="باركود واحد في كل سطر"
              dir="ltr"
              value={v.codes.join("\n")}
              onChange={(e) => set(v.id, { codes: e.target.value.split("\n") })}
              onBlur={() =>
                set(v.id, { codes: uniq(v.codes.map((c) => c.trim())) })
              }
            />
            <details>
              <summary>{v.sku || sku(model, v, cfg)} • تخصيص</summary>
              <div className="fields">
                {(["sku", "price", "cost"] as const).map((k, i) => (
                  <Field
                    key={k}
                    label={["SKU", "سعر خاص", "تكلفة خاصة"][i]}
                    value={v[k]}
                    inputMode={i ? "decimal" : "text"}
                    on={(x) => set(v.id, { [k]: x })}
                  />
                ))}
                <Field
                  label="رمز اللون"
                  value={v.extra.code}
                  on={(code) => set(v.id, { extra: { ...v.extra, code } })}
                />
                <Field
                  label="عينة"
                  type="color"
                  value={v.extra.hex || "#000000"}
                  on={(hex) => set(v.id, { extra: { ...v.extra, hex } })}
                />
              </div>
            </details>
          </details>
        ))}
        <div className="row">
          <B onClick={() => add([variant(cfg.system, vs.at(-1)?.color)])}>
            + مقاس
          </B>
          <B onClick={() => add([variant(cfg.system)])}>+ لون</B>
          {[cfg.men, cfg.women, cfg.kids].map((list, i) => (
            <B
              key={i}
              onClick={() => {
                const c = prompt("اللون", vs.at(-1)?.color);
                if (c)
                  add(
                    split(list)
                      .filter(
                        (s) =>
                          !vs.some(
                            (v) =>
                              v.color === c &&
                              v.size === s &&
                              v.system === cfg.system,
                          ),
                      )
                      .map((s) => variant(cfg.system, c, s)),
                  );
              }}
            >
              {["رجالي", "نسائي", "أطفال"][i]}
            </B>
          ))}
          {!scan && (
            <B
              variant="destructive"
              onClick={() => {
                if (confirm("تصفير كل الكميات؟"))
                  P({ ...p, variants: vs.map((v) => ({ ...v, qty: 0 })) });
              }}
            >
              تصفير
            </B>
          )}
        </div>
        {!!conflicts.length && (
          <label className="row">
            <input
              type="checkbox"
              checked={shared}
              onChange={(e) => S(e.target.checked)}
            />
            اعتماد الربط المشترك أو عدّل الرموز أعلاه • {conflicts.join("، ")}
          </label>
        )}
      </article>
      <footer>
        {msg && <small>{msg}</small>}
        <B variant="default" onClick={() => save()}>
          {scan ? "حفظ ثم تحديد الكمية" : "حفظ المنتج"}
        </B>
        {!!queue.length && <B onClick={() => save(true)}>حفظ والتالي</B>}
      </footer>
    </>
  );
}
