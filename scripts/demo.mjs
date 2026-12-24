// Starts the local chain (4245) and the page (4200) together. Ctrl+C stops both.
import { spawn } from "node:child_process";
const run = (args) => spawn("npx", args, { stdio: ["ignore", "inherit", "inherit"], detached: true });
const kids = [run(["hardhat", "node", "--port", "4245"]), run(["vite"])];
const stop = () => { for (const k of kids) try { process.kill(-k.pid); } catch {} process.exit(); };
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, stop);
for (const k of kids) k.on("exit", stop);
