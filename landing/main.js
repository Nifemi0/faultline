import { calm, createStage, headline } from "./stage.js";
import { FRAG } from "./glass.glsl.js";
import { opening } from "./opening.js";

const DEMO_URL = ""; // where the demo is. `npm run site` fills this in; the links stay hidden until then.

const $ = (id) => document.getElementById(id);
const rows = [...$("suppliers").children];
let threads = [];
const narrow = matchMedia("(max-width: 900px), (max-aspect-ratio: 1/1)"), side = matchMedia("(max-height: 600px) and (min-aspect-ratio: 5/4)"); // same rules as style.css

function read(v, t, w, h) {
  const base = $("scene").getBoundingClientRect(); const flat = side.matches, tall = narrow.matches && !flat, small = tall || flat; // flat: a phone on its side
  const box = $("suppliers").getBoundingClientRect();
  const edge = Math.min(64, Math.max(20, innerWidth * 0.044));
  const over = tall ? Math.min(22, $("go").getBoundingClientRect().top - box.bottom - 8) : 0; // the glass is a little taller than the list, but clear of the button
  const top = tall ? box.top - base.top - over : flat ? 74 : 92, bottom = tall ? box.bottom - base.top + over : h - (flat ? 16 : 34);
  const glass = [tall ? w * 0.47 : flat ? box.right - base.left + 36 : w * 0.45, top, w - edge, bottom];
  const core = [glass[0] + (glass[2] - glass[0]) * 0.54, (top + bottom) / 2];
  threads = rows.map((li, i) => {
    if (li.hidden) return [0, 0, 0, 0];
    const r = li.getBoundingClientRect(); const y = small ? r.top - base.top + 12 : r.top - base.top + r.height / 2;
    return [r.right - base.left + 10, y, li.hasAttribute("data-hit") ? 1 : 0, i === 5 ? v.sixth : 1];
  });
  return { uThread: threads, uGlass: glass, uCore: core, uFail: v.fail, uCrack: v.crack, uSlip: v.slip, uFlute: small ? 27 : 46, uSmall: small ? 0.6 : 1, uStill: calm.matches ? 1 : 0 };
}

/** The same path the shader draws, for the still version. */
function path([x0, y0, hit], i, x, u, w) {
  const spread = (w - u.uGlass[0]) * 0.36, pull = Math.exp(-(((x - u.uCore[0]) / spread) ** 2));
  const away = u.uCore[1] + (i === 0 ? -1 : 1) * (u.uGlass[3] - u.uGlass[1]) * (i === 5 ? 0.42 : 0.3);
  return y0 + ((hit ? u.uCore[1] + (i - 2) * 4 : away) - y0) * pull;
}
function still(c, u, w, h) {
  c.fillStyle = "#171412"; c.fillRect(0, 0, w, h);
  const [gx, gy, gr, gb] = u.uGlass, [cx, cy] = u.uCore; const crack = (x) => cy + 46 * u.uSmall - (x - cx) * 0.16 + Math.sin((x - cx) * 0.009) * 22;
  c.save(); c.fillStyle = "#231e1b"; c.beginPath(); c.roundRect(gx, gy, gr - gx, gb - gy, 28); c.fill(); c.beginPath(); c.rect(0, 0, gx, h); c.roundRect(gx, gy, gr - gx, gb - gy, 28); c.clip();
  u.uThread.forEach((th, i) => { if (!th[3]) return;
    for (const past of [0, 1]) { c.strokeStyle = th[2] && u.uFail && past ? "#ece5d81c" : "#ece5d8cc"; c.lineWidth = 1.5; c.beginPath(); let open = false;
      for (let x = th[0]; x <= w; x += 5) { if ((x > cx) !== Boolean(past)) continue; const inside = x > gx; const slip = inside && path(th, i, x, u, w) > crack(x) ? u.uSlip * 16 : 0;
        const y = path(th, i, inside ? x - Math.sin(((x - gx) / u.uFlute) * 2 * Math.PI + Math.PI) * u.uFlute * 0.13 : x, u, w) + slip; open ? c.lineTo(x, y) : c.moveTo(x, y); open = true; } c.stroke(); } });
  const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 90 * u.uSmall); glow.addColorStop(0, "#dd6b55"); glow.addColorStop(0.25, "#dd6b5588"); glow.addColorStop(1, "#dd6b5500");
  c.fillStyle = glow; c.fillRect(cx - 99, cy - 99, 198, 198);
  c.fillStyle = "#ffffff0b"; for (let x = gx; x < gr; x += u.uFlute) c.fillRect(x, gy, u.uFlute * 0.35, gb - gy);
  if (u.uCrack) { c.strokeStyle = "#171412"; c.lineWidth = 7; c.beginPath(); for (let x = gx; x <= w; x += 9) c.lineTo(x, crack(x)); c.stroke(); }
  c.restore();
}

const stage = createStage({ canvas: $("scene"), frag: FRAG, read, still });
stage.set({ fail: 0, crack: 0, slip: 0, sixth: 0 });
const say = (strong, quiet) => headline($("line"), strong, quiet);
const down = (on) => rows.forEach((li) => { const hit = on && li.hasAttribute("data-hit"); li.classList.toggle("down", hit); });

// Counted from the rows on the page, never typed in.
function tally() {
  const shown = rows.filter((li) => !li.hidden); const sum = (list) => list.reduce((n, li) => n + Number(li.querySelector("strong").textContent.replace(/\D/g, "")), 0);
  const hit = shown.filter((li) => li.hasAttribute("data-hit"));
  return { all: shown.length, hit: hit.length, lost: sum(hit), total: sum(shown), share: Math.round((100 * sum(hit)) / sum(shown)) };
}
const WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six"];
let step = "whole";
function fail() {
  const n = tally(); const again = step === "joined";
  stage.to("crack", 1, 900); stage.to("fail", 1, 1300, 350); stage.to("slip", 1, 1800, 650); down(true);
  say(again ? `Still ${WORDS[n.hit].toLowerCase()}, but now of ${WORDS[n.all].toLowerCase()}.` : `${WORDS[n.hit]} of ${WORDS[n.all].toLowerCase()} go down.`, `${n.share}% of the money sat behind one factory.`);
  $("fact").textContent = `$${n.lost},000 of $${n.total},000. No name is revealed.`;
  $("go").textContent = again ? "Start over" : "Add an independent supplier"; step = again ? "end" : "failed";
}
function heal() { stage.to("slip", 0, 1300); stage.to("fail", 0, 1200, 200); stage.to("crack", 0, 1100, 600); down(false); }
function join() {
  heal(); $("sixth").hidden = false; stage.set({ sixth: 0 }); stage.to("sixth", 1, 2200, 500);
  say("A sixth supplier joins.", "It doesn't need that factory.");
  $("fact").textContent = "In the real pool, every member has to agree before anyone joins."; $("go").textContent = "Break it again"; step = "joined";
}
function reset() {
  heal(); $("sixth").hidden = true; stage.set({ sixth: 0 });
  say("Your backup plan has the same point of failure", "as your original plan.");
  $("fact").textContent = "Made-up suppliers, and the money each one asks for."; $("go").textContent = "Break the factory they share"; step = "whole";
}
$("go").addEventListener("click", () => ({ whole: fail, failed: join, joined: fail, end: reset })[step]());
if (DEMO_URL) {
  $("demo-row").hidden = false;
  document.querySelectorAll("[data-demo]").forEach((el) => { el.hidden = false; el.querySelector("a").href = DEMO_URL; });
  for (const id of ["demo", "act", "act-phone"]) { $(id).href = DEMO_URL; $(id).textContent = "Open the demo"; $(id).removeAttribute("data-play"); }
}
say("Your backup plan has the same point of failure", "as your original plan.");
window.__stage = stage;

// The coin lands on the factory they share.
opening(() => { const c = $("scene"), at = c.getBoundingClientRect(), { uCore: [x, y], uGlass: [left, , right] } = read(stage.values, 0, c.clientWidth, c.clientHeight); return { x: at.left + x, y: at.top + y, room: right - left }; });
