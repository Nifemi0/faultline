// Draws the coin away from the page. Sealing a list keeps the page itself busy for seconds at a time, and
// a sign that something is going on must not stand still just then.
import { moves } from "./moves";

let canvas: OffscreenCanvas, show: ((next: string) => void) | undefined;
const send = (type: string, more = {}) => canvas.dispatchEvent(Object.assign(new Event(type), more));

onmessage = ({ data }) => {
  if (data.canvas) canvas = data.canvas;
  if (data.size) { // what the drawing asks of the page, which it cannot see from here
    const [clientWidth, clientHeight, ratio] = data.size;
    Object.assign(canvas, { clientWidth, clientHeight, getBoundingClientRect: () => ({ left: 0, top: 0, width: clientWidth, height: clientHeight }) });
    Object.assign(globalThis, { devicePixelRatio: ratio, matchMedia: () => ({ matches: data.calm }) });
    if (show) send("pointerleave"); else show = moves(canvas, data.pad, data.calm);
  }
  if (data.next) show!(data.next);
  if (data.over) send("pointermove", { clientX: data.over[0], clientY: data.over[1] });
  if (data.out) send("pointerleave");
};
