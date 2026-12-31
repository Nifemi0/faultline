import { defineConfig } from "vite";
export default defineConfig({
  root: "web",
  base: "./", // the page also works from a folder, next to the landing page
  server: { port: 4200, strictPort: true, host: "127.0.0.1", fs: { allow: [".."] } },
  preview: { port: 4201, strictPort: true, host: "127.0.0.1" },
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", rolldownOptions: { input: ["web/index.html", "web/app/index.html"] } },
  optimizeDeps: { exclude: ["@fhevm/sdk"] },
});
