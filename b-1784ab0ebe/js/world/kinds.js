// Classify LOGIC catalog defs into what the world needs (walkable, spawn, seats, services, flat, stacking).
// Lenient on purpose: supports LOGIC's v2 fields (walk, entry, services[], stack:{on}, tags, overPitch) and the
// generic spellings from js/world/API.md, so LOGIC can evolve without breaking ENGINE.
const WALK_CATS = new Set(['path', 'paths', 'stairs', 'aisle', 'plaza']);
const TRANSIT_CATS = new Set(['transit', 'verkehr', 'transport']);
const SPAWN_SERVICES = new Set(['entrance', 'turnstile', 'gate']);
const NON_DEST = new Set(['stairs', 'entrance', 'turnstile', 'gate', 'transit']);  // service types fans don't queue at
const FLAT_CATS = new Set(['path', 'paths', 'plaza']);

const cache = new WeakMap();

export function kindOf(def) {
  if (!def) return EMPTY;
  let k = cache.get(def);
  if (k) return k;
  const cat = String(def.cat || def.category || '').toLowerCase();
  const svcs = (Array.isArray(def.services) ? def.services : def.service ? [def.service] : []).filter((s) => s && s.type);
  const types = svcs.map((s) => String(s.type).toLowerCase());
  const entrance = def.entry === true || def.entrance === true || cat === 'entrance' || cat === 'eingang' || types.some((t) => SPAWN_SERVICES.has(t));
  const walkable = def.walk === true || def.walkable === true || entrance || (def.walk !== false && def.walkable !== false && WALK_CATS.has(cat));
  const transit = !entrance && (def.transit === true || (TRANSIT_CATS.has(cat) && (def.capacity > 0 || def.transit !== false)));
  const seats = Math.max(0, +def.seats || 0);
  const service = svcs.map((s) => ({ type: String(s.type).toLowerCase(), rate: +s.rate || 1, price: +s.price || 0 })).filter((s) => !NON_DEST.has(s.type));
  const height = def.height == null ? (walkable ? 0 : 1) : +def.height;
  const tags = Array.isArray(def.tags) ? def.tags : [];
  const stackOn = def.stack && Array.isArray(def.stack.on) ? def.stack.on : null;
  const flat = def.flat === true || (def.flat !== false && (height <= 0.05 || (walkable && !entrance && FLAT_CATS.has(cat)) || (walkable && !entrance && height <= 0.2)));
  k = {
    walkable, entrance, transit, spawn: entrance || transit, seats,
    service: service.length ? service[0] : null, services: service,
    flat, height, tags, stackOn,
    stackable: !!def.stackable || tags.length > 0,     // something can sit on top
    stacks: !!def.stackable || !!stackOn,               // this sits on top of something
    overPitch: !!def.overPitch, zFixed: +def.zFixed || 0,
    rotatable: def.rotatable !== false,
    removable: def.removable !== false && !def.locked,
  };
  cache.set(def, k);
  return k;
}
const EMPTY = { walkable: false, entrance: false, transit: false, spawn: false, seats: 0, service: null, services: [], flat: false, height: 1, tags: [], stackOn: null, stackable: false, stacks: false, overPitch: false, zFixed: 0, rotatable: true, removable: true };

/** Can a piece of kind `k` stand on top of piece record `below`? */
export function canStackOn(k, below) {
  if (!below) return false;
  if (k.stackOn) return k.stackOn.some((t) => below.kind.tags.includes(t));
  return !!(k.stacks && below.kind.stackable && !below.kind.tags.length);
}
