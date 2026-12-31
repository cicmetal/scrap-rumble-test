// Shared helpers: math, saving, sound and input.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A little robot head (side bolts, visor, glowing eyes) whose eyes look toward (lookX, lookY). Each bot (id, a
// CHARACTERS id) wears the same signature piece as its 3D model; without one it's the plain head with an antenna.
// Once the Blender bots are in (Render3D.portraits), a bot with an id is drawn as its rendered picture instead.
const LOCKED_GREY = '#3a3f55'; // (the color the menus pass for a bot you haven't won yet)
function drawBot(ctx, x, y, r, color, lookX = x, lookY = y + 100, id = '') {
  const pic = id && typeof Render3D !== 'undefined' && Render3D.portraits[id];
  if (pic) { // the Blender bot's picture, once it's rendered (dark when locked)
    ctx.drawImage(color === LOCKED_GREY ? pic.headDark : pic.head, x - r * 1.35, y - r * 1.45, r * 2.7, r * 2.7);
    return;
  }
  const steel = '#8a93a8', dark = '#3b4055', top = y - r * 0.75;
  const stroke = (w, c) => { ctx.strokeStyle = c; ctx.lineWidth = Math.max(1.5, r * w); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; };
  const dot = (cx, cy, rr, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill(); };
  const poly = (pts, c) => { ctx.fillStyle = c; ctx.beginPath(); pts.forEach(([px, py], k) => (k ? ctx.lineTo(x + px * r, y + py * r) : ctx.moveTo(x + px * r, y + py * r))); ctx.closePath(); ctx.fill(); };

  // what sticks out behind and above the head
  switch (id) {
    case 'sprocket': // a cog
      ctx.fillStyle = steel;
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * Math.PI * 2;
        ctx.save(); ctx.translate(x + Math.cos(a) * r * 0.36, top - r * 0.12 + Math.sin(a) * r * 0.36); ctx.rotate(a);
        ctx.fillRect(-r * 0.09, -r * 0.08, r * 0.18, r * 0.16); ctx.restore();
      }
      dot(x, top - r * 0.12, r * 0.34, steel);
      dot(x, top - r * 0.12, r * 0.13, color);
      break;
    case 'volt': // swept fins and a lightning bolt
      for (const s of [-1, 1]) poly([[s * 0.8, -0.55], [s * 1.25, -0.95], [s * 0.85, 0.05]], color);
      stroke(0.13, '#ffe066');
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + r * 0.22, top - r * 0.3); ctx.lineTo(x - r * 0.1, top - r * 0.38); ctx.lineTo(x + r * 0.14, top - r * 0.75); ctx.stroke();
      break;
    case 'rusty': // a bent antenna
      stroke(0.09, steel);
      ctx.beginPath(); ctx.moveTo(x + r * 0.3, top); ctx.lineTo(x + r * 0.42, top - r * 0.38); ctx.lineTo(x + r * 0.75, top - r * 0.52); ctx.stroke();
      dot(x + r * 0.78, top - r * 0.54, r * 0.13, '#ff9f1c');
      break;
    case 'pixel': // a stack of pixels and one floating off to the side
      ctx.fillStyle = steel;
      for (let k = 0; k < 3; k++) { ctx.fillStyle = k === 2 ? color : steel; ctx.fillRect(x - r * 0.09, top - r * (0.18 + k * 0.18), r * 0.18, r * 0.18); }
      ctx.fillStyle = color;
      ctx.fillRect(x + r * 0.42, top - r * 0.58, r * 0.24, r * 0.24);
      break;
    case 'boomer': // a spiked crest
      for (const k of [-1, 0, 1]) poly([[k * 0.24 - 0.1, -0.72], [k * 0.24, -1.08], [k * 0.24 + 0.1, -0.72]], steel);
      ctx.fillStyle = dark;
      roundRect(ctx, x - r * 0.42, top - r * 0.14, r * 0.84, r * 0.24, r * 0.08); ctx.fill();
      break;
    case 'chrome': // a fin
      poly([[-0.12, -0.6], [0.02, -1.15], [0.12, -0.6]], steel);
      for (const s of [-1, 1]) poly([[s * 0.85, -0.05], [s * 1.3, -0.3], [s * 1.25, 0.1], [s * 0.85, 0.2]], steel);
      break;
    case 'rustbeard': // a captain's hat
      poly([[-1.15, -0.72], [-0.6, -1.12], [0, -1.32], [0.6, -1.12], [1.15, -0.72], [0, -0.6]], '#2b2422');
      dot(x, top - r * 0.28, r * 0.13, '#efe0ba');
      break;
    case 'magna': // a horseshoe magnet
      stroke(0.2, '#e63946');
      ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.arc(x, top - r * 0.28, r * 0.3, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = '#dce6f2';
      for (const s of [-1, 1]) ctx.fillRect(x + s * r * 0.3 - r * 0.1, top - r * 0.3, r * 0.2, r * 0.3);
      break;
    case 'tick': // alarm-clock bells and a hammer
      stroke(0.08, steel);
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top - r * 0.35); ctx.stroke();
      dot(x, top - r * 0.4, r * 0.11, steel);
      for (const s of [-1, 1]) {
        ctx.save(); ctx.translate(x + s * r * 0.45, top + r * 0.02); ctx.rotate(s * 0.45);
        ctx.fillStyle = steel; ctx.beginPath(); ctx.arc(0, 0, r * 0.3, Math.PI, 0); ctx.fill();
        ctx.restore();
      }
      break;
    case 'spinner': // a beanie with a propeller
      stroke(0.07, steel);
      ctx.beginPath(); ctx.moveTo(x, top - r * 0.3); ctx.lineTo(x, top - r * 0.6); ctx.stroke();
      ctx.fillStyle = '#4cc9f0';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * r * 0.3, top - r * 0.62, r * 0.3, r * 0.08, s * -0.15, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#ff5d73';
      ctx.beginPath(); ctx.arc(x, top + r * 0.05, r * 0.4, Math.PI, 0); ctx.fill();
      break;
    case 'nugget': // gold lumps and a diamond
      for (const [lx, ly, lr] of [[-0.4, 0.02, 0.22], [0.38, 0.04, 0.18], [0.1, -0.05, 0.15]]) dot(x + lx * r, top + ly * r, lr * r, '#d4a72c');
      poly([[0, -1.3], [0.16, -1.1], [0, -0.85], [-0.16, -1.1]], '#9ff3ff');
      break;
    case 'nova': // a little star (its portal ring goes round the head, below)
      poly([[0, -1.25], [0.07, -1.05], [0.25, -1.0], [0.07, -0.95], [0, -0.75], [-0.07, -0.95], [-0.25, -1.0], [-0.07, -1.05]], '#ffffff');
      break;
    default: // the plain antenna (Patch's is taped up)
      stroke(0.1, steel);
      ctx.beginPath(); ctx.moveTo(x, y - r * 0.7); ctx.lineTo(x, y - r * 1.15); ctx.stroke();
      if (id === 'patch') { ctx.fillStyle = '#e8dfc6'; ctx.fillRect(x - r * 0.1, y - r * 1.02, r * 0.2, r * 0.18); dot(x, y - r * 1.2, r * 0.16, '#9ff3ff'); }
      else dot(x, y - r * 1.2, r * 0.16, color);
  }

  // side bolts (Chrome is all smooth)
  const hw = id === 'rusty' || id === 'boomer' ? 0.98 : id === 'volt' ? 0.82 : 0.9; // half the head's width
  if (id !== 'chrome') {
    ctx.fillStyle = steel;
    for (const side of [-1, 1]) {
      roundRect(ctx, x + side * (hw + 0.05) * r - r * 0.15, y - r * 0.25, r * 0.3, r * 0.5, r * 0.08);
      ctx.fill();
    }
  }
  // the head
  ctx.fillStyle = color;
  if (id === 'chrome') { // a polished egg with a shine
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.92, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    stroke(0.08, 'rgba(255,255,255,0.75)');
    ctx.beginPath(); ctx.arc(x, y, r * 0.66, Math.PI * 1.15, Math.PI * 1.45); ctx.stroke();
  } else if (id === 'rusty') { // a bucket with a rim
    poly([[-0.98, -0.72], [0.98, -0.72], [0.86, 0.75], [-0.86, 0.75]], color);
    ctx.fillStyle = dark;
    roundRect(ctx, x - r, top - r * 0.08, r * 2, r * 0.16, r * 0.06); ctx.fill();
  } else {
    roundRect(ctx, x - hw * r, top, hw * 2 * r, r * 1.5, id === 'pixel' ? r * 0.05 : r * 0.35);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    roundRect(ctx, x - hw * r, y + r * 0.35, hw * 2 * r, r * 0.4, id === 'pixel' ? r * 0.05 : r * 0.2);
    ctx.fill();
  }

  // the face: visor and glowing eyes (they follow the look), and a mouth grille
  const a = Math.atan2(lookY - y, lookX - x);
  const ox = Math.cos(a) * r * 0.1, oy = Math.sin(a) * r * 0.06;
  ctx.fillStyle = '#10142e';
  if (id === 'pixel') { // a screen with a pixel face
    ctx.fillRect(x - r * 0.68, y - r * 0.5, r * 1.36, r * 0.86);
    ctx.fillStyle = '#7bd88f';
    for (const s of [-1, 1]) ctx.fillRect(x + s * r * 0.3 - r * 0.1 + ox, y - r * 0.3 + oy, r * 0.2, r * 0.2);
    for (const k of [-1.5, -0.5, 0.5, 1.5]) ctx.fillRect(x + k * r * 0.16 - r * 0.07, y + (k * k > 1 ? 0.04 : 0.13) * r, r * 0.14, r * 0.1);
  } else {
    roundRect(ctx, x - r * 0.68, y - r * 0.42, r * 1.36, r * 0.62, r * 0.22);
    ctx.fill();
    ctx.fillStyle = '#9ff3ff';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(x + side * r * 0.32 + ox, y - r * 0.1 + oy, r * (id === 'volt' ? 0.17 : 0.13), r * (id === 'volt' ? 0.08 : 0.13), side * (id === 'volt' ? 0.25 : 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let k = -1; k <= 1; k++) ctx.fillRect(x + k * r * 0.22 - r * 0.05, y + r * 0.38, r * 0.1, r * 0.2);
  }

  // what's on the face
  switch (id) {
    case 'nova': // the glowing portal ring orbiting its head
      ctx.save();
      ctx.shadowColor = '#5eead4'; ctx.shadowBlur = r * 0.3;
      stroke(0.09, '#5eead4');
      ctx.beginPath(); ctx.ellipse(x, y + r * 0.05, r * 1.15, r * 0.32, -0.25, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      break;
    case 'rusty': // rust patches and rivets
      ctx.fillStyle = 'rgba(122,52,32,0.85)';
      ctx.beginPath(); ctx.ellipse(x - r * 0.55, y + r * 0.5, r * 0.2, r * 0.12, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + r * 0.62, y - r * 0.55, r * 0.14, r * 0.1, -0.3, 0, Math.PI * 2); ctx.fill();
      for (let k = -2; k <= 2; k++) dot(x + k * r * 0.3, top + r * 0.17, r * 0.05, steel);
      break;
    case 'boomer': // a heavy jaw with fangs
      ctx.fillStyle = steel;
      roundRect(ctx, x - r * 0.88, y + r * 0.45, r * 1.76, r * 0.4, r * 0.12); ctx.fill();
      for (const s of [-1, 1]) poly([[s * 0.32 - 0.08, 0.47], [s * 0.32, 0.25], [s * 0.32 + 0.08, 0.47]], '#ffffff');
      break;
    case 'rustbeard': // a beard of embers
      poly([[-0.8, 0.3], [0.8, 0.3], [0.45, 0.95], [0, 1.2], [-0.45, 0.95]], '#7a2a12');
      for (const [a, b] of [[-0.4, 0.5], [0.1, 0.62], [0.42, 0.48], [-0.12, 0.92]]) dot(x + a * r, y + b * r, r * 0.1, '#ff8a2a');
      break;
    case 'patch': // tape on the head, an eye patch and a bandage
      ctx.save(); ctx.translate(x - r * 0.6, top + r * 0.12);
      ctx.fillStyle = '#e8dfc6';
      for (const s of [-1, 1]) { ctx.save(); ctx.rotate(s * 0.6); ctx.fillRect(-r * 0.3, -r * 0.07, r * 0.6, r * 0.14); ctx.restore(); }
      ctx.restore();
      stroke(0.06, dark);
      ctx.beginPath(); ctx.moveTo(x - r * 0.9, y - r * 0.55); ctx.lineTo(x + r * 0.9, y + r * 0.05); ctx.stroke();
      ctx.fillStyle = dark;
      roundRect(ctx, x + r * 0.14, y - r * 0.3, r * 0.38, r * 0.36, r * 0.1); ctx.fill();
      ctx.save(); ctx.translate(x - r * 0.5, y + r * 0.42); ctx.rotate(0.4);
      ctx.fillStyle = '#e8dfc6'; ctx.fillRect(-r * 0.2, -r * 0.07, r * 0.4, r * 0.14);
      ctx.restore();
      break;
    case 'haru': // a little gold tiara with a heart, and pink blush
      poly([[-0.42, -0.7], [-0.3, -0.98], [-0.15, -0.78], [0, -1.08], [0.15, -0.78], [0.3, -0.98], [0.42, -0.7]], '#ffd166');
      heartShape(ctx, x, top - r * 0.2, r * 0.1, '#ff4fa3');
      ctx.globalAlpha = 0.6;
      for (const s of [-1, 1]) dot(x + s * r * 0.45, y + r * 0.12, r * 0.1, '#ff6fb5');
      ctx.globalAlpha = 1;
      break;
  }
}

// A heart centered at (x, y), about 2s wide.
function heartShape(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.7, y - s * 1.2, x, y - s * 0.45);
  ctx.bezierCurveTo(x + s * 0.7, y - s * 1.2, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  ctx.fill();
}

// A hex nut: the "ball" of the junkyard.
function drawNut(ctx, x, y, r, rot, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = rot + k * Math.PI / 3;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2a2f45';
  ctx.beginPath(); ctx.arc(x, y, r * 0.42, 0, Math.PI * 2); ctx.fill();
}

// A bolt in one of the shop skins (BOLT_SKINS ids). rot spins it as it travels.
// With the 3D renderer up, every ball is its Blender picture (Render3D.ballPics: skins and bots' signature balls).
function drawBolt(ctx, skin, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y);
  const pic = typeof Render3D !== 'undefined' && (Render3D.ballPics[skin] || Render3D.ballPics[skin.split('__')[0]]);
  if (pic) {
    ctx.rotate(rot * 0.5);
    ctx.drawImage(pic, -r * 1.3, -r * 1.3, r * 2.6, r * 2.6);
    ctx.restore();
    return;
  }
  switch (skin) {
    case 'cog': {
      ctx.rotate(rot);
      ctx.fillStyle = '#c9d4e3';
      ctx.beginPath();
      for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8, rr = k % 2 ? r * 0.8 : r * 1.08;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2a2f45';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'washer':
      ctx.strokeStyle = '#d6f6ff';
      ctx.lineWidth = r * 0.55;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = r * 0.12;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, rot, rot + 1.2); ctx.stroke();
      break;
    case 'cap': { // crimped bottle cap
      ctx.rotate(rot);
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      for (let k = 0; k < 21; k++) {
        const a = k * Math.PI * 2 / 21, rr = k % 2 ? r : r * 0.86;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e63946';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'battery':
      ctx.rotate(rot * 0.5);
      ctx.fillStyle = '#2b2d42';
      roundRect(ctx, -r * 0.62, -r, r * 1.24, r * 2, r * 0.3); ctx.fill();
      ctx.fillStyle = '#7bd88f';
      roundRect(ctx, -r * 0.62, -r * 0.1, r * 1.24, r * 1.1, r * 0.3); ctx.fill();
      ctx.fillStyle = '#c9d4e3';
      ctx.fillRect(-r * 0.25, -r * 1.25, r * 0.5, r * 0.3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-r * 0.3, -r * 0.62, r * 0.6, r * 0.14);
      ctx.fillRect(-r * 0.07, -r * 0.85, r * 0.14, r * 0.6);
      break;
    case 'plasma': {
      const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 1.1);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, '#e0aaff');
      g.addColorStop(1, 'rgba(157,78,221,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) { // little arcs crackling around it
        const a = rot * 2 + k * 2.1;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.8, a, a + 0.6); ctx.stroke();
      }
      break;
    }
    case 'minibot':
      ctx.rotate(Math.sin(rot) * 0.35);
      drawBot(ctx, 0, r * 0.1, r * 0.85, '#ffc94a', 0, 100);
      break;
    case 'gold':
      drawNut(ctx, 0, 0, r, rot, '#ffd700');
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = r * 0.15;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.68, rot, rot + 0.9); ctx.stroke();
      break;
    default: // 'nut'
      drawNut(ctx, 0, 0, r, rot, '#dce6f2');
  }
  ctx.restore();
}

// The hover sled every bot rides; it's also the paddle. Drawn horizontally around (x, y),
// or rotated 90 degrees for the left/right sides.
// Like the 3D model: a grey deck with a racing stripe in the bot's color and an engine pod on
// each end, with a ring in the bot's color and a glowing nozzle the flames come out of.
function drawSled(ctx, x, y, len, h, color, vertical, boosting, t) {
  ctx.save();
  ctx.translate(x, y);
  if (vertical) ctx.rotate(Math.PI / 2);
  const pw = h * 1.15, ph = h * 0.82, out = len / 2 + pw * 0.55; // pod size, and where its nozzle ends
  // jet flames out of the nozzles
  const flick = 0.7 + Math.sin(t * 40) * 0.3;
  const fl = (boosting ? 26 : 9) * flick;
  ctx.fillStyle = boosting ? 'rgba(255,170,60,0.95)' : 'rgba(120,230,255,0.75)';
  for (const end of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(end * out, -ph * 0.32);
    ctx.lineTo(end * (out + fl), 0);
    ctx.lineTo(end * out, ph * 0.32);
    ctx.fill();
  }
  // the deck: metal
  ctx.fillStyle = '#5b6378';
  roundRect(ctx, -len / 2, -h / 2, len, h, h / 2);
  ctx.fill();
  // racing stripe with white pinstripes
  ctx.fillStyle = color;
  ctx.fillRect(-len / 2 + h * 0.4, -h * 0.17, len - h * 0.8, h * 0.34);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (const s of [-1, 1]) ctx.fillRect(-len / 2 + h * 0.4, s * h * 0.25 - 0.6, len - h * 0.8, 1.2);
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; // panel seams, and shade along the lower edge
  for (const s of [-1, 1]) ctx.fillRect(s * len / 6 - 0.6, -h / 2 + 2, 1.2, h - 4);
  roundRect(ctx, -len / 2, h * 0.18, len, h * 0.32, h * 0.16);
  ctx.fill();
  // engine pods
  for (const end of [-1, 1]) {
    const px = end * len / 2;
    ctx.fillStyle = '#3b4055';
    roundRect(ctx, px - pw / 2 + end * pw * 0.05, -ph / 2, pw, ph, ph * 0.4);
    ctx.fill();
    ctx.fillStyle = color; // the ring
    ctx.fillRect(px - end * pw * 0.2 - pw * 0.08, -ph / 2, pw * 0.16, ph);
    ctx.fillStyle = boosting ? '#ffaa3c' : '#78e6ff'; // the nozzle
    roundRect(ctx, end > 0 ? out - pw * 0.14 : -out, -ph * 0.36, pw * 0.14, ph * 0.72, 2);
    ctx.fill();
  }
  ctx.restore();
}

// Vector icons for the power-up crates and the legend. s is roughly the icon radius.
// Character ability icons, drawn in white so they read on the ability's colored badge.
function drawAbilityIcon(ctx, type, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = s * 0.14;
  switch (type) {
    case 'wall': // brick wall
      for (let r = 0; r < 3; r++) {
        const off = r % 2 ? s * 0.3 : 0;
        for (let c = -1; c < 2; c++) {
          const bx = c * s * 0.6 + off - s * 0.27, by = (r - 1.5) * s * 0.4;
          if (bx < -s * 0.75 || bx + s * 0.5 > s * 0.9) continue;
          ctx.fillRect(bx, by, s * 0.52, s * 0.32);
        }
      }
      break;
    case 'static': { // a ball with a forked spark through it
      ctx.beginPath(); ctx.arc(-s * 0.2, s * 0.2, s * 0.32, 0, Math.PI * 2); ctx.stroke();
      const pts = [[0.35, -0.75], [0.0, -0.05], [0.25, -0.05], [-0.1, 0.65], [0.6, -0.2], [0.35, -0.2]];
      ctx.beginPath();
      pts.forEach(([px, py]) => ctx.lineTo(px * s, py * s));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'turret': // a little turret: base, dome and barrel
      ctx.fillRect(-s * 0.6, s * 0.2, s * 1.2, s * 0.35);
      ctx.beginPath(); ctx.arc(0, s * 0.2, s * 0.38, Math.PI, 0); ctx.fill();
      ctx.fillRect(-s * 0.09, -s * 0.75, s * 0.18, s * 0.6);
      break;
    case 'glitch': // a bolt broken into offset pixel blocks
      for (const [bx, by, o] of [[-0.55, -0.45, 0], [-0.15, -0.45, 0.25], [-0.55, -0.05, 0.25], [-0.15, -0.05, 0], [-0.55, 0.35, 0], [-0.15, 0.35, 0.25]]) {
        ctx.fillRect((bx + o) * s, by * s, s * 0.36, s * 0.34);
      }
      ctx.globalAlpha = 0.5;
      ctx.fillRect(s * 0.4, -s * 0.25, s * 0.3, s * 0.5);
      ctx.globalAlpha = 1;
      break;
    case 'wrecker': // a wrecking ball on its chain
      ctx.beginPath(); ctx.moveTo(-s * 0.55, -s * 0.75); ctx.lineTo(0, -s * 0.15); ctx.stroke();
      ctx.beginPath(); ctx.arc(s * 0.15, s * 0.22, s * 0.45, 0, Math.PI * 2); ctx.fill();
      break;
    case 'mirror': // a bolt and its two faint copies
      ctx.beginPath(); ctx.arc(0, -s * 0.34, s * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = s * 0.11;
      for (const d of [-1, 1]) { ctx.beginPath(); ctx.arc(d * s * 0.42, s * 0.32, s * 0.27, 0, Math.PI * 2); ctx.stroke(); }
      break;
    case 'wormhole': // two portals and the way between
      ctx.lineWidth = s * 0.14;
      for (const d of [-1, 1]) { ctx.beginPath(); ctx.ellipse(d * s * 0.46, 0, s * 0.2, s * 0.56, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.lineWidth = s * 0.1; ctx.setLineDash([s * 0.14, s * 0.12]); ctx.beginPath(); ctx.moveTo(-s * 0.24, 0); ctx.lineTo(s * 0.24, 0); ctx.stroke(); ctx.setLineDash([]);
      break;
    case 'heart': // a heart
      heartShape(ctx, 0, s * 0.1, s * 0.62, '#ffffff');
      break;
    case 'grab': // horseshoe magnet
      ctx.lineWidth = s * 0.3;
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.5); ctx.lineTo(-s * 0.42, -s * 0.05);
      ctx.arc(0, -s * 0.05, s * 0.42, Math.PI, 0);
      ctx.lineTo(s * 0.42, s * 0.5);
      ctx.stroke();
      break;
    case 'fix': // wrench-like plus
      ctx.fillRect(-s * 0.16, -s * 0.6, s * 0.32, s * 1.2);
      ctx.fillRect(-s * 0.6, -s * 0.16, s * 1.2, s * 0.32);
      break;
    case 'brake': // clock face
      ctx.beginPath(); ctx.arc(0, 0, s * 0.62, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s * 0.42); ctx.moveTo(0, 0); ctx.lineTo(s * 0.3, s * 0.1); ctx.stroke();
      break;
    case 'curve': // a curling arrow
      ctx.beginPath(); ctx.arc(-s * 0.1, s * 0.25, s * 0.5, Math.PI * 1.05, Math.PI * 1.85); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.62, -s * 0.12); ctx.lineTo(s * 0.18, -s * 0.36); ctx.lineTo(s * 0.4, s * 0.12);
      ctx.fill();
      break;
    case 'keg': // a keg with a lit fuse
      ctx.beginPath(); ctx.moveTo(-s * 0.34, -s * 0.34); ctx.quadraticCurveTo(-s * 0.62, s * 0.14, -s * 0.34, s * 0.64); ctx.lineTo(s * 0.34, s * 0.64); ctx.quadraticCurveTo(s * 0.62, s * 0.14, s * 0.34, -s * 0.34); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s * 0.46, -s * 0.04); ctx.lineTo(s * 0.46, -s * 0.04); ctx.moveTo(-s * 0.46, s * 0.34); ctx.lineTo(s * 0.46, s * 0.34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.34); ctx.quadraticCurveTo(0, -s * 0.62, s * 0.26, -s * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(s * 0.4, -s * 0.64, s * 0.15, 0, Math.PI * 2); ctx.fill();
      break;
    case 'gold': // a sparkle
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, r = k % 2 ? s * 0.22 : s * 0.72;
        ctx.lineTo(Math.cos(a - Math.PI / 2) * r, Math.sin(a - Math.PI / 2) * r);
      }
      ctx.closePath();
      ctx.fill();
      break;
  }
  ctx.restore();
}

// A round badge in the ability's color with its icon.
function drawAbilityBadge(ctx, id, x, y, r) {
  ctx.fillStyle = ABILITIES[id].color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = r * 0.12;
  ctx.stroke();
  drawAbilityIcon(ctx, id, x, y, r * 0.75);
}

function drawPowerIcon(ctx, type, x, y, s) {
  // (the same symbol and colour as its object on the field: tools/blender/pickup_icons.py)
  const col = POWERUPS[type].color, shape = (pts, fill = col, edge = 0.13) => {
    ctx.beginPath(); pts.forEach(([a, b]) => ctx.lineTo(a * s, b * s)); ctx.closePath();
    if (edge) { ctx.lineWidth = s * edge * 2; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
    ctx.fillStyle = fill; ctx.fill();
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (type) {
    case 'grow': // a double arrow
      shape([[-0.8, 0], [-0.36, -0.46], [-0.36, -0.17], [0.36, -0.17], [0.36, -0.46], [0.8, 0], [0.36, 0.46], [0.36, 0.17], [-0.36, 0.17], [-0.36, 0.46]], col, 0.07);
      break;
    case 'magnet': // a U, its tips pale
      ctx.lineCap = 'butt'; ctx.lineWidth = s * 0.38; ctx.strokeStyle = col;
      ctx.beginPath(); ctx.moveTo(-s * 0.45, s * 0.36); ctx.lineTo(-s * 0.45, -s * 0.1); ctx.arc(0, -s * 0.1, s * 0.45, Math.PI, 0); ctx.lineTo(s * 0.45, s * 0.36); ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * s * 0.45, s * 0.34); ctx.lineTo(d * s * 0.45, s * 0.66); ctx.stroke(); }
      break;
    case 'charge': // a lightning bolt
      shape([[0.18, -0.7], [-0.42, 0.1], [-0.05, 0.1], [-0.18, 0.7], [0.44, -0.14], [0.07, -0.14]], '#5f7dff', 0.09);
      break;
    case 'multi': // three bolts close together, a band round each
      for (const [a, b] of [[0, -0.36], [-0.38, 0.3], [0.38, 0.3]]) {
        ctx.beginPath(); ctx.arc(a * s, b * s, s * 0.35, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.save(); ctx.clip();
        ctx.lineWidth = s * 0.17; ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo((a - 0.35) * s, b * s); ctx.quadraticCurveTo(a * s, (b + 0.16) * s, (a + 0.35) * s, b * s); ctx.stroke(); ctx.restore();
      }
      break;
    case 'shield':
      ctx.beginPath(); ctx.moveTo(0, -s * 0.68); ctx.lineTo(s * 0.54, -s * 0.46); ctx.lineTo(s * 0.5, s * 0.12);
      ctx.quadraticCurveTo(s * 0.36, s * 0.52, 0, s * 0.7); ctx.quadraticCurveTo(-s * 0.36, s * 0.52, -s * 0.5, s * 0.12); ctx.lineTo(-s * 0.54, -s * 0.46); ctx.closePath();
      ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = s * 0.14; ctx.strokeStyle = '#ffffff'; ctx.stroke();
      break;
    case 'fire': { // flame
      const flame = (k, color) => {
        ctx.beginPath();
        ctx.moveTo(0, -0.66 * s * k);
        ctx.quadraticCurveTo(0.48 * s * k, -0.1 * s * k, 0.38 * s * k, 0.24 * s * k);
        ctx.quadraticCurveTo(0.3 * s * k, 0.62 * s * k, 0, 0.62 * s * k);
        ctx.quadraticCurveTo(-0.3 * s * k, 0.62 * s * k, -0.38 * s * k, 0.24 * s * k);
        ctx.quadraticCurveTo(-0.44 * s * k, -0.05 * s * k, 0, -0.66 * s * k);
        ctx.fillStyle = color;
        ctx.fill();
      };
      flame(1, '#ff7a2f');
      ctx.translate(0, s * 0.15);
      flame(0.55, '#ffd166');
      break;
    }
    case 'turbo': // a double chevron
      for (const d of [-0.62, 0.02]) shape([[0, d], [-0.56, d + 0.44], [-0.56, d + 0.7], [0, d + 0.28], [0.56, d + 0.7], [0.56, d + 0.44]], col, 0.06);
      break;
  }
  ctx.restore();
}

// Yellow/black hazard stripes filling a rect.
function hazard(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#1c1c24';
  ctx.lineWidth = 7;
  const span = w + h;
  for (let k = -h; k < span; k += 20) {
    ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + k + h, y + h); ctx.stroke();
  }
  ctx.restore();
}

// A cup trophy centered at (x, y), about 2s tall.
function trophy(ctx, x, y, s, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.18;
  for (const d of [-1, 1]) { // handles
    const a0 = d > 0 ? -Math.PI / 2 : Math.PI / 2;
    ctx.beginPath(); ctx.arc(d * s * 0.62, -s * 0.45, s * 0.3, a0, a0 + Math.PI); ctx.stroke();
  }
  ctx.beginPath(); // bowl
  ctx.moveTo(-s * 0.7, -s * 0.85); ctx.lineTo(s * 0.7, -s * 0.85);
  ctx.quadraticCurveTo(s * 0.68, s * 0.1, 0, s * 0.2);
  ctx.quadraticCurveTo(-s * 0.68, s * 0.1, -s * 0.7, -s * 0.85);
  ctx.fill();
  ctx.fillRect(-s * 0.12, s * 0.15, s * 0.24, s * 0.4); // stem
  roundRect(ctx, -s * 0.48, s * 0.52, s * 0.96, s * 0.3, s * 0.08); ctx.fill(); // base
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-s * 0.42, -s * 0.75, s * 0.14, s * 0.6); // shine
  ctx.restore();
}

function coinIcon(ctx, x, y, r) {
  ctx.fillStyle = '#ffcc33';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e09b00';
  ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.fill();
}

const Save = {
  key: 'scrap-rumble-save-v1',
  data: null,
  refund: 0, // coins given back for old sled paints, until you've been told (see load)
  defaults() {
    return {
      coins: 0, matches: 0, wins: 0, difficulty: 0,
      soundVol: 0.7, musicVol: 0.7, // the volume sliders (0-1)
      musicMute: false, soundMute: false, // each muted on its own (Settings: the speaker beside its slider), its level kept
      gfx: 'auto', // graphics: auto (phones lighter), high, low, saver (battery saver: 30 fps, fewer pixels); Render3D.gfx()
      daily: { day: 0, last: null }, // daily rewards: the streak day to claim next (0-6), the date last claimed
      unlocked: CHARACTERS.filter(c => c.unlock === undefined).map(c => c.id),
      selected: CHARACTERS[0].id,
      cup: null,      // the Scrap Cup in progress (see game.startCup), saved after every stage
      cupsWon: [],    // difficulties whose cup has been won
      cupBest: [0, 0, 0], // best final cup placing per difficulty (0 = never finished)
      stageWins: 0,   // cup stages won in total
      goldVents: 0,   // gold vents hit in all boss fights (the old way into the Gold Vault; kept, no longer used)
      vault: false,   // the secret Gold Vault stage is open
      skins: ['sig', 'nut'], skin: 'sig',   // bolt skins owned / equipped
      designs: [], design: {}, // bot skins owned ('<bot>__<id>') / worn per bot ({ bot: id }; none: its own look)
      netName: null, // your made-up name online: places in NET_NAMES and a number (Net.myName)
      hideBrief: false, // "don't show" ticked on the arena briefing before each match
      camera: 'classic', // the match camera picked (Render3D.CAMS: classic, top, follow, fp)
      // the Versus rules last picked: free for all or 2v2, lives each, the bots on empty walls (-1 none, else their
      // level), wins needed to take the set, and the arena (its place in VERSUS_ARENAS, -1 random)
      party: { rule: 'ffa', lives: 10, bots: 0, wins: 2, arena: -1 },
    };
  },
  load() {
    this.data = this.defaults();
    try {
      const raw = localStorage.getItem(this.key);
      if (raw) Object.assign(this.data, JSON.parse(raw));
    } catch (e) { /* private mode or blocked storage: play without saving */ }
    // (older saves had sound on/off, or a volume step, and music on/off)
    const d = this.data;
    if (d.muted) d.soundVol = 0;
    if (typeof d.volume === 'number') d.soundVol = [0, 0.35, 0.7, 1][d.volume] ?? 0.7;
    if (d.music === false) d.musicVol = 0;
    delete d.muted; delete d.volume; delete d.music;
    if (Array.isArray(d.skins) && !d.skins.includes('sig')) d.skins.unshift('sig'); // (saves from before signature balls)
    delete d.cam; // (the old 3D / flat view switch)
    // A bot, stage or skin the game no longer has (renamed or removed since the save) would crash the menus:
    // drop it, falling back to the defaults.
    const def = this.defaults(), bot = id => CHARACTERS.some(c => c.id === id);
    // Every saved value keeps its default's type: a string, null or list where the game expects a number or an object
    // (an older save, or one edited by hand) would crash the title or turn the coin count into text.
    const kind = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    for (const k of Object.keys(def)) {
      if (k === 'cup' || k === 'netName') continue; // (null or a cup: checked below; a name: Net.myName checks it)
      if (kind(d[k]) !== kind(def[k]) || (typeof d[k] === 'number' && !Number.isFinite(d[k]))) d[k] = def[k];
    }
    for (const k of ['coins', 'matches', 'wins', 'stageWins', 'goldVents']) d[k] = Math.max(0, Math.floor(d[k]));
    d.soundVol = clamp(d.soundVol, 0, 1); d.musicVol = clamp(d.musicVol, 0, 1);
    d.musicMute = d.musicMute === true; d.soundMute = d.soundMute === true; delete d.shake; // (screen shake is gone)
    if (!['auto', 'high', 'low', 'saver'].includes(d.gfx)) d.gfx = 'auto';
    if (!(Number.isInteger(d.daily.day) && d.daily.day >= 0 && d.daily.day <= DAILY_REWARDS.length)
      || !(d.daily.last === null || typeof d.daily.last === 'string')) d.daily = def.daily;
    d.cupBest = AI_LEVELS.map((_, i) => [0, 1, 2, 3, 4].includes(d.cupBest[i]) ? d.cupBest[i] : 0);
    d.cupsWon = d.cupsWon.filter(x => Number.isInteger(x) && x >= 0 && x < AI_LEVELS.length);
    if (d.best !== undefined && kind(d.best) !== 'object') d.best = {};
    if (!Array.isArray(d.unlocked)) d.unlocked = def.unlocked;
    d.unlocked = [...new Set([...def.unlocked, ...d.unlocked.filter(bot)])];
    if (!d.unlocked.includes(d.selected)) d.selected = def.selected;
    if (!(Number.isInteger(d.difficulty) && d.difficulty >= 0 && d.difficulty < AI_LEVELS.length)) d.difficulty = 0;
    const c = d.cup;
    if (c && !(bot(c.bot) && Array.isArray(c.rivals) && c.rivals.length === 3 && c.rivals.every(bot)
      && c.stage >= 0 && c.stage < STAGES.length && c.diff >= 0 && c.diff < AI_LEVELS.length && c.pts && Array.isArray(c.places))) d.cup = null;
    if (c && d.cup) for (const id of [c.bot, ...c.rivals]) c.pts[id] = c.pts[id] || 0;
    if (!Array.isArray(d.skins)) d.skins = def.skins;
    if (!d.skins.includes('sig')) d.skins.unshift('sig');
    d.skins = d.skins.filter(id => BOLT_SKINS.some(s => s.id === id));
    if (!d.skins.includes(d.skin)) d.skin = 'sig';
    // sled paints are gone from the shop: their coins come back (told on the title, UI.drawRefund). Kept only once the
    // save is next written, so closing the game before that loses nothing: it's worked out again.
    this.refund = Array.isArray(d.paints) ? Object.keys(PAINT_REFUNDS).reduce((n, id) => n + (d.paints.includes(id) ? PAINT_REFUNDS[id] : 0), 0) : 0;
    d.coins += this.refund;
    delete d.paints; delete d.paint;
    const P = d.party, dp = def.party;
    if (!['ffa', '2v2'].includes(P.rule)) P.rule = dp.rule;
    if (!PARTY.lives.includes(P.lives)) P.lives = dp.lives;
    if (!(Number.isInteger(P.bots) && P.bots >= -1 && P.bots < AI_LEVELS.length)) P.bots = dp.bots;
    if (!PARTY.wins.includes(P.wins)) P.wins = dp.wins;
    if (!(Number.isInteger(P.arena) && P.arena >= -1 && P.arena < VERSUS_ARENAS().length)) P.arena = dp.arena;
    d.designs = d.designs.filter(k => SLED_DESIGNS.some(s => s.bot + '__' + s.id === k));
    for (const b of Object.keys(d.design)) if (typeof d.design[b] !== 'string' || !d.designs.includes(b + '__' + d.design[b])) delete d.design[b];
  },
  write() {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch (e) {}
  },
};

// The sound effects: CC0 files in assets/sfx (Kenney's audio packs, see assets/CREDITS.md). Each picks one of its
// files at random. vol: loudness; pitch: random pitch spread (± fraction); gap: fewest seconds between two plays
// (bounces can pile up); dur: cut a long file short with a fade; drop: its pitch falls to this fraction over dur
// (a machine winding down); tone: a low-pass cutoff (Hz) to take the tinny
// edge off; wet: how much of it goes to the room reverb; layer: another sound played with it, for more body;
// duck: the music dips while it plays (the announcer); key: always heard, even in a pile-up (see Sound.play).
const SFX = {
  // a bolt off a sled: a weighty metal clank (rate: lower for bigger bots, see Sound.paddle)
  paddle: { files: ['mw_metal_hit_03', 'mw_metal_sheet_05', 'mw_metal_sheet_02', 'bh_bfh1_metal_hit_02', 'bh_bfh1_metal_hit_04'], vol: 0.42, pitch: 0.06, gap: 0.05, tone: 7000 },
  wall: { files: ['bh_bfh1_metal_hit_06', 'bh_bfh1_hit_03', 'mw_misc_15'], vol: 0.16, pitch: 0.1, gap: 0.12, tone: 3500, wet: 0.05 },
  smash: { files: ['mw_metal_slam_01', 'bh_bfh1_metal_hit_05'], vol: 0.55, pitch: 0.05, gap: 0.12, layer: 'thump' },
  thump: { files: ['impactPunch_heavy_000', 'impactPunch_heavy_001', 'impactPunch_heavy_002'], vol: 0.45, pitch: 0.05 },
  // a bolt in a goal smashes into the bot's power core behind it (the battery, see Render3D.makeCore): a heavy
  // metal crunch and the electric zap of a cell blowing
  goal: { files: ['mw_metal_slam_01', 'bh_bfh1_metal_hit_05'], vol: 0.5, pitch: 0.04, tone: 5000, wet: 0.18, layer: 'thump', key: true },
  goalZap: { files: ['sf_sfx_10b'], vol: 0.38, pitch: 0.05, wet: 0.2, key: true },
  shortOut: { files: ['glitch_001', 'glitch_002'], vol: 0.3, wet: 0, key: true }, // (Lights Out's lamp failing)
  ko: { files: ['lowFrequency_explosion_000'], vol: 0.65, wet: 0.3, key: true },
  power: { files: ['sf_sfx_17a', 'sf_sfx_17b', 'sf_sfx_21a', 'sf_sfx_21b'], vol: 0.3, gap: 0.12, pitch: 0.04 }, // a rising chirp: abilities, power-ups
  boost: { files: ['thrusterFire_000', 'thrusterFire_002'], vol: 0.26, gap: 0.12, dur: 0.5, tone: 4500 },
  // a bolt fired into play (chutes, printers, the cannon): a short soft puff of the thruster, not a full burst
  launch: { files: ['sf_sfx_15a', 'sf_sfx_15b', 'sf_sfx_15c'], vol: 0.2, gap: 0.15, pitch: 0.08, wet: 0.04 },
  warn: { files: ['sf_sfx_08a'], vol: 0.4, wet: 0.25, key: true }, // the alarm: a deep horn
  // a thruster cutting out: the thruster roar slowing and sinking as it dies
  powerCut: { files: ['thrusterFire_000', 'thrusterFire_002'], vol: 0.42, dur: 1, drop: 0.25, tone: 2500, wet: 0.2, key: true },
  // the sky arenas' hazards (js/sky.js)
  cannon: { files: ['sf_sfx_05a', 'sf_sfx_05b'], vol: 0.3, gap: 0.1, pitch: 0.05 },
  charge: { files: ['sf_sfx_16a'], vol: 0.2, gap: 1, dur: 1.3 },
  warp: { files: ['sf_sfx_18b'], vol: 0.28, gap: 0.3, dur: 0.9 },
  swallow: { files: ['sf_sfx_06b'], vol: 0.3, gap: 0.5, dur: 1.2, wet: 0.2 },
  zap: { files: ['sf_sfx_10b'], vol: 0.35, gap: 0.15, wet: 0.15 },
  crack: { files: ['bh_bfh1_glass_hit_01', 'bh_bfh1_glass_hit_02'], vol: 0.28, gap: 0.08, pitch: 0.08 },
  shatter: { files: ['bh_bfh1_glass_breaking_03', 'bh_bfh1_glass_breaking_04', 'bh_bfh1_glass_breaking_06'], vol: 0.45, gap: 0.1, wet: 0.15 },
  erupt: { files: ['bh_bfh1_rock_breaking_01', 'bh_bfh1_rock_breaking_03'], vol: 0.5, gap: 0.3, pitch: 0.05, layer: 'thump', key: true },
  land: { files: ['bh_bfh1_metal_falling_02'], vol: 0.35, gap: 0.15, pitch: 0.06 },
  // your bot talks (Sound.say): when you score, knock a rival out, get hit, run low, or lose your teammate
  sayScore: { files: ['rv_targetdown', 'rv_onemoredown'], vol: 0.5, wet: 0.12, key: true },
  sayKo: { files: ['rv_targetneutralized'], vol: 0.5, wet: 0.12, key: true },
  sayHurt: { files: ['rv_ouch', 'rv_thathurt'], vol: 0.5, wet: 0.12, key: true },
  sayLow: { files: ['rv_projectedlifespanlow'], vol: 0.5, wet: 0.12, key: true },
  sayAlly: { files: ['rv_allydown'], vol: 0.5, wet: 0.12, key: true },
  click: { files: ['click_001'], vol: 0.45, wet: 0 },
  buy: { files: ['confirmation_001'], vol: 0.45 },
  cheer: { files: ['confirmation_004'], vol: 0.45 },
  // the announcer, a little roomy, like an arena PA; robot: through the robot voice filter (see Sound.play), so it
  // sounds like one of the bots
  ready: { files: ['voice_ready'], vol: 0.6, wet: 0.3, duck: true, key: true, robot: true },
  count1: { files: ['voice_1'], vol: 0.6, wet: 0.3, duck: true, key: true, robot: true },
  count2: { files: ['voice_2'], vol: 0.6, wet: 0.3, duck: true, key: true, robot: true },
  count3: { files: ['voice_3'], vol: 0.6, wet: 0.3, duck: true, key: true, robot: true },
  fight: { files: ['voice_fight'], vol: 0.65, wet: 0.3, duck: true, key: true, robot: true },
  youWin: { files: ['voice_you_win'], vol: 0.65, wet: 0.3, duck: true, key: true, robot: true },
  youLose: { files: ['voice_you_lose'], vol: 0.65, wet: 0.3, duck: true, key: true, robot: true },
};
// The mix: no more than this many sounds at once; past BUSY, only your own sounds and key ones get through.
const SFX_VOICES = { max: 8, busy: 5 };

// Sound: the files above through Web Audio: every sound -> a limiter -> the master volume, plus a share into a short
// room reverb (so they sit in one space instead of all being dry and up front). The files download as the page
// opens and decode once the first tap or key unlocks audio; a sound still loading just stays quiet. Only where the
// browser can't play a file at all does the old tiny synth stand in.
const Sound = {
  ctx: null,
  bytes: {},   // file name -> the download (a promise of its bytes), started by prefetch
  buffers: {}, // file name -> decoded AudioBuffer
  failed: new Set(), // files that couldn't be downloaded or decoded
  last: {},    // sound name -> when it last played (for gap)
  prefetch() {
    for (const name of new Set(Object.values(SFX).flatMap(s => s.files))) {
      this.bytes[name] = fetch(`assets/sfx/${/\.\w+$/.test(name) ? name : name + '.ogg'}`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
      this.bytes[name].catch(() => this.failed.add(name));
    }
  },
  get level() { return Save.data.mute || Save.data.soundMute ? 0 : 0.7 * Save.data.soundVol; }, // the master volume, from the Sound slider (and its mute)
  // M or the speaker button: mute everything (sounds and music), or bring it all back as the sliders have it
  toggleMute() {
    const sd = Save.data;
    sd.mute = !sd.mute;
    Save.write();
    return sd.mute ? 'off' : 'on';
  },
  unlock() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      this.buildMix();
      this.load();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  buildMix() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.connect(c.destination);
    this.limiter = c.createDynamicsCompressor(); // keeps a pile-up of hits from getting harsh
    Object.entries({ threshold: -20, knee: 12, ratio: 6, attack: 0.003, release: 0.2 }).forEach(([k, v]) => { this.limiter[k].value = v; });
    this.limiter.connect(this.master);
    // the room: a second of decaying noise, darker as it fades
    const len = Math.floor(c.sampleRate * 1.1), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) { const k = i / len; lp += ((Math.random() * 2 - 1) - lp) * (0.6 - k * 0.5); d[i] = lp * Math.pow(1 - k, 3); }
    }
    this.reverb = c.createConvolver();
    this.reverb.buffer = ir;
    const wet = c.createGain();
    wet.gain.value = 0.6;
    this.reverb.connect(wet).connect(this.limiter);
  },
  load() {
    if (!Object.keys(this.bytes).length) this.prefetch();
    for (const [name, bytes] of Object.entries(this.bytes)) {
      bytes.then(data => new Promise((ok, fail) => this.ctx.decodeAudioData(data, ok, fail)))
        .then(buf => { this.buffers[name] = buf; }).catch(() => this.failed.add(name));
    }
  },
  // Play one of the named sound's files; hit: how hard (0-1: soft taps are quieter and a touch duller), rate: its
  // pitch/speed, near: 1 for what you do yourself, less for the bots' doings (quieter, no extra layer), so your own
  // hits stand out and the rest sits behind them. Sounds that would pile up beyond SFX_VOICES are skipped.
  // False only when the browser can't play any of its files, so the caller falls back to the synth.
  play(name, hit = 1, rate = 1, near = 1) {
    if (!this.ctx || !this.level || this.silent) return true; // nothing to hear either way (silent: the title's demo match)
    const s = SFX[name], ready = s.files.filter(f => this.buffers[f]);
    if (!ready.length) return !s.files.every(f => this.failed.has(f)); // (still loading: quiet, not a beep)
    const c = this.ctx, t = c.currentTime;
    if (s.gap && t - (this.last[name] || -1) < s.gap) return true;
    this.voices = (this.voices || []).filter(end => end > t);
    if (!s.key && (this.voices.length >= SFX_VOICES.max || (this.voices.length >= SFX_VOICES.busy && near < 1))) return true;
    this.last[name] = t;
    this.master.gain.value = this.level;
    const src = c.createBufferSource(), g = c.createGain(), vol = s.vol * (0.3 + 0.7 * hit) * near;
    src.buffer = this.buffers[pick(ready)];
    const speed = rate * (s.pitch ? rand(1 - s.pitch, 1 + s.pitch) : 1);
    src.playbackRate.setValueAtTime(speed, t);
    if (s.drop) src.playbackRate.exponentialRampToValueAtTime(speed * s.drop, t + (s.dur || 0.6));
    g.gain.setValueAtTime(vol, t);
    if (s.dur) { g.gain.setValueAtTime(vol, t + s.dur * 0.6); g.gain.linearRampToValueAtTime(0.0001, t + s.dur); }
    let out = src.connect(g);
    if (s.robot && !this.noRobot) out = this.robotize(out, t, src.buffer.duration / speed);
    if (s.tone) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = s.tone * (0.6 + 0.4 * hit);
      out = out.connect(f);
    }
    out.connect(this.limiter);
    const wet = s.wet === undefined ? 0.08 : s.wet;
    if (wet) { const send = c.createGain(); send.gain.value = wet; out.connect(send).connect(this.reverb); }
    src.start(t);
    if (s.dur) src.stop(t + s.dur);
    this.voices.push(t + Math.min(s.dur || 9, src.buffer.duration / speed));
    if (s.layer && near >= 1) this.play(s.layer, hit, rate);
    if (s.duck) Music.duckT = src.buffer.duration + 0.3;
    return true;
  },
  // The robot voice filter: the voice ring-modulated by a low tone (the classic metallic robot buzz), mixed with
  // some of the plain voice so the words stay clear, then through a short metal comb (a tight feedback echo).
  robotize(input, t, len) {
    const c = this.ctx, R = this.ROBOT, out = c.createGain();
    out.gain.value = R.out;
    const ring = c.createGain(), osc = c.createOscillator();
    ring.gain.value = 0;
    osc.frequency.value = R.ring;
    osc.connect(ring.gain);
    input.connect(ring);
    const dry = c.createGain(); dry.gain.value = R.dry;
    input.connect(dry);
    const comb = c.createDelay(0.05), fb = c.createGain(), mix = c.createGain();
    comb.delayTime.value = R.comb; fb.gain.value = R.feedback; mix.gain.value = 1;
    ring.connect(mix); dry.connect(mix);
    mix.connect(out); mix.connect(comb); comb.connect(fb).connect(comb); comb.connect(out);
    osc.start(t); osc.stop(t + len + 0.5);
    return out;
  },
  ROBOT: { ring: 50, dry: 0.35, comb: 0.007, feedback: 0.45, out: 0.7 },
  // How hard a bolt moving at speed sp hits something (0-1).
  hit(sp) { return sp === undefined ? 0.7 : clamp((sp - 150) / 600, 0, 1); },
  tone(freq, dur, type = 'square', vol = 0.08, slide = 0) {
    if (!this.ctx || !this.level || this.silent) return;
    const t = this.ctx.currentTime;
    this.master.gain.value = this.level;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.limiter);
    o.start(t);
    o.stop(t + dur);
  },
  synthWin() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 'square', 0.07), i * 120)); },
  // (near: see play. The bots' sounds pass less than 1.)
  paddle(sp, near = 1) { this.play('paddle', this.hit(sp), 1, near) || this.tone(rand(380, 460), 0.07, 'square', 0.05); }, // sp: the bolt's speed
  wall(sp) { this.play('wall', this.hit(sp), 1, 0.9) || this.tone(220, 0.05, 'triangle', 0.05); },
  // A bolt in a goal hits the bot's power core and blows a cell (a life). rate: the bot's voice pitch (the crunch
  // and zap a touch lower for the deeper voices and the bosses).
  goal(rate = 1) {
    if (!this.play('goal', 1, 0.85 + rate * 0.15)) { this.tone(320, 0.35, 'sawtooth', 0.07, -220); return; }
    this.play('goalZap', 1, 0.9 + rate * 0.1);
  },
  power(near = 1) { this.play('power', 1, 1, near) || this.tone(520, 0.14, 'square', 0.06, 500); },
  launch() { this.play('launch', 1, 1, 0.9) || this.tone(260, 0.08, 'triangle', 0.03, 120); }, // a bolt fired into play
  fx(name, near = 1) { this.play(name, 1, 1, near); }, // a hazard's own sound (SFX: cannon, charge, warp, ...)
  // your bot says a line (kind: score, ko, hurt, low, ally), in its own voice, at most one every 2.5s
  say(kind, rate = 1) {
    const t = this.ctx ? this.ctx.currentTime : 0;
    if (t - (this.lastSay ?? -9) < 2.5) return;
    this.lastSay = t;
    this.play('say' + kind[0].toUpperCase() + kind.slice(1), 1, rate);
  },
  ko() { this.play('ko') || this.tone(180, 0.6, 'sawtooth', 0.09, -130); },
  click() { this.play('click') || this.tone(660, 0.05, 'square', 0.05); },
  // a countdown beat: the announcer calls 3, 2, 1 (n); without n it's a stage event's warning
  count(n) { (n >= 1 && n <= 3 && this.play('count' + n)) || this.play('warn') || this.tone(440, 0.1, 'square', 0.06); },
  go() { this.play('fight') || this.tone(880, 0.25, 'square', 0.07); },     // the countdown's end
  vs() { this.play('ready') || this.tone(880, 0.25, 'square', 0.07); },     // the VS screen before a match
  win() { this.play('youWin') || this.synthWin(); },                         // you won the match
  lose() { this.play('youLose') || this.tone(180, 0.6, 'sawtooth', 0.09, -130); },
  cheer() { this.play('cheer') || this.synthWin(); },                        // the match report after a win
  buy() { this.play('buy') || this.synthWin(); },                            // something bought in the shop
  boost(near = 1) { this.play('boost', 1, 1, near) || this.tone(180, 0.22, 'sawtooth', 0.05, 500); },
  smash(near = 1) { this.play('smash', 1, 1, near) || (this.tone(140, 0.25, 'square', 0.09, -60), this.tone(700, 0.12, 'square', 0.05)); },
};

// Background music (assets/music, made with Suno on a paid plan; the tracks are menu, battle-1, battle-2, boss,
// king, machines, chase, scifi and neon). Tracks stream through two <audio> decks routed into Web Audio, so a change
// of screen crossfades from one deck to the other, and a track loops by crossfading just before it ends, back to its
// own start or on to the arena's second song (MUSIC_NEXT in config.js). The music runs
// under the sound effects at the Music slider's volume, and dips under the announcer and while paused.
const Music = {
  vol: 0.45,   // how loud the music sits under the effects
  fade: 1.5,   // seconds a crossfade takes
  decks: [],   // [{ el, gain, track }]
  current: null, // the deck playing the wanted track
  track: null,   // the wanted track (null: silence)
  duckT: 0,      // seconds the announcer is still talking
  init() {
    const c = Sound.ctx;
    this.out = c.createGain();
    this.out.connect(c.destination); // (its own volume, the Music slider: not the sound effects' master)
    for (let k = 0; k < 2; k++) {
      const el = new Audio(), gain = c.createGain();
      el.preload = 'auto';
      gain.gain.value = 0;
      c.createMediaElementSource(el).connect(gain).connect(this.out);
      const deck = { el, gain, track: null };
      el.addEventListener('error', () => { // it said it could play the small file, but it can't: MP3 from now on
        if (!this.small || !deck.track || !/\.webm/.test(el.src)) return;
        this.small = false; el.src = this.file(deck.track);
        if (this.current === deck) el.play().catch(() => {});
      });
      this.decks.push(deck);
    }
  },
  // A track's file: the small one (Opus in WebM), or the MP3 where the browser can't play that (old iPhones).
  file(track) {
    if (this.small === undefined) this.small = !!new Audio().canPlayType('audio/webm; codecs="opus"');
    return `assets/music/${track}.${this.small ? 'webm' : 'mp3'}`;
  },
  // Start a track on the free deck, fading it in and the playing one out (track null: just fade out).
  start(track) {
    const t = Sound.ctx.currentTime, old = this.current, deck = this.decks.find(d => d !== old);
    if (old) {
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + this.fade);
      setTimeout(() => { if (this.current !== old) old.el.pause(); }, this.fade * 1000 + 100);
    }
    this.current = track ? deck : null;
    if (!track) return;
    if (deck.track !== track) { deck.track = track; deck.el.src = this.file(track); }
    deck.el.currentTime = 0;
    deck.el.play().catch(() => {});
    deck.gain.gain.cancelScheduledValues(t);
    deck.gain.gain.setValueAtTime(0, t);
    deck.gain.gain.linearRampToValueAtTime(1, t + this.fade);
  },
  // Each frame: play the track the screen wants (crossfading if it changed), loop it, and set its level.
  update(dt, want, paused) {
    if (!Sound.ctx) return; // (audio unlocks on the first tap or key)
    if (!this.decks.length) this.init();
    if (!Save.data.musicVol || Save.data.musicMute) want = null;
    if (want !== this.track) { this.track = want; this.start(want); }
    const d = this.current;
    if (d && d.el.duration && d.el.currentTime > d.el.duration - this.fade - 0.2) this.start(d.track === this.track && MUSIC_NEXT[d.track] || this.track);
    this.duckT = Math.max(0, this.duckT - dt);
    Sound.master.gain.value = Sound.level;
    const k = Save.data.mute || Save.data.musicMute ? 0 : this.vol * Save.data.musicVol * (paused ? 0.4 : 1) * (this.duckT > 0 ? 0.5 : 1);
    this.out.gain.setTargetAtTime(k, Sound.ctx.currentTime, 0.15);
  },
};

const Input = {
  keys: {},
  pressed: new Set(), // keys pressed since the last frame
  pointer: { x: W / 2, y: H / 2 }, // used for clicking menu buttons; movement is keyboard or holding a screen half
  clicks: [],
  onKey: null,
  // Touch devices get on-screen pads. The HUD registers them each frame as { x, y, w, h, key }:
  // key 'left' / 'right' are held, any other key (e.g. 'Space') is pressed once per tap.
  touch: matchMedia('(pointer: coarse)').matches,
  pads: [],
  // pointerId -> { x, y, steer, btn } for fingers currently down. steer: the finger went down on a move half, so
  // it keeps steering by where it is even when it slides over a button (and a button it slides onto fires);
  // btn: the button under it now. A finger that went down on a button doesn't steer, so tapping BOOST with one
  // thumb never cancels the other thumb's move.
  held: new Map(),
  padAt(p, moveOnly) {
    return this.pads.find(d => (!moveOnly || d.key === 'left' || d.key === 'right') && p.x >= d.x && p.x <= d.x + d.w && p.y >= d.y && p.y <= d.y + d.h);
  },
  padHeld(key) {
    for (const p of this.held.values()) { if (!p.steer) continue; const d = this.padAt(p, true); if (d && d.key === key) return true; }
    return false;
  },
  init(canvas) {
    addEventListener('keydown', e => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      Sound.unlock();
      this.usingPad = false;
      if (!e.repeat) {
        this.pressed.add(e.code);
        if (this.onKey) this.onKey(e.code);
      }
      this.keys[e.code] = true;
    });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; this.held.clear(); });

    const toGame = e => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width * (W + 2 * SCREEN.ex) - SCREEN.ex, y: (e.clientY - r.top) / r.height * H };
    };
    canvas.addEventListener('pointerdown', e => {
      const p = toGame(e);
      if (e.pointerType === 'touch') this.touch = true;
      this.usingPad = false;
      Object.assign(this.pointer, p);
      const pad = this.padAt(p), move = pad && (pad.key === 'left' || pad.key === 'right');
      this.held.set(e.pointerId, { ...p, steer: !!move, btn: pad && !move ? pad.key : null });
      if (pad) { if (!move) this.pressed.add(pad.key); }
      else this.clicks.push(p);
      Sound.unlock();
    });
    canvas.addEventListener('pointermove', e => {
      const p = toGame(e);
      Object.assign(this.pointer, p);
      const f = this.held.get(e.pointerId);
      if (!f) return;
      f.x = p.x; f.y = p.y;
      const pad = this.padAt(p), btn = pad && pad.key !== 'left' && pad.key !== 'right' ? pad.key : null;
      if (btn && btn !== f.btn && f.steer) this.pressed.add(btn); // a steering thumb slid onto a button: fire it
      if (!btn && pad) f.steer = true; // slid off a button onto a move half: it steers from now on
      f.btn = btn;
    });
    const lift = e => this.held.delete(e.pointerId);
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  },
  // True (once) if any of these keys was pressed since the last frame.
  consume(...codes) {
    for (const c of codes) {
      if (this.pressed.has(c)) { this.pressed.delete(c); return true; }
    }
    return false;
  },
  // -1, 0 or 1 from one player's movement keys (a CONTROLS entry; the solo player also gets the touch halves).
  axis(c = CONTROLS.solo) {
    let a = 0;
    if (c.left && c.left.some(k => this.keys[k]) || (c.touch && this.padHeld('left'))) a -= 1;
    if (c.right && c.right.some(k => this.keys[k]) || (c.touch && this.padHeld('right'))) a += 1;
    return a;
  },

  // ---------- controllers (the Gamepad API, standard mapping) ----------
  // Polled once a frame (pollPads). Each button becomes a virtual key, `Pad<n>:<button>` for controller n and
  // `Pad:<button>` for any controller, so it can be held (keys) and pressed (pressed / consume) like a real key.
  // The left stick also counts as the d-pad for menus (SUp, SDown...). onPad(n, button) hears every press.
  gp: [],
  usingPad: false, // the last thing touched was a controller (menus then show a focus ring)
  onPad: null,
  PAD_BUTTONS: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right'],
  padOn(n) { return !!(this.gp[n] && this.gp[n].on); },
  padCount() { return this.gp.filter(s => s && s.on).length; },
  pollPads() {
    let list = [];
    try { list = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { list = []; } // (blocked in some frames)
    const now = performance.now(), any = {};
    for (let n = 0; n < 4; n++) {
      const g = list && list[n], st = this.gp[n] || (this.gp[n] = { on: false, held: {}, x: 0, y: 0, rep: {} });
      st.on = !!(g && g.connected);
      if (!st.on) { st.held = {}; st.x = st.y = 0; continue; }
      const b = k => { const x = g.buttons[k]; return !!x && (x.pressed || x.value > 0.5); };
      let x = g.axes[0] || 0, y = g.axes[1] || 0;
      if (Math.hypot(x, y) < 0.25) x = y = 0;
      const cur = {};
      cur.SUp = y < -0.6; cur.SDown = y > 0.6; cur.SLeft = x < -0.6; cur.SRight = x > 0.6; // (the stick alone, not the d-pad)
      if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) y = -1; if (b(13)) y = 1;
      st.x = x; st.y = y;
      this.PAD_BUTTONS.forEach((name, k) => { cur[name] = b(k); });
      for (const name in cur) {
        const code = `Pad${n}:${name}`;
        this.keys[code] = cur[name];
        if (cur[name]) any[name] = true;
        let fire = cur[name] && !st.held[name];
        // directions repeat while held (menus): after 0.4s, then every 0.13s
        if (fire) st.rep[name] = now + 400;
        else if (cur[name] && /^S?(Up|Down|Left|Right)$/.test(name) && now >= (st.rep[name] || Infinity)) { fire = true; st.rep[name] = now + 130; }
        if (fire) {
          this.pressed.add(code); this.pressed.add(`Pad:${name}`);
          this.usingPad = true;
          this.lastPad = n;
          Sound.unlock();
          if (this.onPad) this.onPad(n, name);
        }
      }
      st.held = cur;
    }
    for (const name of [...this.PAD_BUTTONS, 'SUp', 'SDown', 'SLeft', 'SRight']) this.keys[`Pad:${name}`] = !!any[name];
  },

  // One human's inputs this frame on wall i: { move (-1..1 along the wall), push, boost, ability }.
  // Keyboard players with four direction keys (CONTROLS.dirs: left, right, up, down) use them the way their wall
  // faces on screen: the two along the wall move, the one pointing into the arena pushes, the one pointing out
  // boosts. A controller's stick moves along the wall the same way.
  drive(name, i) {
    const c = CONTROLS[name], s = SIDES[i], tu = [s.tx, s.ty], tn = [s.nx, s.ny];
    let move = 0, push = false, boost = false;
    if (c.dirs) {
      c.dirs.forEach((k, j) => {
        const v = DIR_VECS[j], du = v[0] * tu[0] + v[1] * tu[1], dn = v[0] * tn[0] + v[1] * tn[1];
        if (dn > 0.5) { if (this.consume(k)) push = true; }
        else if (dn < -0.5) { if (this.consume(k)) boost = true; }
        else if (this.keys[k]) move += Math.sign(du);
      });
    } else move = this.axis(c) * (i > 1 ? -1 : 1); // (online you may ride any wall, seen from behind it: right on screen runs down the far two)
    const pads = c.pad !== undefined ? [c.pad] : c.anyPad ? [0, 1, 2, 3] : [];
    for (const n of pads) {
      const st = this.gp[n];
      if (!st || !st.on) continue;
      const d = c.anyPad ? st.x * (i > 1 ? -1 : 1) : st.x * tu[0] + st.y * tu[1];
      if (Math.abs(d) > 0.3) move += Math.sign(d) * clamp((Math.abs(d) - 0.2) / 0.6, 0, 1);
    }
    if (this.consume(...c.push)) push = true;
    if (this.consume(...c.boost)) boost = true;
    return { move: clamp(move, -1, 1), push, boost, ability: this.consume(...c.ability) };
  },
};
const DIR_VECS = [[-1, 0], [1, 0], [0, -1], [0, 1]]; // left, right, up, down on screen

// The keys (or buttons) a human presses on wall i, as labels for the HUD and help screens:
// { dev: 'KEYBOARD' | 'CONTROLLER', move: [a, b], push, boost, ability }.
function ctrlLabels(name, i = 0) {
  const c = CONTROLS[name] || CONTROLS.solo, s = SIDES[i];
  if (c.pad !== undefined) return { dev: 'CONTROLLER', move: ['STICK'], push: 'A', boost: 'B', ability: 'X' };
  if (!c.dirs) return { dev: 'KEYBOARD', move: ['←', '→'], push: 'SPACE', boost: 'SHIFT', ability: 'E' };
  const out = { dev: 'KEYBOARD', move: [], ability: c.abilityKey };
  c.dirs.forEach((k, j) => {
    const v = DIR_VECS[j], dn = v[0] * s.nx + v[1] * s.ny, label = KEY_LABELS[k] || k;
    if (dn > 0.5) out.push = label; else if (dn < -0.5) out.boost = label; else out.move.push(label);
  });
  return out;
}
const KEY_LABELS = { KeyA: 'A', KeyD: 'D', KeyW: 'W', KeyS: 'S', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
