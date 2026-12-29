import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  uid,
  blank,
  variant,
  defaults,
  Snapshot,
  matches,
  ScanLock,
} from "../app/model";
import {
  serialize,
  shopify,
  inventory,
  validation,
  duplicates,
} from "../app/formats";
test("Shopify Arabic CSV, private image mapping and multi-location stock", () => {
  const p = {
    ...blank(),
    name: 'حذاء "أبيض", أبيض',
    brand: "brand",
    price: "12",
    images: [
      { path: "a", color: "red" },
      { path: "b", color: "" },
      { path: "c", color: "" },
    ],
    variants: [
      { ...variant("EU", "red", "42", "000123"), sku: "X", qty: 2 },
      { ...variant("EU", "red", "43", "000123"), sku: "Y", qty: 3 },
    ],
  };
  const rows = shopify([p], defaults, new Set(), {
    a: "https://example.com/a",
    b: "b",
    c: "c",
  });
  assert.ok(rows.every((r) => r.length === rows[0].length));
  assert.equal(rows[1][1], rows[2][1]);
  assert.equal(rows[2][0], "");
  assert.equal(rows[1].at(-1), "https://example.com/a");
  assert.equal(rows[1][10], "000123");
  assert.match(serialize(rows), /"حذاء ""أبيض"", أبيض"/);
  assert.equal(rows[1][8], "draft");
  const multi = shopify([p], { ...defaults, multi: true }, new Set(["000123"]));
  assert.equal(multi[1][10], "");
  assert.ok(!multi[0].includes("Inventory quantity"));
  assert.equal(inventory([p], "Shop")[2].at(-1), 3);
  assert.deepEqual(validation(p, defaults, new Set()), []);
  assert.ok(validation(p, defaults, duplicates(["x", "x"])).length);
});
test("scan lock", () => {
  const l = new ScanLock();
  assert.ok(l.accept("001"));
  assert.ok(!l.accept("002"));
  l.busy = false;
  assert.ok(!l.accept("001"));
  assert.ok(l.accept("002"));
});
test("PostgreSQL transactions and two clients", async () => {
  const pg = new PGlite();
  const owner = uid(),
    other = uid(),
    s = uid();
  await pg.exec(readFileSync("db/schema.sql", "utf8"));
  await pg.exec(
    `insert into accounts(id,email,password_hash) values ('${owner}','a','a'),('${other}','b','b');set role stockscan_client;set app.actor='${owner}';insert into files(ext,content) values('jpg','test')`,
  );
  await assert.rejects(
    pg.exec(
      `insert into files(owner_id,ext,content) values('${other}','jpg','test')`,
    ),
    /row-level security/,
  );
  const read = async () =>
    (await pg.query<{ db: Snapshot }>("select read_stock($1) db", [s])).rows[0]
      .db;
  let rev = -1;
  async function write(a: string, d: object, k = uid(), r = rev) {
    await pg.query("select apply_stock($1,$2,$3,$4,$5)", [
      s,
      r,
      k,
      a,
      JSON.stringify(d),
    ]);
    rev = (await read()).store.rev;
  }
  await write("store", { ...defaults, name: "test" });
  const p = blank(),
    v = { ...variant("EU", "red", "41", "00012"), sku: "A", qty: 7 };
  assert.equal(matches((await read()).products, "00012").length, 0);
  p.variants = [v];
  await write("save", p);
  const device = await read();
  assert.equal(matches(device.products, "00012").length, 1);
  p.name = "حذاء";
  p.variants.push({ ...variant("EU", "blue", "42", "00012"), sku: "B" });
  await assert.rejects(write("save", p), /shared/);
  await write("save", { ...p, shared: true });
  assert.equal(matches((await read()).products, "00012").length, 2);
  await assert.rejects(write("save", p, uid(), device.store.rev), /stale/);
  const session = uid();
  await write("start", { id: session, name: "Full", additive: false });
  const key = uid(),
    r = rev,
    payload = { session, variant: v.id, qty: 3, barcode: "00012" };
  await write("count", payload, key);
  await write("count", payload, key, r);
  let snap = await read();
  assert.equal(snap.counts[0].qty, 3);
  assert.equal(snap.products[0].variants.find((x) => x.id === v.id)?.qty, 7);
  await write("undo", { transaction: snap.logs[0].id });
  assert.equal((await read()).counts.length, 0);
  await write("count", payload);
  await write("finish", { session });
  assert.equal(
    (await read()).products[0].variants.find((x) => x.id === v.id)?.qty,
    3,
  );
  await write("count", { variant: v.id, qty: 2 });
  await write("undo", { transaction: (await read()).logs[0].id });
  const additive = uid();
  await write("start", { id: additive, name: "Delivery", additive: true });
  await write("count", { ...payload, session: additive, qty: 5 });
  await write("pause", { session: additive });
  await assert.rejects(
    write("count", { ...payload, session: additive }),
    /invalid session/,
  );
  await write("resume", { session: additive });
  await write("finish", { session: additive });
  assert.equal(
    (await read()).products[0].variants.find((x) => x.id === v.id)?.qty,
    8,
  );
  assert.equal(
    (await read()).counts.find((c) => c.session === session)?.qty,
    3,
  );
  await assert.rejects(
    write("count", { variant: v.id, barcode: "9999", qty: 1 }),
    /invalid barcode/,
  );
  await write("export", { path: "file", kind: "Shopify", ids: [p.id] });
  await write("upload", { ids: [p.id] });
  await pg.exec(`set app.actor='${other}'`);
  assert.equal(await read(), null);
  assert.equal((await pg.query("select * from files")).rows.length, 0);
  await assert.rejects(write("count", payload), /unauthorized/);
  await assert.rejects(pg.exec("update products set price=1"), /permission/);
  await pg.close();
});

import { brandOptions } from "../app/model";
test("brand defaults for existing stores and custom per-store lists", () => {
  assert.deepEqual(brandOptions({ brands: "" }), [
    "Nike",
    "Skechers",
    "Puma",
    "Adidas",
  ]);
  assert.deepEqual(brandOptions({ brands: "nike,ASICS" }), [
    "Nike",
    "Skechers",
    "Puma",
    "Adidas",
    "ASICS",
  ]);
  const settings = { brands: "Puma,ASICS", customBrands: true };
  assert.deepEqual(brandOptions(settings), ["Puma", "ASICS"]);
  assert.deepEqual(brandOptions(settings, "Nike"), ["Puma", "ASICS", "Nike"]);
});
