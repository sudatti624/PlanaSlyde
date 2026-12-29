import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  worker: { format: "es" },
  // Only a worker uses them. Found later, they would make the development server reload the page.
  optimizeDeps: {
    include: ["quickjs-emscripten-core", "@jitl/quickjs-wasmfile-release-sync", "brotli/decompress"],
    // It finds its wasm file next to itself.
    exclude: ["harfbuzzjs"],
  },
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
