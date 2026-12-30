// First steps of a new game: one hint at a time above the dock, the button it talks about glows. A step that is done or
// skipped is remembered in the save (state.seen['tipp:…']) and never comes back. While the tool of a step is active the
// place bar guides instead. Older saves have the steps done already and see nothing.
import { h, txt, cls } from './dom.js';
import { fmt } from './fmt.js';

export function mountSteps({ dock, vm, dispatch, find, view }) {
  const seated = (s) => s.tier > 0 || vm.stats().seats > 0;
  const built = (s, cat) => (s.world?.pieces || []).some((p) => p.placedAt >= 0 && vm.def(p.id)?.cat === cat);
  // the way to a piece: its category button, then its card
  const pick = (cat, id) => (view().category === cat ? { at: find('item', id), text: `Wähle „${vm.def(id)?.name}“.` } : { at: find('slot', cat), text: `Tippe unten auf „${view().catName(cat)}“.` });
  const STEPS = [
    { id: 'stuhl', icon: '🪑', cat: 'sitze', done: seated, show: () => ({ title: 'Der erste Platz', ...pick('sitze', 'klappstuhl') }) },
    { id: 'spieltag', icon: '⚽', done: (s) => s.stats.matchdays > 0, show: (s) => (s.match.phase === 'pause'
      ? { title: 'Gleich ist Anpfiff', text: 'Jeder Fan zahlt Eintritt. Der Ball startet sofort.', at: find('kick') }
      : { title: 'Der erste Spieltag läuft', text: 'Mit den Einnahmen baust du weiter.' }) },
    { id: 'weg', icon: '👣', cat: 'wege', done: (s) => built(s, 'wege'), show: () => ({ title: 'Fans laufen nur auf Wegen', ...pick('wege', 'trampelpfad') }) },
    { id: 'plaetze', icon: '🪑', cat: 'sitze', done: (s) => s.tier > 1, show: (s) => {
      const g = vm.goal(), left = Math.max(1, Math.ceil(g.target - g.value)), title = `Noch ${fmt(left)} ${left === 1 ? 'Platz' : 'Plätze'} bis Stufe ${s.tier + 2}`;
      return s.money < (vm.item('klappstuhl')?.cost || 0) ? { title, text: 'Nach dem nächsten Spieltag reicht das Geld wieder.' } : { title, ...pick('sitze', 'klappstuhl') };
    } },
    { id: 'laden', icon: '🛍️', done: (s) => Object.keys(s.shop || {}).length > 0, ready: () => vm.shop().canBuyAny,
      show: () => ({ title: 'Der Laden hat etwas für dich', text: 'Verbesserungen für dein Stadion, jederzeit erstattbar.', at: find('shop') }) },
  ];
  const seen = (s, id) => !!s.seen?.['tipp:' + id], mark = (id) => dispatch('markSeen', ['tipp:' + id]);
  let cur = null, lit = null;
  const title = h('b'), text = h('small'), ic = h('span.im-tip__icon');
  const el = h('div.im-tip.im-glass', { 'data-fx': 'tip', role: 'status', hidden: true }, ic, h('span.im-tip__txt', null, title, text),
    h('button.im-icon-btn', { 'data-fx': 'tip-skip', 'aria-label': 'Tipp überspringen', title: 'Tipp überspringen', onclick: () => { if (cur) mark(cur.id); sync(); } }, '✕'));
  dock.prepend(el);
  function glow(at) { if (lit === at) return; lit?.classList.remove('is-guide'); lit = at || null; lit?.classList.add('is-guide'); }

  function sync() {
    const s = vm.state(); if (!s?.stats) return;
    cur = null;
    for (const st of STEPS) {
      if (seen(s, st.id)) continue;
      if (st.done(s) || s.tier > 2) { mark(st.id); continue; }
      if (!st.ready || st.ready()) cur = st;
      break;
    }
    const v = view(), on = !!cur && !v.busy && !(v.tool && vm.def(v.tool)?.cat === cur.cat); el.hidden = !on;
    if (!on) { glow(null); return; }
    const w = cur.show(s);
    el.dataset.step = cur.id; txt(ic, cur.icon); txt(title, w.title); txt(text, w.text); glow(w.at);
  }
  return { sync, shopOpened() { if (!seen(vm.state(), 'laden')) mark('laden'); }, get step() { return cur?.id || null; }, el };
}
