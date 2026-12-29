import { Pool, PoolClient } from "pg";
import { readFile } from "node:fs/promises";
import { randomBytes, scrypt, createHash, timingSafeEqual } from "node:crypto";
export const token = () => randomBytes(32).toString("hex");
export const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");
let hashing = Promise.resolve();
export function passwordHash(password: string, salt = token()) {
  const job = hashing.then(() => derive(password, salt));
  hashing = job.then(
    () => {},
    () => {},
  );
  return job;
}
async function derive(password: string, salt: string) {
  const result = await new Promise<Buffer>((ok, fail) =>
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (err, buf) => (err ? fail(err) : ok(buf)),
    ),
  );
  return salt + "." + result.toString("hex");
}
export async function verify(password: string, stored: string) {
  const attempt = await passwordHash(password, stored.split(".")[0]);
  return (
    stored.length === attempt.length &&
    timingSafeEqual(Buffer.from(attempt), Buffer.from(stored))
  );
}
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 6,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 20000,
});
pool.on("error", (err) => console.error("Postgres connection lost", err.name));
async function transact<T>(fn: (c: PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const value = await fn(c);
    await c.query("commit");
    return value;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
let ready: Promise<void> | undefined;
async function init() {
  if (!process.env.DATABASE_URL)
    throw new Problem("أضف DATABASE_URL إلى Railway", 503);
  await transact(async (c) => {
    await c.query("select pg_advisory_xact_lock(714219207)");
    await c.query(
      "create table if not exists stockscan_migrations(version int primary key, applied timestamptz default now())",
    );
    if (
      !(await c.query("select 1 from stockscan_migrations where version=1"))
        .rowCount
    ) {
      await c.query(await readFile(process.cwd() + "/db/schema.sql", "utf8"));
      await c.query("insert into stockscan_migrations(version) values(1)");
    }
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase(),
      password = process.env.ADMIN_PASSWORD;
    if (!(await c.query("select 1 from accounts limit 1")).rowCount) {
      if (
        !email ||
        !email.includes("@") ||
        !password ||
        password.length < 12 ||
        password.length > 256
      )
        throw new Problem(
          "اضبط ADMIN_EMAIL و ADMIN_PASSWORD (12–256 حرفاً) في Railway",
          503,
        );
      await c.query(
        "insert into accounts(email,password_hash) values ($1,$2)",
        [email, await passwordHash(password)],
      );
    }
  });
}
export async function db<T>(fn: (c: PoolClient) => Promise<T>) {
  ready ??= init().catch((e) => {
    ready = undefined;
    throw e;
  });
  await ready;
  return transact(fn);
}
export async function restrict(c: PoolClient, id: string) {
  await c.query("select set_config('app.actor',$1,true)", [id]);
  await c.query("set local role stockscan_client");
}
export async function issue(
  c: PoolClient,
  id: string,
  purpose: "login" | "reset",
) {
  const value = token();
  await c.query(
    "delete from account_tokens where expires<=now() or (purpose='reset' and owner_id=$1 and $2='reset')",
    [id, purpose],
  );
  await c.query(
    "insert into account_tokens values($1,$2,$3,now()+case when $3='reset' then interval '30 minutes' else interval '30 days' end)",
    [digest(value), id, purpose],
  );
  return value;
}
export async function account(c: PoolClient, value: string) {
  const user = (
    await c.query(
      "select a.id,a.email,json_build_object('name',a.name) user_metadata from accounts a join account_tokens t on a.id=t.owner_id where digest=$1 and purpose='login' and expires>now()",
      [digest(value)],
    )
  ).rows[0];
  if (!user) throw new Problem("انتهت الجلسة، سجّل الدخول مجدداً", 401);
  return user as { id: string; email: string; user_metadata: { name: string } };
}
