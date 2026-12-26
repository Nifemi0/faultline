// Navigation and section headlines. The same file serves both landing pages.
import { headline } from "./stage.js";

const root = document.documentElement; root.classList.add("js");
const bar = document.querySelector(".bar"), toggle = document.querySelector(".menu"), links = [...bar.querySelectorAll('ul a[href^="#"]:not([data-play])')];
const behind = document.querySelectorAll(".skip, main, footer"); // covered by the open menu, so out of reach of Tab and screen readers too
const open = (on) => { toggle.setAttribute("aria-expanded", String(on)); toggle.textContent = on ? "Close" : "Menu"; root.classList.toggle("menu-open", on); behind.forEach((el) => { el.inert = on; }); };
toggle.addEventListener("click", () => open(toggle.getAttribute("aria-expanded") !== "true"));
links.forEach((a) => a.addEventListener("click", () => open(false)));
addEventListener("keydown", (e) => { if (e.key === "Escape" && root.classList.contains("menu-open")) { open(false); toggle.focus(); } });
matchMedia("(min-width: 901px)").addEventListener("change", () => open(false));
document.querySelectorAll("[data-play]").forEach((a) => a.addEventListener("click", (e) => {
  e.preventDefault(); open(false); // following #top as well would take the focus away again
  scrollTo({ top: 0 }); document.getElementById("go").focus({ preventScroll: true });
}));

const mark = () => { // the last section whose top has passed the upper third of the window
  let now = null; for (const a of links) { const s = document.querySelector(a.hash); if (s && s.getBoundingClientRect().top < innerHeight * 0.4) now = a; }
  const past = document.querySelector("footer").getBoundingClientRect().top < innerHeight * 0.4;
  links.forEach((a) => (a === now && !past ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  root.classList.toggle("scrolled", scrollY > 30);
};
addEventListener("scroll", mark, { passive: true }); mark();

// Section headlines rise like the hero's, once, when they come into view.
const seen = new IntersectionObserver((all) => all.forEach((e) => { if (!e.isIntersecting) return; seen.unobserve(e.target); e.target.classList.add("in");
  const [strong, quiet] = e.target.querySelectorAll("span"); if (strong && quiet) headline(e.target, strong.textContent, quiet.textContent); }), { rootMargin: "0px 0px -12% 0px" });
document.querySelectorAll("main h2").forEach((h) => seen.observe(h));
