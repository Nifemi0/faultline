// The opening. The coin drops onto the factory all three suppliers need, cracks open there, and flies up to
// its place in the bar, where the still logo takes over. It plays once, stays off the text and the buttons, and
// gives way as soon as someone scrolls, resizes, opens the menu or presses the button.
import "./faultline-logo.js";
import { calm } from "./stage.js";

const PAD = 3.4; // the canvas is this many times as wide as the coin, so the fall and the pieces fit

export async function opening(where) {
  const root = document.documentElement, mark = document.querySelector(".name svg");
  if (calm.matches || scrollY > 30 || location.hash.length > 1) return;
  root.classList.add("opening");
  const { x, y, room } = where(), size = Math.min(190, room * 0.56), box = size * PAD;
  const coin = Object.assign(document.createElement("canvas"), { className: "coin" }); coin.setAttribute("aria-hidden", "true");
  Object.assign(coin.style, { width: `${box}px`, height: `${box}px`, left: `${x - box / 2}px`, top: `${y - box / 2}px` });
  document.body.append(coin);
  const logo = window.FaultlineLogo(coin, { pad: PAD, hover: false }), stop = new AbortController();
  const end = () => { stop.abort(); logo.stop(); coin.remove(); root.classList.remove("opening"); };
  for (const what of ["scroll", "resize", "click"]) addEventListener(what, end, { signal: stop.signal, passive: true });
  await logo.play("intro");
  if (stop.signal.aborted) return;
  const to = mark.getBoundingClientRect(), unit = to.width / mark.viewBox.baseVal.width; // both drawings have the coin's centre in the middle
  const go = `translate(${to.left + to.width / 2 - x}px, ${to.top + to.height / 2 - y}px) scale(${unit / (size / 100)})`;
  await coin.animate([{ transform: "none" }, { transform: go }], { duration: 850, easing: "cubic-bezier(.6, 0, .15, 1)", fill: "forwards" }).finished.catch(() => {});
  if (!stop.signal.aborted) end();
}
