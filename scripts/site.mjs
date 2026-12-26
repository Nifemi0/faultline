// Puts the landing page and the built demo in one folder, site/, ready for any static host.
//   npm run site                      the demo looks for a local chain
//   DEMO_MNEMONIC=... npm run site    the demo runs on BSC testnet. The phrase becomes PUBLIC, so use a throwaway one
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const root = new URL("../", import.meta.url), at = (p) => new URL(p, root);
rmSync(at("site"), { recursive: true, force: true });
cpSync(at("landing"), at("site"), { recursive: true, filter: (from) => !from.endsWith("README.md") });
cpSync(at("dist"), at("site/demo"), { recursive: true });
const main = readFileSync(at("site/main.js"), "utf8"), linked = main.replace('const DEMO_URL = "";', 'const DEMO_URL = "demo/";');
if (linked === main) throw new Error("landing/main.js no longer has an empty DEMO_URL to fill in");
writeFileSync(at("site/main.js"), linked);
rmSync(at("site/demo/deployment.json"), { force: true });
const mnemonic = process.env.DEMO_MNEMONIC;
if (mnemonic) writeFileSync(at("site/demo/deployment.json"), JSON.stringify({ chainId: 97, rpc: "https://bsc-testnet.bnbchain.org", mnemonic }));
console.log(`site/ is ready. The demo uses ${mnemonic ? "BSC testnet, and its phrase is public" : "a local chain"}.`);
