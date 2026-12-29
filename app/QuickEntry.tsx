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
function Pick({
  label,
  value,
  change,
  items,
  numeric = false,
}: {
  label: string;
  value: string;
  change: (s: string) => void;
  items: string[];
  numeric?: boolean;
}) {
  return (
    <div className="pick">
      <label>
        {label}
        <input
          dir="auto"

          autoComplete="off"
          inputMode={numeric ? "decimal" : "text"}
          placeholder={numeric ? "مثلاً 42" : "مثلاً أسود"}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {!!items.length && (
        <div className="choices">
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
export type Entry = {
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
  const selectedBrand = chosen?.brand || (brands.includes(brand) ? brand : "");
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
      <label className="pick">
        الماركة
        <select
          value={selectedBrand}
          disabled={!!chosen?.brand}
          onChange={(e) => A(e.target.value)}
        >
          <option value="" disabled>
            اختر الماركة
          </option>
          {brands.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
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
        disabled={!selectedBrand.trim() || !color.trim() || !size.trim()}
        save={(n) =>
          save(
            {
              brand: selectedBrand.trim(),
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
