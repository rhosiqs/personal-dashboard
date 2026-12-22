import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { makeApp } from "./helpers.js";

async function webDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pd-web-"));
  await fs.mkdir(path.join(dir, "assets"));
  for (const [name, text] of [["index.html", "<!doctype html><title>x</title>"], ["assets/index-abc.js", "console.log(1);"]]) {
    await fs.writeFile(path.join(dir, name), text);
    await fs.writeFile(path.join(dir, `${name}.br`), zlib.brotliCompressSync(text));
    await fs.writeFile(path.join(dir, `${name}.gz`), zlib.gzipSync(text));
  }
  await fs.writeFile(path.join(dir, "assets/font.woff2"), "font");
  return dir;
}

describe("built web files", () => {
  it("sends the compressed copy a browser accepts, else the plain file", async () => {
    const { app } = await makeApp({ webDir: await webDir() });
    const br = await app.inject({ url: "/assets/index-abc.js", headers: { "accept-encoding": "gzip, deflate, br" } });
    expect(br.headers["content-encoding"]).toBe("br");
    expect(br.headers["content-type"]).toMatch(/javascript/);
    expect(br.headers.vary).toBe("accept-encoding");
    expect(zlib.brotliDecompressSync(br.rawPayload).toString()).toBe("console.log(1);");
    const gz = await app.inject({ url: "/assets/index-abc.js", headers: { "accept-encoding": "gzip" } });
    expect(gz.headers["content-encoding"]).toBe("gzip");
    const plain = await app.inject({ url: "/assets/index-abc.js" });
    expect(plain.headers["content-encoding"]).toBeUndefined();
    expect(plain.body).toBe("console.log(1);");
    // No compressed copy (fonts): the plain file, not an error.
    const font = await app.inject({ url: "/assets/font.woff2", headers: { "accept-encoding": "gzip, br" } });
    expect(font.statusCode).toBe(200);
    expect(font.headers["content-encoding"]).toBeUndefined();
  });

  it("caches hashed assets for good and re-checks the page itself, on / and on app routes", async () => {
    const { app } = await makeApp({ webDir: await webDir() });
    const js = await app.inject({ url: "/assets/index-abc.js", headers: { "accept-encoding": "br" } });
    expect(js.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    for (const url of ["/", "/settings"]) {
      const page = await app.inject({ url, headers: { "accept-encoding": "br" } });
      expect(page.statusCode).toBe(200);
      expect(page.headers["content-type"]).toMatch(/text\/html/);
      expect(page.headers["cache-control"]).toBe("public, max-age=0");
      expect(zlib.brotliDecompressSync(page.rawPayload).toString()).toContain("<!doctype html>");
    }
  });
});
