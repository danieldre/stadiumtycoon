// Winzige DOM-Helfer ohne Framework. Komponenten bauen einmal, aktualisieren danach nur Text/Klassen,
// damit laufende Taps bei 10-Hz-Updates nicht verloren gehen.
export function h(tag, attrs, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}

/** Text nur schreiben, wenn er sich ändert (spart Layout). */
export function txt(el, s) { s = String(s ?? ''); if (el.textContent !== s) el.textContent = s; }
export function cls(el, name, on) { if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on); }
export function attr(el, name, v) { v = v == null ? null : String(v); if (el.getAttribute(name) !== v) v == null ? el.removeAttribute(name) : el.setAttribute(name, v); }
export function width(el, frac) { const w = (Math.max(0, Math.min(1, frac || 0)) * 100).toFixed(1) + '%'; if (el.style.width !== w) el.style.width = w; }

/** Keyed list: hält Kinder pro id stabil, ruft create(item) einmal und update(node,item) jedes Mal. */
export function keyed(container, items, key, create, update) {
  const map = container.__keyed || (container.__keyed = new Map());
  const seen = new Set();
  let prev = null;
  for (const it of items) {
    const k = key(it); seen.add(k);
    let node = map.get(k);
    if (!node) { node = create(it); map.set(k, node); }
    update(node, it);
    const want = prev ? prev.nextSibling : container.firstChild;
    if (node !== want) container.insertBefore(node, want);
    prev = node;
  }
  for (const [k, node] of map) if (!seen.has(k)) { node.remove(); map.delete(k); }
}

/** Längenstufe für sehr lange Zahlen → CSS verkleinert die Schrift (data-len="l|xl"). */
export function lenClass(el, s) { const n = String(s).length; attr(el, 'data-len', n > 18 ? 'xl' : n > 13 ? 'l' : null); }
