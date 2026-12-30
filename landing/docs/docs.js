// The docs page: folds the contents list on a phone, marks the section being read, and copies commands.
const toc = document.getElementById("toc"), links = [...toc.querySelectorAll("a")], narrow = matchMedia("(max-width: 900px)");
const fold = () => { toc.open = !narrow.matches; };
narrow.addEventListener("change", fold); fold();
links.forEach((a) => a.addEventListener("click", () => { if (narrow.matches) toc.open = false; }));

const mark = () => {
  let now = links[0];
  for (const a of links) if (document.querySelector(a.hash).getBoundingClientRect().top < innerHeight * 0.35) now = a;
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) now = links.at(-1);
  links.forEach((a) => (a === now ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
};
addEventListener("scroll", mark, { passive: true }); mark();

if (navigator.clipboard) document.querySelectorAll(".copy").forEach((b) => {
  b.hidden = false; b.setAttribute("aria-live", "polite");
  b.addEventListener("click", async () => {
    const done = await navigator.clipboard.writeText(b.previousElementSibling.textContent).then(() => true, () => false);
    b.textContent = done ? "Copied" : "Not copied"; setTimeout(() => { b.textContent = "Copy"; }, 1800);
  });
});
