// Save envelope + storage + export/import encoding.
export const SAVE_KEY = 'idle-matchday:v3';
export const ENVELOPE = 1;

// Reading and writing are separate: a full storage still reads fine, only a blocked one falls back to memory.
export function storage() { try { return globalThis.localStorage || null; } catch { return null; } }
const mem = new Map();   // storage blocked: the save lives here and is gone when the tab closes
const getKey = (k) => { const s = storage(); try { return s ? s.getItem(k) : (mem.get(k) ?? null); } catch { return mem.get(k) ?? null; } };
const keysOf = () => { const s = storage(); try { return s ? Array.from({ length: s.length }, (_, i) => s.key(i)) : [...mem.keys()]; } catch { return []; } };
const drop = (k) => { try { storage()?.removeItem(k); } catch {} mem.delete(k); };

export function readRaw() { return getKey(SAVE_KEY); }
/** → 'stored' | 'memory' (storage blocked, gone when the tab closes) | 'failed' (full). Automatic backups make room first. */
export function writeRaw(str) {
  const s = storage();
  if (!s) { mem.set(SAVE_KEY, str); return 'memory'; }
  for (;;) {
    try { s.setItem(SAVE_KEY, str); return 'stored'; } catch (e) {
      const old = rotating('auto').pop();
      if (!old) { console.warn('[save] write failed', e && e.name); return 'failed'; }
      drop(old.key);
    }
  }
}
export function clearRaw() { drop(SAVE_KEY); }

/** What the player may be told about a save result ("Gespeichert" only when it really is). */
export function saveMessage(result) {
  if (result === 'stored') return { icon: '💾', title: 'Gespeichert', kind: 'good' };
  if (result === 'memory') return { icon: '⚠️', title: 'Nicht dauerhaft gespeichert', text: 'Dieser Browser blockiert den Speicher. Beim Schließen ist der Stand weg.', kind: 'bad' };
  if (result === 'failed') return { icon: '⚠️', title: 'Speichern fehlgeschlagen', text: 'Der Speicher des Browsers ist voll.', kind: 'bad' };
  return { icon: '⚠️', title: 'Gerade wird nicht gespeichert', kind: 'bad' };
}

// ---- backups (docs/SAVE-DESIGN.md): rotating :bak:<kind>:<time>, plus the once-only originals from before a map change
export const BAK = SAVE_KEY + ':bak:';
export const BAK_MAX = { auto: 3, before: 3, kept: 2, season: 1 };   // only auto and before ever make room for others
export const BAK_CHARS = 1_500_000;
const rotating = (kind) => keysOf().filter((k) => k.startsWith(BAK + (kind ? kind + ':' : ''))).map((key) => { const [k, at] = key.slice(BAK.length).split(':'); return { key, kind: k, at: +at }; }).sort((a, b) => b.at - a.at);
export function newestBackup(kind) { return rotating(kind)[0] || null; }

/** Store a backup and rotate its kind. False if it could not be stored (then nothing older was removed for its kind). */
export function addBackup(kind, str, at = Date.now()) {
  if (!str) return false;
  if (rotating().some((b) => b.kind === kind && getKey(b.key) === str)) return true;
  let t = Math.floor(at); while (getKey(BAK + kind + ':' + t) != null) t++;
  const key = BAK + kind + ':' + t, s = storage();
  for (;;) {
    try { if (s) s.setItem(key, str); else mem.set(key, str); break; } catch {
      const old = rotating('auto').pop(); if (!old) return false; drop(old.key);
    }
  }
  for (const b of rotating(kind).filter((x) => x.key !== key).slice(BAK_MAX[kind] - 1)) drop(b.key);
  const size = () => rotating().reduce((n, b) => n + (getKey(b.key) || '').length, 0);
  while (size() > BAK_CHARS) { const old = [...rotating('auto'), ...rotating('before')].filter((b) => b.key !== key).pop(); if (!old) break; drop(old.key); }
  return getKey(key) != null;
}
/** Every backup, newest first: [{key, kind: 'auto'|'before'|'kept'|'season'|'map', at}] (at = null for the map originals). */
export function listBackups() {
  return [...rotating(), ...keysOf().filter((k) => k === BACKUP_KEY || k.startsWith(BACKUP_KEY + ':')).map((key) => ({ key, kind: 'map', at: null }))];
}
export function readBackupKey(key) { return listBackups().some((b) => b.key === key) ? getKey(key) : null; }

/** Pre-migration backup (written once before a layout migration, never overwritten: the oldest original survives). */
export const BACKUP_KEY = SAVE_KEY + ':backup';
export function readBackup() { return getKey(BACKUP_KEY); }
function writeOnce(k, str) {
  const s = storage();
  try { if (getKey(k) == null) { if (s) s.setItem(k, str); else mem.set(k, str); } return true; } catch (e) { console.warn('[save] backup failed', e); return false; }
}
export function writeBackupOnce(str) { return writeOnce(BACKUP_KEY, str); }
/** Backup under BACKUP_KEY + ':' + tag, written once per tag (one per old layout signature). */
export function writeBackupTag(tag, str) { return writeOnce(BACKUP_KEY + ':' + String(tag).replace(/[^\w@,.x/-]/g, '_').slice(0, 60), str); }

export function wrap(state, savedAt) { return { format: ENVELOPE, savedAt, state }; }

/** Accepts envelope JSON, a bare state JSON, or base64 of either. Returns {state, savedAt|null}. */
export function unwrap(str) {
  if (!str) return null;
  let txt = String(str).trim();
  if (!txt.startsWith('{')) {
    try { txt = b64decode(txt.replace(/\s+/g, '')); } catch { throw new Error('Spielstand ist kein gültiger Code'); }
  }
  let obj;
  try { obj = JSON.parse(txt); } catch { throw new Error('Der Spielstand ist beschädigt'); }
  if (!obj || typeof obj !== 'object') throw new Error('Spielstand ist leer');
  if (obj.format && obj.state) return { state: obj.state, savedAt: obj.savedAt ?? null, format: obj.format };
  return { state: obj, savedAt: null };
}

export function b64encode(s) {
  const bytes = new TextEncoder().encode(s); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function b64decode(b) {
  const bin = atob(b); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
