// One tab owns the save (docs/SAVE-DESIGN.md). Works over plain http: a lease key in localStorage + `storage` events between
// tabs (Web Locks need https). No heartbeat: a new tab asks the owner, silence means that tab is gone.
//   role: 'owner' (may write) · 'pending' (asked, waiting ≤ waitMs) · 'guest' (another tab owns the save: write nothing)
const HEIR = 'idle-matchday:heir';   // sessionStorage: lease id this tab gave itself before the takeover reload

export function createTabLock({ store, session = null, target, key, waitMs = 1500, onRole = () => {}, onHandover = () => {} }) {
  let id = Math.random().toString(36).slice(2) + Date.now().toString(36), role = 'pending', n = 0, timer = 0, given = null;
  const get = () => { try { return store.getItem(key); } catch { return null; } };
  const put = (k, v) => { try { store.setItem(k, v); return true; } catch { return false; } };
  const send = (type, to) => put(key + ':msg', JSON.stringify({ type, to, from: id, n: ++n + ':' + Math.random() }));
  const set = (r) => { if (role === r) return; role = r; clearTimeout(timer); onRole(r); };

  function onStorage(e) {
    if (e.key === key) { if (e.newValue && e.newValue !== id && role === 'owner') set('guest'); return; }
    if (e.key !== key + ':msg' || !e.newValue) return;
    let m; try { m = JSON.parse(e.newValue); } catch { return; }
    if (m.type === 'ping' && role === 'owner' && get() === id) send('pong', m.from);
    else if (m.type === 'pong' && m.to === id && role === 'pending') set('guest');
    else if (m.type === 'take' && role === 'owner') { try { onHandover(); } catch {} send('given', m.from); set('guest'); }
    else if (m.type === 'given' && m.to === id && given) given();
  }

  return {
    get role() { return role; },
    start() {
      if (!store) { set('owner'); return; }
      target.addEventListener('storage', onStorage);
      try { const h = session && session.getItem(HEIR); if (h) { session.removeItem(HEIR); id = h; } } catch {}
      const cur = get();
      if (!cur || cur === id) { put(key, id); set('owner'); return; }
      send('ping', cur);
      timer = setTimeout(() => { if (role === 'pending') { put(key, id); set('owner'); } }, waitMs);
    },
    /** Checked right before every write. A missing lease (storage cleared) is taken again; someone else's ends ownership. */
    confirm() {
      if (role !== 'owner' || !store) return role === 'owner';
      const cur = get();
      if (cur && cur !== id) { set('guest'); return false; }
      if (!cur) put(key, id);
      return true;
    },
    lose() { set('guest'); },
    /** Ask the owner to save and hand over; resolves once it did, or after waitMs without an answer. Reload afterwards. */
    async take() {
      await new Promise((ok) => { given = ok; send('take', get()); setTimeout(ok, waitMs); });
      given = null; put(key, id); try { session && session.setItem(HEIR, id); } catch {}
    },
    release() { if (role === 'owner' && store && get() === id) { try { store.removeItem(key); } catch {} } },
    /** The page is going away: browsers still fire visibilitychange after pagehide, which must not take the lease again. */
    leave() { this.release(); role = 'left'; clearTimeout(timer); },
    stop() { clearTimeout(timer); target && target.removeEventListener('storage', onStorage); },
  };
}
