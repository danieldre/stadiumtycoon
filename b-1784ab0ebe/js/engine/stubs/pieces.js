// Piece-art stub (DESIGN owns the real js/render/pieces/index.js). Simple, tidy, rotation-aware blocks.
const GRASS = ['#93cf83', '#8dca7d', '#97d287', '#90cc80'];
const COL = { seats: '#4f8fe8', path: '#e9dcc2', entrance: '#c9774a', food: '#f2c14e', service: '#7fc7d9', transit: '#8a8fa3', deco: '#5fae5a', pitch: '#6cc06a' };

export function drawTile(ctx, kind, o) {
  const { iso, x, y, variant = 0 } = o;
  if (kind === 'owned') iso.tile(ctx, GRASS[variant & 3], x, y, 0, 'rgba(40,80,40,.10)', 1);
  else if (kind === 'forSale') iso.tile(ctx, '#bcdca0', x, y, 0, 'rgba(255,255,255,.35)', 1);
  else iso.tile(ctx, variant & 1 ? '#a9cc94' : '#a4c88f', x, y);
}

export function drawPiece(ctx, def, o) {
  const { iso, x, y, z = 0, w = 1, h = 1 } = o;
  const cat = def.cat || 'deco';
  const H = def.height ?? 1;
  const c = COL[cat] || '#c9b8a6';
  if (cat === 'path') { iso.rect(ctx, '#e6d7bb', x + 0.02, y + 0.02, w - 0.04, h - 0.04, z + 0.01, 'rgba(150,120,80,.35)', 1); return; }
  if (def.id === 'pitch') { iso.rect(ctx, '#62b85f', x, y, w, h, z + 0.01, '#ffffff', 1.5); return; }
  if (def.id === 'goal') { iso.box(ctx, x + 0.4, y, 0.12, h, z, 1, '#ffffff'); iso.rect(ctx, 'rgba(255,255,255,.35)', x, y, 0.5, h, z + 0.02); return; }
  if (def.id === 'tree') { iso.box(ctx, x + 0.42, y + 0.42, 0.16, 0.16, z, 0.6, '#8a5a3b'); iso.box(ctx, x + 0.15, y + 0.15, 0.7, 0.7, z + 0.6, 0.9, '#4fa356'); return; }
  if (def.id === 'floodlight') { iso.box(ctx, x + 0.42, y + 0.42, 0.16, 0.16, z, H, '#9aa3ad'); iso.box(ctx, x + 0.1, y + 0.1, 0.8, 0.8, z + H, 0.3, '#fff6c8'); return; }
  if (cat === 'seats') {
    if (def.stackable) {
      // stepped tiers
      const steps = 3;
      for (let i = 0; i < steps; i++) iso.box(ctx, x, y + (h * i) / steps, w, h / steps, z, (H * (steps - i)) / steps, i % 2 ? '#d7dde4' : '#c5ccd5');
      return;
    }
    iso.box(ctx, x + 0.1, y + 0.1, w - 0.2, h - 0.2, z, H * 0.5, c);
    const f = iso.facing(o.rot || 0).side;
    const bx = f === 'S' ? [x + 0.1, y + 0.1, w - 0.2, 0.18] : f === 'N' ? [x + 0.1, y + h - 0.28, w - 0.2, 0.18] : f === 'E' ? [x + 0.1, y + 0.1, 0.18, h - 0.2] : [x + w - 0.28, y + 0.1, 0.18, h - 0.2];
    iso.box(ctx, bx[0], bx[1], bx[2], bx[3], z + H * 0.5, H * 0.5, '#3b6fc0');
    return;
  }
  iso.box(ctx, x + 0.08, y + 0.08, w - 0.16, h - 0.16, z, H * 0.8, c);
  iso.box(ctx, x, y, w, h, z + H * 0.8, H * 0.2, '#f4f1ea');
}

export function drawFan(ctx, fan, o) {
  const { sx, sy } = o;
  const shirt = ['#e85d5d', '#4f8fe8', '#f2c14e', '#5fbf77', '#b06be0', '#f08a3c', '#ffffff', '#2f3b52'][fan.shirt % 8];
  const bob = fan.mode === 'walk' || fan.mode === 'leave' ? Math.abs(Math.sin(fan.step * Math.PI * 2)) * 1.2 : 0;
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(sx, sy, 4, 2, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#3a3f4a'; ctx.fillRect(sx - 2.5, sy - 6 - bob, 5, 6);
  ctx.fillStyle = shirt; ctx.fillRect(sx - 3, sy - 12 - bob, 6, 7);
  ctx.fillStyle = '#f3cfaa'; ctx.beginPath(); ctx.arc(sx, sy - 14.5 - bob, 2.8, 0, 6.283); ctx.fill();
}
