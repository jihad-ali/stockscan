export type Photo = { path: string; color: string };
export type Variant = {
  id: string;
  color: string;
  size: string;
  system: string;
  qty: number;
  sku: string;
  price: string;
  cost: string;
  codes: string[];
  extra: { hex: string; code: string };
};
export type Product = {
  id: string;
  name: string;
  brand: string;
  category: string;
  model: string;
  factory: string;
  internal: string;
  gender: string;
  description: string;
  notes: string;
  taxonomy: string;
  price: string;
  cost: string;
  compare: string;
  images: Photo[];
  variants: Variant[];
  version: number;
  exported?: number;
  uploaded?: number;
  archived?: boolean;
};
export type Config = {
  name: string;
  owner: string;
  phone: string;
  address: string;
  notes: string;
  currency: string;
  logo: string;
  system: string;
  men: string;
  women: string;
  kids: string;
  prefix: string;
  format: string;
  brands: string;
  customBrands?: boolean;
  categories: string;
  colors: string;
  required: string[];
  sound: boolean;
  vibrate: boolean;
  quick: boolean;
  back: boolean;
  auto: boolean;
  dark: boolean;
  quality: number;
  location: string;
  multi: boolean;
};
export type Store = { id: string; name: string; rev: number; settings: Config };
export type Session = {
  id: string;
  name: string;
  status: "active" | "paused" | "done";
  location: string;
  notes: string;
  started: string;
  ended: string;
  additive: boolean;
};
export type Count = {
  session: string;
  variant: string;
  product: string;
  qty: number;
  snapshot: Variant & { name: string };
};
export type Log = Omit<Count, "qty"> & {
  id: number;
  stamp: string;
  actor: string;
  kind: string;
  barcode: string;
  prev: number;
  next: number;
  delta: number;
  notes: string;
  reversal: number;
};
export type Snapshot = {
  store: Store;
  products: Product[];
  sessions: Session[];
  counts: Count[];
  logs: Log[];
  exports: {
    id: string;
    stamp: string;
    path: string;
    kind: string;
    items: { product: string; version: number; variants: number }[];
  }[];
};
export type Action =
  | "quick"
  | "save"
  | "store"
  | "start"
  | "finish"
  | "pause"
  | "resume"
  | "count"
  | "undo"
  | "archive"
  | "delete"
  | "deleteStore"
  | "bulk"
  | "export"
  | "upload";
export type Commit = (
  a: Action,
  d: object,
  after?: () => void,
  rev?: number,
  key?: string,
) => Promise<void>;
export const uid = () => crypto.randomUUID() as string;
const range = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => a + i).join(",");
export const presetBrands = ["Nike", "Skechers", "Puma", "Adidas"];
export const defaults: Config = {
  name: "",
  owner: "",
  phone: "",
  address: "",
  notes: "",
  currency: "USD",
  logo: "",
  system: "EU",
  men: range(39, 48),
  women: range(35, 42),
  kids: range(18, 38),
  prefix: "",
  format: "{model}-{color}-{size}",
  brands: presetBrands.join(","),
  customBrands: true,
  categories:
    "Sneakers,Running,Casual,Formal,Boots,Sandals,Slippers,Sports,Other",
  colors: "أسود,أبيض,رمادي,بيج,بني,كحلي,أزرق,أحمر,أخضر,وردي,متعدد الألوان",
  required: ["brand", "image", "price"],
  sound: true,
  vibrate: true,
  quick: true,
  back: true,
  auto: false,
  dark: false,
  quality: 82,
  location: "",
  multi: false,
};
export const split = (s: string) =>
  s
    .split(/[,،\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
export const uniq = (a: string[]) => Array.from(new Set(a.filter(Boolean)));
export const variant = (
  system = "EU",
  color = "",
  size = "",
  barcode = "",
): Variant => ({
  id: uid(),
  color,
  size,
  system,
  sku: "",
  qty: 0,
  codes: barcode ? [barcode] : [],
  price: "",
  cost: "",
  extra: { hex: "", code: "" },
});
export const blank = (): Product => ({
  id: uid(),
  name: "",
  model: "",
  factory: "",
  internal: "",
  brand: "",
  category: "",
  gender: "",
  description: "",
  notes: "",
  taxonomy: "",
  price: "",
  cost: "",
  compare: "",
  images: [],
  variants: [],
  version: 0,
});
export const duplicate = (p: Product): Product => ({
  ...p,
  id: uid(),
  version: 0,
  exported: undefined,
  uploaded: undefined,
  archived: false,
  images: [],
  internal: "",
  variants: p.variants.map((v) => ({
    ...v,
    id: uid(),
    sku: "",
    codes: [],
    qty: 0,
  })),
});
export const total = (vs: { qty: number }[]) =>
  vs.reduce((a, v) => a + v.qty, 0);
export const amount = (p: Product, k: "price" | "cost") =>
  p.variants.reduce((a, v) => a + Number(v[k] || p[k]) * v.qty, 0);
export const sku = (p: Product, v: Variant, c: Config) =>
  c.prefix +
  c.format
    .replaceAll("{model}", p.model || p.internal || p.id.slice(0, 8))
    .replaceAll("{color}", v.extra.code || v.color || "X")
    .replaceAll("{size}", v.size || "X")
    .replaceAll("{system}", v.system)
    .replaceAll("{id}", v.id.slice(0, 8))
    .replace(/\s+/g, "-");
export const requirements = {
  name: "اسم المنتج",
  color: "اللون",
  size: "النمرة",
  sku: "SKU",
  brand: "الماركة",
  category: "التصنيف",
  price: "سعر البيع",
  image: "الصورة",
  barcode: "الباركود",
  description: "الوصف",
  cost: "التكلفة",
  model: "الموديل",
};
export function check(p: Product, c: Config) {
  const vs = p.variants,
    all = uniq(["name", "color", "size", "sku", ...c.required]);
  const missing = all.filter((k) => {
    if (k === "image") return !p.images.length;
    if (k === "price" || k === "cost")
      return !vs.length || vs.some((v) => !(v[k] || p[k]));
    if (k === "barcode") return !vs.length || vs.some((v) => !v.codes.length);
    if (k === "color" || k === "size" || k === "sku")
      return !vs.length || vs.some((v) => !v[k].trim());
    return !String(p[k as keyof Product] || "").trim();
  });
  return {
    missing,
    percent: Math.round(100 * (1 - missing.length / all.length)),
    status:
      p.uploaded === p.version
        ? "تم الرفع على Shopify"
        : p.exported === p.version
          ? "تم التصدير"
          : p.exported
            ? "تم التعديل بعد التصدير"
            : !p.name || !vs.length
              ? "مسودة"
              : missing.length
                ? "ناقص بيانات"
                : "جاهز للتصدير",
  };
}
export const matches = (ps: Product[], code: string) =>
  ps.flatMap((p) =>
    p.variants
      .filter((v) => code && v.codes.includes(code))
      .map((v) => ({ p, v })),
  );
export const date = (s: string) =>
  new Date(s).toLocaleString("ar-EG-u-nu-latn");
export const title = (p: Product) =>
  p.name || p.model || p.variants[0]?.codes[0] || "مسودة";
export const active = (db: Snapshot) =>
  db.sessions.find((i) => i.status === "active");
export const findV = (db: Snapshot, id: string) =>
  db.products.flatMap((p) => p.variants).find((v) => v.id === id);
export class ScanLock {
  last = "";
  busy = false;
  accept(code: string) {
    if (!code || this.busy || this.last === code) return false;
    this.last = code;
    this.busy = true;
    return true;
  }
}

export function brandOptions(
  settings: Pick<Config, "brands" | "customBrands">,
  current = "",
) {
  const names = split(settings.brands || "");
  const options = settings.customBrands ? names : [...presetBrands, ...names];
  const seen = new Set<string>();
  const list = options.filter((x) => {
    const key = x.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (current && !list.includes(current)) list.push(current);
  return list;
}
