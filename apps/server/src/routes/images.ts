import fs from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { nanoid } from "nanoid";
import { IMAGE_MAX_BYTES, IMAGE_NAME_RE } from "@pd/shared";
import type { Store } from "../store/store.js";
import { atomicWrite } from "../store/atomic.js";

const types: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon" };

/** Detect the image type from its first bytes (never trust the declared type). SVG is not accepted. */
export function sniffImage(b: Buffer): keyof typeof types | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 6 && (b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a")) return "gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (b.length >= 6 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "ico";
  return null;
}

export function imagesDir(store: Store) { return path.join(store.dataDir, "images"); }

/** Images that no board element uses any more (older than a day, so a fresh upload is never caught mid-save). */
export async function removeUnusedImages(store: Store, now = Date.now()) {
  const used = new Set([
    ...(store.get("layout").elements ?? []).map((e) => e.image),
    ...store.get("quicklinks").groups.flatMap((g) => g.links.map((l) => l.icon)),
  ].filter(Boolean));
  const dir = imagesDir(store);
  let removed = 0;
  for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
    if (used.has(f) || !IMAGE_NAME_RE.test(f)) continue;
    const st = await fs.stat(path.join(dir, f)).catch(() => null);
    if (st && now - st.mtimeMs > 24 * 3600_000) { await fs.rm(path.join(dir, f), { force: true }); removed++; }
  }
  return removed;
}

export async function registerImageRoutes(app: FastifyInstance, store: Store) {
  await fs.mkdir(imagesDir(store), { recursive: true });
  app.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: IMAGE_MAX_BYTES }, (_req, body, done) => done(null, body));

  app.post("/api/images", { bodyLimit: IMAGE_MAX_BYTES }, async (req, reply) => {
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: "Send the image file as the request body" });
    const ext = sniffImage(body);
    if (!ext || ext === "ico") return reply.code(415).send({ error: "Only PNG, JPEG, GIF and WebP images can be added" });
    const name = `${nanoid(16)}.${ext}`;
    await atomicWrite(path.join(imagesDir(store), name), body);
    return { name };
  });

  app.get<{ Params: { name: string } }>("/api/images/:name", async (req, reply) => {
    const { name } = req.params;
    if (!IMAGE_NAME_RE.test(name)) return reply.code(404).send({ error: "Not found" });
    let data: Buffer;
    try { data = await fs.readFile(path.join(imagesDir(store), name)); } catch { return reply.code(404).send({ error: "Not found" }); }
    reply.header("content-type", types[name.split(".").pop()!]);
    reply.header("cache-control", "private, max-age=31536000, immutable");
    reply.header("content-disposition", "inline");
    return reply.send(data);
  });
}
