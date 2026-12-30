// Dialogs: one open at a time, a queue for the ones the game brings up itself, and keyboard focus.
//   openModal(o)  the player asked for it: replaces the open dialog (settings → confirm). A game dialog that was open goes
//                 back to the front of the queue.
//   arrive(a)     the game brings it (tier-up, event, welcome back): waits until no dialog, shop or blocking dialog is open.
//                 a = { kind, show(), valid?(), merge?(waiting) }; `merge` folds it into a waiting one of the same kind.
// Focus: an opening dialog takes it (the card itself, so a key press in flight never picks an answer), Tab stays inside
// the topmost dialog, and closing gives focus back to where it was. The shop and the blocking dialog use hold/drop too.
import { h } from './dom.js';

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex="0"]';

export function createDialogs({ app, overlay, emit, closeIcon }) {
  let modal = null, showing = null, clearing = false;
  const queue = [], opener = new WeakMap();
  // MOTION fades a closed dialog out as a copy (.fx-ghost): that one is not open any more
  const block = () => app.querySelector('.im-modal--block:not(.fx-ghost)'), shop = () => overlay.querySelector('.im-shop:not(.fx-ghost)');
  const top = () => block() || modal?.el || shop();
  const card = (el) => el.querySelector('[role="dialog"], [role="alertdialog"]') || el;
  const visible = (el) => el.isConnected && !el.disabled && el.getClientRects().length > 0;
  const active = () => (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);

  /** el just opened: focus it and remember where focus was (or, when it replaces `old`, what `old` remembered). */
  function hold(el, old) {
    opener.set(el, old && opener.has(old) ? opener.get(old) : active());
    const c = card(el); c.tabIndex = -1;
    if (top() === el) c.focus({ preventScroll: true });
  }
  /** el just closed: focus goes back, but never behind a dialog that is still open. */
  function drop(el) {
    const to = opener.get(el), t = top();
    if (to && visible(to) && (!t || t.contains(to))) to.focus({ preventScroll: true });
    else if (t) card(t).focus({ preventScroll: true });
    else active()?.blur?.();
  }
  function onTab(e) {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = top(); if (!t) return;
    // moved by hand, not by the browser: Safari's own Tab skips buttons
    const list = [...t.querySelectorAll(FOCUSABLE)].filter(visible), at = list.indexOf(document.activeElement), n = list.length;
    e.preventDefault(); e.stopPropagation();
    if (n) list[at < 0 ? (e.shiftKey ? n - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + n) % n].focus();
  }
  window.addEventListener('keydown', onTab, true);

  function openModal({ icon, title, text, body, actions, kind, onClose, dismissable = true }) {
    const old = modal; modal = null;
    if (old) { old.el.remove(); old.onClose?.(); if (old.arrival) queue.unshift(old.arrival); emit('ui:modal', { open: false }); }
    const box = h('div.im-modal__card', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' });
    box.append(h('div.im-modal__head', null, icon ? h('div.im-modal__icon', null, icon) : null, h('div.im-modal__title', null, title || ''),
      dismissable ? h('button.im-icon-btn.im-modal__close', { 'aria-label': 'Schließen', onclick: () => closeModal() }, closeIcon()) : null));
    if (text) box.append(h('div.im-modal__text', null, text));
    if (body) box.append(body);
    if (actions?.length) box.append(h('div.im-modal__actions', null, actions));
    // close only if the press also started on the backdrop: a slider drag released outside the card fires click on the backdrop
    let downBg = false;
    const el = h('div.im-modal', { 'data-fx': 'modal', 'data-kind': kind || '', onpointerdown: (e) => { downBg = e.target === el; }, onclick: (e) => { if (e.target === el && downBg && dismissable) closeModal(); } }, box);
    overlay.append(el); modal = { el, onClose, kind: kind || '', arrival: showing };
    hold(el, old?.el);
    emit('ui:modal', { kind: kind || 'modal', open: true });
    return modal;
  }
  function closeModal() {
    if (!modal) return;
    const m = modal; modal = null; m.el.remove(); m.onClose?.(); emit('ui:modal', { open: false });
    drop(m.el); next();
  }
  function arrive(a) {
    const waiting = a.merge && queue.find((q) => q.kind === a.kind);
    if (waiting) a.merge(waiting); else queue.push(a);
    next();
  }
  /** Open the next waiting dialog, if nothing is in its way. */
  function next() {
    while (!clearing && queue.length && !modal && !shop() && !block()) {
      const a = queue.shift(); if (a.valid && !a.valid()) continue;
      showing = a; try { a.show(); } finally { showing = null; }
    }
  }
  /** Close everything and forget what waits (another game was loaded). */
  function clear() { queue.length = 0; clearing = true; try { closeModal(); } finally { clearing = false; } }

  return { openModal, closeModal, arrive, next, clear, hold, drop, get modal() { return modal; }, get waiting() { return queue.length; },
    refocus() { const t = top(); if (t && !t.contains(document.activeElement)) card(t).focus({ preventScroll: true }); },
    destroy() { window.removeEventListener('keydown', onTab, true); } };
}
