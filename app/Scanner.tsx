import { useRef, useEffect, useState } from "react";
import { SwitchCamera, Flashlight, X, Undo2, ScanBarcode } from "lucide-react";
import {
  ScanLock,
  active,
  matches,
  blank,
  duplicate,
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
    [pid, P] = useState(""),
    [msg, M] = useState(""),
    [notes, N] = useState(""),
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
    N("");
    P("");
    H(!cfg.back);
  }
  function count(v: Variant, n: number, barcode = code) {
    if (!audio.current && cfg.sound && typeof AudioContext !== "undefined")
      audio.current = new AudioContext();
    if (!Number.isSafeInteger(n) || n < 1) {
      M("أدخل كمية صحيحة");
      return;
    }
    commit(
      "count",
      { session: session?.id, variant: v.id, qty: n, barcode, notes },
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
  function add(p: Product = blank(), color = "") {
    const v = variant(cfg.system, color, "", code);
    go(9, { ...p, variants: [...p.variants, v] }, [], code);
  }
  const model = ps.find((x) => x.id === pid),
    recent = ps.find((p) => p.id === op?.product) || ps[0];
  return (
    <div className="scan">
      <article>
        <div className="row">
          <h2>{cfg.quick ? "الجرد السريع" : "مسح الباركود"}</h2>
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
            تأكيد تكرار نفس الرمز
          </B>
        )}
        {!code && (
          <details>
            <summary>عدّ يدوي بدون باركود</summary>
            <Select
              label="الموديل والمقاس"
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
      {code && (
        <article className="sheet">
          <bdi>{code}</bdi>
          <h2>
            {found.length > 1
              ? "باركود مشترك • اختر اللون والمقاس"
              : found.length
                ? "تأكيد العد"
                : "باركود جديد"}
          </h2>
          {found.length > 1 && (
            <div className="row">
              {found.map(({ p, v }) => (
                <B
                  key={v.id}
                  variant={selected === v.id ? "default" : "outline"}
                  onClick={() => S(v.id)}
                >
                  {title(p)} • {v.color} {v.system} {v.size}
                </B>
              ))}
            </div>
          )}
          {chosen && (
            <>
              <div className="row">
                <PhotoView
                  path={
                    chosen.p.images.find((i) => i.color === chosen.v.color)
                      ?.path || chosen.p.images[0]?.path
                  }
                />
                <strong>
                  {title(chosen.p)} • {chosen.v.color} {chosen.v.size}
                </strong>
                الكمية{" "}
                {session
                  ? db.counts.find(
                      (c) =>
                        c.session === session.id && c.variant === chosen.v.id,
                    )?.qty || 0
                  : chosen.v.qty}
              </div>
              <div className="row">
                <B variant="success" onClick={() => count(chosen.v, 1)}>
                  إضافة زوج +1
                </B>
                <Field
                  label="الكمية"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={qty}
                  on={Q}
                />
                <B variant="default" onClick={() => count(chosen.v, +qty)}>
                  تسجيل {qty}
                </B>
              </div>
              <Field label="ملاحظات" value={notes} on={N} />
              <B onClick={() => go(9, chosen.p, [], code)}>
                تعديل وإضافة صور
              </B>{" "}
              <B onClick={() => add(chosen.p, chosen.v.color)}>مقاس جديد</B>{" "}
              <B onClick={() => add(chosen.p)}>لون جديد</B>
            </>
          )}
          {!found.length && (
            <div className="row">
              <B variant="default" onClick={() => add()}>
                إنشاء موديل جديد
              </B>
              <B
                onClick={() =>
                  commit(
                    "save",
                    {
                      ...blank(),
                      variants: [
                        {
                          ...variant(cfg.system, "", "", code),
                          sku: "TMP-" + crypto.randomUUID(),
                        },
                      ],
                    },
                    next,
                  )
                }
              >
                حفظ مؤقت واستكمال لاحقاً
              </B>
              {recent && (
                <>
                  <B onClick={() => add(recent)}>نفس الموديل</B>
                  <B
                    onClick={() =>
                      add(
                        recent,
                        op?.snapshot.color || recent.variants[0]?.color,
                      )
                    }
                  >
                    نفس اللون
                  </B>
                  <B
                    onClick={() => add({ ...duplicate(recent), variants: [] })}
                  >
                    نسخ آخر منتج
                  </B>
                </>
              )}
            </div>
          )}
          <Select
            label="ربط بموديل موجود"
            value={pid}
            on={P}
            options={[["", "اختر الموديل"], ...ps.map((p) => [p.id, title(p)])]}
          />
          {model && (
            <div className="row">
              {model.variants.map((v) => (
                <B
                  key={v.id}
                  onClick={() =>
                    go(
                      9,
                      {
                        ...model,
                        variants: model.variants.map((x) =>
                          x === v
                            ? {
                                ...v,
                                codes: Array.from(new Set([...v.codes, code])),
                              }
                            : x,
                        ),
                      },
                      [],
                      code,
                    )
                  }
                >
                  {v.color} {v.size}
                </B>
              ))}
              <B onClick={() => add(model, model.variants[0]?.color)}>
                إضافة مقاس
              </B>
              <B onClick={() => add(model)}>إضافة لون</B>
            </div>
          )}
          <B
            onClick={() => {
              next();
              H(false);
            }}
          >
            مسح التالي
          </B>
        </article>
      )}
    </div>
  );
}
