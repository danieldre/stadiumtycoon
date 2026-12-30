// Saving in the interface (docs/SAVE-DESIGN.md): blocking dialogs (unreadable save, other tab, simulation error), lasting
// notices (saving fails, picture stuck), backups, import with preview, export as a file.
import { h } from './dom.js';
import { fmt, money } from './fmt.js';
import { saveMessage } from '../js/engine/save.js';

const KIND = { auto: 'Automatisch', before: 'Vor Import oder Neustart', kept: 'Aufgehobener Stand', season: 'Fertige Saison', map: 'Vor dem Umbau der Karte' };
const when = (t) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Datum unbekannt');
const btn = (label, onclick, look = 'soft', fx) => h('button.im-btn.im-btn--wide.im-btn--' + look, { onclick, 'data-fx': fx }, label);

export function mountSave({ app, game, on, toast, openModal, closeModal, dialogs }) {
  // ── blocking dialog: above every other dialog, only its own buttons leave it ──
  let block = null;
  function showBlock({ kind, icon, title, text, body, actions }) {
    const old = block?.el; old?.remove();
    const card = h('div.im-modal__card', { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
      h('div.im-modal__head', null, h('div.im-modal__icon', null, icon), h('div.im-modal__title', null, title)),
      text ? h('div.im-modal__text', null, text) : null, body || null, h('div.im-modal__actions', null, actions));
    block = { kind, el: h('div.im-modal.im-modal--block', { 'data-fx': 'block', 'data-kind': kind }, card) };
    app.append(block.el); dialogs.hold(block.el, old);
  }
  function hideBlock() { if (!block) return; const { el } = block; block = null; el.remove(); dialogs.drop(el); dialogs.next(); }
  // the same content as a normal dialog, or inside the blocking one while that is up
  const panel = (o) => (blockNow() ? showBlock({ ...o, kind: 'step' }) : openModal({ ...o, kind: o.kind || 'save' }));
  const back = (to) => (blockNow() ? btn('Zurück', showState) : btn('Abbrechen', to || closeModal));
  const blockNow = () => (game.saveRole === 'guest' ? 'guest' : game.hold ? 'hold' : game.simFault ? 'sim' : null);
  const reload = () => location.reload();

  function showState() {
    const b = blockNow(); if (!b) { hideBlock(); return; }
    const n = game.backups().length, list = n ? btn('Sicherung laden', () => openBackups(), 'soft', 'block-backups') : null;
    if (b === 'guest') return showBlock({ kind: 'guest', icon: '🗂️', title: 'In einem anderen Tab geöffnet', text: 'Das Spiel läuft schon in einem anderen Tab. Damit nichts überschrieben wird, ist es hier angehalten.',
      actions: [btn('Hier weiterspielen', (e) => { e.currentTarget.disabled = true; game.takeOver(); }, 'primary', 'take-over')] });
    if (b === 'sim') return showBlock({ kind: 'sim', icon: '🛠️', title: 'Das Spiel hat einen Fehler', text: `Es ist angehalten, damit nichts kaputtgeht. Dein letzter gespeicherter Stand${game.saveState.at ? ` von ${when(game.saveState.at)}` : ''} ist unverändert.`,
      actions: [btn('Neu laden', reload, 'primary', 'reload'), list, btn('Spielstand als Datei sichern', download)].filter(Boolean) });
    const newer = game.hold.kind === 'newer';
    showBlock({ kind: 'hold', icon: '💾', title: newer ? 'Spielstand aus einer neueren Version' : 'Spielstand lässt sich nicht öffnen',
      text: `${newer ? 'Lade die Seite neu, um die neue Version zu holen.' : game.hold.reason + '.'} Er bleibt unverändert gespeichert, und das Spiel ist solange angehalten.`,
      actions: [newer ? btn('Neu laden', reload, 'primary', 'reload') : null, list, btn('Original als Datei sichern', download, 'soft', 'export-original'),
        btn('Neu anfangen', () => showBlock({ kind: 'step', icon: '⚠️', title: 'Neu anfangen?', text: 'Du beginnst mit einem leeren Platz. Der alte Spielstand wird unter „Sicherungen“ aufgehoben.',
          actions: [btn('Ja, neu anfangen', () => done(game.reset(), null), 'primary', 'hold-new'), btn('Zurück', showState)] }), 'ghost')].filter(Boolean) });
  }
  function done(r, ok) {
    if (r && r.ok === false) { toast({ icon: '⚠️', title: 'Das ging nicht', text: r.reason, kind: 'bad', ms: 5000 }); return false; }
    closeModal(); showState(); if (ok) toast(ok); return true;
  }

  // ── backups, import, export ──
  // the season is named as soon as one is finished, in the save or in the running game: loading replaces the bonus
  const seasonOf = (n) => (n > 1 || game.state.season?.done > 0 ? `Saison ${n} · ` : '');
  function preview(r, title, load) {
    if (!r.ok) { toast({ icon: '⚠️', title: 'Lässt sich nicht laden', text: r.reason, kind: 'bad', ms: 5000 }); return; }
    const i = r.info;
    panel({ icon: '📦', title, kind: 'confirm',
      text: `${seasonOf(i.season)}Stufe ${i.tier} „${i.tierName}“\n${fmt(i.seats)} ${i.seats === 1 ? 'Platz' : 'Plätze'} · ${money(i.money)} · ${fmt(i.pieces)} Bauteile${i.savedAt ? `\nGespeichert: ${when(i.savedAt)}` : ''}\n\nErsetzt dein jetziges Spiel. Das wird vorher unter „Sicherungen“ aufgehoben.`,
      actions: [btn('Laden', () => done(load(), { icon: '✅', title: 'Spielstand geladen', kind: 'good' }), 'primary', 'load-confirm'), back()] });
  }
  const importText = (t) => preview(game.inspectSave(t.trim()), 'Diesen Spielstand laden?', () => game.importSave(t.trim()));
  function openBackups() {
    const list = game.backups();
    panel({ icon: '🗄️', title: 'Sicherungen', kind: 'backups', text: list.length ? '' : 'Noch keine Sicherung vorhanden. Das Spiel legt von selbst welche an.',
      body: list.length ? h('div', null, ...list.map((b) => h('div.im-field', { 'data-fx': 'backup' },
        h('div.im-field__l', null, h('b', null, b.unreadable ? 'Nicht lesbar' : `${seasonOf(b.season)}Stufe ${b.tier} · ${money(b.money)}`), h('small', null, `${KIND[b.kind]} · ${when(b.at)}`)),
        b.unreadable ? h('button.im-btn.im-btn--soft', { onclick: () => save(game.readBackup(b.key), 'original') }, 'Als Datei') : h('button.im-btn.im-btn--soft', { onclick: () => preview(game.inspectBackup(b.key), 'Diese Sicherung laden?', () => game.restoreBackup(b.key)) }, 'Ansehen')))) : null,
      actions: [back()] });
  }
  function save(text, what) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `stadion-tycoon-${what}-${new Date().toISOString().slice(0, 10)}.txt` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  function download() { save(game.exportSave(), 'spielstand'); }
  const saveNow = () => { game.save(); toast(saveMessage(game.saveState.result)); };

  function settingsRows() {
    const ta = h('textarea.im-textarea', { placeholder: 'Spielstand hier einfügen …', 'aria-label': 'Spielstand' });
    const file = h('input', { type: 'file', accept: '.txt,.json,text/plain,application/json', hidden: true, onchange: async () => { const f = file.files[0]; if (f) importText(await f.text()); } });
    const row = (...k) => h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, ...k), half = (label, fn, fx) => h('button.im-btn.im-btn--soft', { style: { flex: '1 1 120px', padding: '0 10px' }, onclick: fn, 'data-fx': fx }, label);
    return [h('div.im-detail__k', null, 'Spielstand'), ta, file,
      row(half('Exportieren', async () => { const s = ta.value = game.exportSave(); try { await navigator.clipboard.writeText(s); toast({ icon: '📋', title: 'Kopiert', kind: 'good' }); } catch { ta.select(); } }, 'export'), half('Importieren', () => importText(ta.value), 'import')),
      row(half('Als Datei sichern', download), half('Datei laden', () => file.click())),
      row(half('💾 Jetzt speichern', saveNow, 'save-now'), half('🗄️ Sicherungen', openBackups, 'backups'))];
  }

  // ── lasting notices, one per topic ──
  const notices = h('div.im-notices', { role: 'alert' }); app.append(notices);
  const shown = new Map();
  function notice(id, title, text, label, act) {
    if (shown.has(id)) return;
    const el = h('div.im-notice', { 'data-fx': 'notice-' + id }, h('span', null, h('b', null, title), h('small', null, text)), h('button.im-btn.im-btn--soft', { onclick: act }, label));
    shown.set(id, el); notices.append(el); app.dataset.notice = 'on';
  }
  function clear(id) { shown.get(id)?.remove(); shown.delete(id); if (!shown.size) delete app.dataset.notice; }

  on('save:problem', ({ result }) => { const m = saveMessage(result); notice('save', m.title, m.text, 'Als Datei sichern', download); });
  on('save', () => clear('save'));
  on('game:fault', ({ kind }) => { if (kind === 'sim') showState(); else notice('picture', 'Das Bild hängt', 'Dein Spiel läuft weiter und wird gespeichert.', 'Neu laden', reload); });
  on('game:recovered', () => clear('picture'));
  on('game:resumed', showState); on('save:role', showState);
  on('rescue', (p) => toast({ icon: '👴', title: `Opa hilft aus: +${money(p.amount)}`, text: 'Das reicht für einen Klappstuhl am Weg.', kind: 'gold', ms: 6000, fx: 'toast-rescue' }));
  on('staff:quit', (p) => toast({ icon: '🧾', title: `${fmt(p.count)} ${p.count === 1 ? 'Kraft hat' : 'Kräfte haben'} gekündigt`, text: 'Die Kasse reichte nicht für die Löhne.', kind: 'bad', ms: 6000 }));
  showState();

  return { settingsRows, openBackups, download, get blocked() { return block ? 'block' : ''; } };
}
