import path from "node:path";
import type { FastifyInstance } from "fastify";
import { nanoid } from "nanoid";
import type { Store } from "../store/store.js";
import { atomicWrite } from "../store/atomic.js";
import { imagesDir, sniffImage } from "./images.js";

const PAGE_MAX = 1024 * 1024;
const ICON_MAX = 256 * 1024;
const TIMEOUT = 8000;
const UA = "Mozilla/5.0 (X11; Linux x86_64) personal-dashboard link preview";

/** Read at most `max` bytes of a response body. */
async function readCapped(res: Response, max: number): Promise<Buffer> {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const parts: Buffer[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(Buffer.from(value)); n += value.length;
    if (n >= max) { await reader.cancel().catch(() => undefined); break; }
  }
  return Buffer.concat(parts).subarray(0, max);
}

async function get(url: string, max: number) {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT), headers: { "user-agent": UA, accept: "text/html,image/*;q=0.9,*/*;q=0.5" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { res, body: await readCapped(res, max) };
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).trim();
const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(2).find((x) => x !== undefined);

/** Site name and icon candidates from a page's HTML (no scripts run). */
export function parseHead(html: string, base: string) {
  const head = html.slice(0, 300_000);
  const metas = head.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (key: string) => {
    for (const m of metas) if ((attr(m, "property") ?? attr(m, "name"))?.toLowerCase() === key) { const c = attr(m, "content"); if (c) return decode(c); }
    return undefined;
  };
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const name = meta("og:site_name") ?? meta("application-name") ?? (title ? decode(title).replace(/\s+/g, " ") : undefined);
  const icons: { href: string; size: number }[] = [];
  for (const l of head.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = attr(l, "rel")?.toLowerCase() ?? "";
    const href = attr(l, "href");
    if (!href || !/\b(icon|apple-touch-icon)\b/.test(rel)) continue;
    if (/\.svg(\?|$)/i.test(href) || attr(l, "type")?.includes("svg")) continue; // SVG icons are not stored
    const size = Number(/(\d+)x\d+/.exec(attr(l, "sizes") ?? "")?.[1] ?? (rel.includes("apple") ? 180 : 32));
    try { icons.push({ href: new URL(decode(href), base).href, size }); } catch { /* bad URL */ }
  }
  // Prefer an icon close to 64 px, then larger ones.
  icons.sort((a, b) => Math.abs(a.size - 64) - Math.abs(b.size - 64));
  return { name: name?.slice(0, 200), icons: icons.map((i) => i.href) };
}

/**
 * GET /api/linkinfo?url=…: the site's name and icon for a Quick link (2026-12-21). The server fetches
 * the page itself (only http and https, 8 s, at most 1 MB), stores the icon with the board images and
 * returns its file name. Nothing is fetched until a link is added or "Fetch" is pressed.
 */
export async function registerLinkInfoRoutes(app: FastifyInstance, store: Store) {
  app.get<{ Querystring: { url?: string } }>("/api/linkinfo", async (req, reply) => {
    let url: URL;
    try { url = new URL(String(req.query.url ?? "")); } catch { return reply.code(400).send({ error: "Give a full http or https address" }); }
    if (!/^https?:$/.test(url.protocol)) return reply.code(400).send({ error: "Only http and https addresses" });
    let name: string | undefined, icons: string[] = [];
    let finalUrl = url.href;
    try {
      const { res, body } = await get(url.href, PAGE_MAX);
      finalUrl = res.url || url.href;
      if ((res.headers.get("content-type") ?? "").includes("html")) ({ name, icons } = parseHead(body.toString("utf8"), finalUrl));
    } catch (e) {
      req.log.debug({ err: (e as Error).message }, "linkinfo page");
    }
    icons.push(new URL("/favicon.ico", finalUrl).href);
    let icon: string | undefined;
    for (const href of [...new Set(icons)].slice(0, 5)) {
      try {
        const { body } = await get(href, ICON_MAX);
        const ext = sniffImage(body);
        if (!ext || body.length < 16) continue;
        icon = `${nanoid(16)}.${ext}`;
        await atomicWrite(path.join(imagesDir(store), icon), body);
        break;
      } catch { /* next candidate */ }
    }
    const host = new URL(finalUrl).hostname.replace(/^www\./, "");
    return { name: name || host, host, ...(icon ? { icon } : {}) };
  });
}
