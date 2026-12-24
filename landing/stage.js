// The drawing loop, shared in form by both landing pages: WebGL2, a still 2D fallback, reduced motion,
// and a resolution that drops by itself on slow devices.
export const calm = matchMedia("(prefers-reduced-motion: reduce)");
const force2d = new URLSearchParams(location.search).has("still"); // ?still shows the fallback

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1.,0.,1.); }`;

export const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

export function createStage({ canvas, frag, read, still }) {
  const values = {}; const tweens = new Map();
  let gl = null, program, slots = {}, raf = 0, visible = true, scale = 1, last = 0, slow = 0, seen = 0, clock = 0, w = 0, h = 0;

  function start() {
    gl = force2d ? null : canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return false;
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    program = gl.createProgram();
    const shaders = [make(gl.VERTEX_SHADER, VERT), make(gl.FRAGMENT_SHADER, frag)];
    shaders.forEach((s) => gl.attachShader(program, s));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("Shader failed, showing the still version.", gl.getShaderInfoLog(shaders[1]));
      gl = null; swapCanvas(); return false;
    }
    gl.useProgram(program); slots = {};
    return true;
  }
  function swapCanvas() { const fresh = canvas.cloneNode(false); canvas.replaceWith(fresh); canvas = fresh; }

  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, gl ? 1.5 : 2) * (gl ? scale : 1);
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    return W / w;
  }

  function draw() {
    const ratio = resize(); const u = read(values, clock, w, h);
    if (!gl) { const c = canvas.getContext("2d"); c.setTransform(ratio, 0, 0, ratio, 0, 0); c.clearRect(0, 0, w, h); still(c, u, w, h); return; }
    gl.viewport(0, 0, canvas.width, canvas.height);
    const all = { uRes: [w, h], uRatio: ratio, uT: clock, ...u };
    for (const [name, v] of Object.entries(all)) {
      if (!(name in slots)) slots[name] = gl.getUniformLocation(program, name);
      const at = slots[name]; if (!at) continue;
      if (typeof v === "number") gl.uniform1f(at, v);
      else if (Array.isArray(v[0])) gl[`uniform${v[0].length}fv`](at, v.flat());
      else if (name.endsWith("List")) gl.uniform1fv(at, v);
      else gl[`uniform${v.length}fv`](at, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const moving = () => !calm.matches && gl;
  function frame(now) {
    raf = 0; if (!visible || document.hidden) { last = 0; return; }
    const dt = last ? now - last : 16;
    if (last && !tweens.size && moving() && dt < 30) { raf = requestAnimationFrame(frame); return; } // idle: about 30 fps
    last = now; clock += Math.min(dt, 50) / 1000;
    for (const [key, t] of tweens) {
      t.at += Math.min(dt, 50); const x = Math.min(1, Math.max(0, (t.at - t.wait) / t.ms));
      values[key] = t.from + (t.to - t.from) * t.curve(x);
      if (x === 1) { tweens.delete(key); t.done(); }
    }
    draw();
    // Slow frames: draw fewer pixels.
    if (moving()) { seen++; if (dt > 42) slow++; if (seen >= 40) { if (slow > 20 && scale > 0.45) scale *= 0.8; seen = slow = 0; } }
    if (moving() || tweens.size) raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

  const api = {
    values,
    get live() { return Boolean(gl); },
    get scale() { return scale; },
    set(next) { Object.assign(values, next); wake(); },
    to(key, to, ms = 1200, wait = 0, curve = ease) {
      tweens.get(key)?.done(); tweens.delete(key);
      if (!moving()) { values[key] = to; wake(); return Promise.resolve(); }
      return new Promise((done) => { tweens.set(key, { from: values[key], to, ms, wait, curve, at: 0, done }); wake(); });
    },
    wake,
  };
  if (!start()) canvas.dataset.still = "";
  canvas.addEventListener("webglcontextlost", () => {
    for (const [key, t] of tweens) { values[key] = t.to; t.done(); } tweens.clear();
    gl = null; swapCanvas(); canvas.dataset.still = ""; watch(); wake();
  });
  const watch = () => { new ResizeObserver(wake).observe(canvas); new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(canvas); };
  watch();
  document.addEventListener("visibilitychange", wake); calm.addEventListener("change", wake);
  document.fonts?.ready.then(wake);
  return api;
}

/** Two-tone headline that rises word by word. The plain sentence is what assistive tech reads. */
export function headline(el, strong, quiet) {
  el.replaceChildren(); let n = 0;
  for (const [text, tone] of [[strong, "strong"], [quiet, "quiet"]]) {
    const line = document.createElement("span"); line.className = tone;
    for (const word of text.split(" ")) {
      const outer = document.createElement("span"), inner = document.createElement("span");
      outer.className = "word"; inner.textContent = word; inner.style.animationDelay = `${n++ * 55}ms`;
      outer.append(inner); line.append(outer, " ");
    }
    el.append(line);
  }
}
