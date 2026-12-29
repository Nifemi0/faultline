import { moves } from "./moves";

/** The logo on a canvas, as a sign of what is going on. See moves.ts for what it can show. */
export function coin(canvas: HTMLCanvasElement, pad: number) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = "", show: (next: string) => void;
  if (typeof Worker === "function" && canvas.transferControlToOffscreen) {
    const away = new Worker(new URL("./coin.worker.ts", import.meta.url), { type: "module" }), off = canvas.transferControlToOffscreen();
    const size = () => ({ size: [canvas.clientWidth, canvas.clientHeight, devicePixelRatio], pad, calm });
    away.postMessage({ canvas: off, ...size() }, [off]);
    new ResizeObserver(() => { if (canvas.clientWidth) away.postMessage(size()); }).observe(canvas);
    canvas.addEventListener("pointermove", (e) => away.postMessage({ over: [e.offsetX, e.offsetY] }));
    for (const what of ["pointerleave", "pointercancel", "pointerup"]) canvas.addEventListener(what, () => away.postMessage({ out: true }));
    show = (next) => away.postMessage({ next });
    away.onerror = () => { // an old browser: a canvas that was given away cannot come back, so draw on a new one
      away.terminate();
      const fresh = canvas.cloneNode() as HTMLCanvasElement; canvas.replaceWith(fresh); canvas = fresh;
      show = moves(fresh, pad, calm); if (last) show(last);
    };
  } else show = moves(canvas, pad, calm);
  return (next: string) => { if (next !== last) { last = canvas.dataset.shows = next; show(next); } };
}
