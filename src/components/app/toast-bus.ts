/** Minimal toast event bus (no dependency). Toaster in the app shell subscribes. */
export type ToastItem = { id: number; text: string; tone: "success" | "error" | "info" };
type Fn = (t: ToastItem) => void;
const subs = new Set<Fn>();
let n = 0;
export function toast(text: string, tone: ToastItem["tone"] = "success") {
  const item = { id: ++n, text, tone };
  subs.forEach((f) => f(item));
}
export function subscribe(f: Fn) { subs.add(f); return () => { subs.delete(f); }; }
