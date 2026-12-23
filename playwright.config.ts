import { defineConfig } from "@playwright/test";

// Smoke test against the built app (npm run build first). Data goes to a throwaway folder.
// PW_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's own Chromium.
// PW_PORT lets several runs go at once, each with its own server and data folder.
const PORT = Number(process.env.PW_PORT) || 18788;
const DATA = `.tmp-e2e/${PORT}`;
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    // PW_EXECUTABLE points at a specific Chromium binary when the bundled one does not match.
    launchOptions: process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : undefined,
    trace: "off",
  },
  webServer: {
    command: `rm -rf ${DATA} && mkdir -p ${DATA} && PORT=${PORT} DATA_DIR=${DATA} PUBLIC_URL=http://127.0.0.1:${PORT} node apps/server/dist/index.js`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
