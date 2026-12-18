import { loadConfig } from "./config.js";
import { buildApp } from "./app.js";
import { makeAccessLog } from "./accessLog.js";

const cfg = loadConfig();
const { app } = await buildApp(cfg, { log: makeAccessLog(cfg.dataDir) });
await app.listen({ port: cfg.port, host: cfg.bind });
process.stdout.write(`Personal Dashboard ${cfg.version} listening on ${cfg.bind}:${cfg.port}, data in ${cfg.dataDir}\n`);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => { void app.close().then(() => process.exit(0)); });
}
