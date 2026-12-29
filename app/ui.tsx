import { useState } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { Footprints, Camera, ImagePlus } from "lucide-react";
import { api, client, fileUrl } from "./client";
export const useClient = () => client;
const buttonVariants = cva("btn", {
  variants: {
    variant: {
      default: "primary",
      outline: "outlineBtn",
      destructive: "danger",
      success: "success",
    },
  },
  defaultVariants: { variant: "outline" },
});
export function Button({
  variant,
  asChild,
  ...props
}: React.ComponentProps<"button"> & {
  variant?: "default" | "outline" | "destructive" | "success";
  asChild?: boolean;
}) {
  const Tag = asChild ? Slot : "button";
  return (
    <Tag
      type="button"
      {...props}
      className={buttonVariants({ variant, className: props.className })}
    />
  );
}
export function Field({
  label,
  value,
  on,
  ...props
}: {
  label: string;
  value: string | number;
  on: (s: string) => void;
} & React.ComponentProps<"input">) {
  return (
    <label>
      {label}
      <input
        dir="auto"
        value={value}
        onChange={(e) => on(e.target.value)}
        {...props}
      />
    </label>
  );
}
export function Select({
  label,
  value,
  on,
  options,
}: {
  label: string;
  value: string;
  on: (s: string) => void;
  options: (string | string[])[];
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => on(e.target.value)}>
        {options.map((x) =>
          Array.isArray(x) ? (
            <option key={x[0]} value={x[0]}>
              {x[1]}
            </option>
          ) : (
            <option key={x}>{x}</option>
          ),
        )}
      </select>
    </label>
  );
}
export function PhotoView({ path }: { path?: string }) {
  const url = path ? fileUrl(path) : "";
  return url ? (
    <img className="photo" src={url} alt="صورة" />
  ) : (
    <div className="photo">
      <Footprints />
    </div>
  );
}
export async function upload(file: Blob, ext: string) {
  const { data, error } = await api<string>("upload?ext=" + ext, file);
  if (error) throw error;
  return data;
}
export function Uploader({
  quality,
  on,
}: {
  quality: number;
  on: (paths: string[]) => void;
}) {
  const [pending, set] = useState<File[]>([]),
    [busy, B] = useState(false),
    [msg, M] = useState("");
  async function run(files: File[]) {
    B(true);
    let i = 0;
    const paths: string[] = [];
    try {
      for (const f of files) {
        M("رفع الصورة " + (i + 1) + " / " + files.length);
        const img = new Image(),
          url = URL.createObjectURL(f);
        img.src = url;
        try {
          await img.decode();
        } finally {
          URL.revokeObjectURL(url);
        }
        const canvas = document.createElement("canvas"),
          scale = Math.min(1, 1800 / Math.max(img.width, img.height));
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        canvas
          .getContext("2d")!
          .drawImage(img, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, "image/jpeg", quality / 100),
        );
        if (!blob) throw Error();
        paths.push(await upload(blob, "jpg"));
        i++;
      }
      M("");
      set([]);
    } catch {
      set(files.slice(i));
      M("تعذر رفع الصورة، تحقق من الاتصال وصيغة الملف");
    } finally {
      if (paths.length) on(paths);
      B(false);
    }
  }
  return (
    <div className="row">
      {[true, false].map((cam) => (
        <label className="btn outlineBtn" key={String(cam)}>
          {cam ? (
            <>
              <Camera />
              تصوير
            </>
          ) : (
            <>
              <ImagePlus />
              المعرض
            </>
          )}
          <input
            hidden
            disabled={busy}
            type="file"
            accept="image/*"
            multiple={!cam}
            capture={cam ? "environment" : undefined}
            onChange={(e) => {
              run(Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
        </label>
      ))}
      {msg}
      {busy && <progress />}
      {!!pending.length && !busy && (
        <Button onClick={() => run(pending)}>إعادة المحاولة</Button>
      )}
    </div>
  );
}
