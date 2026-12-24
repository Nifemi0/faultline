// Kestrel's list behind the hero's glass, and the pool's limit worked out with the contract's own rule.
import { calm } from "./stage.js";

const pane = document.getElementById("pane"), answer = document.getElementById("answer");
const LIST = [["the factory", "gln:4012345000009"], ["the port", "port:nlrtm"], ["the cloud", "cloud:aws/eu-west-1"], ["unused", "a random number"]];
const VIEWS = {
  own: [0, "Kestrel reads its own four lines, and nobody else's."],
  lender: [1, "The lender can't read any of it."],
  verifier: [1, "The verifier can't read it either, unless Kestrel opens it to be checked against documents before being paid."],
  public: [1, "The public sees that Kestrel submitted something, and when."],
};
let seal = 1, goal = 1, raf = 0;
function draw() {
  const w = pane.clientWidth, h = pane.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w || !h) return;
  pane.width = w * r; pane.height = h * r;
  const page = document.createElement("canvas"); page.width = w * r; page.height = h * r;
  const p = page.getContext("2d"), small = w < 560, left = small ? 18 : 52; p.scale(r, r);
  p.fillStyle = "#13100f"; p.fillRect(0, 0, w, h);
  LIST.forEach(([name, id], i) => { const y = h * (0.2 + i * 0.205);
    p.fillStyle = i < 3 ? "#ece5d8" : "#96897d"; p.font = `${small ? w * 0.16 : Math.min(118, w * 0.135)}px Redaction, serif`; p.fillText(name, left, y);
    p.fillStyle = "#b9ad9f"; p.font = `${small ? 13 : 16}px "Fragment Mono", monospace`; p.fillText(id, left + 2, y + (small ? 24 : 32)); });
  const c = pane.getContext("2d"), rib = small ? 17 : 30;
  for (let x = 0; x < w * r; x++) { // each rib is a lens: the same bend as the hero's
    const u = ((x / r / rib) % 1) * 2 - 1, bend = -(u * 0.72 + u * Math.abs(u) * 0.5) * rib * 2.1 * seal;
    const from = Math.min(w * r - 1, Math.max(0, Math.round(x + bend * r)));
    c.globalAlpha = 1; c.drawImage(page, from, 0, 1, h * r, x, 0, 1, h * r);
    if (seal > 0.02) { c.globalAlpha = 0.75 * seal; c.globalCompositeOperation = "lighten"; const more = Math.min(w * r - 1, Math.max(0, Math.round(x + bend * r * 1.7))); c.drawImage(page, more, 0, 1, h * r, x, 0, 1, h * r); }
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; const dark = Math.abs(u) ** 7 * 0.6 * seal + 0.12 * seal; c.fillStyle = `rgba(6,5,5,${dark})`; c.fillRect(x, 0, 1, h * r);
    const lit = Math.exp(-(((u + 0.62) / 0.13) ** 2)) * 0.075 * seal; if (lit > 0.004) { c.fillStyle = `rgba(236,229,216,${lit})`; c.fillRect(x, 0, 1, h * r); }
  }
  c.fillStyle = "#ece5d866"; c.fillRect(0, 0, r, h * r);
}
function slide() { raf = 0; seal += (goal - seal) * 0.13; if (Math.abs(goal - seal) < 0.004) seal = goal; draw(); if (seal !== goal) raf = requestAnimationFrame(slide); }
document.querySelectorAll("[data-view]").forEach((b, _, all) => b.addEventListener("click", () => {
  all.forEach((x) => x.setAttribute("aria-pressed", String(x === b))); [goal, answer.textContent] = VIEWS[b.dataset.view];
  if (calm.matches) { seal = goal; draw(); } else if (!raf) raf = requestAnimationFrame(slide);
}));
new ResizeObserver(draw).observe(pane); Promise.all(["40px Redaction", '13px "Fragment Mono"'].map((f) => document.fonts.load(f))).then(draw);

// The three suppliers that share the part, in pool order. Same rule as Faultline.sol: a request above half
// the limit counts as zero, and an offer that would push the part past the limit becomes zero.
const SHARE = [["Kestrel", 34], ["Anwar", 22], ["Ibeji", 15]];
const cap = document.getElementById("cap"), load = document.getElementById("load"), cut = document.getElementById("cut");
const bars = SHARE.map(([name, ask]) => { const el = document.createElement("div"), b = document.createElement("b"), n = document.createElement("span"); b.textContent = name; n.textContent = ask; el.style.width = `${ask}%`; el.append(b, n); load.append(el); return el; });
const list = (names) => (names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
function weigh() {
  const limit = Number(cap.value); let carried = 0; const out = [];
  SHARE.forEach(([name, ask], i) => { const offer = ask > limit / 2 || carried + ask > limit ? 0 : ask; carried += offer; if (!offer) out.push(name); bars[i].classList.toggle("out", !offer); });
  cut.style.left = `${limit}%`; document.getElementById("cutlabel").textContent = `Limit ${limit}`; cap.setAttribute("aria-valuetext", `${limit} thousand`);
  document.getElementById("outcome").textContent = out.length ? `${list(out)} ${out.length > 1 ? "are" : "is"} offered zero. ${carried} thousand sits behind the part.` : `All three are paid. ${carried} thousand sits behind the part.`;
}
cap.addEventListener("input", weigh); weigh();
