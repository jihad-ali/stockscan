import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
const url = process.env.TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname))
  throw Error("Use a local disposable PostgreSQL instance");
const admin = new pg.Client({ connectionString: url });
await admin.connect();
const name = "stockscan_test_" + randomBytes(6).toString("hex");
await admin.query("create database " + name);
await admin.end();
const database = new URL(url);
database.pathname = "/" + name;
const email = "operator@example.test",
  password = randomBytes(24).toString("hex");
const PORT = "39269",
  origin = "http://127.0.0.1:" + PORT;
const child = spawn(process.execPath, [".next/standalone/server.js"], {
  stdio: "inherit",
  env: {
    ...process.env,
    HOSTNAME: "127.0.0.1",
    PORT,
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: password,
    DATABASE_URL: database.href,
  },
});
let cookie = "";
async function post(path, body = {}, status = 200) {
  const r = await fetch(origin + "/api/" + path, {
    method: "POST",
    headers: { cookie, "X-StockScan": "1", "content-type": "application/json" },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  const v = await r.json();
  assert.equal(r.status, status, path + " " + JSON.stringify(v).slice(0, 200));
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  return v;
}
try {
  let html;
  for (let i = 0; i < 60 && !html; i++) {
    await wait(250);
    html = await fetch(origin)
      .then((x) => x.text())
      .catch(() => undefined);
  }
  assert.ok(html && !html.includes(password));
  await post("session");
  await post("stores", {}, 401);
  await post("login", { email, password: "incorrect" }, 401);
  const user = await post("login", { email, password });
  assert.equal(user.email, email);
  assert.ok(cookie);
  const s = randomUUID(),
    k = randomUUID();
  const body = { s, k, r: -1, a: "store", d: { name: "Test" } };
  await post("apply_stock", body);
  await post("apply_stock", body);
  assert.equal((await post("stores")).length, 1);
  const p = randomUUID(),
    variant = randomUUID();
  await post("apply_stock", {
    s,
    k: randomUUID(),
    r: 1,
    a: "save",
    d: {
      id: p,
      name: "Shoe",
      variants: [
        {
          id: variant,
          color: "red",
          size: "42",
          system: "EU",
          sku: "test",
          qty: 2,
          codes: ["00123"],
        },
      ],
    },
  });
  const change = {
    s,
    k: randomUUID(),
    r: 2,
    a: "count",
    d: { variant, barcode: "00123", qty: 3 },
  };
  await Promise.all([post("apply_stock", change), post("apply_stock", change)]);
  const snap = await post("read_stock", { s });
  assert.equal(snap.products[0].variants[0].qty, 5);
  assert.equal(
    (await post("logs", { store: s, offset: 0, limit: 50, counts: true }))
      .length,
    1,
  );

  const session = randomUUID();
  await post("apply_stock", {
    s,
    k: randomUUID(),
    r: snap.store.rev,
    a: "start",
    d: { id: session, name: "تجربة", additive: false },
  });
  const quick = {
    s,
    k: randomUUID(),
    r: snap.store.rev + 1,
    a: "quick",
    d: {
      brand: "Nike",
      name: "Air Max",
      price: "145.50",
      color: "أسود",
      size: "42",
      barcode: "000345",
      qty: 1,
      session,
    },
  };
  await Promise.all([
    post("apply_stock", quick),
    post("apply_stock", { ...quick, k: randomUUID() }),
    post("apply_stock", quick),
  ]);
  const now = await post("read_stock", { s });
  const shoe = now.products.find((x) => x.brand === "Nike");
  assert.equal(now.products.length, 2);
  assert.equal(shoe.name, "Air Max");
  assert.equal(shoe.price, "145.50");
  assert.equal(shoe.variants[0].qty, 0);
  assert.equal(shoe.variants[0].system, "EU");
  assert.equal(now.counts[0].qty, 2);
  const more = {
    ...quick,
    k: randomUUID(),
    d: { ...quick.d, product: shoe.id, size: "43", qty: 2 },
  };
  await post("apply_stock", more);
  await post(
    "apply_stock",
    { ...more, k: randomUUID(), d: { ...more.d, session: undefined } },
    409,
  );
  const shared = await post("read_stock", { s });
  assert.equal(
    shared.products.find((x) => x.id === shoe.id).variants.length,
    2,
  );
  assert.equal(shared.counts.length, 2);
  await post(
    "apply_stock",
    { ...quick, k: randomUUID(), d: { ...quick.d, color: "أبيض" } },
    409,
  );
  await post(
    "apply_stock",
    { ...quick, k: randomUUID(), d: { ...quick.d, brand: "" } },
    400,
  );
  assert.equal((await post("read_stock", { s })).products.length, 2);
  const item = shared.products.find((x) => x.id === shoe.id);
  const edit = {
    s,
    k: randomUUID(),
    a: "count",
    r: shared.store.rev,
    d: {
      variant: shoe.variants[0].id,
      barcode: "000345",
      qty: 1,
      session,
      edit: { name: "Air Max 90", price: "150", version: item.version },
    },
  };
  await post("apply_stock", edit);
  await post("apply_stock", edit);
  await post("apply_stock", { ...edit, k: randomUUID() }, 409);
  const after = await post("read_stock", { s });
  assert.equal(after.products.find((x) => x.id === shoe.id).price, "150.00");
  assert.equal(after.products.find((x) => x.id === shoe.id).name, "Air Max 90");
  assert.equal(
    after.counts.find((c) => c.variant === shoe.variants[0].id).qty,
    3,
  );
  const id = await post("upload?ext=jpg", Buffer.from([255, 216, 255, 217]));
  const url = origin + "/api/file?id=" + id;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { cookie } })).status, 200);
  const [link] = await post("links", { paths: [id] });
  assert.equal(
    (await fetch(origin + "/api/image?key=" + link.key)).status,
    200,
  );
  const backup = await post("upload?ext=json", Buffer.from("{}"));
  await post("links", { paths: [backup] }, 404);
  const sql = new pg.Client({ connectionString: database.href });
  await sql.connect();
  const reset = randomBytes(32).toString("hex");
  await sql.query(
    "insert into account_tokens values ($1,$2,'reset',now()+interval '5 minutes')",
    [createHash("sha256").update(reset).digest("hex"), user.id],
  );
  await sql.end();
  const prev = cookie;
  const replacement = randomBytes(24).toString("hex");
  await post("reset", { reset, password: replacement });
  await post("reset", { reset, password: replacement }, 400);
  cookie = prev;
  await post("stores", {}, 401);
  await post("login", { email, password: replacement });
  const old = cookie;
  await post("logout");
  cookie = old;
  await post("stores", {}, 401);
  console.log("PostgreSQL server integration passed", name);
} finally {
  child.kill();
}
