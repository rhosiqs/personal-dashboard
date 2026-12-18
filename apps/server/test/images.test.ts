import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeApp } from "./helpers.js";
import { removeUnusedImages } from "../src/routes/images.js";

// 1x1 transparent PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function addImageElement(app: Awaited<ReturnType<typeof makeApp>>["app"], name: string) {
  const l = (await app.inject({ url: "/api/layout" })).json();
  l.elements = [{ id: "el-1", tab: "main", kind: "image", x: 10, y: 10, w: 100, h: 100, image: name, z: 1 }];
  const r = await app.inject({ method: "PUT", url: "/api/layout", headers: { "if-match": String(l.rev) }, payload: l });
  expect(r.statusCode).toBe(200);
}

describe("board images", () => {
  it("uploads by content sniffing, serves the file, refuses non-images and SVG", async () => {
    const { app } = await makeApp();
    const up = await app.inject({ method: "POST", url: "/api/images", headers: { "content-type": "image/png" }, payload: PNG });
    expect(up.statusCode).toBe(200);
    const { name } = up.json();
    expect(name).toMatch(/^[A-Za-z0-9_-]{16}\.png$/);
    const get = await app.inject({ url: `/api/images/${name}` });
    expect(get.statusCode).toBe(200);
    expect(get.headers["content-type"]).toBe("image/png");
    expect(get.rawPayload.equals(PNG)).toBe(true);
    const svg = await app.inject({ method: "POST", url: "/api/images", headers: { "content-type": "image/svg+xml" }, payload: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>") });
    expect(svg.statusCode).toBe(415);
    const fake = await app.inject({ method: "POST", url: "/api/images", headers: { "content-type": "image/png" }, payload: Buffer.from("not an image") });
    expect(fake.statusCode).toBe(415);
    expect((await app.inject({ url: "/api/images/..%2Fsecrets.json" })).statusCode).toBe(404);
  });

  it("export carries used images and import restores them", async () => {
    const src = await makeApp();
    const { name } = (await src.app.inject({ method: "POST", url: "/api/images", headers: { "content-type": "image/png" }, payload: PNG })).json();
    await addImageElement(src.app, name);
    const file = (await src.app.inject({ url: "/api/export" })).json();
    expect(file.data.images[name]).toBe(PNG.toString("base64"));
    const dst = await makeApp();
    const p = (await dst.app.inject({ method: "POST", url: "/api/import/preview", payload: file })).json();
    expect(p.ok).toBe(true);
    expect((await dst.app.inject({ method: "POST", url: "/api/import/apply", payload: { token: p.token } })).statusCode).toBe(200);
    const got = await dst.app.inject({ url: `/api/images/${name}` });
    expect(got.rawPayload.equals(PNG)).toBe(true);
  });

  it("removes images no element uses, only after a day", async () => {
    const { app, store, dataDir } = await makeApp();
    const a = (await app.inject({ method: "POST", url: "/api/images", headers: { "content-type": "image/png" }, payload: PNG })).json().name;
    const b = (await app.inject({ method: "POST", url: "/api/images", headers: { "content-type": "image/png" }, payload: PNG })).json().name;
    await addImageElement(app, a);
    expect(await removeUnusedImages(store)).toBe(0); // b is fresh
    expect(await removeUnusedImages(store, Date.now() + 2 * 24 * 3600_000)).toBe(1);
    const left = await fs.readdir(path.join(dataDir, "images"));
    expect(left).toEqual([a]);
    expect(left).not.toContain(b);
  });
});
