// UI stub (DESIGN owns ui/index.js). Minimal HUD + build hotbar so the builder is playable on its own.
const fmt = (n) => (Math.round(n || 0)).toLocaleString('de-DE');

export function mountUI(root, game, opts = {}) {
  const world = game.world;
  const css = document.createElement('style');
  css.textContent = `
  .st-stage{position:fixed;inset:0}
  .st-stage canvas{position:absolute;inset:0;width:100%;height:100%}
  .st-hud{position:fixed;left:0;right:0;top:calc(8px + env(safe-area-inset-top));display:flex;flex-direction:column;align-items:center;gap:4px;pointer-events:none;font:700 13px system-ui,sans-serif;color:#24312b}
  .st-goal{background:#fffdf6;border-radius:16px;padding:6px 14px;box-shadow:0 2px 8px rgba(0,0,0,.15);min-width:220px;text-align:center}
  .st-bar{height:8px;border-radius:5px;background:#e3e6df;overflow:hidden;margin-top:4px}.st-bar>i{display:block;height:100%;background:#5cc46f;width:0}
  .st-money{position:fixed;left:calc(8px + env(safe-area-inset-left));top:calc(8px + env(safe-area-inset-top));background:#fffdf6;border-radius:14px;padding:8px 12px;font:800 14px system-ui;box-shadow:0 2px 8px rgba(0,0,0,.15)}
  .st-bot{position:fixed;left:0;right:0;bottom:0;padding:6px 6px calc(6px + env(safe-area-inset-bottom));background:rgba(255,253,246,.94);box-shadow:0 -2px 10px rgba(0,0,0,.12)}
  .st-row{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}
  .st-row button{flex:0 0 auto;min-width:52px;min-height:48px;border:0;border-radius:12px;background:#eef1ea;font:600 11px system-ui;color:#24312b;padding:4px 8px}
  .st-row button[aria-pressed=true]{background:#5cc46f;color:#fff}
  .st-row button:disabled{opacity:.4}
  .st-msg{position:fixed;left:50%;bottom:calc(130px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#24312b;color:#fff;border-radius:12px;padding:8px 12px;font:600 13px system-ui;opacity:0;transition:opacity .2s;pointer-events:none}
  `;
  document.head.append(css);
  const stage = document.createElement('div'); stage.className = 'st-stage'; stage.dataset.slot = 'stadium';
  const hud = document.createElement('div'); hud.className = 'st-hud';
  hud.innerHTML = '<div class="st-goal"><div data-k="tier"></div><div data-k="goal"></div><div class="st-bar"><i></i></div><div data-k="match" style="font-weight:600;font-size:11px;opacity:.7"></div></div>';
  const money = document.createElement('div'); money.className = 'st-money';
  const bot = document.createElement('div'); bot.className = 'st-bot';
  const tools = document.createElement('div'); tools.className = 'st-row';
  const pieces = document.createElement('div'); pieces.className = 'st-row'; pieces.style.marginTop = '6px';
  bot.append(tools, pieces);
  const msg = document.createElement('div'); msg.className = 'st-msg';
  root.append(stage, hud, money, bot, msg);
  for (const c of root.querySelectorAll(':scope > canvas')) stage.append(c);

  const btn = (parent, label, fn, key) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (key) b.dataset.tool = key; parent.append(b); return b; };
  btn(tools, '✋ Ansehen', () => world.setTool(null), '');
  btn(tools, '🧹 Abriss', () => world.setTool(world.tool === 'bulldoze' ? null : 'bulldoze'), 'bulldoze');
  btn(tools, '🗺️ Land', () => world.setTool(world.tool === 'land' ? null : 'land'), 'land');
  btn(tools, '⟳ Drehen', () => world.rotateTool());
  btn(tools, '↶ Zurück', () => world.undo());
  btn(tools, '🧭 Ansicht', () => world.rotateView(1));
  btn(tools, '⚽ Anpfiff', () => game.dispatch('kickoff'));
  let catSig = '';
  function buildPieces() {
    const list = (game.sel('catalogFor') || []).filter((d) => d.unlocked !== false);
    const sig = list.map((d) => d.id).join();
    if (sig === catSig) return; catSig = sig; pieces.textContent = '';
    for (const d of list) btn(pieces, `${d.name}\n${fmt(d.price ?? d.cost)} €`, () => world.setTool(world.tool === d.id ? null : d.id), d.id).style.whiteSpace = 'pre';
  }
  const say = (t) => { msg.textContent = t; msg.style.opacity = 1; clearTimeout(say.t); say.t = setTimeout(() => (msg.style.opacity = 0), 1600); };
  game.bus.on('place:invalid', (p) => say(p.reason || 'Nicht möglich'));
  game.bus.on('tier:up', (p) => say('Aufstieg: ' + (p.name || '')));
  game.bus.on('offline', (p) => say(`Offline verdient: ${fmt(p.earned)} €`));
  game.bus.on('tool:changed', () => { for (const b of bot.querySelectorAll('button[data-tool]')) b.setAttribute('aria-pressed', String((b.dataset.tool || null) === (world.tool || null) || (!b.dataset.tool && !world.tool))); });
  let last = 0;
  game.bus.on('state:changed', () => {
    const now = performance.now(); if (now - last < 100) return; last = now;
    const s = game.state; money.textContent = fmt(s.money) + ' €';
    const T = game.sel('tier'); const gp = game.sel('goalProgress', world) || {};
    hud.querySelector('[data-k=tier]').textContent = T ? T.name : '';
    hud.querySelector('[data-k=goal]').textContent = `${gp.label || ''} · ${fmt(gp.value)}/${fmt(gp.target)}`;
    hud.querySelector('.st-bar>i').style.width = Math.round((gp.pct || 0) * 100) + '%';
    const st = game.sel('stats') || {}; const a = world.agentStats();
    hud.querySelector('[data-k=match]').textContent = st.matchRunning ? `Spieltag läuft · ${fmt(a.represented)} Fans im Stadion` : `Nächster Spieltag in ${Math.ceil(st.nextMatchIn || 0)} s · ${fmt(world.reachableSeats())} Plätze`;
    buildPieces();
  });
  buildPieces();
  return {
    stageSlot: stage,
    stageInsets: () => ({ top: 70, bottom: bot.getBoundingClientRect().height || 120, left: 0, right: 0 }),
    toast: say,
  };
}
