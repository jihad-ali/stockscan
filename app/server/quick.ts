import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  blank,
  defaults,
  sku,
  variant,
  Config,
  Product,
  Snapshot,
} from "../model";
import { Problem } from "./db";

const field = z.string().trim().min(1).max(120);
const name = z.string().trim().max(240);
const price = z
  .string()
  .trim()
  .regex(/^(?:\d{1,12}(?:\.\d{1,2})?)?$/);
const input = z.object({
  brand: field,
  name: name.default(""),
  price: price.default(""),
  color: field,
  size: field,
  barcode: z.string().trim().min(1).max(512),
  qty: z.number().int().positive().max(2147483647),
  session: z.uuid().optional(),
  product: z.uuid().optional(),
});
const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

// The caller holds a transaction. Serialize scan submissions for the store,
// then run both inventory operations in that same transaction.
export async function scan(
  c: PoolClient,
  store: string,
  key: string,
  action: "quick" | "count",
  data: Record<string, unknown>,
) {
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 137))", [
    store,
  ]);
  if (
    (
      await c.query("select 1 from requests where store=$1 and id=$2", [
        store,
        key,
      ])
    ).rowCount
  )
    return;
  const row = (
    await c.query(
      "select rev,settings,(select id from inventory_sessions where store=$1 and status='active') session from stores where id=$1",
      [store],
    )
  ).rows[0];
  if (!row) throw new Problem("المتجر غير متاح", 403);
  if ((data.session ?? null) !== row.session)
    throw new Problem("تغيّرت جلسة الجرد، راجع الجلسة قبل العد", 409);
  let rev = Number(row.rev);
  async function apply(id: string, a: string, d: object) {
    await c.query("select apply_stock($1,$2,$3,$4,$5)", [
      store,
      rev++,
      id,
      a,
      JSON.stringify(d),
    ]);
  }
  if (action === "count") {
    const count = z
      .object({
        variant: z.uuid(),
        edit: z
          .object({ name, price, version: z.number().int().positive() })
          .optional(),
        barcode: z.string().optional(),
        qty: z.number().int().positive(),
        session: z.uuid().optional(),
      })
      .parse(data);
    if (count.edit) {
      const current: Snapshot = (
        await c.query("select read_stock($1) x", [store])
      ).rows[0].x;
      const model = current.products.find(
        (p) => !p.archived && p.variants.some((v) => v.id === count.variant),
      );
      if (!model || model.version !== count.edit.version)
        throw new Problem("تغيّرت بيانات البوت. أعد المسح قبل التعديل.", 409);
      const v = model.variants.find((v) => v.id === count.variant)!;
      model.name = count.edit.name;
      if (v.price) v.price = count.edit.price;
      else model.price = count.edit.price;
      await apply(randomUUID(), "save", { ...model, shared: true });
    }
    await apply(key, "count", count);
    return;
  }
  const d = input.parse(data);
  const cfg: Config = { ...defaults, ...row.settings };
  const existing = (
    await c.query(
      "select v.id,v.color,v.size,v.product,p.data->>'brand' brand,p.data->>'archived' archived from barcode_variant_links b join product_variants v on v.store=b.store and v.id=b.variant join products p on p.store=v.store and p.id=v.product where b.store=$1 and b.code=$2",
      [store, d.barcode],
    )
  ).rows;
  const hit = existing.filter(
    (v) =>
      v.archived !== "true" &&
      same(v.brand || "", d.brand) &&
      same(v.color, d.color) &&
      same(v.size, d.size) &&
      (!d.product || v.product === d.product),
  );
  let id: string;
  if (hit.length === 1) id = hit[0].id;
  else {
    if (hit.length > 1 || (!d.product && existing.length))
      throw new Problem(
        "الباركود مستخدم. افتح الرمز من جديد واختر اللون والنمرة.",
        409,
      );
    let p: Product = {
      ...blank(),
      name: d.name,
      price: d.price,
      brand: d.brand,
    };
    if (d.product) {
      const current: Snapshot = (
        await c.query("select read_stock($1) x", [store])
      ).rows[0].x;
      const model = current.products.find(
        (x) => x.id === d.product && !x.archived,
      );
      if (!model || (model.brand && !same(model.brand, d.brand)))
        throw new Problem("راجع الماركة والموديل", 409);
      p = {
        ...model,
        name: model.name || d.name,
        price: model.price || d.price,
        brand: model.brand || d.brand,
      };
    }
    let v = p.variants.find(
      (x) =>
        same(x.color, d.color) &&
        same(x.size, d.size) &&
        x.system === cfg.system,
    );
    if (v) v.codes = [...new Set([...v.codes, d.barcode])];
    else {
      v = variant(cfg.system, d.color, d.size, d.barcode);
      v.sku = sku(p, v, cfg);
      p.variants.push(v);
    }
    id = v.id;
    await apply(randomUUID(), "save", { ...p, shared: !!d.product });
  }
  await apply(key, "count", {
    session: d.session,
    variant: id,
    qty: d.qty,
    barcode: d.barcode,
  });
}
