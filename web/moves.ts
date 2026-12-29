import "../landing/faultline-logo.js";

type Logo = { play(state: string, from?: number): Promise<void>; sealed(n: number): void; stop(): void };
export type Canvas = HTMLCanvasElement | OffscreenCanvas;

// The waiting loop, in seconds: it starts as the open logo, is shut at SHUT, and breaks open again at BREAK.
const LOOP = 2.4, SHUT = 0.42, BREAK = 1.34;

/** The logo as a sign of what is going on. Give it what to show, as often as you like:
 *  "loading", "sealed0" to "sealed5", "open", "whole", or "broken" and a number, new for every break.
 *  A move that follows the waiting loop starts where the loop has the same pose, so the coin never jumps. */
export function moves(canvas: Canvas, pad: number, calm: boolean) {
  const logo: Logo = (globalThis as any).FaultlineLogo(canvas, { pad });
  let now = "open", whole = false, looping = false, sealing = false, began = 0, timer: ReturnType<typeof setTimeout> | undefined;

  const play = (state: string, from = 0) => {
    looping = state === "loading"; sealing = false; whole = state === "heal"; began = performance.now() - from * 1000;
    logo.play(state, from);
  };
  /** Of the points in the loop where this move can take over, waits for the first to come. */
  const join = (...ways: [at: number, state: string, from: number][]) => {
    const at = ((performance.now() - began) / 1000) % LOOP;
    const [wait, state, from] = ways.map(([p, s, f]): [number, string, number] => [(p - at + LOOP) % LOOP, s, f]).sort((a, b) => a[0] - b[0])[0];
    timer = setTimeout(play, wait * 1000, state, from);
  };
  const seal = (n: number) => { looping = false; sealing = n < 5; whole = n === 5; logo.sealed(n); };

  return (next: string) => {
    if (next === now) return;
    now = next;
    clearTimeout(timer);
    if (next.startsWith("sealed")) {
      seal(Number(next.slice(6)));
      if (whole && !calm) timer = setTimeout(play, 1700, "loading", SHUT); // it turns once, then waits with the others
    } else if (next === "loading") {
      if (!calm && !looping) play("loading", whole ? SHUT : 0);
    } else if (calm) {
      if (next === "whole") seal(5); else play("rest");
    } else if (next === "whole") {
      if (looping) join([0, "heal", 0], [SHUT, "heal", 0.46]); else if (!whole) play("heal");
    } else if (next === "open") {
      if (looping) join([0, "rest", 0]); else if (whole) play("crack"); else if (sealing) play("rest");
    } else if (looping) join([SHUT, "crack", 0], [BREAK, "crack", 0.34]); else play("crack");
  };
}
