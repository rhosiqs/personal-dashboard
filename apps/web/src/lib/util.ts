export function uid(n = 12) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => a[x % a.length]).join("");
}

export const pad = (n: number, l = 2) => String(Math.floor(n)).padStart(l, "0");

export function downloadText(name: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  }
}

export function slug(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export function cx(...a: (string | false | null | undefined)[]) { return a.filter(Boolean).join(" "); }

/**
 * Font size for a line of monospace digits that should fill the space it has: as large as fits `chars`
 * characters (in ems of 0.6 each) across `w` and one line of `lineH` ems in `h`, between `min` and `max`.
 */
export function fitDigits(w: number, h: number, chars: number, { min = 20, max = 360, lineH = 1.1, fill = 0.92 } = {}) {
  const byW = (w * fill) / (chars * 0.6);
  const byH = h / lineH;
  return Math.round(Math.max(min, Math.min(max, byW, byH)));
}
export const clampN = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
