// Kestrel's list behind the hero's glass, and the pool's limit worked out with the contract's own rule.
import { calm } from "./stage.js";

const pane = document.getElementById("pane"), answer = document.getElementById("answer");
const LIST = [["the factory", "gln:4012345000009"], ["the port", "port:nlrtm"], ["the cloud", "cloud:aws/eu-west-1"], ["unused", "a random number"]];
const VIEWS = {
  own: [0, "Kestrel can. It reads its own four lines, and nobody else's."],
  lender: [1, "Not the lender. A drill tells it how many fall and how much money is behind them."],
  verifier: [1, "Not the verifier, until Kestrel opens it for a check."],
  public: [1, "Not the public. It sees that Kestrel submitted something, and when."],
};
/** Ribbed, frosted glass over a finished drawing. Sealed 0 is clear, 1 is unreadable. Sizes are in device pixels. */
function frost(c, page, seal, rib, r, fold = 0.42) {
  const w = page.width, h = page.height, p = page.getContext("2d");
  const soft = document.createElement("canvas"), less = 1 + 11 * seal; soft.width = Math.ceil(page.width / less); soft.height = Math.ceil(page.height / less);
  const s = soft.getContext("2d"); s.imageSmoothingQuality = "high"; s.drawImage(page, 0, 0, soft.width, soft.height); // shrinking and stretching it back is the frosting
  p.setTransform(1, 0, 0, 1, 0, 0); p.imageSmoothingQuality = "high"; if (seal) p.drawImage(soft, 0, 0, page.width, page.height);
  for (let x = 0; x < w; x++) { // each rib is a lens: the same bend as the hero's
    const u = ((x / r / rib) % 1) * 2 - 1, bend = -Math.sin(Math.PI * u) * rib * fold * seal;
    const from = Math.min(w - 1, Math.max(0, Math.round(x + bend * r)));
    c.globalAlpha = 1; c.drawImage(page, from, 0, 1, h, x, 0, 1, h);
    if (seal > 0.02) { c.globalAlpha = 0.5 * seal; const more = Math.min(w - 1, Math.max(0, Math.round(x + bend * r * 1.7))); c.drawImage(page, more, 0, 1, h, x, 0, 1, h); }
    c.globalAlpha = 1; const dark = Math.abs(u) ** 3 * 0.24 * seal; c.fillStyle = `rgba(23,20,18,${dark})`; c.fillRect(x, 0, 1, h);
    const lit = Math.exp(-(((u + 0.45) / 0.38) ** 2)) * 0.035 * seal; if (lit > 0.004) { c.fillStyle = `rgba(236,229,216,${lit})`; c.fillRect(x, 0, 1, h); }
  }
}
let seal = 1, goal = 1, raf = 0;
function draw() {
  const w = pane.clientWidth, h = pane.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w || !h) return;
  pane.width = w * r; pane.height = h * r;
  const page = document.createElement("canvas"); page.width = w * r; page.height = h * r;
  const p = page.getContext("2d"), small = w < 560 || h < 420, left = 28; p.scale(r, r);
  p.fillStyle = "#231e1b"; p.fillRect(0, 0, w, h);
  LIST.forEach(([name, id], i) => { const y = h * (0.2 + i * 0.212);
    p.fillStyle = i < 3 ? "#ebe5db" : "#9c9187"; p.font = `500 ${small ? Math.min(34, h * 0.12) : Math.min(66, w * 0.09)}px "Instrument Sans", sans-serif`; p.fillText(name, left, y);
    p.fillStyle = "#9c9187"; p.font = `${small ? 14 : 16}px "Instrument Sans", sans-serif`; p.fillText(id, left + 2, y + (small ? 22 : 32)); });
  frost(pane.getContext("2d"), page, seal, small ? 27 : 46, r);
}
function slide() { raf = 0; seal += (goal - seal) * 0.13; if (Math.abs(goal - seal) < 0.004) seal = goal; draw(); if (seal !== goal) raf = requestAnimationFrame(slide); }
document.querySelectorAll("[data-view]").forEach((b, _, all) => b.addEventListener("click", () => {
  all.forEach((x) => x.setAttribute("aria-pressed", String(x === b))); [goal, answer.textContent] = VIEWS[b.dataset.view];
  if (calm.matches) { seal = goal; draw(); } else if (!raf) raf = requestAnimationFrame(slide);
}));
new ResizeObserver(draw).observe(pane); Promise.all(['500 40px "Instrument Sans"', '14px "Instrument Sans"'].map((f) => document.fonts.load(f))).then(draw);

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

// The footer: the name is sealed in the glass. The clear patch follows the pointer or a finger, and wanders by itself otherwise.
const foot = document.querySelector("footer"), nameplate = document.getElementById("name"), [hidden, plain] = nameplate.children;
function sealName() {
  const w = nameplate.clientWidth, h = nameplate.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w || !h) return;
  const page = document.createElement("canvas"), pad = w * 0.045;
  for (const k of [page, hidden, plain]) { k.width = Math.round(w * r); k.height = Math.round(h * r); }
  [page, plain].forEach((k, i) => { const c = k.getContext("2d"); c.scale(r, r); c.font = "600 100px 'Instrument Sans', sans-serif"; if ("letterSpacing" in c) c.letterSpacing = "-5px";
    const size = (100 * (w - pad * 2)) / c.measureText("Faultline").width; c.font = `600 ${size}px "Instrument Sans", sans-serif`; if ("letterSpacing" in c) c.letterSpacing = `${-size * 0.05}px`;
    c.fillStyle = i ? "#f3ede3" : "#8b7f75"; c.fillText("Faultline", pad - size * 0.03, h - pad * (w < 560 ? 1.3 : 1)); });
  frost(hidden.getContext("2d"), page, 1, w < 560 ? 17 : 46, r, 0.2);
}
let at = [0.2, 0.55], aim = null, left = 0, roam = 0, near = false, t0 = 0;
const place = () => { foot.style.setProperty("--x", `${at[0] * 100}%`); foot.style.setProperty("--y", `${at[1] * 100}%`); };
function look(now) {
  roam = 0; const dt = Math.min(50, now - (t0 || now)); t0 = now;
  if (aim && now - left > 2600) aim = null;
  const to = aim ?? [0.5 + 0.4 * Math.sin(now * 0.00045), 0.6 + 0.12 * Math.sin(now * 0.0008)], k = 1 - Math.exp(-dt / (aim ? 110 : 700));
  at = at.map((v, i) => v + (to[i] - v) * k); place();
  if (near && !document.hidden) roam = requestAnimationFrame(look);
}
const follow = (e) => { const b = nameplate.getBoundingClientRect(); aim = [(e.clientX - b.x) / b.width, Math.min(1, Math.max(0, (e.clientY - b.y) / b.height))]; left = performance.now(); if (calm.matches) { at = aim; place(); } };
foot.addEventListener("pointermove", follow); foot.addEventListener("pointerdown", follow);
const go = () => { t0 = 0; if (near && !roam && !calm.matches) roam = requestAnimationFrame(look); };
new IntersectionObserver(([e]) => { near = e.isIntersecting; go(); }).observe(nameplate); document.addEventListener("visibilitychange", go);
place(); new ResizeObserver(sealName).observe(nameplate); document.fonts.load("600 40px 'Instrument Sans'").then(sealName);
