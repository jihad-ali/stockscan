import { scan } from "../../server/quick";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import nodemailer from "nodemailer";
import {
  db,
  account,
  issue,
  digest,
  Problem,
  passwordHash,
  verify,
  restrict,
  token,
} from "../../server/db";
export const runtime = "nodejs";
const uuid = z.uuid(),
  cookie = "stockscan_session";
const mime = {
  jpg: "image/jpeg",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  json: "application/json",
  csv: "text/csv;charset=utf-8",
};
const noCache = { "Cache-Control": "private, no-store" };
const json = (v: unknown, status = 200) =>
  NextResponse.json(v, { status, headers: noCache });
function failure(e: unknown) {
  if (e instanceof Problem) return json({ message: e.message }, e.status);
  if (e instanceof z.ZodError || e instanceof SyntaxError)
    return json({ message: "تحقق من البيانات المدخلة وطول كلمة المرور" }, 400);
  const err = e as { code?: string; message?: string; constraint?: string };
  if (
    err.code === "P0001" ||
    err.code?.startsWith("23") ||
    err.code?.startsWith("22")
  )
    return json(
      {
        message:
          err.code === "P0001"
            ? err.message
            : err.constraint || "بيانات غير صالحة",
        code: err.code,
      },
      409,
    );
  console.error("StockScan request failed", err.code || "internal");
  return json({ message: "تعذر الاتصال بالخدمة، تحقق من إعدادات الخادم" }, 503);
}
type Route = { params: Promise<{ op: string }> };
export async function POST(req: NextRequest, { params }: Route) {
  try {
    const { op } = await params;
    if (
      req.headers.get("x-stockscan") !== "1" ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      throw new Problem("Forbidden", 403);
    const session = req.cookies.get(cookie)?.value || "";
    const upload = op === "upload";
    const max = upload ? 32 * 1024 * 1024 : 4 * 1024 * 1024;
    if (Number(req.headers.get("content-length")) > max)
      throw new Problem("حجم الملف كبير", 413);
    const body = upload ? {} : await req.json();
    let newCookie: string | undefined;
    const result = await db(async (c) => {
      if (op === "login" || op === "forgot") {
        const email = z
          .string()
          .trim()
          .email()
          .max(254)
          .parse(body.email)
          .toLowerCase();
        const bucket = digest(op + ":" + email);
        await c.query("delete from auth_attempts where expires<=now()");
        const rate = (
          await c.query(
            "insert into auth_attempts values($1,1,now()+interval '15 minutes') on conflict(bucket) do update set hits=auth_attempts.hits+1 returning hits",
            [bucket],
          )
        ).rows[0];
        if (rate.hits > (op === "login" ? 12 : 4))
          return json({ message: "حاول بعد 15 دقيقة" }, 429);
        const row = (
          await c.query(
            "select id,password_hash from accounts where email=$1",
            [email],
          )
        ).rows[0];
        if (op === "forgot") {
          const { APP_URL, SMTP_URL, MAIL_FROM, RESEND_API_KEY } = process.env;
          if (
            (!SMTP_URL && !RESEND_API_KEY) ||
            !MAIL_FROM ||
            !APP_URL?.startsWith("https://")
          )
            throw new Problem(
              "إرسال البريد غير مفعّل. راجع إعدادات استعادة الحساب.",
              503,
            );
          if (row) {
            const value = await issue(c, row.id, "reset");
            const link = new URL("/#reset=" + value, APP_URL).href;
            const message = {
              from: MAIL_FROM,
              to: email,
              subject: "StockScan • استعادة كلمة المرور",
              text: "رابط استعادة الحساب صالح لمدة 30 دقيقة\n" + link,
            };
            if (RESEND_API_KEY) {
              const sent = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + RESEND_API_KEY,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(message),
                signal: AbortSignal.timeout(10000),
              });
              if (!sent.ok) throw new Problem("تعذر إرسال البريد", 503);
            } else
              await nodemailer.createTransport(SMTP_URL!).sendMail(message);
          }
          return json(true);
        }
        const password = z.string().min(1).max(256).parse(body.password);
        if (
          !(await verify(password, row?.password_hash || "unavailable")) ||
          !row
        )
          return json({ message: "البريد أو كلمة المرور غير صحيحة" }, 401);
        await c.query("delete from auth_attempts where bucket=$1", [bucket]);
        newCookie = await issue(c, row.id, "login");
        return json(await account(c, newCookie));
      }
      if (op === "reset") {
        const password = z.string().min(12).max(256).parse(body.password);
        const reset = z.string().length(64).parse(body.reset);
        const row = (
          await c.query(
            "delete from account_tokens where digest=$1 and purpose='reset' and expires>now() returning owner_id",
            [digest(reset)],
          )
        ).rows[0];
        if (!row) throw new Problem("الرابط منتهي أو مستخدم");
        await c.query("update accounts set password_hash=$1 where id=$2", [
          await passwordHash(password),
          row.owner_id,
        ]);
        await c.query("delete from account_tokens where owner_id=$1", [
          row.owner_id,
        ]);
        newCookie = await issue(c, row.owner_id, "login");
        return json(await account(c, newCookie));
      }
      if (op === "logout") {
        await c.query(
          "delete from account_tokens where purpose='login' and digest=$1",
          [digest(session)],
        );
        newCookie = "";
        return json(true);
      }
      if (op === "session" && !session) return json(null);
      const user = await account(c, session);
      if (op === "session") return json(user);
      if (op === "profile") {
        const name = z.string().trim().min(1).max(120).parse(body.name);
        await c.query("update accounts set name=$1 where id=$2", [
          name,
          user.id,
        ]);
        return json({ ...user, user_metadata: { name } });
      }
      if (op === "links") {
        const paths = z.array(uuid).max(50).parse(body.paths);
        await c.query("delete from image_links where expires<now()");
        const links = [];
        for (const path of paths) {
          const key = token();
          const insert = await c.query(
            "insert into image_links select $1,id,now()+interval '30 days' from files where id=$2 and owner_id=$3 and ext='jpg'",
            [digest(key), path, user.id],
          );
          if (!insert.rowCount) throw new Problem("الصورة غير موجودة", 404);
          links.push({ path, key });
        }
        return json(links);
      }
      await restrict(c, user.id);
      switch (op) {
        case "stores":
          return json(
            (
              await c.query(
                "select id,name,rev::int from stores order by name,id",
              )
            ).rows,
          );
        case "read_stock":
          return json(
            (
              await c.query("select read_stock($1) as snapshot", [
                uuid.parse(body.s),
              ])
            ).rows[0].snapshot,
          );
        case "apply_stock": {
          const { s, r, k, a, d } = z
            .object({
              s: uuid,
              r: z.number().int().min(-1),
              k: uuid,
              a: z.string().max(32),
              d: z.record(z.string(), z.unknown()),
            })
            .parse(body);
          if (a === "quick" || a === "count") {
            await scan(c, s, k, a, d);
            return json(true);
          }
          await c.query("select apply_stock($1,$2,$3,$4,$5)", [
            s,
            r,
            k,
            a,
            JSON.stringify(d),
          ]);
          return json(true);
        }
        case "logs": {
          const {
            store,
            product,
            session: sessionId,
            start,
            end,
            counts,
            desc,
            limit,
            offset,
          } = z
            .object({
              store: uuid,
              product: uuid.optional(),
              session: uuid.optional(),
              start: z.string().datetime().optional(),
              end: z.string().datetime().optional(),
              counts: z.boolean().optional(),
              desc: z.boolean().optional(),
              limit: z.number().int().min(1).max(500),
              offset: z.number().int().min(0),
            })
            .parse(body);
          const rows = await c.query(
            `select to_jsonb(l) item from inventory_transactions l where store=$1 and ($2::uuid is null or product=$2) and ($3::uuid is null or session=$3) and ($4::timestamptz is null or stamp>=$4) and ($5::timestamptz is null or stamp<$5) and (not $6::boolean or kind in ('مسح','إضافة','تراجع')) order by id ${desc ? "desc" : "asc"} limit $7 offset $8`,
            [store, product, sessionId, start, end, !!counts, limit, offset],
          );
          return json(rows.rows.map((x) => x.item));
        }
        case "upload": {
          const ext = z
            .enum(["jpg", "csv", "xlsx", "json"])
            .parse(req.nextUrl.searchParams.get("ext"));
          const file = Buffer.from(await req.arrayBuffer());
          if (
            !file.length ||
            file.length > max ||
            (ext === "jpg" && file.readUInt16BE(0) !== 0xffd8)
          )
            throw new Problem("ملف غير صالح");
          return json(
            (
              await c.query(
                "insert into files(ext,content) values ($1,$2) returning id",
                [ext, file],
              )
            ).rows[0].id,
          );
        }
        default:
          throw new Problem("Unknown operation", 404);
      }
    });
    if (newCookie !== undefined)
      result.cookies.set(cookie, newCookie, {
        httpOnly: true,
        sameSite: "lax",
        secure:
          req.headers.get("x-forwarded-proto") === "https" ||
          req.nextUrl.protocol === "https:" ||
          !!process.env.RAILWAY_ENVIRONMENT,
        path: "/",
        maxAge: newCookie ? 2592000 : 0,
      });
    return result;
  } catch (e) {
    return failure(e);
  }
}
export async function GET(req: NextRequest, { params }: Route) {
  try {
    const { op } = await params;
    const file = await db(async (c) => {
      if (op === "image") {
        const key = z
          .string()
          .length(64)
          .parse(req.nextUrl.searchParams.get("key"));
        return (
          await c.query(
            "select f.content,f.ext from image_links l join files f on f.id=l.file_id where l.digest=$1 and l.expires>now() and f.ext='jpg'",
            [digest(key)],
          )
        ).rows[0];
      }
      if (op !== "file") throw new Problem("Not found", 404);
      const user = await account(c, req.cookies.get(cookie)?.value || "");
      await restrict(c, user.id);
      return (
        await c.query("select content,ext from files where id=$1", [
          uuid.parse(req.nextUrl.searchParams.get("id")),
        ])
      ).rows[0];
    });
    if (!file) throw new Problem("Not found", 404);
    return new Response(new Uint8Array(file.content), {
      headers: {
        ...noCache,
        "Content-Type": mime[file.ext as keyof typeof mime],
        "Content-Disposition":
          file.ext === "jpg"
            ? "inline"
            : 'attachment; filename="StockScan.' + file.ext + '"',
      },
    });
  } catch (e) {
    return failure(e);
  }
}
