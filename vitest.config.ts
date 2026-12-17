import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@pd/shared": path.resolve(import.meta.dirname, "packages/shared/src/index.ts") } },
  test: { include: ["apps/server/test/**/*.test.ts", "packages/shared/test/**/*.test.ts", "apps/web/test/**/*.test.ts"], environment: "node" },
});
