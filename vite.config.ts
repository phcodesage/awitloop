import { defineConfig } from "vite";
import legacy from "@vitejs/plugin-legacy";

// Identifies this build. Open pages compare it with /version.json to know when to update.
const build = Date.now().toString(36);

// Smart-TV browsers (LG webOS 4-6, Samsung Tizen 4-6) run Chromium 53-79.
// The legacy plugin ships a polyfilled SystemJS bundle so those screens still boot.
export default defineConfig({
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [
    legacy({ targets: ["chrome >= 53", "safari >= 12", "defaults"] }),
    {
      name: "version-json",
      apply: "build",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build }) });
      },
    },
  ],
  build: { target: "es2019", cssTarget: "chrome61" },
  server: { proxy: { "/api": { target: "http://localhost:8787", ws: true } } },
});
