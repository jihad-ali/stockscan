import { QuickEntry, KnownEntry, Details } from "./QuickEntry";
import { useRef, useEffect, useState } from "react";
import { SwitchCamera, Flashlight, X, Undo2, ScanBarcode } from "lucide-react";
import {
  ScanLock,
  active,
  matches,
  blank,
  variant,
  title,
  total,
  Product,
  Variant,
} from "./model";
import { Button as B, Field, PhotoView, Select } from "./ui";
import type { Props } from "./App";
export function Camera({
  on,
  close,
}: {
  on: (s: string) => void;
  close: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    cb = useRef(on),
    track = useRef<MediaStreamTrack | null>(null);
  cb.current = on;
  const [devices, D] = useState<MediaDeviceInfo[]>([]),
    [id, I] = useState(""),
    [torch, T] = useState(false),
    [lit, L] = useState(false),
    [msg, M] = useState(""),
    [manual, A] = useState("");
  useEffect(() => {
    let stop: (() => void) | undefined,
      dead = false,
      stream: MediaStream | undefined;
    async function start() {
      try {
        M("جارٍ تشغيل الكاميرا…");
        T(false);
        L(false);
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const { BarcodeFormat: F, DecodeHintType: H } =
          await import("@zxing/library");
        if (dead) return;
        const reader = new BrowserMultiFormatReader(
          new Map([
            [
              H.POSSIBLE_FORMATS,
              [
                F.EAN_13,
                F.EAN_8,
                F.UPC_A,
                F.UPC_E,
                F.CODE_128,
                F.CODE_39,
                F.ITF,
                F.QR_CODE,
              ],
            ],
          ]),
        );
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(id
              ? { deviceId: { exact: id } }
              : { facingMode: { ideal: "environment" } }),
            width: { ideal: 1280 },
          },
          audio: false,
        });
        if (dead) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const t = (track.current = stream.getVideoTracks()[0]);
        T(!!(t.getCapabilities?.() as { torch?: boolean })?.torch);
        D(
          (await navigator.mediaDevices.enumerateDevices()).filter(
            (x) => x.kind === "videoinput",
          ),
        );
        if (dead) return;
        const controls = await reader.decodeFromStream(
          stream,
          video.current!,
          (r) => {
            if (!dead && r) cb.current(r.getText());
          },
        );
        stop = () => controls.stop();
        if (dead) stop();
        else M("");
      } catch {
        stream?.getTracks().forEach((t) => t.stop());
        M(
          "تعذر فتح الكاميرا. استخدم HTTPS واسمح بالوصول للكاميرا من إعدادات المتصفح أو أدخل الرمز يدوياً.",
        );
      }
    }
    start();
    return () => {
      dead = true;
      stop?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [id]);
  return (
    <>
      <div className="camera">
        <video autoPlay muted playsInline ref={video} />
        <div className="target" />
        <div className="row">
          <B onClick={close}>
            <X /> إغلاق
          </B>
          {devices.length > 1 && (
            <B
              aria-label="تبديل الكاميرا"
              onClick={() =>
                I(
                  devices[
                    (devices.findIndex(
                      (x) =>
                        x.deviceId === track.current?.getSettings().deviceId,
                    ) +
                      1) %
                      devices.length
                  ].deviceId,
                )
              }
            >
              <SwitchCamera />
            </B>
          )}
          {torch && (
            <B
              aria-label="الفلاش"
              onClick={async () => {
                try {
                  await track.current?.applyConstraints({
                    advanced: [{ torch: !lit } as MediaTrackConstraintSet],
                  });
                  L(!lit);
                } catch {
                  M("الفلاش غير متاح");
                }
              }}
            >
              <Flashlight />
            </B>
          )}
        </div>
      </div>
      {msg && <p>{msg}</p>}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          on(manual.trim());
          A("");
        }}
      >
        <input
          placeholder="إدخال الباركود يدوياً"
          aria-label="باركود"
          value={manual}
          onChange={(e) => A(e.target.value)}
          maxLength={512}
          required
        />
        <B type="submit">
          <ScanBarcode />
          بحث
        </B>
      </form>
    </>
  );
}
export function Scanner({
  db,
  go,
  commit,
  initial,
}: Props & { initial: string }) {
  const cfg = db.store.settings,
    session = active(db),
    ps = db.products.filter((p) => !p.archived);
  const [manualVariant, V] = useState("");
  const [code, C] = useState(initial),
    [selected, S] = useState(""),
    [qty, Q] = useState("1"),
    [adding, Add] = useState<Product>(),
    [msg, M] = useState(""),
    [last, L] = useState(initial),
    [paused, H] = useState(false);
  const lock = useRef(new ScanLock()),
    audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      audio.current?.close();
    },
    [],
  );
  const found = matches(ps, code),
    chosen =
      found.find((x) => x.v.id === selected) ||
      (found.length === 1 ? found[0] : undefined);
  const op = db.logs.find((l) => ["مسح", "إضافة", "تراجع"].includes(l.kind));
  function feedback() {
    try {
      if (cfg.vibrate) navigator.vibrate?.(70);
      if (cfg.sound) {
        const ctx = (audio.current ??= new AudioContext());
        ctx.resume();
        const osc = ctx.createOscillator(),
          gain = ctx.createGain();
        gain.gain.value = 0.07;
        osc.frequency.value = 920;
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.09);
      }
    } catch {}
  }
  function next() {
    V("");
    lock.current.busy = false;
    lock.current.last = code || lock.current.last;
    C("");
    S("");
    Q("1");
    Add(undefined);
    H(!cfg.back);
  }
  function count(
    v: Variant,
    n: number,
    barcode = code,
    edit?: Details & { version: number },
  ) {
    if (!audio.current && cfg.sound && typeof AudioContext !== "undefined")
      audio.current = new AudioContext();
    if (!Number.isSafeInteger(n) || n < 1) {
      M("أدخل كمية صحيحة");
      return;
    }
    commit(
      "count",
      { session: session?.id, variant: v.id, qty: n, barcode, edit },
      () => {
        feedback();
        next();
        M("تم تسجيل " + n + " • " + v.color + " " + v.size);
      },
    );
  }
  function detect(raw: string) {
    const c = raw.trim();
    if (!c || c.length > 512) {
      M("باركود غير صالح");
      return;
    }
    if (!lock.current.accept(c)) return;
    C(c);
    L(c);
    M("");
    const hit = matches(ps, c);
    if (cfg.auto && hit.length === 1) count(hit[0].v, 1, c);
  }
  function saved(n: number, color: string, size: string) {
    feedback();
    next();
    M("تم تسجيل " + n + " • " + color + " " + size);
  }
  return (
    <div className="scan">
      {!code && (
        <article>
          <div className="row">
            <h2>الجرد السريع</h2>
            <strong>
              {session
                ? total(db.counts.filter((c) => c.session === session.id)) +
                  " زوج"
                : "إضافة مباشرة للمخزون"}
            </strong>
          </div>
          {!session && <B onClick={() => go(5)}>بدء جلسة جرد</B>}
          {!code && !paused ? (
            <Camera on={detect} close={() => go(0)} />
          ) : !code ? (
            <B onClick={() => H(false)}>مسح التالي</B>
          ) : null}
          {msg && <p role="status">{msg}</p>}
          {last && (
            <p>
              آخر رمز <bdi>{last}</bdi>
            </p>
          )}
          {!code && last && (
            <B
              onClick={() => {
                C(last);
                H(false);
              }}
            >
              مسح نفس الكود مرة ثانية
            </B>
          )}
          {!code && (
            <details>
              <summary>عدّ يدوي بدون باركود</summary>
              <Select
                label="الموديل والنمرة"
                value={manualVariant}
                on={V}
                options={[
                  ["", "اختر المتغير"],
                  ...ps.flatMap((p) =>
                    p.variants.map((v) => [
                      v.id,
                      [title(p), v.color, v.size, v.sku].join(" • "),
                    ]),
                  ),
                ]}
              />
              <Field
                label="الكمية"
                value={qty}
                on={Q}
                type="number"
                min={1}
                inputMode="numeric"
              />
              <B
                disabled={!manualVariant}
                onClick={() => {
                  const v = ps
                    .flatMap((p) => p.variants)
                    .find((x) => x.id === manualVariant);
                  if (v) count(v, +qty, "");
                }}
              >
                تسجيل يدوي
              </B>
              <B
                onClick={() =>
                  go(9, { ...blank(), variants: [variant(cfg.system)] })
                }
              >
                منتج بدون باركود
              </B>
            </details>
          )}
          {op && (
            <div className="row">
              <span>
                {op.kind} • {op.snapshot.name} {op.snapshot.color}{" "}
                {op.snapshot.size} ({op.delta})
              </span>
              {op.kind !== "تراجع" && (
                <B onClick={() => commit("undo", { transaction: op.id })}>
                  <Undo2 />
                  تراجع
                </B>
              )}
            </div>
          )}
        </article>
      )}
      {code && (
        <article className="sheet quickSheet">
          <div className="quickHead">
            <bdi>{code}</bdi>
            <B
              aria-label="إلغاء المسح"
              onClick={() => {
                next();
                H(false);
              }}
            >
              <X />
            </B>
          </div>
          {!found.length || adding ? (
            <>
              <QuickEntry
                key={code + (adding?.id || "")}
                config={cfg}
                products={ps}
                model={adding}
                save={(entry, n) =>
                  commit(
                    "quick",
                    { ...entry, session: session?.id, barcode: code, qty: n },
                    () => saved(n, entry.color, entry.size),
                  )
                }
              />
              {adding && <B onClick={() => Add(undefined)}>رجوع</B>}
            </>
          ) : (
            <>
              {found.length > 1 && (
                <>
                  <h2>اختر اللون والنمرة</h2>
                  <div className="row">
                    {found.map(({ p, v }) => (
                      <B
                        key={v.id}
                        variant={selected === v.id ? "default" : "outline"}
                        onClick={() => S(v.id)}
                      >
                        {p.name || p.brand || title(p)} • {v.color} • {v.size}
                      </B>
                    ))}
                  </div>
                </>
              )}
              {chosen && (
                <>
                  <div className="known">
                    {chosen.p.images.length > 0 && (
                      <PhotoView
                        path={
                          chosen.p.images.find(
                            (i) => i.color === chosen.v.color,
                          )?.path || chosen.p.images[0].path
                        }
                      />
                    )}
                    <div>
                      <small>الماركة</small>
                      <strong>{chosen.p.brand || title(chosen.p)}</strong>
                    </div>
                    <div>
                      <small>اللون</small>
                      <strong>{chosen.v.color || "—"}</strong>
                    </div>
                    <div>
                      <small>النمرة</small>
                      <strong>{chosen.v.size || "—"}</strong>
                    </div>
                  </div>
                  <p>
                    {session ? "المعدود في الجلسة" : "المخزون الحالي"} •{" "}
                    {session
                      ? db.counts.find(
                          (c) =>
                            c.session === session.id &&
                            c.variant === chosen.v.id,
                        )?.qty || 0
                      : chosen.v.qty}{" "}
                    زوج
                  </p>
                  <KnownEntry
                    key={chosen.v.id}
                    p={chosen.p}
                    v={chosen.v}
                    currency={cfg.currency}
                    save={(n, edit) => count(chosen.v, n, code, edit)}
                  />
                </>
              )}
              <div className="row">
                {(chosen || new Set(found.map((x) => x.p.id)).size === 1) && (
                  <B onClick={() => Add(chosen?.p || found[0].p)}>
                    + لون أو نمرة
                  </B>
                )}
                {chosen && (
                  <B onClick={() => go(9, chosen.p, [], code)}>تعديل المنتج</B>
                )}
              </div>
            </>
          )}
        </article>
      )}
    </div>
  );
}
