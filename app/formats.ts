import { Config, Product, Variant, check, title } from "./model";
export type Rows = (string | number)[][];
export function serialize(rows: Rows) {
  return (
    rows
      .map((row) =>
        row
          .map((x) => '"' + String(x ?? "").replaceAll('"', '""') + '"')
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}
export function csv(rows: Rows) {
  return new Blob([serialize(rows)], { type: "text/csv;charset=utf-8" });
}
export function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export function duplicates(values: string[]) {
  const seen = new Set<string>(),
    dups = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) dups.add(v);
    seen.add(v);
  }
  return dups;
}
export function validation(p: Product, c: Config, skus: Set<string>) {
  const errors = check(p, c).missing;
  if (p.variants.some((v) => skus.has(v.sku.trim().toLowerCase())))
    errors.push("SKU مكرر");
  if (p.variants.some((v) => v.codes.length > 20))
    errors.push("أكثر من 20 باركود");
  if (
    p.variants.some(
      (v) =>
        !(v.price || p.price) ||
        !(Number(v.price || p.price) >= 0) ||
        (p.compare && +p.compare <= +(v.price || p.price)),
    )
  )
    errors.push("سعر غير صالح أو سعر مقارنة منخفض");
  if (
    duplicates(
      p.variants.map((v) =>
        JSON.stringify([
          v.color.trim().toLowerCase(),
          size(v).trim().toLowerCase(),
        ]),
      ),
    ).size
  )
    errors.push("خيارات مكررة");
  return errors;
}
const size = (v: Variant) => v.system + " " + v.size;
export function shopify(
  ps: Product[],
  cfg: Config,
  omit: Set<string>,
  urls: Record<string, string> = {},
): Rows {
  const rows: Rows = [
    [
      "Title",
      "URL handle",
      "Description",
      "Vendor",
      "Product category",
      "Type",
      "Tags",
      "Published on online store",
      "Status",
      "SKU",
      "Barcodes",
      "Option1 name",
      "Option1 value",
      "Option2 name",
      "Option2 value",
      "Price",
      "Compare-at price",
      "Cost per item",
      "Charge tax",
      "Inventory tracker",
      ...(cfg.multi ? [] : ["Inventory quantity"]),
      "Continue selling when out of stock",
      "Requires shipping",
      "Fulfillment service",
      "Product image URL",
      "Image position",
      "Image alt text",
      "Variant image URL",
    ],
  ];
  for (const p of ps) {
    const handle = "ss-" + p.id;
    for (let i = 0; i < Math.max(p.images.length, p.variants.length); i++) {
      const v = p.variants[i],
        img = p.images[i],
        path = v && p.images.find((x) => x.color === v.color)?.path;
      const row: (string | number)[] = i
        ? ["", handle, ...Array(7).fill("")]
        : [
            p.name,
            handle,
            p.description,
            p.brand,
            p.taxonomy,
            p.category,
            [p.gender, p.model].filter(Boolean).join(", "),
            "FALSE",
            "draft",
          ];
      if (v)
        row.push(
          v.sku,
          v.codes
            .filter((x) => !omit.has(x))
            .map((x) => x.replace(/[\\;:]/g, "\\$&"))
            .join("; "),
          "Color",
          v.color,
          "Size",
          size(v),
          v.price || p.price,
          p.compare,
          v.cost || p.cost,
          "TRUE",
          "shopify",
          ...(cfg.multi ? [] : [v.qty]),
          "deny",
          "TRUE",
          "manual",
        );
      else row.push(...Array(rows[0].length - 13).fill(""));
      row.push(
        img ? urls[img.path] || "" : "",
        img ? i + 1 : "",
        img ? p.name + " " + img.color : "",
        path ? urls[path] || "" : "",
      );
      rows.push(row);
    }
  }
  return rows;
}
export function inventory(ps: Product[], location: string): Rows {
  return [
    [
      "Handle",
      "Title",
      "Option 1 Name",
      "Option 1 Value",
      "Option 2 Name",
      "Option 2 Value",
      "Option 3 Name",
      "Option 3 Value",
      "SKU",
      "Location",
      "On hand (current)",
      "On hand (new)",
    ],
    ...ps.flatMap((p) =>
      p.variants.map((v) => [
        "ss-" + p.id,
        p.name,
        "Color",
        v.color,
        "Size",
        size(v),
        "",
        "",
        v.sku,
        location,
        "",
        v.qty,
      ]),
    ),
  ];
}
export function internal(ps: Product[]): Rows {
  return [
    [
      "Product",
      "Model",
      "Brand",
      "Category",
      "Color",
      "System",
      "Size",
      "SKU",
      "Barcodes",
      "Qty",
      "Price",
      "Cost",
    ],
    ...ps.flatMap((p) =>
      (p.variants.length ? p.variants : [null]).map((v) => [
        title(p),
        p.model,
        p.brand,
        p.category,
        v?.color || "",
        v?.system || "",
        v?.size || "",
        v?.sku || "",
        v?.codes.join(" | ") || "",
        v?.qty || 0,
        v?.price || p.price,
        v?.cost || p.cost,
      ]),
    ),
  ];
}
