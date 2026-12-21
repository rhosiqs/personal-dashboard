import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp } from "./helpers.js";
import { parseHead } from "../src/routes/linkinfo.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
let server: http.Server;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/") { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(`<html><head><title>Ignored &amp; title</title><meta property="og:site_name" content="Example Site"><link rel="icon" href="/logo.svg"><link rel="icon" sizes="64x64" href="/icon.png"></head><body></body></html>`); return; }
    if (req.url === "/icon.png") { res.setHeader("content-type", "image/png"); res.end(PNG); return; }
    if (req.url === "/plain") { res.setHeader("content-type", "text/html"); res.end("<title>Plain page</title>"); return; }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

describe("Quick links site name and icon", () => {
  it("reads og:site_name or the title, skips SVG icons and stores a PNG icon", async () => {
    const { app } = await makeApp();
    const r = await app.inject({ url: `/api/linkinfo?url=${encodeURIComponent(base + "/")}` });
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j.name).toBe("Example Site");
    expect(j.icon).toMatch(/\.png$/);
    const img = await app.inject({ url: `/api/images/${j.icon}` });
    expect(img.rawPayload.equals(PNG)).toBe(true);
    const plain = (await app.inject({ url: `/api/linkinfo?url=${encodeURIComponent(base + "/plain")}` })).json();
    expect(plain.name).toBe("Plain page");
    expect(plain.icon).toBeUndefined(); // no /favicon.ico there
    expect((await app.inject({ url: "/api/linkinfo?url=javascript:alert(1)" })).statusCode).toBe(400);
  });

  it("parses titles with entities when there is no site name", () => {
    expect(parseHead("<title> A &amp; B </title>", "http://x/").name).toBe("A & B");
  });
});
