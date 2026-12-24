import { calm, createStage, headline } from "./stage.js";
import { FRAG } from "./glass.glsl.js";

const DEMO_URL = ""; // the public demo address, once there is one. The link stays hidden until then.

const $ = (id) => document.getElementById(id);
const rows = [...$("suppliers").children];
let threads = [];
const narrow = matchMedia("(max-width: 900px), (max-aspect-ratio: 1/1)"); // same rule as style.css

function read(v, t, w, h) {
  const base = $("scene").getBoundingClientRect(); const tall = narrow.matches;
  const box = $("suppliers").getBoundingClientRect();
  const top = tall ? box.top - base.top - 22 : 0, bottom = tall ? box.bottom - base.top + 22 : h;
  const glass = [tall ? w * 0.47 : w * 0.45, top, w, bottom];
  const core = [glass[0] + (w - glass[0]) * (tall ? 0.56 : 0.53), tall ? (top + bottom) / 2 : h * 0.47];
  threads = rows.map((li, i) => {
    if (li.hidden) return [0, 0, 0, 0];
    const r = li.getBoundingClientRect(); const y = tall ? r.top - base.top + 12 : r.top - base.top + r.height / 2;
    return [r.right - base.left + 10, y, li.hasAttribute("data-hit") ? 1 : 0, i === 5 ? v.sixth : 1];
  });
  return { uThread: threads, uGlass: glass, uCore: core, uFail: v.fail, uCrack: v.crack, uSlip: v.slip, uFlute: tall ? 17 : 30, uSmall: tall ? 0.6 : 1, uStill: calm.matches ? 1 : 0 };
}

/** The same path the shader draws, for the still version. */
function path([x0, y0, hit], i, x, u, w) {
  const spread = (w - u.uGlass[0]) * 0.36, pull = Math.exp(-(((x - u.uCore[0]) / spread) ** 2));
  const away = u.uCore[1] + (i === 0 ? -1 : 1) * (u.uGlass[3] - u.uGlass[1]) * (i === 5 ? 0.42 : 0.3);
  return y0 + ((hit ? u.uCore[1] + (i - 2) * 4 : away) - y0) * pull;
}
function still(c, u, w, h) {
  c.fillStyle = "#0b0a0a"; c.fillRect(0, 0, w, h);
  const [gx, gy, gr, gb] = u.uGlass, [cx, cy] = u.uCore; const crack = (x) => cy + 46 * u.uSmall - (x - cx) * 0.24 + Math.sin(x * 0.05) * 7;
  c.fillStyle = "#171413"; c.fillRect(gx, gy, gr - gx, gb - gy);
  u.uThread.forEach((th, i) => { if (!th[3]) return;
    for (const past of [0, 1]) { c.strokeStyle = th[2] && u.uFail && past ? "#ece5d81c" : "#ece5d8cc"; c.lineWidth = 1.5; c.beginPath(); let open = false;
      for (let x = th[0]; x <= w; x += 5) { if ((x > cx) !== Boolean(past)) continue; const inside = x > gx; const slip = inside && path(th, i, x, u, w) > crack(x) ? u.uSlip * 16 : 0;
        const y = path(th, i, inside ? x + (((x - gx) % u.uFlute) / u.uFlute - 0.5) * -40 : x, u, w) + slip; open ? c.lineTo(x, y) : c.moveTo(x, y); open = true; } c.stroke(); } });
  const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 90 * u.uSmall); glow.addColorStop(0, "#ff3b26"); glow.addColorStop(0.25, "#ff3b26aa"); glow.addColorStop(1, "#ff3b2600");
  c.fillStyle = glow; c.fillRect(cx - 99, cy - 99, 198, 198);
  c.fillStyle = "#ffffff0b"; for (let x = gx; x < gr; x += u.uFlute) c.fillRect(x, gy, u.uFlute * 0.35, gb - gy);
  if (u.uCrack) { c.strokeStyle = "#ece5d8"; c.lineWidth = 2; c.beginPath(); for (let x = gx; x <= w; x += 9) c.lineTo(x, crack(x)); c.stroke(); }
}

const stage = createStage({ canvas: $("scene"), frag: FRAG, read, still });
stage.set({ fail: 0, crack: 0, slip: 0, sixth: 0 });
const say = (strong, quiet) => headline($("line"), strong, quiet);
const down = (on) => rows.forEach((li) => { const hit = on && li.hasAttribute("data-hit"); li.classList.toggle("down", hit); });

// Counted from the rows on the page, never typed in.
function tally() {
  const shown = rows.filter((li) => !li.hidden); const sum = (list) => list.reduce((n, li) => n + Number(li.querySelector("strong").textContent), 0);
  const hit = shown.filter((li) => li.hasAttribute("data-hit"));
  return { all: shown.length, hit: hit.length, lost: sum(hit), total: sum(shown), share: Math.round((100 * sum(hit)) / sum(shown)) };
}
const WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six"];
let step = "whole";
function fail() {
  const n = tally(); const again = step === "joined";
  stage.to("crack", 1, 900); stage.to("fail", 1, 1300, 350); stage.to("slip", 1, 1800, 650); down(true);
  say(again ? `Still ${WORDS[n.hit].toLowerCase()}, but now of ${WORDS[n.all].toLowerCase()}.` : `${WORDS[n.hit]} of ${WORDS[n.all].toLowerCase()} go down.`, `${n.share}% of the money asked for sat behind one part.`);
  $("fact").textContent = `${n.lost} of ${n.total} thousand. Made-up suppliers.`;
  $("go").textContent = again ? "Start over" : "Add an independent supplier"; step = again ? "end" : "failed";
}
function heal() { stage.to("slip", 0, 1300); stage.to("fail", 0, 1200, 200); stage.to("crack", 0, 1100, 600); down(false); }
function join() {
  heal(); $("sixth").hidden = false; stage.set({ sixth: 0 }); stage.to("sixth", 1, 2200, 500);
  say("A sixth supplier joins.", "Its thread never touches the others.");
  $("fact").textContent = "In the real pool, every member has to agree before anyone joins."; $("go").textContent = "Fail it again"; step = "joined";
}
function reset() {
  heal(); $("sixth").hidden = true; stage.set({ sixth: 0 });
  say("Your backup plan has the same point of failure", "as your original plan.");
  $("fact").textContent = "Made-up suppliers. Numbers are the advance each asked for, in thousands."; $("go").textContent = "Fail the hidden part"; step = "whole";
}
$("go").addEventListener("click", () => ({ whole: fail, failed: join, joined: fail, end: reset })[step]());
if (DEMO_URL) { $("demo").href = DEMO_URL; $("demo-row").hidden = false; }
say("Your backup plan has the same point of failure", "as your original plan.");
window.__stage = stage;
