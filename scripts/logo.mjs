// Writes the still logo from the same drawing the moving one uses, and puts it into both pages.
//   node scripts/logo.mjs      only needed after a change to landing/faultline-logo.js
import { readFileSync, writeFileSync } from "node:fs";
import "../landing/faultline-logo.js";
const at = (p) => new URL(`../${p}`, import.meta.url), logo = globalThis.FaultlineLogo;
const shapes = logo.frame("rest", 0).map(({ p, fill }) => { const hex = "#" + fill.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
  return `<path fill="${hex}" stroke="${hex}" d="M${p.map(([x, y]) => `${+x.toFixed(1)} ${+y.toFixed(1)}`).join("L")}Z"/>`; }).join("");
const svg = (box, inside, more = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"${more} stroke-width=".3">${inside}</svg>`;
const mark = svg("-4 -4 108 108", shapes, ' aria-hidden="true"');
writeFileSync(at("landing/mark.svg"), mark);
writeFileSync(at("landing/favicon.svg"), svg("-14 -14 128 128", `<rect x="-14" y="-14" width="128" height="128" rx="30" fill="#231e1b"/>${shapes}`));
for (const page of ["landing/index.html", "web/index.html"]) {
  const old = readFileSync(at(page), "utf8"), next = old.replace(/<!--mark-->(<svg.*?<\/svg>)?/, `<!--mark-->${mark}`);
  if (!next.includes(mark)) throw new Error(`${page} has no place for the logo`);
  writeFileSync(at(page), next);
}
console.log("mark.svg and favicon.svg written, both pages updated");
