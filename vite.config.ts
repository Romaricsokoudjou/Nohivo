import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The web app is built into dist/ and served by the Worker as static assets.
// In development, API and file requests are forwarded to `wrangler dev` (port 8787).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    proxy: {
      "/api": "http://localhost:8787",
      "/files": "http://localhost:8787",
    },
  },
});
