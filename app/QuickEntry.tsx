import { useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { Product, Config, brandOptions, split, uniq, title } from "./model";
import { Button as B, Select } from "./ui";

export function SaveCount({
  save,
  disabled = false,
}: {
  save: (n: number) => void;
  disabled?: boolean;
}) {
  const [qty, set] = useState("1");
  return (
    <div className="countBar">
      <div className="stepper">
        <B
          aria-label="إنقاص الكمية"
          disabled={+qty <= 1}
          onClick={() => set(String(+qty - 1))}
        >
          <Minus />
        </B>
        <input
          type="number"
          min={1}
          inputMode="numeric"
          aria-label="عدد الأزواج"
          value={qty}
          onChange={(e) => set(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        <B aria-label="زيادة الكمية" onClick={() => set(String(+qty + 1))}>
          <Plus />
        </B>
      </div>
      <B
        variant="success"
        disabled={disabled || !Number.isSafeInteger(+qty) || +qty < 1}
        onClick={() => save(+qty)}
      >
        <Check />
        حفظ والتالي
      </B>
    </div>
  );
}
export function Pick({
  label,
  value,
  change,
  items,
  numeric = false,
  locked = false,
}: {
  label: string;
  value: string;
  change: (s: string) => void;
  items: string[];
  numeric?: boolean;
  locked?: boolean;
}) {
  return (
    <div className="pick">
      <label>
        {label}
        <input
          dir="auto"
          disabled={locked}
          maxLength={120}
          autoComplete="off"
          inputMode={numeric ? "decimal" : "text"}
          placeholder={
            numeric
              ? "مثلاً 42"
              : label === "الماركة"
                ? "مثلاً Nike"
                : "مثلاً أسود"
          }
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {!locked && !!items.length && (
        <div
          className={label === "الماركة" ? "choices brandChoices" : "choices"}
        >
          {items.map((x) => (
            <button
              type="button"
              key={x}
              aria-pressed={value === x}
              onClick={() => change(x)}
            >
              {x}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export type Details = { name: string; price: string };
export function normalizePrice(value: string) {
  return value
    .trim()
    .replace(/[٠-٩]/g, (n) => String(n.charCodeAt(0) - 1632))
    .replace(/[٫,]/g, ".");
}
const valid = (price: string) =>
  /^(?:\d{1,12}(?:\.\d{1,2})?)?$/.test(normalizePrice(price));
function ShoeFields({
  details,
  change,
  currency,
  variant = false,
  lockName = false,
  lockPrice = false,
}: {
  details: Details;
  change: (v: Details) => void;
  currency: string;
  variant?: boolean;
  lockName?: boolean;
  lockPrice?: boolean;
}) {
  return (
    <div className="shoeFields">
      <label>
        اسم البوت
        <input
          dir="auto"
          value={details.name}
          maxLength={240}
          disabled={lockName}
          placeholder="مثلاً Air Max"
          onChange={(e) => change({ ...details, name: e.target.value })}
        />
      </label>
      <label>
        {variant ? "سعر النمرة" : "سعر البيع"} ({currency})
        <input
          dir="ltr"
          inputMode="decimal"
          disabled={lockPrice}
          value={details.price}
          placeholder="0.00"
          onFocus={(e) => e.target.select()}
          onChange={(e) => change({ ...details, price: e.target.value })}
        />
      </label>
      {!valid(details.price) && (
        <small>أدخل سعراً موجباً أو صفراً بمنزلتين عشريتين كحد أقصى</small>
      )}
    </div>
  );
}
export function KnownEntry({
  p,
  v,
  currency,
  save,
}: {
  p: Product;
  v: Product["variants"][number];
  currency: string;
  save: (n: number, edit?: Details & { version: number }) => void;
}) {
  const [original] = useState({
    name: p.name || "",
    price: v.price || p.price || "",
    version: p.version,
  });
  const [details, change] = useState<Details>({
    name: original.name,
    price: original.price,
  });
  const changed =
    details.name.trim() !== original.name ||
    normalizePrice(details.price) !== original.price;
  return (
    <>
      <ShoeFields
        details={details}
        change={change}
        currency={currency}
        variant={!!v.price}
      />
      {changed && (
        <small>
          سيُحفظ التعديل مع العدّ.{" "}
          {v.price
            ? "السعر خاص بهذه النمرة."
            : "السعر للموديل كله ما عدا النمر ذات السعر الخاص."}
        </small>
      )}
      <SaveCount
        disabled={!valid(details.price)}
        save={(n) =>
          save(
            n,
            changed
              ? {
                  name: details.name.trim(),
                  price: normalizePrice(details.price),
                  version: original.version,
                }
              : undefined,
          )
        }
      />
    </>
  );
}
export type Entry = Details & {
  brand: string;
  color: string;
  size: string;
  product?: string;
};
export function QuickEntry({
  products,
  config,
  model,
  save,
}: {
  products: Product[];
  config: Config;
  model?: Product;
  save: (v: Entry, n: number) => void;
}) {
  const [brand, A] = useState(model?.brand || ""),
    [color, C] = useState(model?.variants[0]?.color || ""),
    [size, S] = useState(""),
    [pid, P] = useState(model?.id || "");
  const chosen = products.find((p) => p.id === pid);
  const vs = products.flatMap((p) => p.variants);
  const brands = brandOptions(config, chosen?.brand);
  const selectedBrand = chosen?.brand || brand;
  const [draft, change] = useState<Details>({ name: "", price: "" });
  const details = {
    name: chosen?.name || draft.name,
    price: chosen?.price || draft.price,
  };
  const colors = uniq([
    ...(chosen?.variants || []).map((x) => x.color),
    ...vs.map((x) => x.color),
    ...split(config.colors),
  ]);
  const sizes = uniq([
    ...(chosen?.variants || []).map((x) => x.size),
    ...vs.map((x) => x.size),
    ...split([config.men, config.women, config.kids].join(",")),
  ]);
  return (
    <>
      <ShoeFields
        details={details}
        change={(x) =>
          change({
            name: chosen?.name ? draft.name : x.name,
            price: chosen?.price ? draft.price : x.price,
          })
        }
        currency={config.currency}
        lockName={!!chosen?.name}
        lockPrice={!!chosen?.price}
      />
      <Pick
        label="الماركة"
        value={selectedBrand}
        change={A}
        items={brands}
        locked={!!chosen?.brand}
      />
      <Pick label="اللون" value={color} change={C} items={colors} />
      <Pick label="النمرة" numeric value={size} change={S} items={sizes} />
      {!model && !!products.length && (
        <details>
          <summary>
            {chosen ? "الموديل • " + title(chosen) : "ربط بموديل موجود"}
          </summary>
          <Select
            label="الموديل"
            value={pid}
            on={(id) => {
              P(id);
              const p = products.find((p) => p.id === id);
              if (p?.brand) A(p.brand);
            }}
            options={[
              ["", "موديل جديد"],
              ...products.map((p) => [p.id, p.brand + " • " + title(p)]),
            ]}
          />
        </details>
      )}
      <SaveCount
        disabled={
          !valid(details.price) ||
          !selectedBrand.trim() ||
          !color.trim() ||
          !size.trim()
        }
        save={(n) =>
          save(
            {
              brand: selectedBrand.trim(),
              name: details.name.trim(),
              price: normalizePrice(details.price),
              color: color.trim(),
              size: size.trim(),
              product: pid || undefined,
            },
            n,
          )
        }
      />
    </>
  );
}
