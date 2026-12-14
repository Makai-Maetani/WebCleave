import { defineConfig } from "vite";

// Tauri expects a fixed dev port and wants Vite to stay out of its way.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**"] },
  },
  build: {
    target: "es2021",
    sourcemap: false,
    chunkSizeWarningLimit: 600,
  },
});
