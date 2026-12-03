import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4317,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:4318",
    },
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
  },
  base: process.env.VITE_BASE_PATH || "/",
  envPrefix: ["VITE_"],
});