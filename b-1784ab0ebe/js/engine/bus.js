// Tiny event bus. on() returns an unsubscribe fn. '*' listeners receive (name, payload).
export function createBus() {
  const map = new Map();
  const bus = {
    on(name, fn) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(fn);
      return () => bus.off(name, fn);
    },
    once(name, fn) { const off = bus.on(name, (p) => { off(); fn(p); }); return off; },
    off(name, fn) { const s = map.get(name); if (s) s.delete(fn); },
    emit(name, payload) {
      const s = map.get(name);
      if (s) for (const fn of [...s]) { try { fn(payload); } catch (e) { console.warn('[bus]', name, e); } }
      const all = map.get('*');
      if (all) for (const fn of [...all]) { try { fn(name, payload); } catch (e) { console.warn('[bus *]', name, e); } }
    },
  };
  return bus;
}
