import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@pd/shared": path.resolve(import.meta.dirname, "../../packages/shared/src/index.ts") } },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8787" } },
  build: { outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 2000 },
});
