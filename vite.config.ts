import { defineConfig } from "vite";
export default defineConfig({
  root: "web",
  server: { port: 4200, strictPort: true, host: "127.0.0.1", fs: { allow: [".."] } },
  preview: { port: 4201, strictPort: true, host: "127.0.0.1" },
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  optimizeDeps: { exclude: ["@fhevm/sdk"] },
});
