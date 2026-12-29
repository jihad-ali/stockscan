import type { Snapshot, Log, Action } from "./model";
export type User = {
  id: string;
  email: string;
  user_metadata: { name: string };
};
type Failure = { message: string; code?: string };
export async function api<T>(
  op: string,
  payload: object = {},
): Promise<{ data: T; error: null } | { data: null; error: Failure }> {
  try {
    const binary = payload instanceof Blob;
    const response = await fetch("/api/" + op, {
      method: "POST",
      headers: {
        "X-StockScan": "1",
        "Content-Type": binary
          ? "application/octet-stream"
          : "application/json",
      },
      body: binary ? payload : JSON.stringify(payload),
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401 && op !== "login")
        window.dispatchEvent(new Event("sessionexpired"));
      return { data: null, error: data };
    }
    return { data, error: null };
  } catch {
    return { data: null, error: { message: "تعذر الاتصال بالخادم" } };
  }
}
export const client = {
  stores: () => api<{ id: string; name: string; rev: number }[]>("stores"),
  read: (s: string) => api<Snapshot>("read_stock", { s }),
  write: (body: { s: string; r: number; k: string; a: Action; d: object }) =>
    api<boolean>("apply_stock", body),
  logs: (body: {
    store: string;
    product?: string;
    session?: string;
    start?: string;
    end?: string;
    desc?: boolean;
    counts?: boolean;
    offset: number;
    limit: number;
  }) => api<Log[]>("logs", body),
  links: (paths: string[]) =>
    api<{ path: string; key: string }[]>("links", { paths }),
  profile: async (name: string) => {
    const r = await api<User>("profile", { name });
    if (r.data)
      window.dispatchEvent(new CustomEvent("stockuser", { detail: r.data }));
    return r;
  },
  logout: async () => {
    const r = await api("logout");
    if (r.error) alert(r.error.message);
    else window.location.replace("/");
  },
};
export const fileUrl = (id: string) => "/api/file?id=" + encodeURIComponent(id);
