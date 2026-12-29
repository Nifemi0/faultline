// Brings part of the page to new markup by changing only what differs. An element that stays is the same
// element as before, so it keeps its focus, its scroll position, the word being typed on a phone keyboard
// and any running transition. Children are matched by `data-key`, or by order among elements of one kind.

const parse = (html: string) => Object.assign(document.createElement("template"), { innerHTML: html }).content;

/** Makes the children of `el` match the markup. */
export const patch = (el: Element, html: string) => children(el, parse(html));
/** Makes `el` itself match markup that holds one element of the same kind. */
export const patchSelf = (el: Element, html: string) => same(el, parse(html).firstElementChild!);

const key = (n: Node) => (n as HTMLElement).dataset?.key;

function children(old: Node, next: Node) {
  const spare = [...old.childNodes], wanted = [...next.childNodes];
  const kept = wanted.map((w) => {
    const i = spare.findIndex((o) => o.nodeName === w.nodeName && key(o) === key(w));
    return i < 0 ? undefined : spare.splice(i, 1)[0];
  });
  for (const o of spare) o.remove();
  let at = old.firstChild;
  wanted.forEach((w, i) => {
    const o = kept[i];
    if (o && o === at) at = at.nextSibling;
    else old.insertBefore(o ?? w, at);
    if (o) same(o, w);
  });
}

function same(old: Node, next: Node) {
  if (old instanceof CharacterData) {
    if (old.data !== (next as CharacterData).data) old.data = (next as CharacterData).data;
    return;
  }
  if (old instanceof HTMLCanvasElement) return; // whoever draws on it also sets its size
  const a = old as Element, b = next as Element;
  for (const { name, value } of b.attributes) {
    // What someone is typing lives in the property. Writing it back would break off a word in the making.
    if (name === "value" && a instanceof HTMLInputElement) { if (a.value !== value) a.value = value; }
    else if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  }
  // Whether a <details> is open is the reader's choice, not ours.
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && name !== "open") a.removeAttribute(name);
  children(a, b);
  if (a instanceof HTMLSelectElement && a.value !== (b as HTMLSelectElement).value) a.value = (b as HTMLSelectElement).value;
}
