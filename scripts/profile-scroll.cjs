// Scroll profile: node scripts/profile-scroll.cjs <url> [cpuThrottle=1] [seconds=30]
// Scrolls the page up and down for N seconds and prints frame times, long tasks (with what is inside them)
// and the time spent in script, layout, paint, compositing and GC, from a Chrome trace. Read-only: clicks nothing.
const { chromium } = require("playwright");
(async () => {
  const [url, rate, secs] = [process.argv[2], Number(process.argv[3] || 1), Number(process.argv[4] || 30)];
  const b = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  const p = await b.newPage({ viewport: { width: 1920, height: 1000 } });
  const cdp = await p.context().newCDPSession(p);
  await p.goto(url);
  await p.waitForTimeout(2500);
  // Timers are left as they are (no clicks on the real data).
  if (rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  const events = [];
  cdp.on("Tracing.dataCollected", (d) => events.push(...d.value));
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline,v8,blink.user_timing", transferMode: "ReportEvents" });
  await p.evaluate(() => { window.__f = []; let last = performance.now(); const f = (t) => { window.__f.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const t0 = Date.now();
  await p.mouse.move(960, 600);
  while (Date.now() - t0 < secs * 1000) { const k = Math.floor((Date.now() - t0) / 2500) % 2; await p.mouse.wheel(0, k ? -100 : 100); await p.waitForTimeout(40); }
  const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
  await cdp.send("Tracing.end"); await done;
  const f = await p.evaluate(() => window.__f.slice(3));
  const sum = {}; const cnt = {}; const long = [];
  for (const e of events) {
    if (e.ph !== "X" || !e.dur) continue;
    const n = e.name;
    if (["Paint", "PaintImage", "Layout", "UpdateLayoutTree", "Layerize", "PrePaint", "CompositeLayers", "MinorGC", "MajorGC", "V8.GC_SCAVENGER", "FunctionCall", "TimerFire", "EventDispatch", "FireAnimationFrame", "RunTask", "ParseHTML", "Decode Image", "ImageDecodeTask", "RasterTask", "HitTest", "UpdateLayer", "ScrollLayer", "v8.run", "GCEvent", "BlinkGC.AtomicPhase"].includes(n)) {
      sum[n] = (sum[n] || 0) + e.dur / 1000; cnt[n] = (cnt[n] || 0) + 1;
    }
    if (n === "RunTask" && e.dur > 40000) { long.push(Math.round(e.dur / 1000)); const kids = events.filter((c) => c.ph === "X" && c.ts >= e.ts && c.ts < e.ts + e.dur && c.dur > 5000 && c !== e && c.tid === e.tid).map((c) => `${c.name}:${Math.round(c.dur / 1000)}${c.args?.data?.functionName ? "(" + c.args.data.functionName + ")" : ""}${c.args?.data?.url ? "[" + String(c.args.data.url).slice(-30) + ":" + c.args.data.lineNumber + "]" : ""}`); console.error("LONG", Math.round(e.dur / 1000), kids.join(" | ")); }
  }
  const fs = [...f].sort((a, b) => a - b);
  const out = { rate, secs, frames: f.length, p95: +fs[Math.floor(fs.length * .95)].toFixed(1), p99: +fs[Math.floor(fs.length * .99)].toFixed(1), max: Math.round(fs.at(-1)), over33: f.filter((x) => x > 33).length, over50: f.filter((x) => x > 50).length, longTasks: long.length, longMax: Math.max(0, ...long) };
  for (const k of Object.keys(sum).sort((a, b) => sum[b] - sum[a])) out[k] = `${Math.round(sum[k])}ms/${cnt[k]}`;
  console.log(JSON.stringify(out));
  await b.close();
})();
