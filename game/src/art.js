// Procedural isometric art: terrain tiles, structures and unit figures are
// all drawn with canvas paths at runtime. No image assets anywhere.
export const TILE_W = 76;
export const TILE_H = 38;
export const HEIGHT_PX = 13;

export function iso(x, y, height = 0) {
  return { x: (x - y) * TILE_W / 2, y: (x + y) * TILE_H / 2 - height * HEIGHT_PX };
}

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = v => Math.max(0, Math.min(255, v));
  const r = clamp((n >> 16) + amt), g = clamp(((n >> 8) & 255) + amt), b = clamp((n & 255) + amt);
  return `rgb(${r},${g},${b})`;
}

// Deterministic per-tile speckle so textures do not shimmer between frames.
function hash(x, y, i) {
  let h = (x * 374761393 + y * 668265263 + i * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) * 1274126177 >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function diamond(ctx, cx, cy, w = TILE_W, h = TILE_H) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - h / 2);
  ctx.lineTo(cx + w / 2, cy);
  ctx.lineTo(cx, cy + h / 2);
  ctx.lineTo(cx - w / 2, cy);
  ctx.closePath();
}

export function drawTile(ctx, ch, x, y, palette, time) {
  const height = ch === 'H' || ch === 'T' || ch === 'G' ? 1 : ch === 'M' ? 2 : 0;
  const { x: cx, y: cy } = iso(x, y, height);
  // Cliff sides for raised tiles and water banks.
  if (height > 0 || ch === 'W' || ch === 'L') {
    const drop = height > 0 ? height * HEIGHT_PX + 2 : 6;
    ctx.fillStyle = shade(palette.side, -18);
    ctx.beginPath();
    ctx.moveTo(cx - TILE_W / 2, cy); ctx.lineTo(cx, cy + TILE_H / 2);
    ctx.lineTo(cx, cy + TILE_H / 2 + drop); ctx.lineTo(cx - TILE_W / 2, cy + drop);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(palette.side, 6);
    ctx.beginPath();
    ctx.moveTo(cx + TILE_W / 2, cy); ctx.lineTo(cx, cy + TILE_H / 2);
    ctx.lineTo(cx, cy + TILE_H / 2 + drop); ctx.lineTo(cx + TILE_W / 2, cy + drop);
    ctx.closePath(); ctx.fill();
  }
  let top = (x + y) % 2 ? palette.plain : palette.plain2;
  if (ch === 'F') top = palette.forest;
  if (ch === 'H') top = palette.hill;
  if (ch === 'W' || ch === 'S') top = palette.water;
  if (ch === 'R' || ch === 'B') top = palette.road;
  if (ch === 'A') top = palette.ash;
  if (ch === 'M') top = '#8d8a96';
  if (ch === 'L') top = '#c33d1e';
  if (ch === 'T' || ch === 'G') top = '#9a938a';
  if (ch === 'V') top = palette.plain2;
  diamond(ctx, cx, cy);
  ctx.fillStyle = top;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,26,18,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  diamond(ctx, cx, cy);
  ctx.clip();
  if (ch === 'W' || ch === 'S') {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      const wy = cy - 10 + i * 9 + Math.sin(time / 700 + x + i * 2) * 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 26 + hash(x, y, i) * 10, wy);
      ctx.quadraticCurveTo(cx, wy - 4, cx + 26 - hash(x, y, i + 9) * 10, wy);
      ctx.stroke();
    }
    if (ch === 'S') { // stepping stones
      ctx.fillStyle = 'rgba(200,196,184,0.85)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(cx - 18 + hash(x, y, i + 20) * 36, cy - 8 + hash(x, y, i + 30) * 16, 5, 2.6, 0, 0, 7);
        ctx.fill();
      }
    }
  } else if (ch === 'L') {
    ctx.fillStyle = `rgba(255,${140 + Math.floor(60 * Math.sin(time / 300 + x * 2 + y))},40,0.55)`;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(cx - 20 + hash(x, y, i) * 40, cy - 8 + hash(x, y, i + 5) * 16, 7, 3, 0, 0, 7);
      ctx.fill();
    }
  } else if (ch === 'B') {
    ctx.strokeStyle = 'rgba(90,64,40,0.65)';
    ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * 12 - 6, cy - 12); ctx.lineTo(cx + i * 12 + 6, cy + 12);
      ctx.stroke();
    }
  } else if (ch === 'R') {
    ctx.fillStyle = 'rgba(120,96,64,0.35)';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.ellipse(cx - 24 + hash(x, y, i) * 48, cy - 10 + hash(x, y, i + 7) * 20, 3, 1.6, 0, 0, 7);
      ctx.fill();
    }
  } else {
    // Grass / ash speckle
    ctx.strokeStyle = ch === 'A' ? 'rgba(40,36,32,0.35)' : 'rgba(255,255,230,0.20)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {
      const gx = cx - 26 + hash(x, y, i) * 52;
      const gy = cy - 11 + hash(x, y, i + 11) * 22;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + 1.5, gy - 4); ctx.stroke();
    }
  }
  ctx.restore();
  return { cx, cy, height };
}

function pine(ctx, x, y, s, dark) {
  ctx.fillStyle = '#5c4030';
  ctx.fillRect(x - 1.6 * s, y - 6 * s, 3.2 * s, 7 * s);
  for (let i = 0; i < 3; i++) {
    const w = (13 - i * 3.4) * s, top = y - (10 + i * 8) * s;
    ctx.fillStyle = shade(dark, i * 12);
    ctx.beginPath();
    ctx.moveTo(x - w / 2, top + 9 * s); ctx.lineTo(x, top); ctx.lineTo(x + w / 2, top + 9 * s);
    ctx.closePath(); ctx.fill();
  }
}

export function drawTileFeature(ctx, ch, x, y, palette, time) {
  const height = ch === 'H' || ch === 'T' || ch === 'G' ? 1 : ch === 'M' ? 2 : 0;
  const { x: cx, y: cy } = iso(x, y, height);
  if (ch === 'F') {
    pine(ctx, cx - 14, cy + 3, 1.05, palette.forest);
    pine(ctx, cx + 12, cy + 6, 0.85, palette.forest);
    pine(ctx, cx + 1, cy - 4, 1.25, palette.forest);
  } else if (ch === 'H') {
    ctx.fillStyle = 'rgba(110,104,92,0.9)';
    for (const [ox, oy, s] of [[-14, 4, 6], [12, 6, 4.5], [2, -3, 3.6]]) {
      ctx.beginPath();
      ctx.moveTo(cx + ox - s, cy + oy); ctx.lineTo(cx + ox, cy + oy - s * 1.1); ctx.lineTo(cx + ox + s, cy + oy);
      ctx.closePath(); ctx.fill();
    }
    pine(ctx, cx - 4, cy + 2, 0.7, palette.forest);
  } else if (ch === 'M') {
    ctx.fillStyle = '#7c7888';
    ctx.beginPath();
    ctx.moveTo(cx - 30, cy + 12); ctx.lineTo(cx - 4, cy - 44); ctx.lineTo(cx + 26, cy + 12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#96929f';
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 44); ctx.lineTo(cx + 26, cy + 12); ctx.lineTo(cx + 2, cy + 12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f2f0ea';
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy - 28); ctx.lineTo(cx - 4, cy - 44); ctx.lineTo(cx + 5, cy - 27);
    ctx.lineTo(cx, cy - 31); ctx.lineTo(cx - 5, cy - 26); ctx.lineTo(cx - 9, cy - 31);
    ctx.closePath(); ctx.fill();
  } else if (ch === 'T') {
    // Fort: stone keep with a blue banner.
    ctx.fillStyle = '#8d867c';
    ctx.fillRect(cx - 17, cy - 26, 34, 28);
    ctx.fillStyle = '#7a7368';
    for (let i = 0; i < 4; i++) ctx.fillRect(cx - 17 + i * 9, cy - 32, 6, 7);
    ctx.fillStyle = '#4a4238';
    ctx.beginPath(); ctx.arc(cx, cy + 2, 6, Math.PI, 0); ctx.fillRect(cx - 6, cy + 2, 12, 1); ctx.fill();
    ctx.strokeStyle = '#5c4a38'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy - 32); ctx.lineTo(cx, cy - 50); ctx.stroke();
    const wave = Math.sin(time / 240 + x) * 2;
    ctx.fillStyle = '#3f6fd8';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 50); ctx.lineTo(cx + 15, cy - 46 + wave); ctx.lineTo(cx, cy - 41);
    ctx.closePath(); ctx.fill();
  } else if (ch === 'G') {
    // Seize gate: twin pillars, arch and a red banner.
    ctx.fillStyle = '#8d867c';
    ctx.fillRect(cx - 20, cy - 34, 9, 38);
    ctx.fillRect(cx + 11, cy - 34, 9, 38);
    ctx.fillRect(cx - 22, cy - 42, 44, 9);
    ctx.fillStyle = '#7a7368';
    ctx.fillRect(cx - 22, cy - 42, 44, 3);
    const wave = Math.sin(time / 260 + y) * 2;
    ctx.fillStyle = '#b83a3a';
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy - 33); ctx.lineTo(cx + 6, cy - 33);
    ctx.lineTo(cx + 6, cy - 16 + wave); ctx.lineTo(cx, cy - 20 + wave); ctx.lineTo(cx - 6, cy - 16 + wave);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.arc(cx, cy - 26, 2.6, 0, 7); ctx.fill();
  } else if (ch === 'V') {
    // Village: two cottages with thatch roofs and lit windows.
    for (const [ox, oy, s] of [[-11, 2, 1], [12, 5, 0.8]]) {
      ctx.fillStyle = '#e2d4b8';
      ctx.fillRect(cx + ox - 9 * s, cy + oy - 12 * s, 18 * s, 13 * s);
      ctx.fillStyle = '#a8643c';
      ctx.beginPath();
      ctx.moveTo(cx + ox - 12 * s, cy + oy - 12 * s); ctx.lineTo(cx + ox, cy + oy - 22 * s);
      ctx.lineTo(cx + ox + 12 * s, cy + oy - 12 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd76a';
      ctx.fillRect(cx + ox - 3 * s, cy + oy - 8 * s, 5 * s, 5 * s);
    }
  }
}

export function drawHighlight(ctx, x, y, height, fill, stroke) {
  const { x: cx, y: cy } = iso(x, y, height);
  diamond(ctx, cx, cy, TILE_W - 4, TILE_H - 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}

// ---- Unit figures ---------------------------------------------------------
// A chibi figure ~54px tall, drawn facing `dir` (+1 right, -1 left).
// pose: {bob, lunge, flash, grey, scale}
export function drawUnitFigure(ctx, unit, cx, cy, dir = 1, pose = {}) {
  const s = (pose.scale ?? 1) * (unit.boss ? 1.22 : 1);
  const bob = pose.bob ?? 0;
  const lunge = (pose.lunge ?? 0) * dir;
  ctx.save();
  ctx.translate(cx + lunge, cy + bob);
  ctx.scale(s * dir, s);
  if (pose.grey) ctx.globalAlpha = 0.55;
  const flash = pose.flash > 0;
  const col = c => flash ? '#ffffff' : c;
  const main = col(unit.color), accent = col(unit.accent);
  const skin = col('#eec39a');
  const dark = col('#2e2a33');
  const mounted = unit.cls === 'lancer' || unit.cls === 'wolfrider';
  const baseY = mounted ? -20 : 0;

  if (unit.cls === 'ballista') {
    ctx.fillStyle = col('#6e4f30');
    ctx.fillRect(-16, -12, 32, 6);
    ctx.beginPath(); ctx.arc(-10, -4, 6, 0, 7); ctx.arc(10, -4, 6, 0, 7); ctx.fill();
    ctx.strokeStyle = col('#8a653c'); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-4, -12); ctx.lineTo(16, -26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2, -30); ctx.quadraticCurveTo(20, -18, 4, -6); ctx.stroke();
    ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(2, -30); ctx.lineTo(4, -6); ctx.stroke();
    ctx.strokeStyle = col('#c8ccd4'); ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(24, -22); ctx.stroke();
    ctx.restore();
    return;
  }

  if (mounted) {
    const wolf = unit.cls === 'wolfrider';
    const body = col(wolf ? '#5c6068' : '#8a5c3c');
    const mane = col(wolf ? '#3c4048' : '#5c3a20');
    // legs
    ctx.strokeStyle = body; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
    const trot = Math.sin((pose.time ?? 0) / 130) * (pose.moving ? 4 : 0.6);
    for (const [lx, ph] of [[-13, 0], [-7, 1], [9, 1], [15, 0]]) {
      ctx.beginPath(); ctx.moveTo(lx, -14); ctx.lineTo(lx + (ph ? trot : -trot), -1); ctx.stroke();
    }
    // body + neck + head
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, -19, 19, 9, 0, 0, 7); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, -24); ctx.lineTo(24, -36); ctx.lineTo(31, -31); ctx.lineTo(20, -18);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = mane;
    ctx.beginPath();
    ctx.moveTo(10, -26); ctx.lineTo(22, -39); ctx.lineTo(18, -24); ctx.lineTo(12, -18);
    ctx.closePath(); ctx.fill();
    if (wolf) { // ears + fangs
      ctx.fillStyle = mane;
      ctx.beginPath(); ctx.moveTo(21, -38); ctx.lineTo(24, -45); ctx.lineTo(27, -37); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(28, -30); ctx.lineTo(30, -25); ctx.lineTo(25, -29); ctx.closePath(); ctx.fill();
    }
    // tail + saddle blanket
    ctx.strokeStyle = mane; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-18, -22); ctx.quadraticCurveTo(-26, -14, -23, -4); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fillRect(-9, -27, 17, 8);
  }

  // Cape behind body for lord/boss/mage.
  if (unit.lord || unit.boss || unit.cls === 'mage' || unit.cls === 'cultist' || unit.cls === 'ashenking') {
    ctx.fillStyle = shade(unit.color.startsWith('#') ? unit.color : '#888888', -46);
    if (flash) ctx.fillStyle = '#fff';
    const sway = Math.sin((pose.time ?? 0) / 300 + cx) * 2;
    ctx.beginPath();
    ctx.moveTo(-3, baseY - 34);
    ctx.quadraticCurveTo(-16 + sway, baseY - 16, -13 + sway, baseY + 1);
    ctx.lineTo(2, baseY + 1);
    ctx.quadraticCurveTo(-2, baseY - 18, 3, baseY - 32);
    ctx.closePath(); ctx.fill();
  }

  // Legs / robe
  if (['mage', 'cleric', 'cultist', 'ashenking'].includes(unit.cls)) {
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.moveTo(-6, baseY - 22); ctx.lineTo(6, baseY - 22);
    ctx.lineTo(9, baseY); ctx.lineTo(-9, baseY);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-9, baseY - 3, 18, 3);
  } else if (!mounted) {
    ctx.strokeStyle = dark; ctx.lineWidth = 5; ctx.lineCap = 'round';
    const step = pose.moving ? Math.sin((pose.time ?? 0) / 110) * 5 : 0;
    ctx.beginPath(); ctx.moveTo(-3, baseY - 14); ctx.lineTo(-4 + step, baseY); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3, baseY - 14); ctx.lineTo(4 - step, baseY); ctx.stroke();
  } else {
    ctx.strokeStyle = dark; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, baseY - 8); ctx.lineTo(6, baseY + 8); ctx.stroke();
  }

  // Torso
  ctx.fillStyle = main;
  ctx.beginPath();
  ctx.moveTo(-7, baseY - 36); ctx.lineTo(7, baseY - 36);
  ctx.lineTo(6, baseY - 18); ctx.lineTo(-6, baseY - 18);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillRect(-6.5, baseY - 21, 13, 3.4); // belt / sash
  if (unit.cls === 'knight' || unit.cls === 'soldier' || unit.cls === 'warlord') {
    ctx.fillStyle = col('#c8ccd4');
    ctx.beginPath();
    ctx.moveTo(-6, baseY - 36); ctx.lineTo(6, baseY - 36); ctx.lineTo(5, baseY - 24); ctx.lineTo(-5, baseY - 24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(0, baseY - 30, 2.6, 0, 7); ctx.fill();
  }

  // Head + hair / hood / helm
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(0, baseY - 43, 7, 0, 7); ctx.fill();
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(2.6, baseY - 43, 1.15, 0, 7); ctx.fill(); // eye
  const hair = { rowan: '#4a3220', mira: '#7a4a24', tobin: '#2e2a33', sera: '#c8543c',
                 ansel: '#d8cfae', wren: '#23202a', bram: '#5c3a20' }[unit.heroId] ?? '#3a3230';
  if (unit.cls === 'knight' || unit.cls === 'soldier') {
    ctx.fillStyle = col('#aeb4c0');
    ctx.beginPath(); ctx.arc(0, baseY - 44, 7.6, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.fillRect(-7.6, baseY - 45, 15.2, 3);
    ctx.fillStyle = accent; // plume
    ctx.beginPath();
    ctx.moveTo(-2, baseY - 51); ctx.quadraticCurveTo(-12, baseY - 54, -14, baseY - 44);
    ctx.quadraticCurveTo(-7, baseY - 46, -2, baseY - 47);
    ctx.closePath(); ctx.fill();
  } else if (['mage', 'cultist', 'ashenking', 'rogue'].includes(unit.cls)) {
    ctx.fillStyle = shade(unit.color.startsWith('#') ? unit.color : '#666666', -24);
    if (flash) ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(-8, baseY - 38); ctx.quadraticCurveTo(-8, baseY - 54, 1, baseY - 55);
    ctx.quadraticCurveTo(9, baseY - 53, 8, baseY - 38);
    ctx.quadraticCurveTo(0, baseY - 42, -8, baseY - 38);
    ctx.closePath(); ctx.fill();
    if (unit.cls === 'ashenking') { // crown of cinders
      ctx.fillStyle = col('#ffb35c');
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 3.4 - 1.6, baseY - 53); ctx.lineTo(i * 3.4, baseY - 60 - (2 - Math.abs(i)) * 1.6);
        ctx.lineTo(i * 3.4 + 1.6, baseY - 53); ctx.closePath(); ctx.fill();
      }
    }
  } else {
    ctx.fillStyle = col(hair);
    ctx.beginPath(); ctx.arc(0, baseY - 45, 7.4, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
    if (unit.heroId === 'mira' || unit.heroId === 'sera') { // ponytail
      ctx.beginPath();
      ctx.moveTo(-6, baseY - 48); ctx.quadraticCurveTo(-13, baseY - 36, -10, baseY - 26);
      ctx.quadraticCurveTo(-6, baseY - 34, -4, baseY - 44);
      ctx.closePath(); ctx.fill();
    }
    if (unit.cls === 'warlord' || unit.cls === 'brigand') { // horned helm / bandana
      ctx.strokeStyle = col('#e8dcc0'); ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6, baseY - 49); ctx.quadraticCurveTo(-13, baseY - 52, -14, baseY - 45); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6, baseY - 49); ctx.quadraticCurveTo(13, baseY - 52, 14, baseY - 45); ctx.stroke();
    }
  }

  // Weapon arm + weapon, raised when attacking (pose.raise 0..1).
  const raise = pose.raise ?? 0;
  const handX = 8 + raise * 3, handY = baseY - 28 - raise * 10;
  ctx.strokeStyle = main; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(4, baseY - 33); ctx.lineTo(handX, handY); ctx.stroke();
  const steel = col('#d6dae2'), wood = col('#7a5230');
  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(-0.5 - raise * 1.5);
  const wtype = unit.weapon;
  if (['ironSword', 'steelSword', 'dawnblade', 'dagger'].includes(wtype)) {
    const len = wtype === 'dagger' ? 13 : 22;
    ctx.fillStyle = wtype === 'dawnblade' ? col('#ffd76a') : steel;
    ctx.beginPath();
    ctx.moveTo(-1.6, 0); ctx.lineTo(0, -len); ctx.lineTo(1.6, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = accent; ctx.fillRect(-4, -1, 8, 2.4);
    ctx.fillStyle = wood; ctx.fillRect(-1.2, 1, 2.4, 5);
  } else if (['ironAxe', 'handAxe', 'warAxe'].includes(wtype)) {
    ctx.strokeStyle = wood; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, -18); ctx.stroke();
    ctx.fillStyle = steel;
    ctx.beginPath();
    ctx.moveTo(0, -19); ctx.quadraticCurveTo(11, -16, 10, -6);
    ctx.quadraticCurveTo(5, -9, 0, -8); ctx.closePath(); ctx.fill();
  } else if (['ironLance', 'javelin'].includes(wtype)) {
    ctx.strokeStyle = wood; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(-3, 12); ctx.lineTo(3, -26); ctx.stroke();
    ctx.fillStyle = steel;
    ctx.beginPath(); ctx.moveTo(1, -25); ctx.lineTo(4.4, -33); ctx.lineTo(6, -24); ctx.closePath(); ctx.fill();
    ctx.fillStyle = accent; // pennant
    ctx.beginPath(); ctx.moveTo(3, -24); ctx.lineTo(13, -21); ctx.lineTo(3, -18); ctx.closePath(); ctx.fill();
  } else if (['shortBow', 'longBow'].includes(wtype)) {
    ctx.strokeStyle = wood; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.arc(2, -6, 13, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 1.1;
    const px = 2 + Math.cos(1.25) * 13, py = -6 + Math.sin(1.25) * 13;
    const qx = 2 + Math.cos(-1.25) * 13, qy = -6 + Math.sin(-1.25) * 13;
    ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(px - raise * 5, -6); ctx.lineTo(px, py); ctx.stroke();
    if (raise > 0.2) {
      ctx.strokeStyle = steel; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(px - raise * 5, -6); ctx.lineTo(px + 9, -6); ctx.stroke();
    }
  } else if (['emberTome', 'gloomTome'].includes(wtype)) {
    ctx.fillStyle = col(wtype === 'emberTome' ? '#8e3a22' : '#34284e');
    ctx.fillRect(-3, -9, 11, 13);
    ctx.fillStyle = '#f2e8d0'; ctx.fillRect(-1.4, -7.4, 8, 10);
    ctx.fillStyle = col('#ffb35c');
    ctx.beginPath(); ctx.arc(2.6, -2.4, 2.4 + raise * 2 + Math.sin((pose.time ?? 0) / 160) * 0.5, 0, 7); ctx.fill();
  } else if (wtype === 'mendStaff') {
    ctx.strokeStyle = wood; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(1, -24); ctx.stroke();
    ctx.fillStyle = col('#7fd8c8');
    ctx.beginPath(); ctx.arc(1, -27, 4 + raise * 1.6, 0, 7); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(1, -27, 6.4, 0, 7); ctx.stroke();
  }
  ctx.restore();

  // Shield for knight/soldier on the off arm.
  if (unit.cls === 'knight' || unit.cls === 'soldier') {
    ctx.fillStyle = col('#aeb4c0');
    ctx.beginPath();
    ctx.moveTo(-12, baseY - 34); ctx.lineTo(-4, baseY - 34); ctx.lineTo(-4, baseY - 20);
    ctx.quadraticCurveTo(-8, baseY - 15, -12, baseY - 20);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.arc(-8, baseY - 27, 2.6, 0, 7); ctx.fill();
  }
  ctx.restore();
}
