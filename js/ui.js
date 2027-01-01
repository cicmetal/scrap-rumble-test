// Screens (title, bot select, VS splash, pause, results) and the in-match HUD.
// Everything is playable with the keyboard; buttons can also be clicked.
// Buttons are immediate-mode: each frame the current screen registers its buttons,
// then clicks from that frame are checked against them.

// Drops the boost rows from a controls list while boost is switched off (CFG.boostOn).
const noBoost = rows => CFG.boostOn ? rows : rows.filter(r => !JSON.stringify(r).toLowerCase().includes('boost'));

const UI = {
  buttons: [],
  toast: { text: '', t: 0 },
  time: 0,

  // ---------- skin: Kenney's UI Pack (Sci-Fi), CC0, in assets/ui (2x images) ----------

  sprites: {},
  sprite(name) {
    let s = this.sprites[name];
    if (!s) { s = this.sprites[name] = new Image(); s.src = `assets/ui/${name}.png`; }
    return s.complete && s.naturalWidth ? s : null;
  },
  // Draw an image nine-sliced: corners (c image px) stay put at d logical px, the edges and middle stretch.
  nine(g, img, x, y, w, h, c, d) {
    const iw = img.width, ih = img.height, sx = [0, c, iw - c, iw], sy = [0, c, ih - c, ih];
    const dx = [x, x + d, x + w - d, x + w], dy = [y, y + d, y + h - d, y + h];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      g.drawImage(img, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j]);
    }
  },
  // A sprite nine-sliced to w x h and tinted (multiplied) with color, drawn once into a canvas and kept.
  skins: {},
  skin(name, color, w, h, c = 32, d = 14) {
    const key = `${name}|${color}|${Math.round(w)}|${Math.round(h)}`;
    if (this.skins[key]) return this.skins[key];
    const img = this.sprite(name);
    if (!img) return null;
    const k = 2, cv = document.createElement('canvas'), g = cv.getContext('2d');
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    g.scale(k, k);
    this.nine(g, img, 0, 0, w, h, c, d);
    if (color) { // multiply in the color, then cut back to the sprite's shape (from a plain copy, in one go)
      const base = document.createElement('canvas');
      base.width = cv.width; base.height = cv.height;
      base.getContext('2d').drawImage(cv, 0, 0);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'multiply'; g.fillStyle = color; g.fillRect(0, 0, cv.width, cv.height);
      g.globalCompositeOperation = 'destination-in'; g.drawImage(base, 0, 0);
    }
    return (this.skins[key] = cv);
  },
  // ---- the arcade-fighter look (like the bot select): flat colour blocks with sharp slants, a hard drop shadow,
  // a dark ink outline, a lighter top band, faint diagonal stripes, and a flash of light sweeping across on hover ----

  // Fill the current path as an arcade block in color (path: draws the shape at an offset dx, dy). x, w: its
  // span, for the stripes and the sweep. o: { hover, shadow (px), flat (no top band), alpha }.
  arcadeFill(ctx, path, x, y, w, h, color, o = {}) {
    const sh = o.shadow ?? Math.max(4, Math.min(8, h * 0.09));
    ctx.save();
    if (o.alpha) ctx.globalAlpha = o.alpha;
    path(sh, sh); ctx.fillStyle = '#0a0c22'; ctx.fill();             // the hard shadow
    path(0, 0); ctx.fillStyle = color; ctx.fill();
    ctx.save();
    ctx.clip();
    if (!o.flat) { ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x - 40, y, w + 80, h * 0.44); } // the top band
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x - 40, y + h - Math.max(3, h * 0.08), w + 80, h);  // the darker foot
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 3;        // diagonal stripes
    ctx.beginPath();
    for (let sx = x - h; sx < x + w + h; sx += 14) { ctx.moveTo(sx, y + h); ctx.lineTo(sx + h * 0.6, y); }
    ctx.stroke();
    if (o.hover) { // a bright slash sweeping across, over and over while pointed at
      const p = (this.time * 1.6) % 1.4 - 0.2, sx = x + p * w;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.moveTo(sx, y + h); ctx.lineTo(sx + h * 0.5, y); ctx.lineTo(sx + h * 0.5 + 18, y); ctx.lineTo(sx + 18, y + h); ctx.fill();
    }
    ctx.restore();
    path(0, 0);
    ctx.lineJoin = 'round'; ctx.lineWidth = o.hover ? 4 : 3; ctx.strokeStyle = o.hover ? '#ffffff' : '#10142e'; ctx.stroke();
    ctx.restore();
  },

  // A panel behind menus and pop-ups: a dark slanted card with a coloured stripe along its top and a thin
  // coloured edge (accent: that colour).
  panel(ctx, x, y, w, h, accent = '#ffcc33') {
    const sk = Math.min(12, w * 0.02), path = (dx, dy) => this.skewBox(ctx, x + dx, y + dy, w, h, sk);
    this.arcadeFill(ctx, path, x, y, w, h, '#151a3d', { flat: true, shadow: 8, alpha: 0.96 });
    ctx.save();
    path(0, 0); ctx.clip();
    ctx.fillStyle = accent; ctx.fillRect(x - sk * 2, y, w + sk * 4, 6);
    ctx.restore();
  },

  // An ordinary button: a slanted block in opts.color (yellow when selected), lifting a little under the pointer.
  button(ctx, x, y, w, h, label, onClick, opts = {}) {
    const hover = Input.pointer.x >= x && Input.pointer.x <= x + w && Input.pointer.y >= y && Input.pointer.y <= y + h;
    this.buttons.push({ x, y, w, h, onClick });
    const color = opts.selected ? opts.selectedColor || '#ffcc33' : opts.color || '#3d5afe', lift = hover ? -2 : 0;
    const sk = Math.min(10, h * 0.2), yy = y + lift;
    this.arcadeFill(ctx, (dx, dy) => this.skewBox(ctx, x + sk + dx, yy + dy, w - 2 * sk, h, sk), x, yy, w, h, color, { hover });
    const size = opts.size || 24;
    ctx.font = `italic 900 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (!opts.selected) { ctx.lineWidth = Math.max(3, size * 0.18); ctx.strokeStyle = '#10142e'; ctx.strokeText(label, x + w / 2, yy + h / 2); }
    ctx.fillStyle = opts.selected ? '#10142e' : '#ffffff';
    ctx.fillText(label, x + w / 2, yy + h / 2);
  },
  // (the sprite is light grey, so a multiplied color comes out darker: start from a lighter one)
  lighten(color) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
    const n = parseInt(color.slice(1), 16), up = v => Math.min(255, Math.round(v + (255 - v) * 0.25));
    return `rgb(${up(n >> 16)},${up((n >> 8) & 255)},${up(n & 255)})`;
  },

  // A 0-100% slider: press anywhere on it and drag (or just tap). key: which setting (Save.data[key], 0-1);
  // it's saved when you let go. this.drag: the slider being dragged.
  // A volume slider (key: its Save.data field, 0-1). muteKey: a speaker button at its right end mutes it on its own
  // (Save.data[muteKey]), keeping the level for when it's turned back on.
  slider(ctx, x, y, w, label, key, muteKey) {
    const sd = Save.data, h = 46, held = [...Input.held.values()], muted = !!(muteKey && sd[muteKey]);
    if (muteKey) {
      this.roundButton(ctx, x + w - 21, y + h / 2, 21, muted ? 'mute' : 'sound', () => { sd[muteKey] = !sd[muteKey]; Save.write(); Sound.click(); },
        muted ? '#c62828' : '#2a3166');
      w -= 52;
    }
    this.buttons.push({ x, y, w, h, onClick: () => {} }); // (taps on it don't reach what's behind)
    if (!held.length) { if (this.drag === key) { this.drag = null; Save.write(); } }
    else if (!this.drag && held.some(p => p.x >= x - 8 && p.x <= x + w + 8 && p.y >= y && p.y <= y + h)) this.drag = key;
    if (this.drag === key && held.length) {
      sd[key] = Math.round(clamp((held[0].x - x - 12) / (w - 24), 0, 1) * 20) / 20;
      if (muted) sd[muteKey] = false; // (moving a muted slider turns it back on)
    }
    const v = sd[key], tx = x + 12, tw = w - 24, ty = y + 32;
    ctx.fillStyle = '#2a3166';
    this.skewBox(ctx, x + 6, y, w - 12, h, 6); ctx.fill();
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, tx, y + 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = muted ? '#ff6b6b' : v ? '#ffcc33' : 'rgba(255,255,255,0.5)';
    ctx.fillText(muted ? 'MUTED' : v ? `${Math.round(v * 100)}%` : 'OFF', tx + tw, y + 13);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    this.skewBox(ctx, tx, ty - 4, tw, 8, 2); ctx.fill();
    ctx.fillStyle = muted ? 'rgba(255,204,51,0.35)' : '#ffcc33';
    this.skewBox(ctx, tx, ty - 4, Math.max(8, tw * v), 8, 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(tx + tw * v, ty, this.drag === key ? 10 : 8, 0, Math.PI * 2); ctx.fill();
  },

  handleClicks() {
    const clicks = Input.clicks;
    Input.clicks = [];
    for (const c of clicks) {
      for (let k = this.buttons.length - 1; k >= 0; k--) {
        const b = this.buttons[k];
        if (c.x >= b.x && c.x <= b.x + b.w && c.y >= b.y && c.y <= b.y + b.h) {
          Sound.click();
          b.onClick();
          return;
        }
      }
    }
  },

  // ---- controller focus: in menus a controller's d-pad moves a ring over the buttons and A clicks ----
  // (buttons are re-made every frame, so the focus is a point: the button nearest it is the focused one)
  focus: null,
  // The buttons a controller can reach: those drawn after the last full-screen blocker (a pop-up starts with one,
  // which hides everything under it), and not huge.
  navButtons() {
    const big = b => b.w * b.h > W * H * 0.3;
    let from = 0;
    this.buttons.forEach((b, k) => { if (big(b)) from = k + 1; });
    return this.buttons.slice(from).filter(b => !big(b) && b.w > 8 && b.h > 8);
  },
  focused() {
    const bs = this.navButtons();
    if (!bs.length) return null;
    if (!this.focus) { // start on the biggest button (PLAY, RESUME...)
      const b = bs.reduce((a, c) => c.w * c.h > a.w * a.h ? c : a);
      this.focus = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    }
    const f = this.focus, dist = b => Math.hypot(clamp(f.x, b.x, b.x + b.w) - f.x, clamp(f.y, b.y, b.y + b.h) - f.y);
    return bs.reduce((a, b) => dist(b) < dist(a) ? b : a);
  },
  padMove(dx, dy) {
    const cur = this.focused();
    if (!cur) return;
    const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
    let best = null, bestS = Infinity;
    for (const b of this.navButtons()) {
      if (b === cur) continue;
      const bx = b.x + b.w / 2, by = b.y + b.h / 2, along = (bx - cx) * dx + (by - cy) * dy, side = Math.abs((bx - cx) * dy - (by - cy) * dx);
      if (along < 8) continue;
      const sc = along + side * 2.5;
      if (sc < bestS) { bestS = sc; best = b; }
    }
    if (!best) return;
    this.focus = { x: best.x + best.w / 2, y: best.y + best.h / 2 };
    Sound.click();
  },
  padClick() {
    const b = this.focused();
    if (!b) return false;
    Input.clicks.push({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    return true;
  },
  // The ring around the focused button, while a controller is in use (not during play).
  drawPadFocus(ctx, game) {
    if (!Input.usingPad) return;
    const m = game.match;
    if (game.state === 'loading' || (game.state === 'select' && game.coopSel)) return;
    if (game.tutorial || game.brief || ['select', 'shop', 'vs'].includes(game.state)) return; // (arrow-key screens)
    if (game.state === 'play' && !(m && m.humanOut && !m.watching)) return;
    const b = this.focused();
    if (!b) return;
    this.focus = { x: b.x + b.w / 2, y: b.y + b.h / 2 }; // (keep it on the button as things move)
    ctx.save();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
    ctx.shadowColor = '#ffcc33'; ctx.shadowBlur = 12 + Math.sin(this.time * 6) * 6;
    roundRect(ctx, b.x - 6, b.y - 6, b.w + 12, b.h + 12, 14); ctx.stroke();
    ctx.restore();
  },

  // A message at the bottom of the screen for 2 s. queue: wait for the one showing to finish instead of replacing it
  // (a match's end can have several to tell: the royal secret, a new bolt skin...).
  say(text, queue = false) {
    if (queue && this.toast.t > 0) (this.toastQ || (this.toastQ = [])).push(text);
    else this.toast = { text, t: 2 };
  },

  drawToast(ctx, dt) {
    if (this.toast.t <= 0 && this.toastQ && this.toastQ.length) this.toast = { text: this.toastQ.shift(), t: 2 };
    if (this.toast.t <= 0) return;
    this.toast.t -= dt;
    ctx.globalAlpha = Math.min(1, this.toast.t * 2);
    ctx.font = 'bold 22px system-ui, sans-serif';
    const w = ctx.measureText(this.toast.text).width + 40;
    ctx.fillStyle = '#10142e';
    roundRect(ctx, W / 2 - w / 2, H - 70, w, 44, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.toast.text, W / 2, H - 48);
    ctx.globalAlpha = 1;
  },

  title(ctx, text, y, size = 64, x = W / 2, align = 'center', color = '#ffcc33') {
    ctx.font = `${Math.round(size * 0.86)}px Bungee, system-ui, sans-serif`; // (Bungee runs wide: a little smaller)
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#10142e';
    ctx.fillText(text, x + 4, y + 5);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  },

  hint(ctx, text, y, x = W / 2, align = 'center') {
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  },

  // keyboard shortcut hints are noise on a phone
  keyHint(ctx, text, y, x, align) { if (!Input.touch) this.hint(ctx, text, y, x, align); },

  coins(ctx, x, y) {
    coinIcon(ctx, x, y, 14);
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(Save.data.coins, x + 24, y + 1);
  },

  lock(ctx, x, y, s) {
    ctx.strokeStyle = '#c9d4e3';
    ctx.lineWidth = s * 0.22;
    ctx.beginPath(); ctx.arc(x, y - s * 0.25, s * 0.42, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = '#c9d4e3';
    roundRect(ctx, x - s * 0.65, y - s * 0.25, s * 1.3, s * 0.95, s * 0.15);
    ctx.fill();
    ctx.fillStyle = '#1f2550';
    ctx.beginPath(); ctx.arc(x, y + s * 0.15, s * 0.14, 0, Math.PI * 2); ctx.fill();
  },

  // A bot standing on its sled. (x, y) is the middle of the sled.
  // design: the skin it wears (a SLED_DESIGNS id), or null for its own look.
  botOnSled(ctx, x, y, r, color, sledLen, boosting, t, lookX, lookY, id = '', design = null) {
    // (drawn large, over ~250 px across: the sharper big picture, with the small one standing in while it's made)
    const w = sledLen * 1.3, big = w > 250 && Render3D.ok && Render3D.riderPic;
    const small = id && (design ? Render3D.riderPic(id, design) : Render3D.portraits[id]);
    const pic = (big && id && Render3D.riderPic(id, design, true)) || small;
    if (pic) { // the Blender bot in its sled
      ctx.drawImage(color === LOCKED_GREY ? pic.riderDark : pic.rider, x - w / 2, y - w * 0.62, w, w);
      return;
    }
    const h = r * 0.45;
    drawSled(ctx, x, y, sledLen, h, color, false, boosting, t);
    drawBot(ctx, x, y - h / 2 - r * 0.72, r, color, lookX, lookY, id);
  },

  // ---------- title ----------

  // The game's logo: SCRAP over RUMBLE, chunky, with a gradient, a thick outline and a drop shadow.
  drawLogo(ctx, x, y, s = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.05);
    ctx.scale(s, s);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    [['SCRAP', 0, 86], ['RUMBLE', 82, 92]].forEach(([word, dy, size]) => {
      ctx.font = `${size}px Bungee, system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(8,10,30,0.55)'; // shadow
      ctx.fillText(word, 7, dy + 9);
      ctx.strokeStyle = '#10142e';
      ctx.lineWidth = 16;
      ctx.strokeText(word, 0, dy);
      const g = ctx.createLinearGradient(0, dy - size * 0.8, 0, dy);
      g.addColorStop(0, '#fff6b0'); g.addColorStop(0.45, '#ffcc33'); g.addColorStop(1, '#ff7a1a');
      ctx.fillStyle = g;
      ctx.fillText(word, 0, dy);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; // a thin top shine
      ctx.lineWidth = 2;
      ctx.strokeText(word, 0, dy - 2);
    });
    ctx.restore();
  },

  // The start-up loading screen (game.boot): the logo and a progress bar, k 0-1. alpha: it fades out over the title.
  drawLoading(ctx, k, alpha) {
    const ex = SCREEN.ex;
    ctx.save();
    ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#151a3a'); g.addColorStop(1, '#0d1024');
    ctx.fillStyle = g;
    ctx.fillRect(-ex - 2, -2, W + 2 * ex + 4, H + 4);
    if (!document.fonts || document.fonts.check('48px Bungee')) this.drawLogo(ctx, W / 2 - 205, 250 + Math.sin(this.time * 1.6) * 3, 1);
    const bw = 420, bx = W / 2 - bw / 2, by = 430;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(ctx, bx, by, bw, 16, 8); ctx.fill();
    if (k > 0) {
      const fg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      fg.addColorStop(0, '#ffcc33'); fg.addColorStop(1, '#ff7a1a');
      ctx.fillStyle = fg;
      roundRect(ctx, bx, by, Math.max(16, bw * k), 16, 8); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(k < 0.85 ? `Loading  ${Math.round(k / 0.85 * 100)}%` : 'Warming up the arena...', W / 2, by + 44);
    ctx.restore();
  },

  // Little vector icons for the menu: play, bolt, team, coin, help, gear, fullscreen.
  icon(ctx, kind, x, y, r, color = '#ffffff') {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.22;
    ctx.lineCap = ctx.lineJoin = 'round';
    switch (kind) {
      case 'play': ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.7); ctx.lineTo(r * 0.75, 0); ctx.lineTo(-r * 0.5, r * 0.7); ctx.closePath(); ctx.fill(); break;
      case 'bolt': ctx.beginPath(); ctx.moveTo(r * 0.2, -r); ctx.lineTo(-r * 0.55, r * 0.15); ctx.lineTo(0, r * 0.15); ctx.lineTo(-r * 0.2, r); ctx.lineTo(r * 0.55, -r * 0.15); ctx.lineTo(0, -r * 0.15); ctx.closePath(); ctx.fill(); break;
      case 'team':
        for (const s of [-1, 1]) {
          ctx.beginPath(); ctx.arc(s * r * 0.42, -r * 0.35, r * 0.3, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(s * r * 0.42, r * 0.55, r * 0.48, Math.PI, 0); ctx.fill();
        }
        break;
      case 'crown': // three points on a band
        ctx.beginPath(); ctx.moveTo(-r * 0.85, r * 0.55); ctx.lineTo(-r * 0.85, -r * 0.45); ctx.lineTo(-r * 0.42, r * 0.05); ctx.lineTo(0, -r * 0.7);
        ctx.lineTo(r * 0.42, r * 0.05); ctx.lineTo(r * 0.85, -r * 0.45); ctx.lineTo(r * 0.85, r * 0.55); ctx.closePath(); ctx.fill(); break;
      case 'coin': ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2); ctx.stroke(); ctx.font = `bold ${r}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, r * 0.05); break;
      case 'help': ctx.font = `bold ${r * 1.5}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, r * 0.05); break;
      case 'gear':
        for (let k = 0; k < 8; k++) { ctx.save(); ctx.rotate(k * Math.PI / 4); ctx.fillRect(-r * 0.16, -r * 0.95, r * 0.32, r * 0.4); ctx.restore(); }
        ctx.beginPath(); ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2); ctx.fill();
        break;
      case 'gift':
        ctx.fillRect(-r * 0.8, -r * 0.2, r * 1.6, r * 1.0);
        ctx.fillRect(-r * 0.9, -r * 0.5, r * 1.8, r * 0.36);
        ctx.globalCompositeOperation = 'destination-out'; ctx.fillRect(-r * 0.1, -r * 0.5, r * 0.2, r * 1.3); ctx.globalCompositeOperation = 'source-over';
        ctx.beginPath(); ctx.ellipse(-r * 0.3, -r * 0.7, r * 0.3, r * 0.17, 0.5, 0, Math.PI * 2); ctx.ellipse(r * 0.3, -r * 0.7, r * 0.3, r * 0.17, -0.5, 0, Math.PI * 2); ctx.stroke();
        break;
      case 'full':
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.beginPath(); ctx.moveTo(sx * r * 0.8, sy * r * 0.3); ctx.lineTo(sx * r * 0.8, sy * r * 0.8); ctx.lineTo(sx * r * 0.3, sy * r * 0.8); ctx.stroke();
        }
        break;
      case 'sound': case 'mute': // a speaker: sound waves beside it, or a cross when muted
        ctx.beginPath(); ctx.moveTo(-r * 0.85, -r * 0.3); ctx.lineTo(-r * 0.45, -r * 0.3); ctx.lineTo(r * 0.05, -r * 0.75);
        ctx.lineTo(r * 0.05, r * 0.75); ctx.lineTo(-r * 0.45, r * 0.3); ctx.lineTo(-r * 0.85, r * 0.3); ctx.closePath(); ctx.fill();
        if (kind === 'sound') for (const k of [0.45, 0.8]) { ctx.beginPath(); ctx.arc(r * 0.05, 0, r * k, -0.75, 0.75); ctx.stroke(); }
        else { ctx.beginPath(); ctx.moveTo(r * 0.35, -r * 0.35); ctx.lineTo(r * 0.95, r * 0.35); ctx.moveTo(r * 0.95, -r * 0.35); ctx.lineTo(r * 0.35, r * 0.35); ctx.stroke(); }
        break;
    }
    ctx.restore();
  },

  // The speaker button: mutes (or brings back) all sound and music. Red with a cross while muted.
  muteButton(ctx, x, y, r) {
    const off = !!Save.data.mute;
    this.roundButton(ctx, x, y, r, off ? 'mute' : 'sound', () => UI.say(`Sound ${Sound.toggleMute()}`), off ? '#c62828' : '#2a3166');
  },

  // A chunky slanted menu button: a colored gradient slab with a dark outline, an icon block on its left and a
  // big label; it slides out and lights up under the pointer.
  menuButton(ctx, x, y, w, h, label, icon, color, onClick, size = 28) {
    const hover = Input.pointer.x >= x && Input.pointer.x <= x + w && Input.pointer.y >= y && Input.pointer.y <= y + h;
    this.buttons.push({ x, y, w, h, onClick, label });
    const k = h * 0.28, ox = hover ? 10 : 0, slab = (dx, dy, ww) => {
      ctx.beginPath();
      ctx.moveTo(x + ox + dx + k, y + dy); ctx.lineTo(x + ox + dx + ww, y + dy);
      ctx.lineTo(x + ox + dx + ww - k, y + dy + h); ctx.lineTo(x + ox + dx, y + dy + h); ctx.closePath();
    };
    this.arcadeFill(ctx, (dx, dy) => slab(dx, dy, w), x + ox, y, w, h, color, { hover });
    ctx.save();
    slab(0, 0, w); ctx.clip();
    // the icon block: a darker slanted plate at the left end, cut off by a slash
    const ib = h * 1.05;
    ctx.fillStyle = 'rgba(10,12,34,0.45)';
    ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x + ox + ib + k * 0.5, y); ctx.lineTo(x + ox + ib - k * 0.5, y + h); ctx.lineTo(x - 10, y + h); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.5; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x + ox + ib + k * 0.5 + 6, y); ctx.lineTo(x + ox + ib - k * 0.5 + 6, y + h); ctx.stroke();
    ctx.restore();
    this.icon(ctx, icon, x + ox + h * 0.55, y + h / 2, h * 0.27);
    // the label: big, with a thick ink outline, like the select screen's names
    ctx.font = `${size}px Bungee, system-ui, sans-serif`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, size * 0.2); ctx.strokeStyle = '#10142e'; ctx.strokeText(label, x + ox + h * 1.2, y + h / 2 + 1);
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, x + ox + h * 1.2, y + h / 2 + 1);
  },
  shade(color, f) {
    const n = parseInt(color.slice(1), 16);
    return `rgb(${Math.round((n >> 16) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`;
  },

  // A small icon button (the title's corners): a slanted square tile, like a roster box.
  roundButton(ctx, x, y, r, icon, onClick, color = '#2a3166') {
    const hover = Math.abs(Input.pointer.x - x) < r && Math.abs(Input.pointer.y - y) < r;
    this.buttons.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r, onClick, label: icon });
    const s = r * (hover ? 1.08 : 1), sk = s * 0.22, yy = y - (hover ? 2 : 0);
    this.arcadeFill(ctx, (dx, dy) => this.skewBox(ctx, x - s + sk + dx, yy - s + dy, 2 * s - 2 * sk, 2 * s, sk), x - s, yy - s, 2 * s, 2 * s, color, { hover, shadow: 4 });
    this.icon(ctx, icon, x, yy, r * 0.5);
  },

  // The title: a live bot match plays behind it (main.js runs it, a slow cinematic camera circles it), with the
  // logo and a column of big menu buttons on the left, and small round buttons and the coins in the corners.
  drawTitle(ctx, game) {
    const sd = Save.data, ex = SCREEN.ex, lx = 40 - ex * 0.6;
    const sh = ctx.createLinearGradient(-ex, 0, lx + 560, 0); // shade the left so the menu reads over the match
    sh.addColorStop(0, 'rgba(8,10,28,0.72)'); sh.addColorStop(0.65, 'rgba(8,10,28,0.35)'); sh.addColorStop(1, 'rgba(8,10,28,0)');
    ctx.fillStyle = sh; ctx.fillRect(-ex, 0, lx + 560 + ex, H);
    this.drawLogo(ctx, lx + 6, 104 + Math.sin(this.time * 1.6) * 3, 0.92);

    // the buttons: one huge PLAY (the first time it starts training, then it opens the mode screen), and the shop
    let y = 250;
    const pulse = Math.sin(this.time * 4) * 0.5 + 0.5;
    ctx.save(); ctx.shadowColor = '#7CFC9A'; ctx.shadowBlur = 10 + pulse * 18;
    this.menuButton(ctx, lx, y, 440, 108, 'PLAY', 'play', '#14b85a', () => game.play(), 50);
    ctx.restore();
    y += 128;
    this.menuButton(ctx, lx + 16, y, 370, 62, 'SHOP', 'coin', '#f08c00', () => game.toShop(), 24);
    y += 86;

    // corners: round buttons bottom left, coins and stats top right, the secret vault and tests bottom right
    const by = H - 52;
    this.roundButton(ctx, lx + 34, by, 28, 'help', () => game.openTutorial(), '#00897b');
    this.roundButton(ctx, lx + 104, by, 28, 'gear', () => { game.settingsOpen = true; });
    if (Fullscreen.can) this.roundButton(ctx, lx + 174, by, 28, 'full', () => Fullscreen.toggle());
    const dx = lx + (Fullscreen.can ? 244 : 174), ready = game.daily().ready; // the daily reward, with a dot when it's waiting
    this.roundButton(ctx, dx, by, 28, 'gift', () => { game.dailyOpen = true; game.dailyPrize = null; }, ready ? '#e5484d' : '#2a3166');
    if (ready) { ctx.fillStyle = '#ffcc33'; ctx.beginPath(); ctx.arc(dx + 20, by - 20, 8 + Math.sin(this.time * 6) * 1.5, 0, Math.PI * 2); ctx.fill(); }
    this.muteButton(ctx, dx + 70, by, 28);
    ctx.fillStyle = 'rgba(8,10,28,0.65)'; roundRect(ctx, W + ex - 190, 22, 166, 46, 23); ctx.fill();
    this.coins(ctx, W + ex - 166, 45);
    this.hint(ctx, `${sd.matches} matches  ·  ${sd.wins} wins`, 86, W + ex - 30, 'right');
    if (DEV) { // (the developer tools, see DEV)
    if (PARTY_MODE.here) this.button(ctx, W + ex - 860, H - 52, 130, 32, 'PARTY (test)', () => game.startParty(), { color: '#b8407a', size: 13 });
    this.button(ctx, W + ex - 720, H - 52, 130, 32, 'SOUND TEST', () => { game.soundTest = true; }, { color: '#1f5a4a', size: 13 });
    this.button(ctx, W + ex - 580, H - 52, 130, 32, 'BOSS TEST', () => game.startBossTest(false), { color: '#5a1f2a', size: 13 });
    this.button(ctx, W + ex - 440, H - 52, 130, 32, 'BOSS + BOT', () => game.startBossTest(true), { color: '#5a1f2a', size: 13 });
    this.button(ctx, W + ex - 300, H - 52, 130, 32, 'NEON (test)', () => game.startNeon(), { color: '#0b2a3a', size: 13 });
    this.button(ctx, W + ex - 160, H - 52, 130, 32, 'TEST MENU', () => { game.testMenu = true; }, { color: '#7a1f3a', size: 13 });
    }

    ctx.save(); ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(COPYRIGHT, W + ex - 16, H - 8); ctx.restore();

    if (game.settingsOpen) this.drawSettings(ctx, game);
    if (game.creditsOpen) this.drawCredits(ctx, game);
    if (Save.refund > 0) this.drawRefund(ctx, game); // (first: the daily reward waits behind it)
    else if (game.dailyOpen) this.drawDaily(ctx, game);
    if (game.testMenu) this.drawTestMenu(ctx, game);
    if (game.soundTest) this.drawSoundTest(ctx, game);
  },

  // Testing only (remove before release): every game sound on a numbered button, to listen to them one by one.
  SOUND_TEST: [
    ['Goal (power core hit)', () => Sound.goal()], ['Warning alarm', () => Sound.count()],
    ['Bolt off a sled', () => Sound.paddle(600)], ['Bolt off a wall', () => Sound.wall(600)], ['Smash', () => Sound.smash()],
    ['Knockout', () => Sound.ko()], ['Power-up / ability', () => Sound.power()], ['Push wave', () => Sound.boost()], ['Thruster dying', () => Sound.fx('powerCut')],
    ['Bolt launched', () => Sound.launch()], ['Menu click', () => Sound.click()],
    ['Shop buy', () => Sound.buy()], ['Win report', () => Sound.cheer()],
    ['Voice: Ready', () => Sound.vs()], ['Voice: 3', () => Sound.count(3)], ['Voice: Fight', () => Sound.go()],
    ['Voice: You win', () => Sound.win()], ['Voice: You lose', () => Sound.lose()],
    ['Fight, no robot filter', () => { Sound.noRobot = true; Sound.go(); Sound.noRobot = false; }],
    ['Bot: scored', () => Sound.play('sayScore')], ['Bot: KO', () => Sound.play('sayKo')], ['Bot: hurt', () => Sound.play('sayHurt')],
    ['Bot: low power', () => Sound.play('sayLow')], ['Bot: ally down', () => Sound.play('sayAlly')],
    ['Hazard: cannon', () => Sound.fx('cannon')], ['Hazard: charge', () => Sound.fx('charge')], ['Hazard: warp', () => Sound.fx('warp')],
    ['Hazard: swallow', () => Sound.fx('swallow')], ['Hazard: zap', () => Sound.fx('zap')], ['Ice crack', () => Sound.fx('crack')],
    ['Ice shatter', () => Sound.fx('shatter')], ['Eruption', () => Sound.fx('erupt')], ['Landing', () => Sound.fx('land')],
  ],
  drawSoundTest(ctx, game) {
    this.dim(ctx, 0.8);
    this.buttons.push({ x: 0, y: 0, w: W, h: H, onClick: () => {} });
    this.title(ctx, 'SOUND TEST', 50, 40);
    this.hint(ctx, 'Click a sound to hear it. Tell me the numbers that need work.', 92);
    const cols = 5, bw = 232, bh = 46, gx = (W - cols * bw - (cols - 1) * 10) / 2;
    this.SOUND_TEST.forEach(([label, fn], k) => {
      const x = gx + (k % cols) * (bw + 10), y = 114 + Math.floor(k / cols) * (bh + 8);
      this.button(ctx, x, y, bw, bh, `${k + 1}. ${label}`, () => { Sound.unlock(); fn(); },
        { color: label.startsWith('Voice') || label.startsWith('Bot') || label.startsWith('Fight') ? '#6a1b9a' : '#2a3166', size: 15 });
    });
    this.button(ctx, W / 2 - 100, H - 70, 200, 52, 'CLOSE', () => { game.soundTest = false; }, { color: '#00c853', size: 22 });
  },

  // An arena's picture for the Versus arena cards (assets/arenas/<short name>.jpg: shot from the game's own 3D view,
  // sleds and bolts hidden), loaded on first ask; null until it's in.
  arenaPics: {},
  arenaPic(s) {
    const id = s.short.toLowerCase();
    let im = this.arenaPics[id];
    if (!im) { im = this.arenaPics[id] = new Image(); im.src = `assets/arenas/${id}.jpg`; }
    return im.complete && im.naturalWidth ? im : null;
  },

  // The difficulty screen (game.toDifficulty), after picking a Scrap Cup or a Quick Match and before the bot: a card
  // per level saying plainly what changes (your lives against the bots', how fast the bolts get, how sharp the bots
  // are, the coins) and, for a cup, who winning it unlocks. Click a card (or ← → and ENTER) to go on.
  DIFF_LOOK: [
    { color: '#22c55e', bots: 'Bots are slow and miss a lot', bolts: 'Bolts stay fairly slow', tag: 'NEW? START HERE' },
    { color: '#f59e0b', bots: 'Bots are quick and sharp', bolts: 'Bolts get fast' },
    { color: '#ef4444', bots: 'Bots are fast and rarely miss', bolts: 'Bolts get very fast' },
  ],
  drawDifficulty(ctx, game) {
    const sd = Save.data, cup = game.diffNext === 'cup', n = AI_LEVELS.length;
    ctx.fillStyle = 'rgba(8,10,28,0.72)'; ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, H);
    this.title(ctx, 'CHOOSE DIFFICULTY', 70, 46);
    this.hint(ctx, cup ? 'SCRAP CUP: the whole cup is played on it' : 'QUICK MATCH', 112);
    const cw = 340, ch = 380, gap = 28, x0 = W / 2 - (n * cw + (n - 1) * gap) / 2, y0 = 150;
    AI_LEVELS.forEach((lvl, k) => {
      const L = this.DIFF_LOOK[k], x = x0 + k * (cw + gap), on = game.diffCursor === k, edge = LIFE_EDGE[k];
      const hover = Input.pointer.x >= x && Input.pointer.x <= x + cw && Input.pointer.y >= y0 && Input.pointer.y <= y0 + ch;
      if (hover && !Input.touch) game.diffCursor = k;
      this.buttons.push({ x, y: y0, w: cw, h: ch, onClick: () => game.chooseDifficulty(k), label: lvl.name });
      const lift = on ? -8 : 0;
      ctx.save();
      if (on) { ctx.shadowColor = L.color; ctx.shadowBlur = 26; }
      ctx.fillStyle = on ? '#1b2150' : 'rgba(20,24,58,0.92)'; this.skewBox(ctx, x, y0 + lift, cw, ch, 14); ctx.fill();
      ctx.restore();
      ctx.lineWidth = on ? 5 : 2; ctx.strokeStyle = on ? L.color : 'rgba(255,255,255,0.18)'; this.skewBox(ctx, x, y0 + lift, cw, ch, 14); ctx.stroke();
      ctx.fillStyle = L.color; this.skewBox(ctx, x, y0 + lift, cw, 10, 4); ctx.fill(); // (its colour band on top)
      // its name, and 1-3 bolt pips for how hard it is
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '34px Bungee, system-ui, sans-serif'; ctx.lineJoin = 'round';
      ctx.lineWidth = 7; ctx.strokeStyle = '#10142e'; ctx.strokeText(lvl.name.toUpperCase(), x + cw / 2, y0 + lift + 62);
      ctx.fillStyle = L.color; ctx.fillText(lvl.name.toUpperCase(), x + cw / 2, y0 + lift + 62);
      for (let j = 0; j < n; j++) { ctx.fillStyle = j <= k ? L.color : 'rgba(255,255,255,0.15)'; this.skewBox(ctx, x + cw / 2 - 52 + j * 36, y0 + lift + 94, 30, 10, 3); ctx.fill(); }
      // what changes
      const lives = edge.you > edge.bots ? `You get ${(edge.you / edge.bots).toFixed(1)}x the bots' lives` : 'Everyone gets the same lives';
      const rows = [['♥', lives], ['●', L.bolts], ['▲', L.bots], ['$', `Coins x${lvl.coinMult}`]];
      if (cup) { // who winning this cup unlocks
        const bot = CHARACTERS.find(c => c.unlock && c.unlock.cup === k);
        if (bot) rows.push(['★', sd.unlocked.includes(bot.id) ? `Unlocked ${bot.name} here` : `Win it to unlock ${bot.name}`]);
      }
      ctx.textAlign = 'left';
      rows.forEach(([ic, txt], r) => {
        const ry = y0 + lift + 140 + r * 42;
        ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillStyle = L.color; ctx.fillText(ic, x + 30, ry);
        ctx.font = (r === 4 ? 'bold ' : '') + '17px system-ui, sans-serif'; ctx.fillStyle = r === 4 ? '#ffcc33' : '#ffffff';
        ctx.fillText(txt, x + 58, ry, cw - 80);
      });
      if (L.tag && sd.matches < 3) { // (new players: a nudge toward Rookie)
        ctx.fillStyle = '#ffcc33'; roundRect(ctx, x + cw / 2 - 74, y0 + lift - 14, 148, 26, 13); ctx.fill();
        ctx.font = '12px Bungee, system-ui, sans-serif'; ctx.fillStyle = '#10142e'; ctx.textAlign = 'center'; ctx.fillText(L.tag, x + cw / 2, y0 + lift - 1);
      }
    });
    this.button(ctx, 20 - SCREEN.ex, H - 76, 160, 50, 'BACK', () => { game.state = 'modes'; }, { color: '#2a3166', size: 20 });
    this.keyHint(ctx, '← → choose  ·  ENTER or 1 2 3 pick  ·  ESC back', H - 18);
  },

  // The mode screen (after PLAY): big buttons for each way to play, over the same live match as the title.
  drawModes(ctx, game) {
    const sd = Save.data, ex = SCREEN.ex, lx = 40 - ex * 0.6;
    const sh = ctx.createLinearGradient(-ex, 0, lx + 600, 0);
    sh.addColorStop(0, 'rgba(8,10,28,0.78)'); sh.addColorStop(0.7, 'rgba(8,10,28,0.4)'); sh.addColorStop(1, 'rgba(8,10,28,0)');
    ctx.fillStyle = sh; ctx.fillRect(-ex, 0, lx + 600 + ex, H);
    this.title(ctx, 'CHOOSE A MODE', 70, 46, lx, 'left');
    let y = 118;
    if (!sd.trained) { // new players: training first, glowing, with a "start here" tag
      ctx.save(); ctx.shadowColor = '#5eead4'; ctx.shadowBlur = 10 + Math.sin(this.time * 5) * 8;
      this.menuButton(ctx, lx, y, 460, 72, 'TRAINING', 'help', '#00897b', () => game.startTraining(), 30);
      ctx.restore();
      ctx.fillStyle = '#ffcc33'; roundRect(ctx, lx + 360, y - 12, 116, 26, 13); ctx.fill();
      ctx.font = '12px Bungee, system-ui, sans-serif'; ctx.fillStyle = '#10142e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('START HERE', lx + 418, y + 1);
      y += 92;
    }
    ctx.save(); ctx.shadowColor = '#7CFC9A'; ctx.shadowBlur = 12;
    this.menuButton(ctx, lx, y, 460, 88, sd.cup ? 'CONTINUE CUP' : 'SCRAP CUP', 'play', '#14b85a', () => game.toCup(), sd.cup ? 30 : 34);
    ctx.restore();
    ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    if (sd.cup) { // a cup in progress: where it's at, and dropping it to start over
      ctx.fillText(`${sd.cup.vaultNext ? 'Bonus stage: the Gold Vault' : `Stage ${sd.cup.stage + 1} of ${CUP.stages}`}  ·  ${AI_LEVELS[sd.cup.diff].name}`, lx + 24, y + 104);
      this.button(ctx, lx + 300, y + 90, 120, 30, game.giveUpT > 0 ? 'SURE?' : 'NEW CUP', () => game.newCup(),
        { color: game.giveUpT > 0 ? '#c62828' : '#2a3166', size: 14 });
    } else ctx.fillText('10 stages, 2 bosses: win the most points', lx + 24, y + 104);
    y += 132;
    // (Versus is 2-4 local players: greyed out on a phone with no controller)
    const local = !(Input.touch && !Input.padCount());
    const modes = [['QUICK MATCH', 'bolt', '#3d5afe', () => game.toDifficulty('quick')],
      ['PLAY ONLINE', 'team', '#e0398a', () => game.toOnline(), 'with friends'],
      ['VERSUS', 'team', local ? '#8b3ff7' : '#3a3f55', () => game.toVersus(), 'one screen'],
      ...(sd.trained ? [['TRAINING', 'help', '#00897b', () => game.startTraining()]] : [])];
    const bh = modes.length > 4 ? 54 : 62, step = bh + (modes.length > 4 ? 10 : 14);
    for (const [label, icon, color, fn, tag] of modes) {
      this.menuButton(ctx, lx + 16, y, 400, bh, label, icon, color, fn, 24);
      if (tag) { // who it's for, on a little tag at the end
        ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(tag, lx + 400, y + bh / 2);
      }
      y += step;
    }
    this.button(ctx, lx + 16, H - 76, 160, 50, 'BACK', () => game.toTitle(), { color: '#2a3166', size: 20 });
    this.keyHint(ctx, `ENTER cup  ·  Q quick  ·  O online  ·  T versus  ·  R training  ·  ESC back`, H - 18, lx + 200, 'left');
  },

  // Training's coach: a banner at the top with the current step (and its keys, or the touch controls), ticked off
  // as you do it.
  drawCoach(ctx, m) {
    const c = m.coach, touch = Input.touch, shown = c && (c.done ? c.step - 1 : c.step); // (a step just done stays a moment, ticked)
    if (!c || m.countdown > 0 || shown >= COACH_STEPS) return;
    const steps = [
      [touch ? null : [['←', '→'], ['A', 'D']], touch ? 'Hold the LEFT or RIGHT side of the screen to move' : 'move your sled'],
      [null, "Block bolts with your sled: don't let them reach your power core!"],
      [touch ? null : [['SPACE']], touch ? 'Tap PUSH just as a bolt arrives: it flies back hard!' : 'push wave: hit it just as a bolt arrives'],
      [touch ? null : [['E']], touch ? 'Tap the button above PUSH to use your ability' : "use your bot's ability (when it's charged)"],
      [null, 'Last bot standing wins. Good luck!'],
    ];
    const [keys, text] = steps[shown], w = 400, x = W / 2 - w / 2, y = 70, h = 64; // (between the far pillars' screens)
    ctx.save();
    ctx.globalAlpha = c.done ? Math.min(1, c.done * 2) : 1;
    this.panel(ctx, x, y, w, h);
    ctx.font = '13px Bungee, system-ui, sans-serif'; ctx.fillStyle = '#ffcc33'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(`TRAINING ${shown + 1}/${COACH_STEPS}`, x + 18, y + 16);
    let tx = x + 18;
    if (keys) for (const g of keys) { for (const k of g) { const kw = k.length > 2 ? 78 : 36; this.keycap(ctx, k, tx, y + 26, kw, 32); tx += kw + 5; } tx += 10; }
    ctx.font = 'bold 16px system-ui, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.fillText(text, tx, y + 43, x + w - tx - (c.done ? 50 : 16));
    if (c.done) { // done: a big green tick
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + w - 46, y + 34); ctx.lineTo(x + w - 34, y + 46); ctx.lineTo(x + w - 14, y + 20); ctx.stroke();
    }
    ctx.restore();
  },

  // Once, for a save from when the shop sold sled paints: they're gone, and here are the coins they cost (Save.refund).
  drawRefund(ctx, game) {
    this.dim(ctx, 0.7);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
    const w = 660, h = 330, x = W / 2 - w / 2, y = H / 2 - h / 2;
    this.panel(ctx, x, y, w, h);
    this.title(ctx, 'YOUR COINS ARE BACK', y + 54, 38);
    this.hint(ctx, 'Sled paints have left the shop. Full bot skins take their place.', y + 100);
    const txt = `+${Save.refund}`;
    this.title(ctx, txt, y + 170, 60, W / 2 + 28, 'center', '#ffffff');
    coinIcon(ctx, W / 2 + 28 - ctx.measureText(txt).width / 2 - 40, y + 168, 26);
    this.button(ctx, W / 2 - 250, y + h - 92, 260, 60, 'SEE THE SKINS', () => game.refundDone(true), { color: '#00c853', size: 24 });
    this.button(ctx, W / 2 + 30, y + h - 92, 220, 60, 'NICE!', () => game.refundDone(false), { color: '#2a3166', size: 24 });
  },

  // The daily reward calendar: seven days, the ones you've claimed ticked, today's glowing, Nova (or a surprise
  // cosmetic) on day 7. CLAIM pays out and shows what you got; after that it counts down to tomorrow.
  drawDaily(ctx, game) {
    const sd = Save.data, st = game.daily(), prize = game.dailyPrize, novaOwned = sd.unlocked.includes('nova');
    this.dim(ctx, 0.7);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
    const w = 800, h = 440, x = W / 2 - w / 2, y = H / 2 - h / 2;
    this.panel(ctx, x, y, w, h);
    this.title(ctx, 'DAILY REWARD', y + 50, 42);
    this.hint(ctx, 'Come back every day for bigger rewards. Miss a day and the streak starts over.', y + 92);
    // the days (once today's is claimed, the claimed one shows as today's, ticked)
    const cur = st.ready ? st.day : (st.day + 6) % 7, bw = 96, gap = 12;
    for (let k = 0; k < 7; k++) {
      const bx = x + (w - (7 * bw + 6 * gap)) / 2 + k * (bw + gap), by = y + 122, today = k === cur, done = k < cur || (today && !st.ready);
      ctx.save();
      if (today && !done) { ctx.shadowColor = '#ffcc33'; ctx.shadowBlur = 14 + Math.sin(this.time * 5) * 8; }
      ctx.fillStyle = today ? '#3d4a9a' : 'rgba(10,12,30,0.55)';
      roundRect(ctx, bx, by, bw, 150, 14); ctx.fill();
      ctx.restore();
      ctx.lineWidth = 3; ctx.strokeStyle = today ? '#ffcc33' : k === 6 ? '#a970ff' : 'rgba(255,255,255,0.15)';
      roundRect(ctx, bx, by, bw, 150, 14); ctx.stroke();
      ctx.font = '14px Bungee, system-ui, sans-serif'; ctx.fillStyle = today ? '#ffcc33' : 'rgba(255,255,255,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`DAY ${k + 1}`, bx + bw / 2, by + 20);
      if (k < 6) {
        coinIcon(ctx, bx + bw / 2, by + 68, 18);
        ctx.font = 'bold 22px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
        ctx.fillText(DAILY_REWARDS[k], bx + bw / 2, by + 112);
      } else if (!novaOwned || (prize && prize.bot)) { // the week's big prize: Nova
        drawBot(ctx, bx + bw / 2, by + 72, 24, CHARACTERS.find(c => c.id === 'nova').color, bx + bw / 2, by + 200, 'nova');
        ctx.font = '15px Bungee, system-ui, sans-serif'; ctx.fillStyle = '#a970ff';
        ctx.fillText('NOVA', bx + bw / 2, by + 122);
      } else {
        this.icon(ctx, 'gift', bx + bw / 2, by + 70, 22, '#a970ff');
        ctx.font = 'bold 14px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
        ctx.fillText('Surprise', bx + bw / 2, by + 118);
      }
      if (done) { // claimed: dimmed, with a green tick
        ctx.fillStyle = 'rgba(10,12,30,0.55)'; roundRect(ctx, bx, by, bw, 150, 14); ctx.fill();
        ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(bx + 28, by + 78); ctx.lineTo(bx + 44, by + 94); ctx.lineTo(bx + 70, by + 60); ctx.stroke();
      }
    }
    const cy = y + 316;
    if (prize) { // what you just got
      const text = prize.bot ? 'NOVA UNLOCKED! Pick her on the bot select screen' : prize.skin ? `New bolt skin: ${prize.skin.name}!` : `+${prize.coins} coins!`;
      this.title(ctx, text, cy, prize.bot ? 26 : 30, W / 2, 'center', prize.bot ? '#a970ff' : '#ffcc33');
      this.button(ctx, W / 2 - 100, cy + 38, 200, 54, 'NICE!', () => { game.dailyOpen = false; game.dailyPrize = null; }, { color: '#00c853', size: 24 });
    } else if (st.ready) {
      ctx.save(); ctx.shadowColor = '#7CFC9A'; ctx.shadowBlur = 10 + Math.sin(this.time * 5) * 6;
      this.button(ctx, W / 2 - 130, cy + 8, 260, 66, 'CLAIM', () => game.claimDaily(), { color: '#00c853', size: 30 });
      ctx.restore();
    } else { // already claimed today: how long until tomorrow's
      const now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), left = Math.max(0, next - now);
      const hh = Math.floor(left / 3600000), mm = Math.floor(left / 60000) % 60;
      this.hint(ctx, `Next reward in ${hh}h ${mm}m`, cy + 2);
      this.button(ctx, W / 2 - 90, cy + 30, 180, 50, 'CLOSE', () => { game.dailyOpen = false; }, { color: '#2a3166', size: 22 });
    }
  },

  // Settings (the title's gear): music and sound sliders, fullscreen, and how to play.
  drawSettings(ctx, game) {
    this.dim(ctx, 0.6);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => { game.settingsOpen = false; } }); // a tap outside closes it
    const w = 460, h = Fullscreen.can ? 470 : 410, x = W / 2 - w / 2, y = H / 2 - h / 2;
    this.panel(ctx, x, y, w, h);
    this.buttons.push({ x, y, w, h, onClick: () => {} });
    this.title(ctx, 'SETTINGS', y + 52, 40);
    this.slider(ctx, x + 50, y + 100, w - 100, 'Music', 'musicVol', 'musicMute');
    this.slider(ctx, x + 50, y + 162, w - 100, 'Sound', 'soundVol', 'soundMute');
    this.gfxButton(ctx, x + 50, y + 222, w - 100, 48, true);
    if (Fullscreen.can) this.button(ctx, x + 50, y + 318, w - 100, 48, Fullscreen.on ? 'Exit fullscreen' : 'Fullscreen', () => Fullscreen.toggle(), { color: '#2a3166', size: 18 });
    this.button(ctx, x + 50, y + h - 70, 170, 50, 'CREDITS', () => { game.settingsOpen = false; game.creditsOpen = true; }, { color: '#2a3166', size: 20 });
    this.button(ctx, x + w - 220, y + h - 70, 170, 50, 'DONE', () => { game.settingsOpen = false; }, { color: '#00c853', size: 22 });
  },

  // Credits (from Settings): who made the game and the free assets it uses (the full list: assets/CREDITS.md).
  CREDITS: [
    ['A game by', STUDIO],
    ['Music', `${STUDIO} (made with Suno)`],
    ['Sound effects', 'Kenney (kenney.nl), rubberduck and Cough-E (OpenGameArt): CC0'],
    ['Textures', 'Poly Haven (polyhaven.com): CC0'],
    ['Menu art', 'Kenney (kenney.nl): CC0'],
    ['Font', 'Bungee by David Jonathan Ross: SIL Open Font License'],
    ['Built with', 'three.js and meshoptimizer (MIT licence)'],
  ],
  drawCredits(ctx, game) {
    const back = () => { game.creditsOpen = false; game.settingsOpen = true; };
    this.dim(ctx, 0.6);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: back }); // a tap outside goes back
    const w = 640, h = 570, x = W / 2 - w / 2, y = H / 2 - h / 2;
    this.panel(ctx, x, y, w, h);
    this.buttons.push({ x, y, w, h, onClick: () => {} });
    this.title(ctx, 'CREDITS', y + 52, 40);
    this.title(ctx, GAME_TITLE, y + 104, 26, W / 2, 'center', '#ffcc33');
    ctx.save(); ctx.textAlign = 'center';
    this.CREDITS.forEach(([role, who], i) => {
      const ry = y + 150 + i * 46;
      ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = '#8f9bd8'; ctx.fillText(role.toUpperCase(), W / 2, ry);
      ctx.font = '16px system-ui, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.fillText(who, W / 2, ry + 19, w - 60);
    });
    ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#b8c0e8'; ctx.fillText(COPYRIGHT, W / 2, y + h - 92);
    ctx.restore();
    this.button(ctx, W / 2 - 90, y + h - 70, 180, 50, '◀ BACK', back, { color: '#2a3166', size: 22 });
  },
  // The Graphics setting (Render3D.GFX): each press steps Auto -> High -> Low -> Battery Saver. With note: a line
  // under it saying what the current one does.
  GFX_NOTES: {
    auto: () => Render3D.isPhone() ? 'Lighter on this phone; menus at 30 fps to save battery' : 'Full quality on this screen',
    high: () => 'Full quality, even on a phone (uses the most battery)',
    low: () => 'Fewer pixels and softer shadows: for older or slower devices',
    saver: () => '30 fps and fewer pixels: a cooler phone, a longer battery',
  },
  gfxButton(ctx, x, y, w, h, note) {
    this.button(ctx, x, y, w, h, `Graphics: ${Render3D.gfxName()}`, () => Render3D.nextGfx(), { color: '#6a1b9a', size: 18 });
    if (!note) return;
    ctx.save();
    ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#b8c0e8'; ctx.textAlign = 'center';
    ctx.fillText(this.GFX_NOTES[Render3D.gfx()](), x + w / 2, y + h + 22);
    ctx.restore();
  },

  // ---------- Versus: the arena screen ----------
  // Over the live demo, which shows the highlighted arena (game.updateDemo): the arena cards on the left (every cup
  // arena but the bosses, then RANDOM), the rules on the right (free for all or 2v2, lives, the bots on empty walls,
  // round wins for the set), who's playing with whom under them, and FIGHT.
  ARENA_COLS: 4,
  drawArena(ctx, game) {
    const sd = Save.data, P = sd.party, list = VERSUS_ARENAS(), ex = SCREEN.ex, t = this.time, C = this.ARENA_COLS;
    const hs = game.coopHumans || [], team = P.rule === '2v2', set = game.set && !game.set.over ? game.set : null;
    // shade the left and right so the cards and rules read over the arena
    const sh = ctx.createLinearGradient(-ex, 0, W + ex, 0);
    sh.addColorStop(0, 'rgba(8,10,28,0.82)'); sh.addColorStop(0.42, 'rgba(8,10,28,0.35)');
    sh.addColorStop(0.62, 'rgba(8,10,28,0.35)'); sh.addColorStop(1, 'rgba(8,10,28,0.85)');
    ctx.fillStyle = sh; ctx.fillRect(-ex, 0, W + 2 * ex, H);

    // the header
    ctx.save(); ctx.fillStyle = '#10142e'; this.skewBox(ctx, W / 2 - 200, 14, 400, 56, 16); ctx.fill();
    ctx.fillStyle = '#8b3ff7'; this.skewBox(ctx, W / 2 - 200, 66, 400, 5, 2); ctx.fill(); ctx.restore();
    this.title(ctx, 'VERSUS', 43, 34, W / 2, 'center', '#ffcc33');
    this.hint(ctx, set ? `Round ${set.round + 1}: same players, pick the next arena` : 'Pick an arena and the rules', 92);
    this.button(ctx, 20 - ex, 18, 120, 44, '◀ BACK', () => game.toSelect('versus'), { color: '#2a3166', size: 18 });

    // the arena cards
    const cw = 133, ch = 74, gap = 8, sk = 7, gx = 44 - ex * 0.5, gy = 124, cur = P.arena < 0 ? list.length : P.arena;
    [...list, null].forEach((s, k) => {
      const x = gx + (k % C) * (cw + gap), y = gy + Math.floor(k / C) * (ch + gap), on = k === cur, th = s && THEMES[s.theme];
      this.buttons.push({ x, y, w: cw, h: ch, label: s ? s.name : 'Random', onClick: () => { if (on) game.startVersus(); else game.arenaMove(k - cur); } });
      ctx.save();
      this.skewBox(ctx, x, y, cw, ch, sk);
      const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
      if (s) { g.addColorStop(0, th.accent); g.addColorStop(0.55, th.rim); g.addColorStop(1, s.neon ? '#05060c' : th.floor); }
      else { g.addColorStop(0, '#ff5d8f'); g.addColorStop(0.5, '#8b3ff7'); g.addColorStop(1, '#3d5afe'); }
      ctx.globalAlpha = on ? 1 : 0.62; ctx.fillStyle = g; ctx.fill();
      ctx.clip();
      const pic = s && this.arenaPic(s); // (its picture, once loaded: the gradient shows till then)
      if (pic) {
        ctx.globalAlpha = 1;
        ctx.drawImage(pic, x - sk, y + (ch - (cw + 2 * sk) * pic.height / pic.width) / 2, cw + 2 * sk, (cw + 2 * sk) * pic.height / pic.width);
        if (!on) { ctx.fillStyle = 'rgba(8,10,28,0.38)'; ctx.fillRect(x - sk, y, cw + 2 * sk, ch); } // (the others dimmed a little)
      }
      ctx.globalAlpha = 0.28; ctx.fillStyle = '#000000'; ctx.fillRect(x - sk, y + ch - 26, cw + 2 * sk, 26); // (under the name)
      ctx.globalAlpha = 1;
      if (!s) { ctx.font = '36px Bungee, system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', x + cw / 2, y + 26); }
      ctx.restore();
      this.skewBox(ctx, x, y, cw, ch, sk);
      ctx.lineWidth = on ? 5 : 2; ctx.strokeStyle = on ? (Math.floor(t * 3) % 2 ? '#ffffff' : '#ffcc33') : 'rgba(255,255,255,0.25)'; ctx.stroke();
      ctx.font = `${on ? 14 : 13}px Bungee, system-ui, sans-serif`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(s ? s.short.toUpperCase() : 'RANDOM', x + 10, y + ch - 13, cw - 18);
    });
    // the highlighted arena: its name and what's special about it
    const sel = list[P.arena], iy = gy + Math.ceil((list.length + 1) / C) * (ch + gap) + 10, iw = C * cw + (C - 1) * gap;
    ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = '#10142e'; this.skewBox(ctx, gx, iy, iw, 112, 8); ctx.fill(); ctx.restore();
    this.title(ctx, sel ? sel.name.toUpperCase() : 'RANDOM ARENA', iy + 34, 28, gx + 22, 'left', sel ? THEMES[sel.theme].accent : '#ffcc33');
    this.wrapText(ctx, sel ? sel.tip || '' : 'A different arena every round', gx + 22, iy + 66, iw - 44, 19, '15px system-ui, sans-serif', 'rgba(255,255,255,0.85)', 2);

    // the rules: a row each, its choices as segments (click one, or press its key to step through them)
    const rx = W - 420 + ex * 0.5, rw = 380;
    let ry = 124;
    const row = (label, key, opts, val, set1) => {
      ctx.font = 'italic 900 16px system-ui, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, rx, ry + 10);
      this.keycap(ctx, key, rx + rw - 30, ry - 4, 30, 26);
      const sw = (rw - (opts.length - 1) * 6) / opts.length;
      opts.forEach(([v, text, off], j) => {
        const x = rx + j * (sw + 6), y = ry + 28, on = v === val;
        if (off) { ctx.fillStyle = 'rgba(40,44,70,0.6)'; this.skewBox(ctx, x, y, sw, 40, 6); ctx.fill(); }
        else this.button(ctx, x, y, sw, 40, '', () => { set1(v); Save.write(); Sound.click(); }, { color: on ? '#8b3ff7' : '#262c5a', size: 15 });
        if (on) { this.skewBox(ctx, x, y, sw, 40, 6); ctx.lineWidth = 3; ctx.strokeStyle = '#ffcc33'; ctx.stroke(); }
        ctx.font = `bold ${text.length > 8 ? 13 : 15}px system-ui, sans-serif`; ctx.fillStyle = off ? 'rgba(255,255,255,0.3)' : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, x + sw / 2, y + 21, sw - 8);
      });
      ry += 84;
    };
    ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = '#10142e'; this.skewBox(ctx, rx - 20, 108, rw + 40, 4 * 84 + 14, 8); ctx.fill(); ctx.restore();
    row('MODE', 'M', [['ffa', 'FREE FOR ALL'], ['2v2', '2 VS 2']], P.rule, v => { P.rule = v; if (v === '2v2' && P.bots < 0) P.bots = 0; });
    row(team ? 'LIVES PER TEAM (SHARED)' : 'LIVES EACH', 'L', PARTY.lives.map(v => [v, String(v)]), P.lives, v => { P.lives = v; });
    // (the bots on the empty walls; their level sets the bolts' speed too)
    row('BOT DIFFICULTY', 'B', [[-1, 'NONE', team], ...AI_LEVELS.map((l, k) => [k, l.name.toUpperCase()])], P.bots, v => { P.bots = v; });
    row('ROUNDS', 'W', PARTY.wins.map(v => [v, v === 1 ? 'ONE' : `FIRST TO ${v}`]), P.wins, v => { P.wins = v; });

    // who plays where: everyone's tag and bot, in teams for 2v2, the bots (or plain walls) filling the rest
    const py = ry + 6, slots = [0, 1, 2, 3].map(j => hs[j] ? { j, h: hs[j] } : { j });
    const groups = !team && hs.length === 2 ? [[slots[0], slots[1]]] : [slots.slice(0, 2), slots.slice(2)];
    ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = '#10142e'; this.skewBox(ctx, rx - 20, py - 8, rw + 40, 118, 8); ctx.fill(); ctx.restore();
    let lx = rx;
    groups.forEach((g, n) => {
      if (team) { ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = TEAMS[n].color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(TEAMS[n].name, lx, py + 8); }
      g.forEach((s, k) => {
        const y = py + 22 + k * 40, c = s.h && CHARACTERS.find(q => q.id === s.h.id), Pc = this.COOP[s.j];
        ctx.fillStyle = s.h ? Pc.color : '#3a3f55'; this.skewBox(ctx, lx, y, 42, 26, 5); ctx.fill();
        ctx.font = 'italic 900 13px system-ui, sans-serif'; ctx.fillStyle = '#10142e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(s.h ? Pc.tag : 'BOT', lx + 21, y + 14);
        ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = s.h ? '#ffffff' : 'rgba(255,255,255,0.5)'; ctx.textAlign = 'left';
        ctx.fillText(s.h ? c.name : game.partyBotsOff() ? 'plain wall' : AI_LEVELS[Math.max(0, P.bots)].name + ' bot', lx + 50, y + 14, (team ? rw / 2 : rw) - 60);
      });
      lx += rw / 2;
    });
    if (!team && hs.length === 2) { // face to face, and the side walls
      ctx.font = 'italic 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('Face to face: P2 on the far wall', rx + rw / 2, py + 34, rw / 2);
      ctx.fillText(game.partyBotsOff() ? 'Side walls sealed: a duel' : `+ 2 ${AI_LEVELS[Math.max(0, P.bots)].name} bots on the sides`, rx + rw / 2, py + 56, rw / 2);
    }

    // FIGHT
    ctx.save(); ctx.shadowColor = '#7CFC9A'; ctx.shadowBlur = 10 + Math.sin(t * 5) * 6;
    this.button(ctx, rx, H - 92, rw, 64, set ? `ROUND ${set.round + 1}: FIGHT!` : 'FIGHT!', () => game.startVersus(), { color: '#14b85a', size: 28 });
    ctx.restore();
    this.keyHint(ctx, '← → ↑ ↓ arena  ·  M L B W rules  ·  ENTER fight  ·  ESC back', H - 14, gx, 'left');
  },

  // Testing only (remove before release): tap to jump to any stage, the vault or the neon arena, or get coins.
  drawTestMenu(ctx, game) {
    this.dim(ctx, 0.7);
    this.buttons.push({ x: 0, y: 0, w: W, h: H, onClick: () => {} }); // taps outside the panel do nothing
    ctx.fillStyle = '#1b2150';
    roundRect(ctx, W / 2 - 400, 110, 800, 500, 20);
    ctx.fill();
    this.title(ctx, 'TEST MENU', 165, 44);
    const go = f => () => { game.testMenu = false; f(); };
    STAGES.forEach((s, k) => {
      const x = W / 2 - 370 + (k % 5) * 150, y = 215 + Math.floor(k / 5) * 100;
      this.button(ctx, x, y, 135, 84, '', go(() => game.jumpToStage(k)), { color: s.boss ? '#c62828' : '#2a3166' });
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText(k + 1, x + 67, y + 30);
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(s.boss ? s.name.replace('The ', '') : s.short, x + 67, y + 62);
    });
    this.button(ctx, W / 2 - 370, 425, 230, 60, 'GOLD VAULT', go(() => game.startVault(true)), { color: '#b8860b', size: 20 });
    this.button(ctx, W / 2 - 115, 425, 110, 60, 'NEON', go(() => game.startNeon()), { color: '#0b2a3a', size: 18 });
    this.button(ctx, W / 2 + 5, 425, 110, 60, '1V1 DUEL', go(() => game.startDuel()), { color: '#1565c0', size: 16 });
    this.button(ctx, W / 2 + 140, 425, 230, 60, '+1000 COINS', () => { Save.data.coins += 1000; Save.write(); this.say('+1000 coins'); },
      { color: '#f59e0b', size: 20 });
    this.button(ctx, W / 2 - 370, 525, 230, 56, 'UNLOCK ALL BOTS', () => {
      Save.data.unlocked = CHARACTERS.map(c => c.id); Save.write(); this.say('Every bot unlocked');
    }, { color: '#7a1f3a', size: 18 });
    this.button(ctx, W / 2 + 140, 525, 230, 56, 'LOCK BOTS', () => { // back to the starter bots, for testing unlocks
      const sd = Save.data;
      sd.unlocked = Save.defaults().unlocked;
      if (!sd.unlocked.includes(sd.selected)) sd.selected = sd.unlocked[0];
      Save.write(); this.say('Bots locked: starters only');
    }, { color: '#3a3f55', size: 18 });
    this.button(ctx, W / 2 - 115, 495, 230, 26, 'CAMERA TEST', go(() => game.startCamTest()), { color: '#6a1b9a', size: 14 });
    this.button(ctx, W / 2 - 100, 525, 200, 56, 'CLOSE', () => { game.testMenu = false; }, { color: '#00c853', size: 22 });
    this.button(ctx, W / 2 - 370, 585, 740, 22, 'BONUS STAGE TEST: a cup that just found Rustbeard\'s map (1st on stages 1-5, the Gold Vault next)', go(() => {
      if (!Save.data.cup) game.startCup();
      const c = Save.data.cup;
      c.stage = 5; c.places = [1, 1, 1, 1, 1]; c.vaultNext = true; c.vaultWon = false;
      Save.write(); game.mode = 'cup'; game.state = 'cup';
    }), { color: '#b8407a', size: 13 });
  },

  // ---------- bot select (arcade fighter style) ----------


  // The local players' colors (P1 gold like the solo cursor, P2 the blue team's cyan, P3 pink, P4 green).
  COOP: [
    { name: 'PLAYER 1', tag: 'P1', color: '#ffcc33' },
    { name: 'PLAYER 2', tag: 'P2', color: '#4cc9f0' },
    { name: 'PLAYER 3', tag: 'P3', color: '#ff6fa8' },
    { name: 'PLAYER 4', tag: 'P4', color: '#7CFC9A' },
  ],
  // What a co-op device presses on the select screen.
  devKeys(dev) {
    if (CONTROLS[dev].pad !== undefined) return { move: 'STICK', ready: 'A', leave: 'B leave' };
    return dev === 'kb1' ? { move: 'W A S D', ready: 'E' } : { move: '← → ↑ ↓', ready: 'ENTER' };
  },

  // Local co-op bot select, in the one-player screen's arcade style: everyone picks at once on the same roster (8 a
  // row), with a cursor frame and corner tag per player in their colour (P1 gold, P2 blue, P3 pink, P4 green).
  // A card per player across the top (the Blue Team's two on the left, the Red Team's on the right), each showing
  // their device, bot, ability and READY state.
  drawSelectCoop(ctx, game) {
    const sd = Save.data, s = game.coopSel, P = this.COOP, sl = s.slots, n = sl.length, t = this.time;
    const chOf = j => sl[j] ? CHARACTERS[sl[j].cur] : null;
    const colOf = j => { const c = chOf(j); return c ? (hiddenBot(c) ? '#8a93a8' : c.color) : '#3a3f55'; };
    this.coopShown = this.coopShown || []; this.coopAt = this.coopAt || [];
    const ease = j => { // each player's new pick slides in
      const cur = sl[j] ? sl[j].cur : -1;
      if (this.coopShown[j] !== cur) { this.coopShown[j] = cur; this.coopAt[j] = t; }
      const k = clamp((t - (this.coopAt[j] || 0)) / 0.25, 0, 1); return 1 - (1 - k) * (1 - k);
    };
    this.selBackdrop(ctx, [colOf(0), colOf(2)]);

    // the header: the mode, and who plays with whom
    ctx.save();
    ctx.fillStyle = '#10142e'; this.skewBox(ctx, W / 2 - 230, 14, 460, 56, 16); ctx.fill();
    ctx.fillStyle = P[0].color; this.skewBox(ctx, W / 2 - 230, 66, 230, 5, 2); ctx.fill();
    ctx.fillStyle = P[2].color; this.skewBox(ctx, W / 2, 66, 230, 5, 2); ctx.fill();
    ctx.restore();
    this.title(ctx, 'VERSUS', 43, 34, W / 2, 'center', '#ffcc33');
    this.hint(ctx, '2 to 4 players: join, pick a bot and ready up. The arena and rules come next', 88);
    if (sl.some(x => x.dev === 'kb1') && sl.some(x => x.dev === 'kb2')) { // two on one keyboard
      ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,204,51,0.8)'; ctx.textAlign = 'center';
      ctx.fillText('Two on one keyboard: some keyboards miss keys when many are held. Controllers work best.', W / 2, 104);
    }

    // a card per player (up to four)
    const cw = (W - 40 - 3 * 16) / 4;
    for (let j = 0; j < 4; j++) this.coopCard(ctx, game, j, 20 + j * (cw + 16), 116, cw, 354, ease(j));

    // the roster, with every player's cursor on it
    const C = this.SEL_COLS, tw = 100, th = 92, gap = 8, sk = 9, gw = C * tw + (C - 1) * gap, gx = (W - gw) / 2 + 4, gy = 496; // (as drawSelect's)
    CHARACTERS.forEach((ch, k) => {
      const x = gx + (k % C) * (tw + gap), y = gy + Math.floor(k / C) * (th + gap);
      const on = sl.map((_, j) => j).filter(j => sl[j].cur === k);
      this.buttons.push({ x: x - sk, y, w: tw + 2 * sk, h: th, onClick: () => { if (sl[0].cur === k) game.coopReady(0); else if (!sl[0].ready) sl[0].cur = k; } });
      this.rosterTile(ctx, ch, x, y, tw, th, sk);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.stroke();
      on.forEach((j, m) => { // a frame per player on it (the first innermost), blinking until they're ready
        const g = m * 5;
        this.skewBox(ctx, x - g, y - g, tw + 2 * g, th + 2 * g, sk);
        ctx.lineWidth = 5; ctx.strokeStyle = !sl[j].ready && Math.floor(t * 4) % 2 ? '#ffffff' : P[j].color; ctx.stroke();
      });
      on.forEach(j => { // P1 top left, P2 top right, P3 bottom left, P4 bottom right
        const bx = j % 2 ? x + tw - 34 : x - 6, by = j < 2 ? y - 14 : y + th - 8;
        ctx.fillStyle = P[j].color; this.skewBox(ctx, bx, by, 40, 22, 5); ctx.fill();
        ctx.fillStyle = '#10142e'; ctx.font = 'italic 900 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((sl[j].ready ? '✓' : '') + (j + 1) + 'P', bx + 20, by + 11);
      });
    });

    // where things stand, and the way back
    const nReady = sl.filter(x => x.ready).length, all = n >= 2 && nReady === n;
    const waiting = sl.map((x, j) => x.ready ? null : P[j].tag).filter(Boolean);
    const joinKeys = [game.coopSlot('kb1') < 0 && 'E', game.coopSlot('kb2') < 0 && 'ENTER'].filter(Boolean).join(', ');
    const wait = all ? 'GET READY TO RUMBLE!' : n < 2 ? `Player 2: press ${joinKeys ? joinKeys + ' or ' : ''}A on a controller to join`
      : nReady ? `Waiting for ${waiting.join(', ')}...` : 'Everyone: pick a bot and press READY';
    ctx.font = all ? 'italic 900 20px system-ui, sans-serif' : 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = all ? '#7CFC9A' : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(wait + (all ? '' : '   ·   ESC back'), W / 2, H - 13, gw + 60);
    this.button(ctx, 20 - SCREEN.ex, 18, 120, 44, '◀ BACK', () => { game.coopSel = null; game.toTitle(); }, { color: '#2a3166', size: 18 });
  },

  // Three or four players: player j's card (x, y, w × h): their tag and team, their bot's picture, name and ability,
  // their device and READY. Empty: how to join (the Red Team's: a bot plays any wall nobody joins for).
  coopCard(ctx, game, j, x, y, w, h, ease) {
    const sd = Save.data, s = game.coopSel, sl = s.slots[j], P = this.COOP[j], cx = x + w / 2, t = this.time;
    const team = sd.party.rule === '2v2' ? (j < 2 ? TEAMS[0] : TEAMS[1]) : { name: '' }; // (the team, when the rules last picked were 2v2)
    ctx.save();
    ctx.globalAlpha = sl ? 0.9 : 0.55; ctx.fillStyle = '#121633'; this.skewBox(ctx, x, y, w, h, 8); ctx.fill();
    ctx.globalAlpha = 1; ctx.lineWidth = sl && sl.ready ? 4 : 2; ctx.strokeStyle = P.color;
    if (!sl) ctx.setLineDash([10, 8]);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.clip();
    ctx.globalAlpha = sl ? 1 : 0.4; ctx.fillStyle = P.color; ctx.fillRect(x - 10, y, w + 20, 34); // the tag strip
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#10142e'; ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 20px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(P.tag, x + 18, y + 18);
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(team.name, x + w - 14, y + 18);
    if (!sl) {
      ctx.restore();
      ctx.save(); ctx.globalAlpha = s.slots.length === j ? 0.75 + Math.sin(t * 5) * 0.25 : 0.5;
      this.title(ctx, 'PRESS TO JOIN', y + 110, 22, cx, 'center', '#ffffff');
      ctx.restore();
      const rows = [];
      if (game.coopSlot('kb1') < 0) rows.push(['E', 'W A S D side']);
      if (game.coopSlot('kb2') < 0) rows.push(['ENTER', 'arrows side']);
      rows.push(['A', 'a controller']);
      rows.forEach(([k, what], r) => {
        const ry = y + 150 + r * 44, kw = k.length > 2 ? 74 : 38;
        this.keycap(ctx, k, x + 30, ry, kw, 32);
        ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(what, x + 30 + kw + 10, ry + 16, w - kw - 60);
      });
      if (s.slots.length === j) this.joinButton(ctx, game, x + 24, y + 150 + rows.length * 44 + 6, w - 48, 44); // (the next free card only)
      if (j >= 2) { ctx.font = 'italic 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.textAlign = 'center'; ctx.fillText('Nobody here: a bot, or plain wall', cx, y + h - 22); }
      return;
    }
    const c = CHARACTERS[sl.cur], owned = sd.unlocked.includes(c.id), secret = hiddenBot(c), ab = ABILITIES[c.ability], keys = this.devKeys(sl.dev);
    // its picture, sliding in, behind the rest
    ctx.globalAlpha = ease;
    if (secret) this.title(ctx, '?', y + 120, 120, cx, 'center', '#3a3f55');
    else {
      const art = this.robotArt(c.id, 'splash'), hp = !art && Render3D.ok && Render3D.heroPic && Render3D.heroPic(c.id), sz = 250, oy = y + 30 + 10 * (1 - ease);
      if (!owned) ctx.filter = 'brightness(0.25) saturate(0)';
      if (art) { const ah = 330, aw = ah * art.naturalWidth / art.naturalHeight; ctx.drawImage(art, cx - aw / 2, oy - 10, aw, ah); }
      else if (hp) ctx.drawImage(owned ? hp.pic : hp.dark, cx - sz / 2, oy, sz, sz);
      ctx.filter = 'none';
      if (!owned) this.lock(ctx, cx, y + 140, 34);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // name, ability, device
    const ny = y + 262;
    ctx.save(); ctx.fillStyle = 'rgba(10,12,28,0.8)'; this.skewBox(ctx, x + 6, ny - 26, w - 12, 50, 6); ctx.fill(); ctx.restore();
    this.title(ctx, secret ? '???' : c.name.toUpperCase(), ny - 6, 26, x + 22, 'left', owned ? '#ffffff' : '#8a93a8');
    ctx.font = 'italic 900 12px system-ui, sans-serif'; ctx.fillStyle = secret ? '#8a93a8' : ab.color; ctx.textAlign = 'left';
    ctx.fillText(secret ? 'A secret bot' : owned ? ab.name.toUpperCase() : unlockText(c, sd), x + 22, ny + 15, w - 44);
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = P.color; ctx.textAlign = 'right';
    ctx.fillText(CONTROLS[sl.dev].short || CONTROLS[sl.dev].name, x + w - 18, ny - 6);
    this.readyButton(ctx, game, j, x + 16, y + h - 64, w - 32, 50, owned, keys);
  },

  // A click or tap to join: the next player takes whichever side of the keyboard is free (arrows first), so a mouse
  // works as well as pressing the join key. Gone once both keyboard sides are taken (controllers join with A).
  joinButton(ctx, game, x, y, w, h) {
    const dev = ['kb2', 'kb1'].find(d => game.coopSlot(d) < 0);
    if (!dev) return;
    this.button(ctx, x, y, w, h, `+ JOIN ON ${CONTROLS[dev].short}`, () => game.coopAct(dev), { color: '#00c853', size: Math.round(h * 0.36) });
  },

  // A co-op player's READY: a big stamp in their colour once locked in (click it to change), else a button.
  readyButton(ctx, game, j, x, y, w, h, owned, keys) {
    const sl = game.coopSel.slots[j], P = this.COOP[j];
    if (sl.ready) {
      ctx.fillStyle = P.color; this.skewBox(ctx, x, y, w, h, 8); ctx.fill();
      ctx.fillStyle = '#10142e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `italic 900 ${Math.round(h * 0.44)}px system-ui, sans-serif`; ctx.fillText('READY!', x + w / 2, y + h * 0.42);
      ctx.font = 'bold 11px system-ui, sans-serif'; ctx.fillText(`${keys.ready} to change`, x + w / 2, y + h * 0.8);
      this.buttons.push({ x, y, w, h, onClick: () => game.coopReady(j) });
    } else this.button(ctx, x, y, w, h, owned ? `READY  (${keys.ready})` : 'LOCKED', () => game.coopReady(j), { color: owned ? '#00c853' : '#4b5170', size: Math.round(h * 0.34) });
  },

  // Word-wrapped text from (x, y) down, at most `max` lines (the last one cut short with ...).
  wrapText(ctx, text, x, y, w, lh, font, color, max = 9) {
    ctx.font = font;
    ctx.fillStyle = color;
    const lines = [];
    for (const word of text.split(' ')) {
      const t = lines.length ? lines[lines.length - 1] + ' ' + word : word;
      if (lines.length && ctx.measureText(t).width > w) lines.push(word); else if (lines.length) lines[lines.length - 1] = t; else lines.push(word);
    }
    if (lines.length > max) { lines.length = max; lines[max - 1] += '...'; }
    lines.forEach((l, n) => ctx.fillText(l, x, y + n * lh));
    return lines.length;
  },

  // ---------- bot select (one player): laid out like an arcade fighting game's ----------
  // The highlighted bot big on the left (its anime art, ROBOT_ART, or a 3D picture of it till then), its name in big
  // slanted letters, a card on the right with its ability, stats and your sled, and the roster along the bottom: a
  // grid of slanted portrait boxes, 7 a row, with RANDOM last. Behind it all: stripes and a chain-link fence lit in
  // the bot's colour. game.cursor: the box picked (CHARACTERS.length: RANDOM).
  SEL_COLS: 8,
  artImgs: {},
  // A bot's anime art (kind 'splash' or 'icon'), once loaded; null if it has none (or it's still loading).
  robotArt(id, kind) {
    if (!ROBOT_ART.includes(id)) return null;
    const key = id + '_' + kind;
    let im = this.artImgs[key];
    if (!im) { im = this.artImgs[key] = new Image(); im.src = `assets/art/${key}.png`; }
    return im.complete && im.naturalWidth ? im : null;
  },
  // A slanted box (a parallelogram leaning right), as a path.
  skewBox(ctx, x, y, w, h, sk) {
    ctx.beginPath();
    ctx.moveTo(x + sk, y); ctx.lineTo(x + w + sk, y); ctx.lineTo(x + w - sk, y + h); ctx.lineTo(x - sk, y + h); ctx.closePath();
  },
  // The bot selects' backdrop: a dark wash, each side's bot colour glowing behind its hero (cols: one colour, the
  // left; two: left and right), sliding stripes, a chain-link fence, a slash of colour behind each hero.
  selBackdrop(ctx, cols) {
    const L = -SCREEN.ex, FW = W + 2 * SCREEN.ex, t = this.time, two = cols.length > 1;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d1028'); bg.addColorStop(1, '#1d1030');
    ctx.fillStyle = bg; ctx.fillRect(L, 0, FW, H);
    cols.forEach((col, k) => {
      const gx = k ? W - 300 : 300, glow = ctx.createRadialGradient(gx, 380, 40, gx, 380, two ? 520 : 620);
      glow.addColorStop(0, col + '66'); glow.addColorStop(1, col + '00');
      ctx.fillStyle = glow; ctx.fillRect(L, 0, FW, H);
    });
    ctx.save();
    ctx.globalAlpha = 0.07; ctx.fillStyle = cols[0];
    const off = (t * 40) % 70;
    for (let x = L - 300; x < W + SCREEN.ex + 300; x += 70) {
      ctx.beginPath(); ctx.moveTo(x + off, 0); ctx.lineTo(x + off + 32, 0); ctx.lineTo(x + off + 32 - 250, H); ctx.lineTo(x + off - 250, H); ctx.fill();
    }
    ctx.globalAlpha = 0.13; ctx.lineWidth = 2; // the fence: diamonds, fading out where the heroes stand
    const fence = ctx.createLinearGradient(two ? 0 : 380, 0, W + SCREEN.ex, 0);
    if (two) { fence.addColorStop(0.2, 'rgba(216,222,255,0)'); fence.addColorStop(0.5, 'rgba(216,222,255,1)'); fence.addColorStop(0.8, 'rgba(216,222,255,0)'); }
    else { fence.addColorStop(0, 'rgba(216,222,255,0)'); fence.addColorStop(0.35, 'rgba(216,222,255,1)'); }
    ctx.strokeStyle = fence;
    for (let d = -H; d < FW + H; d += 46) {
      ctx.beginPath(); ctx.moveTo(L + d, 0); ctx.lineTo(L + d + H, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(L + d, 0); ctx.lineTo(L + d - H, H); ctx.stroke();
    }
    ctx.restore();
    cols.forEach((col, k) => { // a slash of colour behind each hero (the right one mirrored)
      ctx.save();
      if (k) { ctx.translate(W, 0); ctx.scale(-1, 1); }
      ctx.globalAlpha = 0.5; ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(L, 520); ctx.lineTo(620, 250); ctx.lineTo(660, 290); ctx.lineTo(L, 600); ctx.fill();
      ctx.restore();
    });
  },
  // One box of the bot selects' roster (ch: a CHARACTERS entry, or null for RANDOM), a slanted box at x, y, tw × th:
  // its bot's headshot (its anime icon, or the 3D portrait) on its colour, its name strip; locked: dark with a lock.
  // Leaves the box's outline as the current path (for the caller's frame).
  rosterTile(ctx, ch, x, y, tw, th, sk) {
    const sd = Save.data, has = ch && sd.unlocked.includes(ch.id), hid = ch && hiddenBot(ch), bc = ch ? (hid ? '#4b5170' : ch.color) : '#ff8a1a';
    ctx.save();
    this.skewBox(ctx, x, y, tw, th, sk);
    const tg = ctx.createLinearGradient(0, y, 0, y + th);
    tg.addColorStop(0, ch ? (has ? bc : '#2a2e44') : '#ffb347'); tg.addColorStop(1, ch ? (has ? '#1a1d3a' : '#15172a') : '#d9480f');
    ctx.fillStyle = tg; ctx.fill();
    ctx.clip();
    if (!ch) this.title(ctx, '?', y + 40, 52, x + tw / 2, 'center', '#ffffff'); // RANDOM
    else if (hid) this.title(ctx, '?', y + 42, 48, x + tw / 2, 'center', '#3a3f55');
    else {
      const icon = this.robotArt(ch.id, 'icon'), pt = Render3D.look && Render3D.look(ch.id);
      if (icon) { if (!has) ctx.filter = 'brightness(0.25) saturate(0)'; ctx.drawImage(icon, x - sk, y - 4, tw + 2 * sk, tw + 2 * sk); ctx.filter = 'none'; }
      else if (pt) ctx.drawImage(has ? pt.head : pt.headDark, x + tw / 2 - 52, y - 10, 104, 104);
      else drawBot(ctx, x + tw / 2, y + 48, 26, has ? ch.color : LOCKED_GREY, x + tw / 2, y + 160, ch.id);
    }
    ctx.fillStyle = 'rgba(10,12,28,0.78)'; ctx.fillRect(x - sk, y + th - 22, tw + 2 * sk, 22); // its name strip
    ctx.restore();
    ctx.font = 'italic 900 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = ch && !has ? 'rgba(255,255,255,0.5)' : '#ffffff';
    ctx.fillText(!ch ? 'RANDOM' : hid ? '???' : ch.name.toUpperCase(), x + tw / 2 - 4, y + th - 11, tw - 8);
    if (ch && !has && !hid) this.lock(ctx, x + tw / 2 + 2, y + 36, 15);
    this.skewBox(ctx, x, y, tw, th, sk);
  },
  // A bot select's big hero picture, centred on x: its anime art (ROBOT_ART), or a 3D picture of it till then.
  // ch: a CHARACTERS entry, 'random', or null (an empty seat: nothing). ease: 0..1 as it slides in (from its own
  // side); mirror: on the right, facing left. s: its size (1: as big as the one-player screen's).
  drawHero(ctx, ch, x, owned, ease, mirror, s = 1, live = false) {
    if (!ch) return;
    ctx.save();
    ctx.globalAlpha = ease;
    const hx = (mirror ? 70 : -70) * (1 - ease);
    ctx.translate(x + hx, 0);
    if (mirror) ctx.scale(-1, 1);
    if (ch === 'random' || hiddenBot(ch)) {
      if (mirror) ctx.scale(-1, 1); // (a ? reads the right way round)
      this.title(ctx, '?', 400, 320 * s, 0, 'center', ch === 'random' ? '#ff8a1a' : '#3a3f55');
    } else {
      const art = this.robotArt(ch.id, 'splash');
      if (art) { // tall art: as high as the screen, standing on the grid's level
        const h = 700 * s, w = h * art.naturalWidth / art.naturalHeight;
        if (!owned) ctx.filter = 'brightness(0.25) saturate(0)';
        ctx.drawImage(art, -w / 2, H - h, w, h);
        ctx.filter = 'none';
      } else {
        // live: the one-player select's bot moves (Render3D.heroLive: its face, parts and effects); else a still picture
        const lv = live && owned && Render3D.ok && Render3D.heroLive && Render3D.heroLive(ch.id, this.time);
        const hp = !lv && Render3D.ok && Render3D.heroPic && Render3D.heroPic(ch.id), z = 590 * s;
        const y = 66 + (1 - s) * 260 + ({ nugget: 74, spinner: 50, haru: 34, rustbeard: 62 }[ch.id] || 0) * s; // (the tall ones stand lower: clear of their name and tagline)
        if (lv) ctx.drawImage(lv, -310 * s, y, z, z);
        else if (hp) ctx.drawImage(owned ? hp.pic : hp.dark, -310 * s, y, z, z);
        else drawBot(ctx, 0, 400, 150 * s, owned ? ch.color : LOCKED_GREY, 0, 900, ch.id);
      }
      if (!owned) this.lock(ctx, 0, 360, 70 * s);
    }
    ctx.restore();
  },
  drawSelect(ctx, game) {
    if (game.coopSel) return this.drawSelectCoop(ctx, game);
    const sd = Save.data, n = CHARACTERS.length, rnd = game.cursor >= n, c = rnd ? null : CHARACTERS[game.cursor];
    const owned = !rnd && sd.unlocked.includes(c.id), secret = !rnd && hiddenBot(c), col = rnd ? '#ff8a1a' : secret ? '#8a93a8' : c.color;
    const L = -SCREEN.ex, FW = W + 2 * SCREEN.ex, t = this.time;
    if (this.selShown !== game.cursor) { this.selShown = game.cursor; this.selAt = t; } // (the new pick slides in)
    const k = clamp((t - (this.selAt || 0)) / 0.25, 0, 1), ease = 1 - (1 - k) * (1 - k);

    this.selBackdrop(ctx, [col]);
    // the hero: its art (or a 3D picture of it) sliding in from the left
    this.drawHero(ctx, rnd ? 'random' : c, 300, owned, ease, false, 1, true);

    // its name, big and slanted, with its line under it
    ctx.save();
    ctx.translate(36 + 40 * (1 - ease), 150);
    ctx.rotate(-0.07);
    const name = rnd ? 'RANDOM' : secret ? '???' : c.name.toUpperCase();
    ctx.font = '72px Bungee, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round'; ctx.lineWidth = 12; ctx.strokeStyle = '#10142e'; ctx.strokeText(name, 0, 0);
    const ng = ctx.createLinearGradient(0, -60, 0, 0); ng.addColorStop(0, '#ffffff'); ng.addColorStop(1, owned || rnd ? col : '#8a93a8');
    ctx.fillStyle = ng; ctx.fillText(name, 0, 0);
    ctx.font = 'italic bold 20px system-ui, sans-serif'; ctx.fillStyle = owned || rnd ? '#ffffff' : '#ffcc33';
    ctx.fillText(rnd ? 'Let the scrapyard pick for you' : owned ? `"${c.tag}"` : secret ? unlockText(c, sd) : `${unlockText(c, sd)} to unlock`, 6, 34);
    ctx.restore();

    // the header: what you're picking for, and the mode
    ctx.save();
    ctx.fillStyle = '#10142e';
    this.skewBox(ctx, W / 2 - 250, 14, 500, 56, 16); ctx.fill();
    ctx.fillStyle = col; this.skewBox(ctx, W / 2 - 250, 66, 500, 5, 2); ctx.fill();
    ctx.restore();
    this.title(ctx, game.p2Turn ? 'PLAYER 2: YOUR BOT' : 'SELECT YOUR BOT', 43, 34, W / 2, 'center', '#ffcc33');
    const modeName = { cup: 'Scrap Cup', versus: 'Versus', vault: 'Gold Vault',
      neon: 'Neon arena', duel: '1v1 duel', camtest: 'Camera test', training: 'Training', party: 'Party mode' }[game.mode] || 'Quick match';
    this.hint(ctx, `${modeName}  ·  ${AI_LEVELS[sd.difficulty].name}  ·  ${game.mode === 'cup' ? 'you play the whole cup as this bot' : `${sd.unlocked.length}/${n} bots`}`, 88);
    this.coins(ctx, W + SCREEN.ex - 170, 42);

    // the card on the right: ability, stats, and your sled (in the skin it wears)
    const px = 870, py = 112, pw = 370, ph = 356;
    ctx.save();
    ctx.globalAlpha = 0.92; ctx.fillStyle = '#121633';
    this.skewBox(ctx, px, py, pw, ph, 10); ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    if (rnd) {
      this.wrapText(ctx, 'Press FIGHT for a surprise: any bot you have unlocked.', px + 30, py + 44, pw - 60, 24, 'italic 18px system-ui, sans-serif', '#ffffff', 4);
      ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.textAlign = 'left';
      ctx.fillText('IT PICKS FROM', px + 30, py + 112);
      CHARACTERS.filter(ch => sd.unlocked.includes(ch.id) && !hiddenBot(ch)).forEach((ch, m) => { // the bots in the draw
        const bx = px + 30 + (m % 5) * 62, by = py + 128 + Math.floor(m / 5) * 66, pt = Render3D.look && Render3D.look(ch.id);
        ctx.fillStyle = ch.color + '55'; this.skewBox(ctx, bx, by, 54, 56, 5); ctx.fill();
        if (pt) ctx.drawImage(pt.head, bx - 4, by - 4, 62, 62); else drawBot(ctx, bx + 27, by + 30, 16, ch.color, bx + 27, by + 200, ch.id);
      });
    } else {
      const ab = ABILITIES[c.ability];
      if (secret) { ctx.font = 'italic 900 24px system-ui, sans-serif'; ctx.fillStyle = '#8a93a8'; ctx.fillText('???', px + 30, py + 50); }
      else {
        drawAbilityBadge(ctx, c.ability, px + 46, py + 48, 22);
        ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillText(`ABILITY  ·  EVERY ${ab.cd}s`, px + 80, py + 30);
        ctx.font = 'italic 900 22px system-ui, sans-serif'; ctx.fillStyle = ab.color;
        ctx.fillText(ab.name.toUpperCase(), px + 80, py + 54, pw - 100);
        this.wrapText(ctx, ab.info, px + 30, py + 92, pw - 56, 19, '15px system-ui, sans-serif', '#ffffff', 2);
      }
      const stats = [['SPEED', 'speed'], ['SIZE', 'size'], ['BOOST', 'boost'], ['POWER', 'power']].filter(s => CFG.boostOn || s[1] !== 'boost');
      stats.forEach(([label, key], m) => {
        const y = py + 144 + m * 26, [lo, hi] = STAT_RANGES[key], f = secret ? 0.08 : clamp((c[key] - lo) / (hi - lo), 0.08, 1);
        ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.textAlign = 'left';
        ctx.fillText(label, px + 30, y);
        ctx.fillStyle = '#232a5c'; this.skewBox(ctx, px + 100, y - 6, pw - 140, 12, 4); ctx.fill();
        ctx.fillStyle = c.color; this.skewBox(ctx, px + 100, y - 6, (pw - 140) * f, 12, 4); ctx.fill();
      });
      if (!secret) { // its sled, as you'll ride it
        const sy = py + ph - 62;
        ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.textAlign = 'left';
        ctx.fillText(owned ? 'YOUR SLED' : 'ITS SLED', px + 30, sy - 34);
        this.botOnSled(ctx, px + pw / 2 + 50, sy + Math.sin(t * 3) * 3, 40, owned ? c.color : LOCKED_GREY, 150, false, t, px + pw / 2, sy + 300,
          c.id, owned ? sledDesign(c.id) : null);
      }
    }

    // the roster: slanted boxes, 8 a row, RANDOM last
    const C = this.SEL_COLS, tw = 90, th = 92, gap = 7, sk = 9, gw = C * tw + (C - 1) * gap, gx = 262, gy = 496;
    for (let j = 0; j <= n; j++) {
      const ch = CHARACTERS[j], x = gx + (j % C) * (tw + gap), y = gy + Math.floor(j / C) * (th + gap), active = j === game.cursor;
      this.buttons.push({ x: x - sk, y, w: tw + 2 * sk, h: th, onClick: () => (active ? game.confirmSelect() : (game.cursor = j)) });
      this.rosterTile(ctx, ch, x, y, tw, th, sk);
      ctx.lineWidth = active ? 5 : 2;
      ctx.strokeStyle = active ? (Math.floor(t * 4) % 2 ? '#ffffff' : '#ffcc33') : 'rgba(255,255,255,0.18)';
      ctx.stroke();
      if (active) { // the player's tag on its corner
        ctx.fillStyle = '#ffcc33'; this.skewBox(ctx, x - 6, y - 14, 38, 22, 5); ctx.fill();
        ctx.fillStyle = '#10142e'; ctx.font = 'italic 900 14px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(game.p2Turn ? '2P' : '1P', x + 13, y - 3);
      }
    }

    // fight / back, beside the roster
    const bx = gx + gw + 26, bw = W + SCREEN.ex - 24 - bx;
    const ok = rnd || owned, label = !ok ? 'LOCKED' : game.mode === 'cup' ? 'START CUP!' : 'FIGHT!';
    this.button(ctx, bx, gy, bw, 112, label, () => game.confirmSelect(), { color: ok ? '#00c853' : '#4b5170', size: label.length > 7 ? 24 : 32 });
    this.button(ctx, bx, gy + 124, bw, 68, 'BACK', () => game.selectBack(), { color: '#2a3166', size: 24 });
    this.keyHint(ctx, '← → ↑ ↓ choose  ·  ENTER fight  ·  ESC back', H - 12);
  },

  // ---------- shop (cosmetics only) ----------

  // A skin's little picture for its shop tile (assets/skins, made by tools/skin-pictures.js), so the tab shows every
  // skin without loading their models; null until it's in.
  skinIcons: {},
  skinIcon(d) {
    const key = d.bot + '__' + d.id;
    let im = this.skinIcons[key];
    if (!im) { im = this.skinIcons[key] = new Image(); im.src = `assets/skins/${key}.webp`; }
    return im.complete && im.naturalWidth ? im : null;
  },

  drawShop(ctx, game) {
    const sd = Save.data, shop = game.shopInfo(), items = shop.items, it = items[game.shopCursor] || items[0];
    const owned = game.shopOwned(it), equipped = game.shopEquipped(it);
    const me = CHARACTERS.find(c => c.id === sd.selected) || CHARACTERS[0];
    const hasBot = game.shopHasBot(it), secret = it.kind === 'skin' && hiddenBot(it.char); // (a secret bot's skin doesn't give it away)

    ctx.fillStyle = '#10142e';
    ctx.beginPath(); ctx.moveTo(0, 22); ctx.lineTo(480, 22); ctx.lineTo(445, 92); ctx.lineTo(0, 92); ctx.fill();
    this.title(ctx, 'SCRAP SHOP', 57, 44, 40, 'left');
    this.coins(ctx, W - 170, 50);

    [['bolts', 'BOLTS'], ['skins', 'SKINS']].forEach(([id, label], k) => {
      this.button(ctx, 40 + k * 185, 110, 170, 50, label, () => game.shopTab(id),
        { selected: game.shopTabId === id, color: '#2a3166', size: 22 });
    });

    // preview
    // the preview: a dark slanted stage with the item's colour glowing behind it and a stripe along its top
    const t = this.time, glowCol = it.kind === 'bolt' ? (it.trail || me.color) : secret ? '#3d4566' : it.char.color;
    ctx.save();
    this.skewBox(ctx, 52, 180, 536, 360, 12);
    ctx.fillStyle = 'rgba(12,15,38,0.85)'; ctx.fill();
    ctx.clip();
    const pg = ctx.createRadialGradient(320, 380, 30, 320, 380, 320);
    pg.addColorStop(0, (/^#[0-9a-f]{6}$/i.test(glowCol) ? glowCol : '#3d5afe') + '55'); pg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pg; ctx.fillRect(30, 180, 580, 360);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 3; ctx.beginPath();
    for (let sx = 0; sx < 700; sx += 22) { ctx.moveTo(sx, 540); ctx.lineTo(sx + 200, 180); }
    ctx.stroke();
    ctx.fillStyle = glowCol; ctx.fillRect(30, 180, 580, 5);
    ctx.restore();
    this.skewBox(ctx, 52, 180, 536, 360, 12); ctx.strokeStyle = '#10142e'; ctx.lineWidth = 3; ctx.stroke();
    if (game.shopTabId === 'bolts') {
      const pos = tt => [320 + Math.sin(tt * 1.6) * 200, 350 + Math.cos(tt * 3.2) * 70];
      for (let k = 14; k > 0; k--) {
        const [tx, ty] = pos(t - k * 0.025);
        ctx.globalAlpha = (1 - k / 14) * 0.35;
        ctx.fillStyle = it.trail || me.color;
        ctx.beginPath(); ctx.arc(tx, ty, 30 * (0.4 + 0.6 * (1 - k / 14)), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      const [bx, by] = pos(t);
      drawBolt(ctx, it.id === 'sig' ? ballOf(me.id) : it.id, bx, by, 34, t * 4);
    } else {
      const y = 410 + Math.sin(t * 3) * 6, load = !Render3D.designModel(it.bot, it.id), icon = load && this.skinIcon(it);
      if (secret) this.title(ctx, '?', 375, 190, 320, 'center', 'rgba(255,255,255,0.35)');
      else if (icon) ctx.drawImage(icon, 320 - 208, y - 258, 416, 416); // (its little picture while the model loads)
      else this.botOnSled(ctx, 320, y, 80, it.char.color, 320, t % 2.5 < 0.3, t, 320, 700, it.bot, it.id);
    }
    if (!owned) this.lock(ctx, 560, 220, 22);

    this.title(ctx, secret ? '???' : it.name.toUpperCase(), 590, 48, 40, 'left', owned ? '#ffffff' : '#8a93a8');
    ctx.font = 'italic 19px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.textAlign = 'left';
    ctx.fillText(it.kind === 'skin' ? (secret ? unlockText(it.char, sd) : !hasBot ? `${it.char.name}'s skin  ·  ${unlockText(it.char, sd)} to unlock ${it.char.name}` : `${it.char.name}'s skin  ·  ${it.info}`)
      : it.earn && !owned ? `Trophy  ·  ${earnText(it.earn)}`
      : it.id === 'sig' ? `${me.name}'s own ball${SLED_DESIGNS.some(d => d.bot === me.id) ? '  ·  each of its skins has one too' : ''}` : 'Every bolt you hit  ·  looks only', 44, 632);

    // grid (5 across when there are many: the bolts)
    const cols = items.length > 8 ? 5 : 4, tile = cols > 4 ? 104 : 136, gap = 12, gx = 660, gy = 172, kk = tile / 136;
    items.forEach((item, k) => {
      const x = gx + (k % cols) * (tile + gap), y = gy + Math.floor(k / cols) * (tile + gap);
      const has = game.shopOwned(item), on = game.shopEquipped(item), active = k === game.shopCursor, hid = item.kind === 'skin' && hiddenBot(item.char), name = hid ? 'Secret' : item.name;
      // (a second tap on a tile buys or equips it; taking a skin off is the button's)
      this.buttons.push({ x, y, w: tile, h: tile, onClick: () => (active ? on || game.shopConfirm() : (game.shopCursor = k)) });
      // a slanted tile like the roster's: a hard shadow, a dark-to-colour fill (your bot's colour when owned)
      const sk = tile * 0.07;
      ctx.fillStyle = '#0a0c22'; this.skewBox(ctx, x + sk + 4, y + 4, tile - 2 * sk, tile, sk); ctx.fill();
      this.skewBox(ctx, x + sk, y, tile - 2 * sk, tile, sk);
      const tg = ctx.createLinearGradient(0, y, 0, y + tile);
      tg.addColorStop(0, has ? (active ? '#3a4490' : '#2a3170') : '#22263c'); tg.addColorStop(1, has ? '#151a3d' : '#121424');
      ctx.fillStyle = tg; ctx.fill();
      ctx.lineJoin = 'round'; ctx.lineWidth = active ? 5 : 2;
      ctx.strokeStyle = active ? (Math.floor(t * 4) % 2 ? '#ffffff' : '#ffcc33') : on ? '#00c853' : 'rgba(255,255,255,0.18)';
      ctx.stroke();
      ctx.globalAlpha = has ? 1 : item.kind === 'skin' && game.shopHasBot(item) ? 0.85 : 0.45;
      if (game.shopTabId === 'bolts') drawBolt(ctx, item.id === 'sig' ? ballOf(me.id) : item.id, x + tile / 2, y + 54 * kk, 30 * kk, t * 2 + k);
      else {
        const ps = 100 * kk, pic = !hid && this.skinIcon(item);
        if (pic) ctx.drawImage(pic, x + tile / 2 - ps / 2, y - 2, ps, ps);
        else if (hid) this.title(ctx, '?', y + 52 * kk, 60 * kk, x + tile / 2, 'center', '#8a93a8');
      }
      ctx.globalAlpha = 1;
      ctx.font = `bold ${Math.round(16 * Math.max(kk, 0.85))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = has ? '#ffffff' : 'rgba(255,255,255,0.55)';
      // (a name too long for the tile goes on two lines, one word on each)
      const ny = y + 104 * kk - (kk < 1 ? 4 : 0), two = ctx.measureText(name).width > tile - 40 && name.includes(' ');
      if (two) {
        const cut = name.indexOf(' '), lines = [name.slice(0, cut), name.slice(cut + 1)];
        ctx.font = `bold ${Math.round(13.5 * Math.max(kk, 0.85))}px system-ui, sans-serif`;
        ctx.strokeStyle = 'rgba(10,12,30,0.85)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
        lines.forEach((s, k) => { const ly = ny + (k ? 2 : -11) * Math.max(kk, 0.85); ctx.strokeText(s, x + tile / 2, ly); ctx.fillText(s, x + tile / 2, ly); });
      } else ctx.fillText(name, x + tile / 2, ny);
      const by = y + 125 * kk - (kk < 1 ? 3 : 0);
      if (on) {
        ctx.fillStyle = '#00c853';
        this.skewBox(ctx, x + tile / 2 - 38, by - 9, 76, 18, 4); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'italic 900 11px system-ui, sans-serif';
        ctx.fillText('EQUIPPED', x + tile / 2, by);
      } else if (!has && item.earn) { // a trophy: won, never sold
        ctx.fillStyle = '#ffcc33';
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.fillText('★ TROPHY', x + tile / 2, by + 1);
      } else if (!has && !game.shopHasBot(item)) { // its bot comes first
        this.lock(ctx, x + tile / 2, by - 1, 9 * kk);
      } else if (!has) {
        coinIcon(ctx, x + tile / 2 - 20, by, 7);
        ctx.font = 'bold 15px system-ui, sans-serif';
        ctx.fillStyle = sd.coins >= item.cost ? '#7CFC9A' : '#ffcc33';
        ctx.textAlign = 'left';
        ctx.fillText(item.cost, x + tile / 2 - 9, by + 1);
      }
    });

    const gridW = cols * tile + (cols - 1) * gap, rows = Math.ceil(items.length / cols), bY = Math.max(494, gy + rows * (tile + gap) + 4);
    const bH = bY > 494 ? 58 : 72;
    let label = 'EQUIP', color = '#00c853';
    if (!hasBot) { label = 'LOCKED'; color = '#4b5170'; }
    else if (equipped) { label = it.kind === 'skin' ? 'TAKE OFF' : 'EQUIPPED'; color = '#4b5170'; }
    else if (!owned && it.earn) { label = 'TROPHY'; color = '#4b5170'; }
    else if (!owned) { label = `BUY  ${it.cost}`; color = sd.coins >= it.cost ? '#f59e0b' : '#4b5170'; }
    this.button(ctx, gx, bY, gridW - 190, bH, label, () => game.shopConfirm(), { color, size: 28 });
    this.button(ctx, gx + gridW - 170, bY, 170, bH, 'BACK', () => game.shopBack(), { color: '#2a3166', size: 26 });
    this.keyHint(ctx, '← → ↑ ↓ choose  ·  TAB bolts/skins  ·  ENTER buy/equip  ·  ESC back', 610, gx, 'left');
  },

  // ---------- Scrap Cup: stage map + standings ----------

  drawCup(ctx, game) {
    const sd = Save.data, c = sd.cup, lvl = AI_LEVELS[c.diff], t = this.time;
    ctx.fillStyle = '#10142e';
    ctx.beginPath(); ctx.moveTo(0, 22); ctx.lineTo(470, 22); ctx.lineTo(435, 92); ctx.lineTo(0, 92); ctx.fill();
    this.title(ctx, 'SCRAP CUP', 57, 44, 40, 'left');
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.textAlign = 'left';
    ctx.fillText(lvl.name.toUpperCase(), 330, 60);
    this.coins(ctx, W - 170, 50);

    // the stage path
    const node = k => [100 + k * 120, 200 + (k % 2 ? 36 : -14)];
    for (let k = 0; k < CUP.stages - 1; k++) {
      const [x0, y0] = node(k), [x1, y1] = node(k + 1);
      ctx.strokeStyle = k < c.stage ? '#ffcc33' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 6;
      if (k >= c.stage) ctx.setLineDash([10, 10]);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.setLineDash([]);
    }
    const me = CHARACTERS.find(ch => ch.id === c.bot);
    STAGES.forEach((st, k) => {
      const [x, y] = node(k), boss = !!st.boss, r = boss ? 38 : 30, done = k < c.stage, cur = k === c.stage;
      const accent = boss ? BOSSES[st.boss].color : THEMES[st.theme].accent;
      if (cur) {
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.5 + Math.sin(t * 6) * 0.4;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = done ? '#2f3a80' : cur ? '#28306a' : '#1a1f45';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = done || cur ? accent : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (done) { // your finish in that stage
        const place = c.places[k];
        ctx.font = 'italic 900 22px system-ui, sans-serif';
        ctx.fillStyle = place === 1 ? '#ffcc33' : '#ffffff';
        ctx.fillText((place ? ordinal(place) : '✓'), x, y + 1);
      } else {
        ctx.font = `italic 900 ${boss ? 26 : 22}px system-ui, sans-serif`;
        ctx.fillStyle = boss ? accent : cur ? '#ffffff' : 'rgba(255,255,255,0.4)';
        ctx.fillText(boss ? '!' : k + 1, x, y + 1);
      }
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillStyle = boss ? accent : 'rgba(255,255,255,0.7)';
      ctx.fillText(st.short, x, y + r + 18);
      if (cur && !c.vaultNext) drawBot(ctx, x, y - r - 30 + Math.sin(t * 4) * 4, 18, me.color, x, y, me.id);
    });
    // the Gold Vault bonus stage, off the path between Rustbeard's Cove and stage 6: once found (vaultNext) or played
    if (c.vaultNext || c.vaultWon !== undefined) {
      const [x0, y0] = node(4), [x1, y1] = node(5), vx = (x0 + x1) / 2, vy = Math.min(y0, y1) - 46;
      if (c.vaultNext) {
        ctx.strokeStyle = '#ffd700'; ctx.globalAlpha = 0.5 + Math.sin(t * 6) * 0.4; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(vx, vy, 31, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        drawBot(ctx, vx, vy - 52 + Math.sin(t * 4) * 4, 18, me.color, vx, vy, me.id);
      }
      ctx.save(); ctx.shadowColor = '#ffd700'; ctx.shadowBlur = c.vaultNext ? 14 : 0;
      coinIcon(ctx, vx, vy, 20); ctx.restore();
      ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = '#ffd700'; ctx.textAlign = 'right';
      ctx.fillText(c.vaultNext ? 'BONUS' : c.vaultWon ? 'BONUS ✓' : 'BONUS ✗', vx - (c.vaultNext ? 40 : 28), vy); // (left of its coin: your bot stands on the right)
    }

    // standings
    const px = 40, py = 300;
    ctx.fillStyle = 'rgba(16,20,46,0.8)';
    roundRect(ctx, px, py, 580, 300, 18); ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = 'italic 900 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffcc33';
    ctx.fillText('STANDINGS', px + 24, py + 32);
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textAlign = 'right';
    ctx.fillText(`Points per stage: ${CUP.points.join(' / ')}`, px + 556, py + 32);
    this.standingRows(ctx, game.standings(c.pts), c.pts, c, px + 20, py + 62, 540, null);

    // next stage
    const st = STAGES[c.stage], nx = 650, boss = st.boss && BOSSES[st.boss];
    ctx.fillStyle = 'rgba(16,20,46,0.8)';
    roundRect(ctx, nx, py, 590, 300, 18); ctx.fill();
    if (c.vaultNext) { // the bonus stage, found in Rustbeard's chest
      ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 3; roundRect(ctx, nx, py, 590, 300, 18); ctx.stroke();
      ctx.textAlign = 'left'; ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = '#ffd700';
      ctx.fillText('NEXT  ·  SECRET BONUS STAGE  ·  FROM RUSTBEARD\'S MAP', nx + 24, py + 30);
      this.title(ctx, VAULT_STAGE.name.toUpperCase(), py + 70, 40, nx + 24, 'left', '#ffd700');
      this.wrapText(ctx, VAULT_STAGE.tip, nx + 24, py + 104, 540, 23, '18px system-ui, sans-serif', '#ffffff', 2);
      ctx.font = '18px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('A bonus: no cup points, win or lose', nx + 24, py + 153);
      const nug = CHARACTERS.find(ch => ch.id === VAULT_STAGE.rival);
      ctx.font = 'bold 17px system-ui, sans-serif'; ctx.fillStyle = '#ffcc33';
      ctx.fillText(sd.unlocked.includes(nug.id) ? 'Gold for the taking!' : `Beat ${nug.name}, the Vault Keeper, to unlock him`, nx + 24, py + 182);
      this.button(ctx, nx + 24, py + 210, 250, 70, 'FIGHT!', () => game.playStage(), { color: '#b8860b', size: 32 });
      this.button(ctx, nx + 288, py + 210, 133, 70, 'MENU', () => game.toTitle(), { color: '#2a3166', size: 18 });
      this.button(ctx, nx + 435, py + 210, 133, 70, 'GIVE UP', () => game.giveUpCup(), { color: game.giveUpT > 0 ? '#e5484d' : '#3a2a44', size: 15 });
      this.keyHint(ctx, 'ENTER fight  ·  ESC menu (your cup is saved)', H - 50);
      return;
    }
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(boss ? `NEXT  ·  STAGE ${c.stage + 1}  ·  BOSS FIGHT` : `NEXT  ·  STAGE ${c.stage + 1} OF ${CUP.stages}`, nx + 24, py + 30);
    this.title(ctx, st.name.toUpperCase(), py + 70, 40, nx + 24, 'left', boss ? boss.color : THEMES[st.theme].accent);
    // the arena's hazard, wrapped to the panel: most of them take two lines
    ctx.font = '18px system-ui, sans-serif';
    const tipW = 540, wide = ctx.measureText(st.tip).width > tipW;
    this.wrapText(ctx, st.tip, nx + 24, py + (wide ? 104 : 112), tipW, 23, '18px system-ui, sans-serif', '#ffffff', 2);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText(boss ? `${st.lives} lives each  ·  most damage to the boss wins` : `${st.lives} lives each`, nx + 24, py + (wide ? 153 : 140));
    const feat = c.featured && CHARACTERS.find(ch => ch.id === c.featured);
    if (feat && !sd.unlocked.includes(feat.id)) {
      trophy(ctx, nx + 36, py + 182, 13, '#ffcc33');
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillStyle = '#ffcc33';
      ctx.fillText(`Win the cup to unlock ${feat.name}`, nx + 60, py + 182);
    }
    this.button(ctx, nx + 24, py + 210, 250, 70, 'FIGHT!', () => game.playStage(), { color: '#00c853', size: 32 });
    this.button(ctx, nx + 288, py + 210, 133, 70, 'MENU', () => game.toTitle(), { color: '#2a3166', size: 17 });
    this.button(ctx, nx + 435, py + 210, 133, 70, 'GIVE UP', () => game.giveUpCup(), { color: game.giveUpT > 0 ? '#e5484d' : '#3a2a44', size: 15 });
    this.keyHint(ctx, 'ENTER fight  ·  ESC menu (your cup is saved)' + (DEV ? '  ·  TEST: 1-0 jump to stage, K in a match wins it' : ''), H - 50);
    if (game.vaultUnlock) { // back from the Gold Vault with a new bot: its panel over the cup screen
      this.dim(ctx, 0.6);
      this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
      this.title(ctx, 'THE GOLD VAULT IS YOURS!', H / 2 - 110, 40, W / 2, 'center', '#ffd700');
      this.drawUnlockPanel(ctx, game.vaultUnlock, W / 2 - 260, H / 2 - 70, 520);
      this.button(ctx, W / 2 - 90, H / 2 + 70, 180, 56, 'NICE!', () => { game.vaultUnlock = null; }, { color: '#00c853', size: 24 });
    }
  },

  // Bot rows for the standings. gains: points just earned (shown as +n), or null.
  standingRows(ctx, order, pts, c, x, y, w, gains, appear = 1) {
    order.forEach((id, k) => {
      const ch = CHARACTERS.find(cc => cc.id === id), you = id === c.bot, ry = y + k * 56;
      ctx.globalAlpha = clamp(appear * 4 - k * 0.6, 0, 1);
      ctx.fillStyle = you ? '#2f3a80' : '#232a5c';
      roundRect(ctx, x, ry, w, 48, 12); ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = 'italic 900 22px system-ui, sans-serif';
      ctx.fillStyle = k === 0 ? '#ffcc33' : '#ffffff';
      ctx.fillText(ordinal(k + 1), x + 16, ry + 25);
      drawBot(ctx, x + 88, ry + 26, 15, ch.color, x + 200, ry + 26, ch.id);
      ctx.font = 'bold 21px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(ch.name + (you ? '  (you)' : ''), x + 116, ry + 25);
      if (id === c.featured && !Save.data.unlocked.includes(id)) trophy(ctx, x + 116 + ctx.measureText(ch.name + (you ? '  (you)' : '')).width + 18, ry + 25, 9, '#ffcc33');
      ctx.textAlign = 'right';
      if (gains) {
        ctx.font = 'bold 18px system-ui, sans-serif';
        ctx.fillStyle = '#7CFC9A';
        ctx.fillText(`+${gains[id]}`, x + w - 90, ry + 25);
      }
      ctx.font = 'italic 900 26px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pts[id], x + w - 18, ry + 25);
      ctx.globalAlpha = 1;
    });
  },

  // After a cup stage: points handed out and the new standings; after the last stage, the cup's result.
  drawCupResults(ctx, res, game) {
    const cr = res.cup, st = STAGES[cr.stageIdx];
    const c = { bot: cr.bot, featured: cr.featured };
    if (!cr.final) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText(`STAGE ${cr.stageIdx + 1} OF ${CUP.stages}  ·  ${st.name.toUpperCase()}`, W / 2, 40);
      this.title(ctx, res.place === 1 ? 'STAGE WON!' : `${ordinal(res.place).toUpperCase()} PLACE`, 92, 62);
      this.standingRows(ctx, cr.standings, cr.pts, c, W / 2 - 320, 150, 640, cr.gains, this.time - (this.cupResShown || 0));
      ctx.textAlign = 'center';
      coinIcon(ctx, W / 2 - 52, 400, 14);
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillStyle = '#ffcc33';
      ctx.textAlign = 'left';
      ctx.fillText(`+${res.coins}`, W / 2 - 30, 402);
      if (cr.ship && !res.vaultOpened) { // Rustbeard: a hint about his chest
        ctx.textAlign = 'center';
        ctx.font = 'bold 17px system-ui, sans-serif';
        ctx.fillStyle = '#ffd700';
        ctx.fillText('His treasure chest got away... crack it open next time!', W / 2, 436);
      }
      if (res.vaultOpened || res.unlocks.length) this.drawUnlockPanel(ctx, res, W / 2 - 260, 452, 520);
      else {
        const left = CUP.stages - cr.stageIdx - 1;
        this.hint(ctx, `${left} stage${left === 1 ? '' : 's'} to go`, 486);
      }
      this.button(ctx, W / 2 - 160, H - 140, 320, 76, 'CONTINUE', () => game.cupContinue(), { color: '#00c853', size: 32 });
      this.keyHint(ctx, 'ENTER continue', H - 40);
      return;
    }

    if (cr.out) { // beaten by a boss: knocked out of the cup, back to stage 1
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText(`STAGE ${cr.stageIdx + 1} OF ${CUP.stages}  ·  ${st.name.toUpperCase()}`, W / 2, 40);
      this.title(ctx, 'KNOCKED OUT OF THE CUP', 110, 56, W / 2, 'center', '#ff5d73');
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillStyle = cr.bossColor || '#ffffff';
      ctx.fillText(`${cr.bossName} beat you`, W / 2, 180);
      ctx.font = '19px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText('Lose to a boss and your cup is over. Start again from stage 1!', W / 2, 220);
      ctx.fillText(`You reached stage ${cr.stageIdx + 1} of ${CUP.stages}.`, W / 2, 252);
      coinIcon(ctx, W / 2 - 52, 320, 14);
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillStyle = '#ffcc33';
      ctx.textAlign = 'left';
      ctx.fillText(`+${res.coins}`, W / 2 - 30, 322);
      if (res.vaultOpened || res.unlocks.length) this.drawUnlockPanel(ctx, res, W / 2 - 260, 370, 520);
      this.button(ctx, W / 2 - 330, H - 140, 320, 76, 'NEW CUP', () => game.toDifficulty('cup'), { color: '#00c853', size: 30 });
      this.button(ctx, W / 2 + 10, H - 140, 320, 76, 'MENU', () => game.toTitle(), { color: '#2a3166', size: 30 });
      this.keyHint(ctx, 'ENTER new cup  ·  ESC menu', H - 40);
      return;
    }

    // the cup is over
    const place = cr.place, colors = ['#ffcc33', '#d9dee8', '#d08a4a'];
    this.title(ctx, place === 1 ? 'CUP CHAMPION!' : `${ordinal(place).toUpperCase()} IN THE CUP`, 70, 64, W / 2, 'center', place === 1 ? '#ffcc33' : '#ffffff');
    if (place <= 3) {
      const bob = Math.sin(this.time * 3) * 6;
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = colors[place - 1];
      ctx.beginPath(); ctx.arc(170, 300 + bob, 120, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      trophy(ctx, 170, 290 + bob, 90, colors[place - 1]);
    }
    this.standingRows(ctx, cr.standings, cr.pts, c, W / 2 - 300, 130, 600, null, this.time - (this.cupResShown || 0));
    ctx.textAlign = 'center';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(`Last stage +${res.stageCoins}   ·   Cup bonus +${cr.bonus}`, W / 2, 380);
    coinIcon(ctx, W / 2 - 58, 418, 15);
    ctx.font = 'bold 32px system-ui, sans-serif';
    ctx.fillStyle = '#ffcc33';
    ctx.textAlign = 'left';
    ctx.fillText(`+${res.coins}`, W / 2 - 34, 420);

    if (res.unlocks.length || res.vaultOpened) this.drawUnlockPanel(ctx, res, W / 2 - 260, 450, 520);
    else if (place !== 1) this.hint(ctx, 'Win the cup to unlock its featured bot', 480);
    this.button(ctx, W / 2 - 160, H - 120, 320, 72, 'CONTINUE', () => game.cupContinue(), { color: '#00c853', size: 30 });
    this.keyHint(ctx, 'ENTER continue', H - 30);
  },

  // A panel announcing what this match unlocked: new bots (cycling if several), or the Gold Vault.
  drawUnlockPanel(ctx, res, bx, by, w) {
    const items = [...res.unlocks.map(id => ({ id })), ...(res.vaultOpened ? [{ vault: true }] : [])];
    const it = items[Math.floor(this.time / 2.5) % items.length], h = 110;
    const color = it.vault ? '#ffd700' : CHARACTERS.find(cc => cc.id === it.id).color;
    ctx.fillStyle = 'rgba(16,20,46,0.92)';
    roundRect(ctx, bx, by, w, h, 18); ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const label = text => {
      ctx.textAlign = 'left';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText(text, bx + (it.vault ? 150 : 160), by + 30);
    };
    if (it.vault) {
      ctx.save();
      ctx.shadowColor = '#ffd700';
      ctx.shadowBlur = 16;
      coinIcon(ctx, bx + 80, by + 55, 32);
      ctx.restore();
      label('RUSTBEARD\'S TREASURE MAP!  A SECRET BONUS STAGE');
      this.title(ctx, 'THE GOLD VAULT', by + 66, 36, bx + 150, 'left', '#ffd700');
      ctx.font = '16px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('Up next in this cup: no points to lose, gold to win', bx + 150, by + 94, w - 170);
    } else {
      const ch = CHARACTERS.find(cc => cc.id === it.id), ab = ABILITIES[ch.ability];
      this.botOnSled(ctx, bx + 80, by + 75, 30, ch.color, 110, this.time % 2 < 0.3, this.time, bx + 80, by + 250, ch.id);
      label(`NEW BOT UNLOCKED${items.length > 1 ? `  ·  ${items.indexOf(it) + 1} of ${items.length}` : ''}`);
      this.title(ctx, ch.name.toUpperCase(), by + 68, 40, bx + 160, 'left', ch.color);
      ctx.font = '16px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${ab.name}: ${ab.info}`, bx + 160, by + 96, w - 180);
    }
  },

  // The final boss's entrance (Match.cine): black bars close in like a film, FINAL BOSS, then his name and title
  // slam in as he rises and roars.
  drawCine(ctx, m) {
    const t = m.cineT, out = clamp(m.cine / 0.5, 0, 1); // (it all slides away over the last half second)
    const bar = 78 * clamp(t / 0.5, 0, 1) * out;
    ctx.fillStyle = '#000000';
    ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, bar);
    ctx.fillRect(-SCREEN.ex, H - bar, W + 2 * SCREEN.ex, bar);
    ctx.textAlign = 'center';
    if (!m.boss) { this.drawBonusCine(ctx, m, t, out, bar); return; }
    const d = m.boss.def;
    const a1 = clamp((t - 0.2) / 0.4, 0, 1) * out;
    if (a1 > 0) {
      ctx.globalAlpha = a1;
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillStyle = '#ff5d73';
      ctx.fillText(m.boss.sled ? 'BOSS' : 'FINAL BOSS', W / 2, bar - 26);
      ctx.globalAlpha = 1;
    }
    const rt = t - (d.show || EPIC).rise - 1.3; // (his roar)
    if (rt > 0) {
      const s = 1 + Math.max(0, 0.25 - rt) * 2.4;
      ctx.save();
      ctx.globalAlpha = clamp(rt / 0.15, 0, 1) * out;
      ctx.translate(W / 2, H - bar - 70);
      ctx.scale(s, s);
      this.title(ctx, d.name, 0, 62, 0, 'center', d.color);
      ctx.restore();
      ctx.globalAlpha = clamp((rt - 0.3) / 0.3, 0, 1) * out;
      this.title(ctx, d.title.toUpperCase(), H - bar - 30, 24, W / 2, 'center', '#ffffff');
      ctx.globalAlpha = 1;
    }
    if (bar > 40) {
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.textAlign = 'right';
      ctx.fillText(Input.touch ? '' : 'SPACE to skip', W - 20, H - bar / 2 + 4);
    }
  },

  // The secret bonus stage's intro (BONUS_CINE): SECRET BONUS STAGE over the top bar, gold sparkles falling, the
  // stage's name slamming in, then Nugget's.
  drawBonusCine(ctx, m, t, out, bar) {
    const C = BONUS_CINE, nug = CHARACTERS.find(ch => ch.id === VAULT_STAGE.rival);
    ctx.save();
    ctx.globalAlpha = clamp((t - 0.2) / 0.4, 0, 1) * out;
    ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillStyle = '#ffd700';
    ctx.fillText('★  SECRET BONUS STAGE  ★', W / 2, bar - 26);
    for (let k = 0; k < 26; k++) { // gold glints drifting down
      const x = ((k * 137) % (W + 2 * SCREEN.ex)) - SCREEN.ex, y = ((t * (60 + (k % 5) * 25) + k * 53) % (H - 2 * bar)) + bar;
      ctx.globalAlpha = (0.4 + 0.6 * Math.abs(Math.sin(t * 3 + k))) * out;
      ctx.fillStyle = k % 3 ? '#ffd700' : '#fff3b0';
      ctx.beginPath(); ctx.arc(x, y, 2 + (k % 3), 0, Math.PI * 2); ctx.fill();
    }
    const nt = t - C.title;
    if (nt > 0) {
      const s = 1 + Math.max(0, 0.25 - nt) * 2.4;
      ctx.save();
      ctx.globalAlpha = clamp(nt / 0.15, 0, 1) * out;
      ctx.translate(W / 2, bar + 64); ctx.scale(s, s);
      this.title(ctx, VAULT_STAGE.name.toUpperCase(), 0, 64, 0, 'center', '#ffd700');
      ctx.restore();
    }
    ctx.restore();
    const kt = t - C.keeper;
    if (kt > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(kt / 0.3, 0, 1) * out;
      this.title(ctx, `${nug.name.toUpperCase()}, THE VAULT KEEPER`, H - bar - 60, 30, W / 2, 'center', '#ffe9a0');
      ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText('Win or lose, no cup points: just gold', W / 2, H - bar - 24);
      ctx.restore();
    }
    if (bar > 40) {
      ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.textAlign = 'right';
      ctx.fillText(Input.touch ? '' : 'SPACE to skip', W - 20, H - bar / 2 + 4);
    }
  },

  // ---------- VS splash ----------

  drawVS(ctx, game) {
    const m = game.match, t = 2.4 - game.vsT;
    const k = 1 - Math.pow(1 - clamp(t / 0.4, 0, 1), 3); // ease-out slide-in
    const me = m.me.char;

    ctx.fillStyle = me.color;
    ctx.globalAlpha = 0.18;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W / 2 + 90, 0); ctx.lineTo(W / 2 - 90, H); ctx.lineTo(0, H); ctx.fill();
    ctx.fillStyle = '#ff3355';
    ctx.globalAlpha = 0.1;
    ctx.beginPath(); ctx.moveTo(W / 2 + 90, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(W / 2 - 90, H); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(W / 2 + 90, 0); ctx.lineTo(W / 2 - 90, H); ctx.stroke();

    const coop = m.coop, p2 = coop && !m.net && m.teams && m.players.find(p => p.p2); // (free for all: player 2 is a rival, on the right)
    if (p2) { // local co-op: both players on the left, one above the other, in their colors
      const lx = -250 + k * 540;
      [[me, 250, 0], [p2.char, 520, 1]].forEach(([c, y, j]) => {
        const x = lx + (j ? 40 : -20);
        this.botOnSled(ctx, x, y, 60, c.color, 200, true, this.time + j, x + 400, y - 80, c.id, sledDesign(c.id));
        ctx.fillStyle = this.COOP[j].color;
        roundRect(ctx, x - 175, y - 120, 56, 30, 9); ctx.fill();
        ctx.fillStyle = '#10142e';
        ctx.font = 'italic 900 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.COOP[j].tag, x - 147, y - 104);
        this.title(ctx, c.name.toUpperCase(), y + 70, 40, x, 'center', '#ffffff');
      });
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillStyle = TEAMS[0].color;
      ctx.textAlign = 'center';
      ctx.fillText('BLUE TEAM', lx + 10, 385);
    } else {
      const lx = -250 + k * 560;
      this.botOnSled(ctx, lx, 470, 85, me.color, 280, true, this.time, lx + 400, 380, me.id, m.net ? m.me.design : sledDesign(me.id));
      this.title(ctx, me.name.toUpperCase(), 570, 60, lx, 'center', '#ffffff');
      this.title(ctx, m.net ? 'YOU' : 'P1', 130, 40, lx, 'center', m.net ? this.COOP[m.me.pn - 1].color : '#ffcc33');
    }

    const out = m.players.find(p => p.sitOut);
    if (m.vault) { // solo run: you against the clock
      const x = W + 200 - k * (W + 200 - 1000);
      this.title(ctx, `${Math.round(m.vault.time)}s`, 300, 110, x, 'center', '#ffd700');
      this.title(ctx, 'THE CLOCK', 400, 46, x, 'center', '#ffffff');
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.textAlign = 'center';
      ctx.fillText(`Clear ${m.vault.target} holes to win`, x, 450);
    } else if (out && !m.duel) { // boss stage: two rivals fight alongside you, one sits out (Versus: the bots are off)
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.textAlign = 'right';
      if (m.party) ctx.fillText('No bots: the empty walls are sealed', W - 40, H - 70);
      else if (!p2) ctx.fillText(m.boss && m.boss.solo ? 'One on one: your rivals sit this one out' : `${out.char.name} sits this one out`, W - 40, H - 70);
    }
    const others = m.players.filter(p => p !== m.me && !p.sitOut && p !== p2); // (in co-op, player 2 stands on the left with player 1)
    if (others.length === 1 && others[0].pn && !m.boss) { // Versus, one on one: player 2 as big as player 1, mirrored
      const p = others[0], c = p.char, rx = W - (-250 + k * 560), P = this.COOP[p.pn - 1];
      this.botOnSled(ctx, rx, 470, 85, c.color, 280, false, this.time + 1, rx - 400, 380, c.id, m.net ? p.design : sledDesign(c.id));
      this.title(ctx, c.name.toUpperCase(), 570, 60, rx, 'center', '#ffffff');
      this.title(ctx, m.net ? p.name : P.tag, 130, m.net ? 30 : 40, rx, 'center', P.color);
      others.length = 0;
    }
    others.forEach((p, j) => {
      const x = W + 200 - k * (W + 200 - 1010), y = (p2 ? 230 : 150) + j * (p2 ? 230 : 190);
      this.botOnSled(ctx, x, y + 50, 46, p.char.color, 150, false, this.time + j, x - 400, y, p.char.id, m.net ? p.design : null);
      ctx.font = 'italic 900 26px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.fillText(p.char.name.toUpperCase(), x - 110, y + 20);
      if (m.teams) { // 2v2: your teammate, or the other team
        ctx.font = 'bold 16px system-ui, sans-serif';
        ctx.fillStyle = TEAMS[p.team].color;
        ctx.fillText(p.pn ? `${m.net ? p.name + ' · ' : ''}${TEAMS[p.team].name}` : p.team === m.me.team ? 'ALLY · YOUR TEAM' : TEAMS[p.team].name, x - 110, y + 46);
      }
      if (p.pn && m.net && !m.teams) { ctx.font = 'bold 16px system-ui, sans-serif'; ctx.fillStyle = this.COOP[p.pn - 1].color; ctx.fillText(p.name, x - 110, y + 46); }
      if (p.pn && !m.net) { // another local player (P2 in a free for all, P3, P4): their tag in their color
        const P = this.COOP[p.pn - 1];
        ctx.font = 'italic 900 26px system-ui, sans-serif';
        const tw = ctx.measureText(p.char.name.toUpperCase()).width;
        ctx.fillStyle = P.color; roundRect(ctx, x - 110 - tw - 66, y + 4, 54, 30, 9); ctx.fill();
        ctx.fillStyle = '#10142e'; ctx.font = 'italic 900 18px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(P.tag, x - 110 - tw - 39, y + 20);
        ctx.textAlign = 'right';
      }
    });

    if (m.boss && m.boss.solo) { // a one-on-one (or two-on-one) boss fight: the boss himself fills the right side
      const d = m.boss.def, x = W + 200 - k * (W + 200 - 980), y = m.teams ? 470 : 380;
      bossMark(ctx, d, x, y - 120, 44);
      this.title(ctx, d.name, y, 44, x, 'center', d.color);
      this.title(ctx, d.title.toUpperCase(), y + 40, 22, x, 'center', '#ffffff');
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.textAlign = 'center';
      ctx.fillText(d.words.guard, x, y + 76);
    }
    if (t > 0.3) {
      const s = 1 + Math.max(0, 0.6 - (t - 0.3)) * 1.5;
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      this.title(ctx, 'VS', 0, m.net ? 110 : 150, 0, 'center', '#ff3355');
      ctx.restore();
    }
    if (m.stage) { // cup stage banner
      ctx.globalAlpha = k;
      ctx.fillStyle = '#10142e';
      roundRect(ctx, W / 2 - 230, 26, 460, 70, 16); ctx.fill();
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText(m.stage.label || (m.stage.experimental ? 'EXPERIMENTAL ARENA' : m.stage.secret ? 'SECRET STAGE' : m.boss ? `STAGE ${m.stageNo}  ·  BOSS FIGHT` : `STAGE ${m.stageNo} OF ${CUP.stages}`), W / 2, 46);
      this.title(ctx, m.stage.name.toUpperCase(), 76, 30, W / 2, 'center', m.boss ? m.boss.def.color : m.theme.accent);
      if (m.boss) {
        ctx.font = 'bold 18px system-ui, sans-serif';
        // (a dark edge: these lines cross the white divider, which would swallow a letter)
        const edged = (text, y, color) => {
          ctx.lineJoin = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,12,30,0.9)'; ctx.strokeText(text, W / 2, y);
          ctx.fillStyle = color; ctx.fillText(text, W / 2, y);
        };
        edged(m.boss.solo ? (m.teams ? m.boss.def.words.coop : m.boss.def.words.goal) : 'Most damage to the boss wins the stage', H - 70, '#ffffff');
        if (m.stageNo) { // (a cup stage: losing ends the cup)
          ctx.font = 'bold 15px system-ui, sans-serif';
          edged('Lose to the boss and your cup is over!', H - 96, '#ff5d73');
        }
      }
      ctx.globalAlpha = 1;
    }
    // (still fetching the arena's world past the splash's end: say so, with a spinner of dots)
    const loading = game.vsT <= 0 && !game.arenaReady;
    const skip = loading ? `Loading the arena${'.'.repeat(1 + Math.floor(this.time * 3) % 3)}`
      : `${m.party && m.party.noBots ? 'No bots' : AI_LEVELS[m.difficulty].name}  ·  ${Input.touch ? 'TAP' : 'ENTER'} to skip`;
    ctx.font = '17px system-ui, sans-serif'; // (on a dark pill: it sits across the white divider)
    const sw = ctx.measureText(skip).width + 28;
    ctx.fillStyle = 'rgba(10,12,30,0.7)'; roundRect(ctx, W / 2 - sw / 2, H - 46, sw, 32, 16); ctx.fill();
    this.hint(ctx, skip, H - 30);
    this.buttons.push({ x: 0, y: 0, w: W, h: H, onClick: () => { game.vsT = 0; } });
  },

  // ---------- match HUD ----------

  // The camera test arena: which angle this is, and a button to switch (V or a number key on the keyboard).
  drawCamTest(ctx, m) {
    const cams = Render3D.camList(m), k = Render3D.camIndex(m), c = cams[k], w = 300, x = 16, y = 12; // (top left: clear of the HUD)
    ctx.save();
    ctx.fillStyle = 'rgba(10,12,28,0.78)';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, 46, 10) : ctx.rect(x, y, w, 46); ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54a';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillText(`CAMERA ${k + 1}/${cams.length}: ${c.name}`, x + w / 2, y + 20);
    ctx.fillStyle = '#c8cde8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(Input.touch ? 'Tap ◀ ▶ to switch' : `C: next angle   1-9, 0: pick one`, x + w / 2, y + 38);
    ctx.restore();
    const prev = () => Render3D.setCam((k + cams.length - 1) % cams.length, m);
    if (Input.touch) { // phones: big thumb-sized back / next buttons (the move zones start lower down, at y 150)
      this.button(ctx, x + w + 10, y - 4, 96, 70, '◀', prev, { color: '#4a148c', size: 34 });
      this.button(ctx, x + w + 114, y - 4, 96, 70, '▶', () => Render3D.setCam(null, m), { color: '#6a1b9a', size: 34 });
    } else {
      this.button(ctx, x + w + 8, y + 6, 46, 34, '◀', prev, { color: '#4a148c', size: 14 });
      this.button(ctx, x + w + 60, y + 6, 70, 34, 'NEXT', () => Render3D.setCam(null, m), { color: '#6a1b9a', size: 14 });
    }
  },

  // Your own ability, just used (Match.banner): a big card above your sled with its badge, its name and what it does
  // said to you (ABILITIES[id].you). It pops in, holds, and fades; in local co-op it names whose it was.
  drawPowerBanner(ctx, match) {
    const B = match.banner;
    if (!B) return;
    const a = ABILITIES[B.key], age = B.max - B.t, p = B.p;
    const pop = age < 0.12 ? 0.6 + age / 0.12 * 0.5 : age < 0.22 ? 1.1 - (age - 0.12) / 0.1 * 0.1 : 1;
    // (over the bottom-left corner tower: never on the field, a bot or a lives bar; on a phone, whose touch pads take
    // the bottom, in the right margin under the pause button)
    const w = 430, h = 74, x = Input.touch ? W + SCREEN.ex - w / 2 - 18 : -SCREEN.ex + w / 2 + 18, y = (Input.touch ? 200 : H - 70) - Math.min(age, 0.3) * 10;
    ctx.save();
    ctx.globalAlpha = Math.min(1, B.t / 0.3);
    ctx.translate(x, y); ctx.scale(pop, pop);
    ctx.shadowColor = a.color; ctx.shadowBlur = 24;
    ctx.fillStyle = 'rgba(10,12,30,0.9)'; this.skewBox(ctx, -w / 2, -h / 2, w, h, 16); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 4; ctx.strokeStyle = a.color; this.skewBox(ctx, -w / 2, -h / 2, w, h, 16); ctx.stroke();
    drawAbilityBadge(ctx, B.key, -w / 2 + 46, 0, 25 + Math.sin(age * 14) * Math.max(0, 1 - age * 2) * 4);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const name = a.name.toUpperCase() + '!';
    ctx.font = '22px Bungee, system-ui, sans-serif'; ctx.lineJoin = 'round';
    ctx.lineWidth = 6; ctx.strokeStyle = '#10142e'; ctx.strokeText(name, -w / 2 + 84, -13, w - 104);
    ctx.fillStyle = a.color; ctx.fillText(name, -w / 2 + 84, -13, w - 104);
    ctx.font = 'bold 14px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
    ctx.fillText(a.you || a.info, -w / 2 + 86, 17, w - 104);
    if (match.coop) { // (local co-op: whose it was, in their colour)
      const tag = match.tag(p); ctx.font = 'bold 13px system-ui, sans-serif';
      const tw = ctx.measureText(tag).width + 14;
      ctx.fillStyle = p.ctrl ? this.COOP[Math.max(0, p.pn - 1)].color : p.char.color;
      roundRect(ctx, -w / 2 + 24, -h / 2 - 10, tw, 20, 6); ctx.fill();
      ctx.fillStyle = '#10142e'; ctx.fillText(tag, -w / 2 + 31, -h / 2);
    }
    ctx.restore();
  },

  drawHUD(ctx, match, game) {
    this.drawPowerBanner(ctx, match);
    if (View.mode === '3d') { this.drawCompactHUD(ctx, match, game); return; }
    match.drawDuel(ctx, true); // (the test duel's speed readout, under the cards)
    const sideNames = ['YOU', 'LEFT', 'TOP', 'RIGHT'];
    const touch = Input.touch;
    // on touch devices the cards shrink to keep the bottom-left corner clear for your thumb
    const L = touch
      ? { top: 22, h: 118, gap: 8, botY: 42, botR: 24, name: 28, side: 52, meter: 42, lives: 84, livesR: 8, chips: 94 }
      : { top: 40, h: 148, gap: 14, botY: 54, botR: 28, name: 34, side: 62, meter: 52, lives: 104, livesR: 10, chips: 120 };
    match.players.forEach((p, k) => {
      if (p.absent) return; // the vault is a solo run
      const x = 22, y = L.top + k * (L.h + L.gap), w = 276, h = L.h;
      ctx.globalAlpha = p.alive ? 1 : 0.45;
      ctx.fillStyle = p.ctrl ? '#2f3a80' : '#232a5c';
      roundRect(ctx, x, y, w, h, 14);
      ctx.fill();
      ctx.fillStyle = match.teams ? TEAMS[p.team].color : p.char.color;
      roundRect(ctx, x, y, 8, h, 4);
      ctx.fill();
      drawBot(ctx, x + 52, y + L.botY, L.botR, p.char.color, ARENA.CX, ARENA.CY, p.char.id);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.char.name, x + 96, y + L.name);
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillStyle = match.teams ? TEAMS[p.team].color : 'rgba(255,255,255,0.6)';
      // in 2v2: whose bot it is and its team
      const who = p.pn ? match.tag(p) : match.teams && p.team === 0 ? 'ALLY' : sideNames[k];
      ctx.fillText(match.teams ? `${who} · ${TEAMS[p.team].name.split(' ')[0]}` : sideNames[k], x + 96, y + L.side);

      if (p.alive) {
        // boost meter
        const full = CFG.boostCooldown / p.char.boost, f = 1 - p.boostCd / full, ready = p.boostCd <= 0;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        roundRect(ctx, x + 160, y + L.meter, 96, 12, 6); ctx.fill();
        ctx.fillStyle = ready ? '#ffb347' : '#8a6a40';
        roundRect(ctx, x + 160, y + L.meter, Math.max(12, 96 * f), 12, 6); ctx.fill();
        if (ready && p.human) {
          ctx.font = 'bold 11px system-ui, sans-serif';
          ctx.fillStyle = '#10142e';
          ctx.textAlign = 'center';
          ctx.fillText('BOOST', x + 208, y + L.meter + 6);
          ctx.textAlign = 'left';
        }

        // ability meter, with the ability's name once it's charged
        const ab = p.ability, af = 1 - p.abilityCd / ab.cd, aReady = p.abilityCd <= 0 && !p.armed;
        const ay = y + L.meter + 18;
        drawAbilityBadge(ctx, p.char.ability, x + 150, ay + 7, 10);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        roundRect(ctx, x + 166, ay, 90, 14, 7); ctx.fill();
        ctx.globalAlpha *= aReady ? 0.6 + Math.sin(this.time * 8) * 0.4 : 0.55;
        ctx.fillStyle = ab.color;
        roundRect(ctx, x + 166, ay, Math.max(14, 90 * (p.armed ? 1 : af)), 14, 7); ctx.fill();
        ctx.globalAlpha = p.alive ? 1 : 0.45;
        if (aReady || p.armed) {
          ctx.font = 'bold 11px system-ui, sans-serif';
          ctx.fillStyle = '#10142e';
          ctx.textAlign = 'center';
          ctx.fillText(p.armed ? 'ARMED' : ab.name.toUpperCase(), x + 211, ay + 8);
          ctx.textAlign = 'left';
        }

        if (match.vault) { // no lives in the vault, just a reminder of what a goal costs
          ctx.font = 'bold 16px system-ui, sans-serif';
          ctx.fillStyle = p.lifeFlash > 0 ? '#ff5d73' : 'rgba(255,255,255,0.75)';
          ctx.fillText(`Core hit: -${VAULT.penalty}s`, x + 22, y + L.lives);
        } else this.drawLives(ctx, match, p, x, y, L);
        let ex = x + 22;
        for (const key of ['magnet', 'grow', 'turbo', 'shield']) {
          if (p[key] > 0) {
            const def = POWERUPS[key];
            ctx.fillStyle = '#1c2133';
            roundRect(ctx, ex, y + L.chips, 50, 22, 6); ctx.fill();
            ctx.strokeStyle = def.color;
            ctx.lineWidth = 2;
            ctx.stroke();
            drawPowerIcon(ctx, key, ex + 12, y + L.chips + 11, 9);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 13px system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(`${Math.ceil(p[key])}s`, ex + 24, y + L.chips + 12);
            ex += 53;
          }
        }
      } else if (p.sitOut) {
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('SITS THIS ONE OUT', x + 24, y + L.lives - 4);
        ctx.font = '14px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(`${match.boss && match.boss.solo ? 'A one-on-one boss fight' : 'The boss has the top wall'}  ·  +${CUP.sitOutPoints} pts`, x + 24, y + L.lives + 22);
      } else {
        ctx.font = 'bold 26px system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(match.boss ? 'SCRAPPED' : `SCRAPPED · ${ordinal(p.place)}`, x + 24, y + L.lives + 8);
      }
      ctx.globalAlpha = 1;
    });

    // right panel
    const rx = 1000; // (screen spots, not arena ones: the arena's size doesn't move the HUD)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    const v = match.vault, t = Math.floor(v ? Math.ceil(v.time) : match.time); // the vault counts down
    if (v && v.time < 10 && v.time > 0) ctx.fillStyle = Math.floor(v.time * 4) % 2 ? '#ff5d73' : '#ffffff';
    ctx.fillText(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, rx, 70);
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(`${match.level.name} · ${match.balls.length} bolt${match.balls.length === 1 ? '' : 's'}`, rx, 108);

    const st = match.stage;
    if (st) { // cup stage: which stage this is and its hazard
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText(st.label || (st.experimental ? 'EXPERIMENTAL ARENA' : st.secret ? 'SECRET STAGE' : `STAGE ${match.stageNo} / ${CUP.stages}`), rx, 146);
      ctx.font = 'italic 900 25px system-ui, sans-serif';
      ctx.fillStyle = match.theme.accent;
      ctx.fillText(st.name.toUpperCase(), rx, 172);
      this.wrapText(ctx, st.tip, rx, 200, W + SCREEN.ex - rx - 16, 17, '14px system-ui, sans-serif', 'rgba(255,255,255,0.75)', 5); // (the panel is narrow: over a few lines)
    }
    if (match.boss) this.drawBossPanel(ctx, match, rx, 292);
    else if (v) this.drawVaultPanel(ctx, match, rx, 292);
    else if (st && !touch) this.drawLegend(ctx, rx, 300, 34, false);
    else if (!st) this.drawLegend(ctx, rx, 165, touch ? 30 : 50, !touch);
    if (touch) this.drawPads(ctx, match);
    else {
      if (match.coop && !match.net) { // each local player's keys (or buttons) on their wall
        const hs = match.players.filter(p => p.ctrl);
        hs.forEach((p, k) => {
          const l = ctrlLabels(p.ctrl, p.i);
          this.hint(ctx, `P${p.pn}: ${l.move.join(' ')} move · ${l.push} push ·${CFG.boostOn ? ` ${l.boost} boost ·` : ''} ${l.ability}`, 652 - 26 * (hs.length - k), rx, 'left');
        });
      } else {
        this.hint(ctx, '← → move  ·  SPACE push', 600, rx, 'left');
        this.hint(ctx, CFG.boostOn ? 'SHIFT boost  ·  E ability' : 'E ability', 626, rx, 'left');
      }
      this.hint(ctx, 'P pause  ·  M mute', 652, rx, 'left');
    }

    this.button(ctx, W - 90, 30, 60, 60, 'II', () => game.pause(), { color: '#2a3166', size: 24 });
    this.muteButton(ctx, W - 128, 60, 24);
  },

  // HUD for the 3D view, where the arena fills the screen: just the clock and pause button (each bot's info is
  // on the screen over its pillar), plus the boss's card in boss fights, or your card and the run's in the vault.
  drawCompactHUD(ctx, match, game) {
    // gaps between the outer and inner cards leave the far pillars' tops (and the vault's signs) in view
    const w = 250, h = 90, y = 6;
    if (match.vault) { // the vault's pillars show its holes, so you and the run get cards up here
      this.drawVaultCard(ctx, match, 328, y, w, h);
      this.drawMiniCard(ctx, match, match.players[0], 702, y, w, h);
    } else if (match.boss) { // its health along the bottom middle, like a boss bar; what it's up to in a card top left
      if (!(match.winner && match.victoryT > 1)) this.drawBossBar(ctx, match); // (it makes way for the victory screen's "continue")
      this.drawBossCard(ctx, match, 16, y, w + 30, 62, false);
    } else if (match.keeper) this.drawKeeperBar(ctx, match);
    // (everyone's lives, meters and power-ups are on the screens over their pillars, see Render3D.paintDisplay)
    if (!Render3D.displays.length) this.drawCalloutFeed(ctx, match);
    this.drawNoticeFeed(ctx, match);
    this.drawPartyCard(ctx, match);
    if (Input.touch) this.drawPads(ctx, match);
    this.button(ctx, W + SCREEN.ex - 60, 104, 48, 34, 'II', () => game.pause(), { color: '#2a3166', size: 18 });
    this.muteButton(ctx, W + SCREEN.ex - 86, 121, 17); // (beside the pause button: lower down, the touch steering zones would take the tap)
    if (match.boss || match.keeper) return; // the boss stands up there; its card shows the clock (the vault: Nugget's bar is there)
    const v = match.vault, t = Math.floor(v ? Math.ceil(v.time) : match.time);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // (a dark edge keeps them readable over the bright arenas: the desert's sand, the snow, the sky dock's clouds)
    const clock = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, bolts = `${match.balls.length} bolt${match.balls.length === 1 ? '' : 's'}`;
    ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(10,12,30,0.5)';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.lineWidth = 5; ctx.strokeText(clock, W / 2, 34);
    ctx.fillStyle = v && v.time < 10 && v.time > 0 && Math.floor(v.time * 4) % 2 ? '#ff5d73' : '#ffffff';
    ctx.fillText(clock, W / 2, 34);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.lineWidth = 3; ctx.strokeText(bolts, W / 2, 62);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(bolts, W / 2, 62);
    if (match.teams) this.drawTeamBars(ctx, match);
  },

  // 2v2: one shared life bar per team either side of the clock (your team on the left), draining toward the clock.
  drawTeamBars(ctx, match) {
    const bw = 230, bh = 22, y = 30;
    [0, 1].forEach(t => {
      const left = t === 0, tm = TEAMS[t], lives = match.teamLives(t), f = clamp(lives / match.teamMax(t), 0, 1);
      const x = left ? W / 2 - 70 - bw : W / 2 + 70, flash = match.teamFlash(t) && Math.floor(this.time * 16) % 2;
      ctx.fillStyle = 'rgba(10,12,30,0.8)'; roundRect(ctx, x - 4, y - 4, bw + 8, bh + 8, 14); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; roundRect(ctx, x, y, bw, bh, 11); ctx.fill();
      ctx.fillStyle = flash ? '#ffffff' : tm.color;
      if (f > 0) { const fw = Math.max(bh, bw * f); roundRect(ctx, left ? x + bw - fw : x, y, fw, bh, 11); ctx.fill(); }
      ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = '#10142e';
      ctx.textAlign = left ? 'left' : 'right';
      const nx = left ? x + 12 : x + bw - 12;
      ctx.strokeText(lives, nx, y + bh / 2 + 1); ctx.fillStyle = '#ffffff'; ctx.fillText(lives, nx, y + bh / 2 + 1);
      ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = tm.color;
      const tags = match.teamTags(t);
      ctx.fillText(tags ? `${tm.name} · ${tags}` : tm.name, left ? x : x + bw, y + bh + 16);
    });
  },

  // Abilities used and power-ups grabbed (Match.callouts), as a stack of small cards in the screen's left margin,
  // newest on top, so they never cover the arena or the bolts: who (a tab in their colour), an icon, the name,
  // and what it does (wrapped onto a second line when long).
  drawCalloutFeed(ctx, match) {
    const x0 = -SCREEN.ex + 10, maxW = Math.max(230, Math.min(300, SCREEN.ex + 220));
    let y = match.boss ? 112 : 150;
    for (const c of [...match.callouts].reverse()) {
      const p = c.p, who = match.tag(p);
      ctx.font = '13px system-ui, sans-serif';
      // the info, wrapped to the card's width
      const lines = [];
      for (const word of c.info.split(' ')) {
        const tryLine = lines.length ? lines[lines.length - 1] + ' ' + word : word;
        if (lines.length && ctx.measureText(tryLine).width > maxW - 58) lines.push(word);
        else if (lines.length) lines[lines.length - 1] = tryLine; else lines.push(word);
      }
      const h = 30 + lines.length * 16, age = c.max - c.life;
      ctx.save();
      ctx.globalAlpha = Math.min(1, c.life * 2.5, age * 8);
      ctx.translate(Math.min(0, (age - 0.15) * 300), 0); // slides in from the left edge
      ctx.fillStyle = 'rgba(12,15,35,0.85)';
      roundRect(ctx, x0, y, maxW, h, 10); ctx.fill();
      ctx.fillStyle = c.color;
      roundRect(ctx, x0, y, 5, h, 3); ctx.fill();
      if (c.kind === 'power') drawPowerIcon(ctx, c.key, x0 + 26, y + h / 2, 10);
      else drawAbilityBadge(ctx, c.key, x0 + 26, y + h / 2, 13);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 12px system-ui, sans-serif';
      const tw = ctx.measureText(who).width + 12;
      ctx.fillStyle = p.char.color;
      roundRect(ctx, x0 + 46, y + 7, tw, 15, 5); ctx.fill();
      ctx.fillStyle = '#10142e';
      ctx.fillText(who, x0 + 52, y + 15);
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillStyle = c.color;
      ctx.fillText(c.title, x0 + 54 + tw, y + 15, maxW - 62 - tw); // (squeezed to fit: WRECKING BALL ran off the card)
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      lines.forEach((l, k) => ctx.fillText(l, x0 + 46, y + 32 + k * 16));
      ctx.restore();
      y += h + 8;
    }
  },

  // The match's news (Match.notices) and hazard explainers (Match.tips) as small cards in the screen's right margin, so
  // nothing's written over the field: a colour bar, the news in bold, and for an explainer what it does, wrapped.
  drawPartyCard(ctx, match) { // party mode's wheel, top left: goals to the next spin, the wheel turning, or the rule that's on and its time
    const P = (match.sky || []).find(h => h instanceof SkyParty); if (!P || match.winner) return;
    const x = 12 - SCREEN.ex, y = 8, w = 284, h = 92, keys = Object.keys(PARTY_RULES), D = P.state === 'on' ? P.def : null, t = this.time;
    ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(12,15,35,0.88)'; roundRect(ctx, x, y, w, h, 12); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = D ? D.color : P.state === 'spin' ? `hsl(${t * 300 % 360},90%,65%)` : '#3a4274'; ctx.stroke();
    if (P.state === 'spin') { // the names roll past and slow down on the one it'll be
      const n = keys.length, end = keys.indexOf(P.next), pos = end + 17 - P.turn; ctx.beginPath(); ctx.rect(x + 4, y + 4, w - 8, h - 8); ctx.clip();
      for (let k = -1; k <= 2; k++) { const i = Math.floor(pos) + k, d = PARTY_RULES[keys[((i % n) + n) % n]], yy = y + h / 2 + (i - pos) * 34, a = 1 - Math.min(0.8, Math.abs(i - pos) * 0.7); ctx.globalAlpha = a; ctx.fillStyle = d.color; ctx.font = `bold ${Math.round(16 + 6 * a)}px system-ui, sans-serif`; ctx.fillText(d.name, x + 30, yy, w - 44); }
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(x + 8, y + h / 2 - 8); ctx.lineTo(x + 22, y + h / 2); ctx.lineTo(x + 8, y + h / 2 + 8); ctx.fill();
    } else if (D) {
      ctx.fillStyle = D.color; ctx.font = 'bold 19px system-ui, sans-serif'; ctx.fillText(D.name, x + 14, y + 20, w - 28); ctx.fillStyle = '#e8ebff'; ctx.font = '13px system-ui, sans-serif';
      const L = ['']; for (const word of D.info.split(' ')) { const s = L[L.length - 1] + (L[L.length - 1] ? ' ' : '') + word; if (ctx.measureText(s).width > w - 28) L.push(word); else L[L.length - 1] = s; } L.slice(0, 2).forEach((s, k) => ctx.fillText(s, x + 14, y + 42 + k * 16, w - 28));
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; roundRect(ctx, x + 14, y + h - 14, w - 28, 6, 3); ctx.fill(); ctx.fillStyle = D.color; roundRect(ctx, x + 14, y + h - 14, Math.max(6, (w - 28) * clamp(P.t / D.time, 0, 1)), 6, 3); ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.fillText('PARTY MODE', x + 14, y + 22); ctx.fillStyle = '#b9c0e8'; ctx.font = '13px system-ui, sans-serif'; ctx.fillText(`${Math.max(1, P.left)} more goal${P.left > 1 ? 's' : ''} and the rules change`, x + 14, y + 44, w - 28);
      for (let k = 0; k < PARTY_MODE.goals; k++) { ctx.fillStyle = k < PARTY_MODE.goals - Math.max(0, P.left) ? '#ffd23f' : 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(x + 24 + k * 26, y + 70, 8, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
    if (DEV && !Input.touch && !match.demo) keys.forEach((k, i) => this.button(ctx, W + SCREEN.ex - 158, H - 4 - (keys.length - i) * 30, 146, 25, 'TRY: ' + PARTY_RULES[k].name.split(',')[0], () => { if (!(match.countdown > 0) && P.state !== 'spin') P.spin(k); }, { color: P.rule === k ? '#00a84a' : '#3a2a5a', size: 11 })); // (testing: any rule, at once)
  },

  drawNoticeFeed(ctx, match) {
    const w = Math.max(222, Math.min(290, SCREEN.ex + 214)), x = W + SCREEN.ex - w - 8, top = Input.touch ? 246 : 152, floor = Input.touch ? 450 : 560;
    const wrap = (s, font, max) => {
      ctx.font = font; const out = [];
      for (const word of s.split(' ')) { const next = out.length ? out[out.length - 1] + ' ' + word : word; if (!out.length || ctx.measureText(next).width > max) out.push(word); else out[out.length - 1] = next; }
      return out;
    };
    let y = top;
    // the power-up on the field, on top: its symbol, name and what it does, for as long as it's there
    const powers = match.demo ? [] : match.powerups.map(pu => { const d = POWERUPS[pu.type]; return { power: pu.type, title: d.label.toUpperCase(), info: `${d.info}. Hit it with a bolt!`, color: d.color, life: pu.life, max: pu.life + pu.t }; });
    for (const c of [...powers, ...[...match.notices].reverse(), ...match.tips.filter(q => !/^power:/.test(q.key))]) {
      const T = c.title || c.str, bold = `bold ${c.str && c.str[0] === '"' ? 14 : 15}px system-ui, sans-serif`;
      const ix = c.power ? 44 : 0, head = wrap(T, bold, w - 30 - ix), info = c.info ? wrap(c.info, '13px system-ui, sans-serif', w - 30 - ix) : [];
      const h = 16 + head.length * 19 + info.length * 17, age = c.max - c.life;
      if (y > top && y + h > floor) break; // (what doesn't fit waits)
      ctx.save();
      ctx.globalAlpha = Math.min(1, c.life * 2.5, c.old ? 1 : age * 8);
      ctx.translate(c.old ? 0 : Math.max(0, (0.15 - age) * 300), 0); // slides in from the right edge
      ctx.fillStyle = 'rgba(12,15,35,0.85)'; roundRect(ctx, x, y, w, h, 10); ctx.fill();
      ctx.fillStyle = c.color; roundRect(ctx, x + w - 5, y, 5, h, 3); ctx.fill();
      if (c.power) drawPowerIcon(ctx, c.power, x + 30, y + h / 2, 21);
      ctx.fillStyle = c.color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = bold; head.forEach((l, k) => ctx.fillText(l, x + 13 + ix, y + 18 + k * 19));
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillStyle = '#ffffff'; head.forEach((l, k) => ctx.fillText(l, x + 13 + ix, y + 18 + k * 19)); ctx.restore(); // (lightened: a deep blue was hard to read)
      ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
      info.forEach((l, k) => ctx.fillText(l, x + 13 + ix, y + 16 + head.length * 19 + k * 17));
      ctx.restore();
      y += h + 7;
    }
  },

  // One bot's small card: face, name, boost and ability meters, lives (or what's going on with it).
  drawMiniCard(ctx, match, p, x, y, w, h) {
    ctx.globalAlpha = p.alive ? 0.92 : 0.45;
    ctx.fillStyle = p.human ? '#2f3a80' : '#1d2350';
    roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.fillStyle = p.char.color;
    roundRect(ctx, x, y, 7, h, 4); ctx.fill();
    drawBot(ctx, x + 36, y + 34, 20, p.char.color, ARENA.CX, ARENA.CY, p.char.id);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillStyle = p.human ? '#ffcc33' : '#ffffff';
    ctx.fillText(p.human ? 'YOU' : p.char.name, x + 64, y + 20);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(match.boss ? `DAMAGE ${p.dmg}` : p.human ? p.char.name.toUpperCase() : ['', 'LEFT', 'TOP', 'RIGHT'][p.i], x + 64, y + 40);
    if (!p.alive) {
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(match.boss ? 'SCRAPPED' : `SCRAPPED · ${ordinal(p.place)}`, x + 16, y + 72);
      ctx.globalAlpha = 1;
      return;
    }
    // boost (top) and ability (below, with its badge) meters
    const full = CFG.boostCooldown / p.char.boost, bf = 1 - p.boostCd / full, mx = x + w - 88;
    if (CFG.boostOn) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(ctx, mx, y + 14, 78, 10, 5); ctx.fill();
      ctx.fillStyle = p.boostCd <= 0 ? '#ffb347' : '#8a6a40';
      roundRect(ctx, mx, y + 14, Math.max(10, 78 * bf), 10, 5); ctx.fill();
    }
    const ab = p.ability, af = p.armed ? 1 : 1 - p.abilityCd / ab.cd, aReady = p.abilityCd <= 0 && !p.armed;
    drawAbilityBadge(ctx, p.char.ability, mx - 4, y + 37, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, mx + 8, y + 31, 70, 12, 6); ctx.fill();
    ctx.globalAlpha *= aReady ? 0.6 + Math.sin(this.time * 8) * 0.4 : 0.6;
    ctx.fillStyle = ab.color;
    roundRect(ctx, mx + 8, y + 31, Math.max(12, 70 * af), 12, 6); ctx.fill();
    ctx.globalAlpha = 0.92;
    // lives (the vault has none: a goal there costs time)
    if (match.vault) {
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillStyle = p.lifeFlash > 0 ? '#ff5d73' : 'rgba(255,255,255,0.75)';
      ctx.fillText(`Core hit: -${VAULT.penalty}s`, x + 16, y + 64);
    } else {
      const max = p.maxLives || match.maxLives, hf = p.lives / max, hx = x + 16, hw = w - 64, hy = y + 57;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(ctx, hx, hy, hw, 13, 6.5); ctx.fill();
      ctx.fillStyle = p.lifeFlash > 0 && Math.floor(p.lifeFlash * 16) % 2 ? '#ffffff' : hf > 0.3 ? '#ff5d73' : '#ff2e4d';
      if (p.lives > 0) { roundRect(ctx, hx, hy, Math.max(13, hw * hf), 13, 6.5); ctx.fill(); }
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.lives, hx + hw + 10, hy + 7);
    }
    // power-ups it has running
    let ex = x + 16;
    for (const key of ['magnet', 'grow', 'turbo', 'shield']) {
      if (!(p[key] > 0)) continue;
      ctx.fillStyle = '#1c2133';
      roundRect(ctx, ex, y + 74, 44, 15, 5); ctx.fill();
      ctx.strokeStyle = POWERUPS[key].color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      drawPowerIcon(ctx, key, ex + 9, y + 81.5, 6);
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${Math.ceil(p[key])}s`, ex + 19, y + 82);
      ex += 48;
    }
    ctx.globalAlpha = 1;
  },

  // The boss's health bar across the top middle of the screen: its name and phase over a wide bar (the notches
  // are where its next phases start), flashing white as it takes a hit.
  drawBossBar(ctx, match) {
    // along the bottom, under your goal: up top it would hide the boss's crown
    const B = match.boss, d = B.def, bw = 520, bh = 20, x = W / 2 - bw / 2, top = H - 60, y = top + 30;
    ctx.save();
    ctx.fillStyle = 'rgba(10,12,30,0.85)'; this.skewBox(ctx, x - 4, top, bw + 8, 56, 12); ctx.fill();
    ctx.fillStyle = d.color; this.skewBox(ctx, x - 4, top, bw + 8, 4, 2); ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = 'italic 900 16px system-ui, sans-serif';
    ctx.fillStyle = d.color;
    ctx.fillText(d.name, x + 6, top + 17, bw - 130);
    ctx.textAlign = 'right';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(`PHASE ${B.phase} / ${d.seq.length}`, x + bw - 6, top + 17);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    this.skewBox(ctx, x + 6, y, bw - 12, bh, 6); ctx.fill();
    const f = clamp(B.hp / B.maxHp, 0, 1);
    if (f > 0) { ctx.fillStyle = B.flash > 0 ? '#ffffff' : d.color; this.skewBox(ctx, x + 6, y, Math.max(14, (bw - 12) * f), bh, 6); ctx.fill(); }
    ctx.fillStyle = 'rgba(16,20,46,0.85)';
    for (const p of d.phaseAt || []) ctx.fillRect(x + 6 + (bw - 12) * p - 1.5, y, 3, bh);
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,12,30,0.8)';
    ctx.strokeText(`${B.hp} / ${B.maxHp}`, W / 2, y + bh / 2 + 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${B.hp} / ${B.maxHp}`, W / 2, y + bh / 2 + 1);
    ctx.restore();
  },

  // The Gold Vault: Nugget's health as a boss bar across the top (his gold), with the cave gate's state under it.
  drawKeeperBar(ctx, match) {
    const V = match.keeper, p = V.p, bw = 520, bh = 20, x = W / 2 - bw / 2, y = 30, t = this.time;
    ctx.save();
    ctx.fillStyle = 'rgba(10,12,30,0.85)'; this.skewBox(ctx, x - 4, 4, bw + 8, y + bh + 26, 12); ctx.fill();
    ctx.fillStyle = '#ffd700'; this.skewBox(ctx, x - 4, 4, bw + 8, 4, 2); ctx.fill();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = 'italic 900 16px system-ui, sans-serif'; ctx.fillStyle = '#ffd700';
    ctx.fillText(V.rage ? 'NUGGET, THE VAULT KEEPER  ·  FURIOUS!' : 'NUGGET, THE VAULT KEEPER', x + 6, 18);
    ctx.textAlign = 'right'; ctx.font = 'bold 12px system-ui, sans-serif';
    const D = V.door, shut = D.state === 'shut' || D.state === 'warn';
    ctx.fillStyle = shut ? (D.state === 'warn' && Math.floor(t * 8) % 2 ? '#ffffff' : '#ff5d73') : '#7CFC9A';
    ctx.fillText(D.state === 'shut' ? 'CAVE GATE SHUT' : D.state === 'warn' ? 'GATE CLOSING!' : 'CAVE GATE OPEN', x + bw - 6, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; this.skewBox(ctx, x + 6, y, bw - 12, bh, 6); ctx.fill();
    const f = clamp(p.lives / p.maxLives, 0, 1);
    if (f > 0) {
      ctx.fillStyle = p.lifeFlash > 0 ? '#ffffff' : V.rage ? '#ff9f1a' : '#ffd700';
      this.skewBox(ctx, x + 6, y, Math.max(14, (bw - 12) * f), bh, 6); ctx.fill();
    }
    ctx.fillStyle = 'rgba(16,20,46,0.85)'; ctx.fillRect(x + 6 + (bw - 12) * KEEPER.rage - 1.5, y, 3, bh); // (where he gets furious)
    ctx.textAlign = 'center'; ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,12,30,0.8)'; ctx.strokeText(`${p.lives} / ${p.maxLives}`, W / 2, y + bh / 2 + 1);
    ctx.fillStyle = '#ffffff'; ctx.fillText(`${p.lives} / ${p.maxLives}`, W / 2, y + bh / 2 + 1);
    ctx.restore();
  },

  // The boss's small card (in the slot of the bot sitting the stage out): health, phase, what it's doing.
  // bar false: without its name and health (the boss bar along the top shows those).
  drawBossCard(ctx, match, x, y, w, h, bar = true) {
    const B = match.boss, d = B.def;
    ctx.fillStyle = 'rgba(29,35,80,0.92)';
    roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.fillStyle = d.color;
    roundRect(ctx, x, y, 7, h, 4); ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const dy = bar ? 0 : -42; // (no bar: the status and clock move up)
    if (bar) {
      ctx.font = 'italic 900 17px system-ui, sans-serif';
      ctx.fillStyle = d.color;
      ctx.fillText(d.name, x + 16, y + 18, w - 120); // (squeezed to clear the phase on the right)
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.textAlign = 'right';
      ctx.fillText(`PHASE ${B.phase} / ${d.seq.length}`, x + w - 12, y + 18);
      ctx.textAlign = 'left';
      const bw = w - 28;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(ctx, x + 14, y + 32, bw, 16, 8); ctx.fill();
      if (B.hp > 0) { ctx.fillStyle = B.flash > 0 ? '#ffffff' : d.color; roundRect(ctx, x + 14, y + 32, Math.max(16, bw * B.hp / B.maxHp), 16, 8); ctx.fill(); }
      ctx.fillStyle = 'rgba(16,20,46,0.8)';
      for (const f of d.phaseAt) ctx.fillRect(x + 14 + bw * f - 1.5, y + 32, 3, 16);
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(`${B.hp} / ${B.maxHp}`, x + 14 + bw / 2, y + 41);
      ctx.textAlign = 'left';
    }
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = B.daze > 0 ? '#ffe066' : 'rgba(255,255,255,0.75)';
    ctx.fillText(B.status ? B.status() : B.daze > 0 ? (B.def.guard === 'hands' ? 'DAZED: hands up, hit him!' : 'DAZED: legs up, hit it!')
      : B.move ? `Attacking: ${B.move.def.name}` : B.solo ? 'Shoot between his hands!' : 'Most damage wins', x + 14, y + 64 + dy, w - 24);
    const out = match.players.find(p => p.sitOut), t = Math.floor(match.time);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, x + 14, y + 82 + dy);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    const who = !B.solo ? `${out.char.name} sits out (+${CUP.sitOutPoints})` : match.teams ? 'You two vs him' : 'Just you vs him';
    ctx.fillText(`${who}${match.stored ? `  ·  stored ${match.stored}` : match.ventHits ? `  ·  gold ${match.ventHits}` : ''}`, x + 52, y + 82 + dy);
  },

  // The vault run's card: holes cleared against the target, bolts sunk, and how it works.
  drawVaultCard(ctx, match, x, y, w, h) {
    const v = match.vault, f = Math.min(1, v.cleared / v.target), bw = w - 30;
    ctx.fillStyle = 'rgba(29,35,80,0.92)';
    roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.fillStyle = '#ffd700';
    roundRect(ctx, x, y, 7, h, 4); ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('HOLES CLEARED', x + 16, y + 18);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(`Bolts sunk: ${v.sunk}`, x + w - 14, y + 18);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, x + 16, y + 32, bw, 16, 8); ctx.fill();
    if (f > 0) { ctx.fillStyle = '#ffd700'; roundRect(ctx, x + 16, y + 32, Math.max(16, bw * f), 16, 8); ctx.fill(); }
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillStyle = f >= 1 ? '#10142e' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(`${v.cleared} / ${v.target}`, x + 16 + bw / 2, y + 41);
    ctx.textAlign = 'left';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = f >= 1 ? '#7CFC9A' : 'rgba(255,255,255,0.7)';
    ctx.fillText(f >= 1 ? 'Vault cracked! Keep scoring!' : 'Sink bolts in the glowing corner holes.', x + 16, y + 64);
    ctx.fillText(f >= 1 ? 'Coins for every bolt sunk.' : `Clear ${v.target} to win. The floor tilts!`, x + 16, y + 80);
  },

  // A player card's health bar, with a tick every 5 lives and the number beside it; flashes white when hit.
  drawLives(ctx, match, p, x, y, L) {
    const max = p.maxLives || match.maxLives, hx = x + 22, hw = 196, hh = L.livesR * 1.6, hy = y + L.lives - hh / 2, hf = p.lives / max;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, hx, hy, hw, hh, hh / 2); ctx.fill();
    ctx.fillStyle = p.lifeFlash > 0 && Math.floor(p.lifeFlash * 16) % 2 ? '#ffffff' : hf > 0.3 ? '#ff5d73' : '#ff2e4d';
    if (p.lives > 0) { roundRect(ctx, hx, hy, Math.max(hh, hw * hf), hh, hh / 2); ctx.fill(); }
    ctx.fillStyle = 'rgba(16,20,46,0.5)';
    const step = max > 15 ? 5 : 1; // short cup stages: one notch per life
    for (let l = step; l < max; l += step) ctx.fillRect(hx + hw * l / max - 1, hy, 2, hh);
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(p.lives, hx + hw + 10, y + L.lives + 1);
  },

  // The vault run: the clock, holes cleared against the target, and bolts sunk.
  drawVaultPanel(ctx, match, x, y) {
    const v = match.vault, w = 236;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('HOLES CLEARED', x, y);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, x, y + 14, w, 18, 9); ctx.fill();
    const f = Math.min(1, v.cleared / v.target);
    if (f > 0) { ctx.fillStyle = '#ffd700'; roundRect(ctx, x, y + 14, Math.max(18, w * f), 18, 9); ctx.fill(); }
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = f >= 1 ? '#10142e' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(`${v.cleared} / ${v.target}`, x + w / 2, y + 24);
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = f >= 1 ? '#7CFC9A' : 'rgba(255,255,255,0.75)';
    ctx.fillText(f >= 1 ? 'Vault cracked! Keep scoring' : `Clear ${v.target} to win the vault's bot`, x, y + 52);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(`Bolts sunk: ${v.sunk}`, x, y + 84);
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    const lines = ['Aim for the glowing holes', 'in the corner pillars.', 'Each sign shows the bolts', 'that hole still needs.',
      `Clearing one: +${VAULT.bonus}s`, 'Watch the arrows: the', 'floor tilts and bolts roll!'];
    lines.forEach((l, k) => ctx.fillText(l, x, y + 116 + k * 21));
  },

  // Boss health and the damage race (the stage's placing).
  drawBossPanel(ctx, match, x, y) {
    const B = match.boss, d = B.def, w = 236;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(`BOSS HEALTH  ·  PHASE ${B.phase} / ${d.seq.length}`, x, y);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, x, y + 14, w, 18, 9); ctx.fill();
    if (B.hp > 0) {
      ctx.fillStyle = B.flash > 0 ? '#ffffff' : d.color;
      roundRect(ctx, x, y + 14, Math.max(18, w * B.hp / B.maxHp), 18, 9); ctx.fill();
    }
    ctx.fillStyle = 'rgba(16,20,46,0.8)'; // where the next phases start
    for (const f of d.phaseAt) ctx.fillRect(x + w * f - 1.5, y + 14, 3, 18);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(`${B.hp} / ${B.maxHp}`, x + w / 2, y + 24);
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('DAMAGE  (most wins the stage)', x, y + 52);
    match.players.filter(p => !p.sitOut).sort((a, b) => b.dmg - a.dmg).forEach((p, k) => {
      const ry = y + 76 + k * 25;
      ctx.globalAlpha = p.alive ? 1 : 0.45;
      drawBot(ctx, x + 11, ry, 10, p.char.color, x + 11, ry + 50, p.char.id);
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillStyle = p.human ? '#ffcc33' : '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(p.char.name, x + 30, ry);
      ctx.textAlign = 'right';
      ctx.fillText(p.dmg, x + w, ry);
      ctx.globalAlpha = 1;
    });
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = B.daze > 0 ? '#ffe066' : 'rgba(255,255,255,0.75)'; // what it's doing right now
    ctx.fillText(B.status ? B.status() : B.daze > 0 ? 'DAZED: its legs are up, the mouth is wide open!' : B.move ? `Attacking: ${B.move.def.name}` : 'Watch for its next attack', x, y + 160);
    if (match.stored || match.ventHits) {
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillStyle = '#ffd700';
      ctx.fillText(match.stored ? `Bolts stored in his ship: ${match.stored}` : `Gold vents: ${match.ventHits}`, x, y + 186);
    }
  },

  // Power-up legend. info: show the one-line description under each name.
  drawLegend(ctx, rx, y0, row, info) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('Power-ups', rx, y0);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('Hit one with your bolt', rx, y0 + 25);
    Object.entries(POWERUPS).forEach(([key, def], k) => {
      const y = y0 + (info ? 63 : 50) + k * row, bs = info ? 32 : 26;
      ctx.fillStyle = '#1c2133';
      roundRect(ctx, rx, y - bs / 2, bs, bs, 8); ctx.fill();
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      drawPowerIcon(ctx, key, rx + bs / 2, y, bs * 0.4);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 17px system-ui, sans-serif';
      if (!info) { ctx.fillText(def.label, rx + 44, y); return; }
      ctx.fillText(def.label, rx + 44, y - 9);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(def.info, rx + 44, y + 11);
    });
  },

  // On-screen controls for phones/tablets: hold anywhere on the left or right half of the screen to move
  // (invisible, only a soft glow along that edge while held), with push, boost and ability buttons in the
  // bottom-right corner. A thumb that's moving keeps moving when it slides over a button (and fires it), and a
  // tap on a button never stops the other thumb's move (see Input.held). The top strip stays free for pause.
  drawPads(ctx, match) {
    const me = match.me;
    if (!me.alive || match.winner) return; // the victory screen is tap to continue
    const top = 150, ex = SCREEN.ex;

    // round pads whose ring fills as they recharge: PUSH (big, in the corner), BOOST to its left, ABILITY above
    const pad = (x, y, r, label, f, active, color, key, size) => {
      const ready = f >= 1;
      ctx.fillStyle = 'rgba(10,14,35,0.45)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = active ? color + '88' : ready ? color + '38' : 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = ready ? color : 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
      ctx.font = `italic 900 ${size}px system-ui, sans-serif`;
      ctx.fillStyle = ready ? '#ffffff' : 'rgba(255,255,255,0.45)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y);
      // square hit area well past the circle so near-misses still count
      Input.pads.push({ x: x - r - 26, y: y - r - 26, w: 2 * r + 52, h: 2 * r + 52, key });
    };
    const bx = W + ex - 112, by = H - 112;
    pad(bx, by, 74, 'PUSH', clamp(1 - me.pushCd / CFG.pushCooldown, 0, 1), me.pushT > 0, '#ffffff', 'Space', 30);
    if (CFG.boostOn) pad(bx - 205, H - 84, 58, 'BOOST', clamp(1 - me.boostCd / (CFG.boostCooldown / me.char.boost), 0, 1), me.boostT > 0, '#ffb347', 'ShiftLeft', 22);

    // ability: round pad above push (beside it while there's no boost button)
    const ab = me.ability, ar = 58, ax = CFG.boostOn ? bx - 10 : bx - 205, ay = CFG.boostOn ? by - 200 : H - 90;
    const af = me.armed ? 1 : clamp(1 - me.abilityCd / ab.cd, 0, 1), aReady = me.abilityCd <= 0 && !me.armed;
    ctx.globalAlpha = aReady ? 1 : 0.45;
    drawAbilityBadge(ctx, me.char.ability, ax, ay, ar - 8);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = ab.color;
    ctx.beginPath(); ctx.arc(ax, ay, ar, -Math.PI / 2, -Math.PI / 2 + af * Math.PI * 2); ctx.stroke();
    Input.pads.push({ x: ax - ar - 26, y: ay - ar - 26, w: 2 * ar + 52, h: 2 * ar + 52, key: 'KeyE' });
    // the move halves go last, so the buttons above win where they overlap
    Input.pads.push({ x: -ex, y: top, w: W / 2 + ex, h: H - top, key: 'left' }, { x: W / 2, y: top, w: W / 2 + ex, h: H - top, key: 'right' });
    for (const key of ['left', 'right']) {
      if (!Input.padHeld(key)) continue;
      const edge = key === 'left' ? -ex : W + ex - 120, g = ctx.createLinearGradient(edge, 0, edge + 120, 0);
      g.addColorStop(key === 'left' ? 0 : 1, 'rgba(255,204,51,0.35)');
      g.addColorStop(key === 'left' ? 1 : 0, 'rgba(255,204,51,0)');
      ctx.fillStyle = g;
      ctx.fillRect(edge, top, 120, H - top);
    }
  },

  // Phones held upright show the game tiny; ask to rotate.
  drawRotate(ctx) {
    this.dim(ctx, 0.92);
    ctx.save();
    ctx.translate(W / 2, H / 2 - 60);
    ctx.rotate(Math.sin(this.time * 2) * 0.4 - 0.4);
    ctx.strokeStyle = '#ffcc33';
    ctx.lineWidth = 10;
    roundRect(ctx, -60, -100, 120, 200, 18); ctx.stroke();
    ctx.restore();
    this.title(ctx, 'ROTATE YOUR DEVICE', H / 2 + 130, 56);
  },

  dim(ctx, a = 0.6) {
    ctx.fillStyle = `rgba(8,10,25,${a})`;
    ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, H);
  },

  // How to play: three pages (the goal, the controls for this device, tips), over whatever screen opened it.
  // Opened from the title's ? button (or H); training teaches the same thing hands-on.
  drawTutorial(ctx, game) {
    const tu = game.tutorial, pages = TUTORIAL_PAGES, x = W / 2 - 430, y = 90, w = 860, h = 540;
    this.dim(ctx, 0.75);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
    this.panel(ctx, x, y, w, h);
    const line =(text, ty, size = 21, color = '#ffffff', tx = W / 2, align = 'center') => {
      ctx.font = `${size}px system-ui, sans-serif`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.fillText(text, tx, ty);
    };
    const key = (label, kx, ky, kw = 56) => this.keycap(ctx, label, kx, ky, kw);
    if (tu.page === 0) { // the goal: a little arena with a bolt heading for a goal
      this.title(ctx, 'GUARD YOUR CORE', y + 50, 44);
      const ax = W / 2 - 300, ay = y + 110, s = 220, t = this.time;
      ctx.fillStyle = '#2a3044'; roundRect(ctx, ax, ay, s, s, 14); ctx.fill();
      [['#ffc94a', 0], ['#4cc9f0', 1], ['#e76f51', 2], ['#7bd88f', 3]].forEach(([c, i]) => {
        ctx.fillStyle = c;
        if (i === 0) roundRect(ctx, ax + s / 2 - 30, ay + s - 16, 60, 10, 5);
        else if (i === 2) roundRect(ctx, ax + s / 2 - 30, ay + 6, 60, 10, 5);
        else roundRect(ctx, i === 1 ? ax + 6 : ax + s - 16, ay + s / 2 - 30, 10, 60, 5);
        ctx.fill();
      });
      const ph = (t * 0.6) % 1, bx = ax + s * (0.3 + 0.45 * ph), by = ay + s * (0.15 + 0.8 * ph);
      ctx.fillStyle = '#dce6f2'; ctx.beginPath(); ctx.arc(bx, by, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffcc33'; ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('YOU', ax + s / 2, ay + s + 16);
      const tx = W / 2 - 50;
      line('Bolts fly around the junkyard arena.', y + 150, 21, '#ffffff', tx, 'left');
      line('Your sled guards the power core behind it.', y + 185, 21, '#ffffff', tx, 'left');
      line('Every bolt that gets past drains a cell (a life).', y + 220, 21, '#ff8a8a', tx, 'left');
      line('Drain it empty and you\'re scrapped.', y + 255, 21, '#ffffff', tx, 'left');
      line('Last bot standing wins!', y + 305, 26, '#7CFC9A', tx, 'left');
      line('In the Scrap Cup, every finish scores points over 10 stages.', y + 380, 18, 'rgba(255,255,255,0.7)');
    } else if (tu.page === 1) { // the controls for this device
      this.title(ctx, 'CONTROLS', y + 50, 44);
      const rows = noBoost(Input.touch
        ? [['Hold the LEFT or RIGHT side of the screen', 'move your sled'], ['PUSH (big button)', 'a shock wave: smashes bolts back hard'],
          ['BOOST (beside push)', 'a burst of speed'], [CFG.boostOn ? 'ABILITY (above push)' : 'ABILITY (beside push)', "your bot's special move, when it's charged"], ['II (top right)', 'pause']]
        : [[null, 'move your sled', ['←', '→'], ['A', 'D']], [null, 'push wave: smashes bolts back hard', ['SPACE']],
          [null, 'boost: a burst of speed', ['SHIFT']], [null, "your bot's special ability, when it's charged", ['E']], [null, 'pause', ['P'], ['ESC']]]);
      rows.forEach((r, k) => {
        const ry = y + 115 + k * 72;
        if (Input.touch) line(r[0], ry + 22, 20, '#ffcc33', x + 60, 'left');
        else {
          let kx = x + 60;
          for (const group of r.slice(2)) {
            for (const label of group) { const kw = label.length > 1 ? 110 : 56; key(label, kx, ry, kw); kx += kw + 8; }
            kx += 24;
          }
        }
        line(r[1], ry + 22, 21, '#ffffff', x + (Input.touch ? 520 : 400), 'left');
      });
    } else if (tu.page === 2) { // Versus: each player's keys (players share one keyboard, or bring controllers)
      this.title(ctx, 'VERSUS', y + 50, 44);
      if (Input.touch) {
        line('Versus is 2 to 4 players on one screen.', y + 160, 22);
        line('It needs a keyboard or controllers:', y + 215, 22, '#ffcc33');
        line('plug controllers into this device, or play on a computer.', y + 250, 20);
        line('Free for all or 2 vs 2, on the arena you pick.', y + 320, 18, 'rgba(255,255,255,0.7)');
      } else {
        line('2 to 4 players: two share the keyboard, the rest play on controllers. Free for all, or 2 vs 2 with shared lives.',
          y + 100, 18, 'rgba(255,255,255,0.8)');
        const cols = [['KEYBOARD LEFT', ctrlLabels('kb1', 0)], ['KEYBOARD RIGHT', ctrlLabels('kb2', 0)], ['CONTROLLER', ctrlLabels('pad0', 0)]];
        cols.forEach(([name, l], c) => line(name, y + 140, 17, '#ffcc33', x + 290 + c * 200));
        noBoost([['move', 'move'], ['push wave', 'push'], ['boost', 'boost'], ['ability', 'ability']]).forEach(([what, f], k) => {
          const ry = y + 162 + k * 56;
          line(what, ry + 22, 21, '#ffffff', x + 60, 'left');
          cols.forEach(([, l], c) => {
            const ks = [].concat(l[f]), widths = ks.map(kk => kk.length > 2 ? 90 : 46), tot = widths.reduce((a, b) => a + b, 0) + (ks.length - 1) * 8;
            let kx = x + 290 + c * 200 - tot / 2;
            ks.forEach((kk, n) => { key(kk, kx, ry, widths[n]); kx += widths[n] + 8; });
          });
        });
        line('The keys turn with your wall: on a side wall ↑ ↓ (or W S) move, and the one pointing into the arena pushes.', y + 400, 16, 'rgba(255,255,255,0.75)');
        line('Pause: P or ESC, or START on a controller.  Camera: C, or BACK (first person: one player only).', y + 428, 17, 'rgba(255,255,255,0.75)');
      }
    } else { // tips
      this.title(ctx, 'TIPS', y + 50, 44);
      [['Your sled is curved:', 'hit a bolt with its edge to send it off at an angle.'],
        ['Push at the last moment:', 'a bolt in the wave flies back much faster.'],
        ['Power-ups:', 'a bolt you hit last that flies through one gives you its power.'],
        ['Abilities:', 'each bot has its own. The card under your bot shows when it\'s ready.'],
        ['Watch the warnings:', 'every arena changes during a match. Banners warn you first.']].forEach(([a, b], k) => {
        const ry = y + 130 + k * 70;
        line(a, ry, 21, '#ffcc33', x + 60, 'left');
        line(b, ry + 28, 19, '#ffffff', x + 60, 'left');
      });
    }
    // page dots and buttons
    for (let k = 0; k < pages; k++) { ctx.fillStyle = k === tu.page ? '#ffcc33' : 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(W / 2 - 20 + k * 20, y + h - 82, 6, 0, Math.PI * 2); ctx.fill(); }
    const last = tu.page === pages - 1;
    if (tu.page > 0) this.button(ctx, x + 40, y + h - 66, 160, 50, 'BACK', () => { tu.page--; }, { color: '#2a3166', size: 22 });
    else this.button(ctx, x + 40, y + h - 66, 160, 50, 'SKIP', () => game.closeTutorial(), { color: '#2a3166', size: 22 });
    this.button(ctx, x + w - 240, y + h - 66, 200, 50, last ? "LET'S GO!" : 'NEXT', () => (last ? game.closeTutorial() : tu.page++),
      { color: last ? '#00c853' : '#3d5afe', size: 22 });
    this.keyHint(ctx, '← → pages  ·  ENTER next  ·  ESC close', y + h + 24);
  },

  // A keyboard key (h tall, w wide) with its label.
  keycap(ctx, label, x, y, w = 56, h = 44) {
    ctx.fillStyle = '#e8ecf6'; roundRect(ctx, x, y, w, h, 8); ctx.fill();
    ctx.fillStyle = '#9aa3bd'; roundRect(ctx, x, y + h - 8, w, 8, 4); ctx.fill();
    ctx.font = `bold ${Math.round(h * 0.38)}px system-ui, sans-serif`; ctx.fillStyle = '#10142e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h * 0.43);
  },

  // The pause screen's controls card: your keys (both players' in local co-op, the touch controls on a phone),
  // and what your bot's ability does.
  drawControls(ctx, x, y, w, match) {
    const me = match.me, coop = match.coop && !match.net, h = coop ? 392 : Input.touch ? 430 : 470;
    this.panel(ctx, x, y, w, h);
    this.title(ctx, 'CONTROLS', y + 36, 30, x + w / 2);
    const label = (text, lx, ly, color = '#ffffff', size = 17) => {
      ctx.font = `bold ${size}px system-ui, sans-serif`; ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(text, lx, ly);
    };
    let ry = y + 74;
    if (Input.touch) {
      for (const [a, b] of noBoost([['Hold left / right side', 'move'], ['PUSH button', 'shock wave'], ['BOOST button', 'speed burst'],
        [CFG.boostOn ? 'Button above push' : 'Button beside push', 'ability'], ['II (top right)', match.net ? 'menu' : 'pause']])) {
        label(a, x + 24, ry + 14, '#ffcc33'); label(b, x + w - 24 - ctx.measureText(b).width, ry + 14);
        ry += 46;
      }
    } else {
      // co-op: a column per local player, their keys (or buttons) for their own wall
      const hs = coop ? match.players.filter(p => p.ctrl) : [], cw = hs.length > 2 ? 66 : 120, c0 = x + 110;
      const ls = hs.map(p => ctrlLabels(p.ctrl, p.i));
      const rows = noBoost(coop
        ? [['move', ...ls.map(l => l.move)], ['push', ...ls.map(l => [l.push])], ['boost', ...ls.map(l => [l.boost])], ['ability', ...ls.map(l => [l.ability])]]
        : Input.usingPad ? [['move', ['STICK'], ['D-PAD']], ['push wave', ['A']], ['boost', ['B']], ['ability', ['X']], [match.net ? 'menu' : 'pause', ['START']], ['camera', ['BACK']]]
          : [['move', ['←', '→'], ['A', 'D']], ['push wave', ['SPACE']], ['boost', ['SHIFT']], ['ability', ['E']], [match.net ? 'menu' : 'pause', ['P'], ['ESC']], ['camera', ['C']]]);
      if (coop) { hs.forEach((p, k) => label('P' + p.pn, c0 + k * cw, ry, this.COOP[p.pn - 1].color, 15)); ry += 18; }
      for (const [what, ...groups] of rows) {
        label(what, x + 24, ry + 18, '#ffffff', coop && hs.length > 2 ? 14 : 17);
        let kx = x + (coop ? 110 : 140);
        groups.forEach((g, n) => {
          if (coop) kx = c0 + n * cw;
          for (const k of g) {
            const kw = coop && hs.length > 2 ? (k.length > 2 ? 60 : 28) : k.length > 2 ? 78 : 40;
            this.keycap(ctx, k, kx, ry, kw, 36); kx += kw + (coop && hs.length > 2 ? 3 : 6);
          }
          if (!coop) kx += 16;
        });
        ry += 46;
      }
      if (coop) { label('pause (anyone)', x + 24, ry + 18); this.keycap(ctx, 'P', x + 170, ry, 40, 36); this.keycap(ctx, 'ESC', x + 216, ry, 60, 36); this.keycap(ctx, 'START', x + 282, ry, 70, 36);
        ry += 46; label('camera (anyone)', x + 24, ry + 18); this.keycap(ctx, 'C', x + 170, ry, 40, 36); this.keycap(ctx, 'BACK', x + 216, ry, 70, 36); }
    }
    if (!coop) { // your bot's ability
      const ab = me.ability;
      ry += 6;
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; this.skewBox(ctx, x + 22, ry, w - 44, 78, 6); ctx.fill();
      ctx.fillStyle = ab.color; this.skewBox(ctx, x + 22, ry, 6, 78, 6); ctx.fill(); // (a strip in the ability's colour)
      drawAbilityBadge(ctx, me.char.ability, x + 52, ry + 39, 26);
      label(ab.name, x + 92, ry + 26, ab.color, 18);
      ctx.font = '15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(ab.info, x + 92, ry + 52, w - 112);
    }
  },

  // The arena briefing (game.brief), before a match starts (unless turned off) or from the pause menu: the arena and
  // what it does, your bot's ability and the power cubes that can turn up here, with a "don't show again" box.
  drawBrief(ctx, game) {
    const m = game.match, st = m.stage || {}, start = game.brief.from === 'start';
    const x = W / 2 - 460, y = 46, w = 920, h = 628;
    this.dim(ctx, 0.72);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} }); // (nothing under it takes a tap)
    this.panel(ctx, x, y, w, h);
    const text = (s, tx, ty, font, color = '#ffffff', align = 'left') => {
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(s, tx, ty);
    };
    const wrap = (s, tx, ty, maxW, font, color, lh) => { // (word-wrapped; returns the y under the last line)
      ctx.font = font;
      let line = '';
      for (const word of s.split(' ')) {
        const t = line ? line + ' ' + word : word;
        if (ctx.measureText(t).width > maxW && line) { text(line, tx, ty, font, color); line = word; ty += lh; } else line = t;
      }
      if (line) text(line, tx, ty, font, color);
      return ty + lh;
    };
    // the arena
    const name = m.vault ? 'THE GOLD VAULT' : (st.name || 'THE ARENA').toUpperCase();
    text(m.stageNo ? `STAGE ${m.stageNo} OF ${STAGES.length}` : m.boss ? 'BOSS FIGHT' : 'ARENA', W / 2, y + 40, 'bold 15px system-ui, sans-serif', 'rgba(255,255,255,0.6)', 'center');
    this.title(ctx, name, y + 82, 42);
    const coop = m.players.filter(p => p.ctrl).length > 1;
    const tip = m.vault ? 'Knock bolts into the open holes before time runs out!' : (st.tip || '').replace(/^Just you and/, coop ? 'Just you two and' : 'Just you and');
    let ty = y + 128;
    ctx.font = '19px system-ui, sans-serif';
    if (tip) {
      const lines = [], words = tip.split(' '); let line = '';
      for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (ctx.measureText(t).width > w - 120 && line) { lines.push(line); line = wd; } else line = t; }
      if (line) lines.push(line);
      lines.forEach((l, k) => text(l, W / 2, ty + k * 26, '19px system-ui, sans-serif', '#dfe6ff', 'center'));
      ty += lines.length * 26;
    }
    // your ability (both players' in 2-player co-op)
    const colY = ty + 18, colH = y + h - 96 - colY, lx = x + 34, lw = 400, rx = x + 456, rw = w - 456 - 34;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    this.skewBox(ctx, lx + 8, colY, lw - 16, colH, 8); ctx.fill();
    this.skewBox(ctx, rx + 8, colY, rw - 16, colH, 8); ctx.fill();
    const humans = m.players.filter(p => p.ctrl);
    text(humans.length > 1 ? 'YOUR ABILITIES' : 'YOUR ABILITY', lx + 22, colY + 28, 'bold 16px system-ui, sans-serif', '#ffcc33');
    if (humans.length > 2) humans.forEach((p, k) => { // 3-4 players: a compact row each (badge, name, what it does, its key)
      const ab = p.ability, rowH = (colH - 48) / humans.length, cy = colY + 44 + k * rowH + rowH / 2;
      drawAbilityBadge(ctx, p.char.ability, lx + 44, cy, 20);
      text(`P${p.pn}`, lx + 76, cy - 18, 'bold 14px system-ui, sans-serif', this.COOP[p.pn - 1].color);
      text(ab.name, lx + 104, cy - 18, 'bold 18px system-ui, sans-serif', ab.color);
      ctx.font = '15px system-ui, sans-serif'; // (shrunk to fit the panel when a line runs long)
      text(ab.info, lx + 76, cy + 4, `${ctx.measureText(ab.info).width > lw - 96 ? 13 : 15}px system-ui, sans-serif`, '#ffffff');
      const key = (CONTROLS[p.ctrl] && CONTROLS[p.ctrl].abilityKey) || 'E';
      text(`Press ${key} when charged  ·  every ${ab.cd}s`, lx + 76, cy + 24, '13px system-ui, sans-serif', 'rgba(255,255,255,0.6)');
    });
    else humans.forEach((p, k) => {
      const ab = p.ability, by = colY + 64 + k * (humans.length > 1 ? 150 : 0);
      drawAbilityBadge(ctx, p.char.ability, lx + 54, by + 26, 30);
      if (humans.length > 1) text(`P${p.pn} ·${p.char.name}`, lx + 100, by - 4, 'bold 14px system-ui, sans-serif', 'rgba(255,255,255,0.6)');
      text(ab.name, lx + 100, by + 16, 'bold 24px system-ui, sans-serif', ab.color);
      const after = wrap(ab.info, lx + 100, by + 44, lw - 120, '18px system-ui, sans-serif', '#ffffff', 23);
      const key = Input.touch ? 'Tap the ability button' : `Press ${(CONTROLS[p.ctrl] && CONTROLS[p.ctrl].abilityKey) || 'E'}`;
      wrap(`${key} when charged  ·  recharges every ${ab.cd}s`, lx + 100, after + 4, lw - 120, '15px system-ui, sans-serif', 'rgba(255,255,255,0.6)', 20);
    });
    if (humans.length === 1) wrap('The ring around the ability button fills up while it charges. It glows when it\'s ready.',
      lx + 22, colY + colH - 52, lw - 44, '15px system-ui, sans-serif', 'rgba(255,255,255,0.5)', 20);
    // the power cubes that can turn up in this arena
    const types = m.powerupTypes();
    text('POWER-UPS', rx + 22, colY + 28, 'bold 16px system-ui, sans-serif', '#ffcc33');
    text('Hit one with a bolt: whoever hit that bolt last gets the power.', rx + 22, colY + 54, '15px system-ui, sans-serif', 'rgba(255,255,255,0.65)');
    const row = Math.min(44, (colH - 84) / types.length), bs = Math.min(32, row - 8);
    types.forEach((key, k) => {
      const def = POWERUPS[key], cy = colY + 92 + k * row;
      ctx.fillStyle = '#1c2133';
      roundRect(ctx, rx + 22, cy - bs / 2, bs, bs, 8); ctx.fill();
      ctx.strokeStyle = def.color; ctx.lineWidth = 2; ctx.stroke();
      drawPowerIcon(ctx, key, rx + 22 + bs / 2, cy, bs * 0.4);
      text(def.label, rx + 22 + bs + 14, cy, 'bold 18px system-ui, sans-serif', def.color);
      text(def.info, rx + 22 + bs + 150, cy, '16px system-ui, sans-serif', '#ffffff');
    });
    // don't show again, and go
    const sd = Save.data, cbx = x + 40, cby = y + h - 66, cb = 30;
    const toggle = () => { sd.hideBrief = !sd.hideBrief; Save.write(); };
    this.buttons.push({ x: cbx - 6, y: cby - 6, w: 380, h: cb + 12, onClick: toggle });
    ctx.fillStyle = sd.hideBrief ? '#ffcc33' : 'rgba(0,0,0,0.35)';
    roundRect(ctx, cbx, cby, cb, cb, 7); ctx.fill();
    ctx.strokeStyle = sd.hideBrief ? '#ffcc33' : 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    if (sd.hideBrief) {
      ctx.strokeStyle = '#10142e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cbx + 7, cby + 16); ctx.lineTo(cbx + 13, cby + 22); ctx.lineTo(cbx + 24, cby + 9); ctx.stroke();
    }
    text("Don't show this before every match", cbx + cb + 14, cby + cb / 2, '18px system-ui, sans-serif', '#ffffff');
    text('(open it any time from the pause menu)', cbx + cb + 14, cby + cb / 2 + 24, '13px system-ui, sans-serif', 'rgba(255,255,255,0.5)');
    this.button(ctx, x + w - 264, y + h - 82, 230, 62, start ? 'FIGHT!' : 'BACK', () => game.closeBrief(), { color: start ? '#00c853' : '#2a3166', size: 28 });
    if (!Input.touch) this.hint(ctx, `ENTER ${start ? 'start' : 'back'}  ·  D don't show again`, y + h + 18);
  },

  // Back from the pause menu: a big 3, 2, 1 over the frozen match (each number pops in and shrinks away).
  drawResume(ctx, t) {
    const n = Math.ceil(t), k = n - t; // k: 0 as a number appears .. 1 as it goes
    ctx.save();
    ctx.fillStyle = `rgba(8,10,24,${0.35 * Math.min(1, t)})`;
    ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 1 - k * 0.3;
    ctx.font = `italic 900 ${Math.round(150 - k * 50)}px system-ui, sans-serif`;
    ctx.lineWidth = 10; ctx.strokeStyle = '#10142e';
    ctx.strokeText(n, W / 2, H / 2 - 10);
    ctx.fillStyle = '#ffcc33';
    ctx.fillText(n, W / 2, H / 2 - 10);
    ctx.globalAlpha = 1;
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeText('GET READY', W / 2, H / 2 + 80);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('GET READY', W / 2, H / 2 + 80);
    ctx.restore();
  },

  drawPause(ctx, game) {
    this.dim(ctx);
    this.drawControls(ctx, W / 2 + 216, 150, 400, game.match); // (clear of the PAUSED banner's slanted corner)
    // PAUSED on a dark slanted banner with a yellow underline, like the select screen's header
    ctx.fillStyle = '#10142e'; this.skewBox(ctx, W / 2 - 190, 190, 380, 80, 18); ctx.fill();
    ctx.fillStyle = '#ffcc33'; this.skewBox(ctx, W / 2 - 190, 266, 380, 6, 2); ctx.fill();
    this.title(ctx, 'PAUSED', 230);
    this.button(ctx, W / 2 - 150, 320, 300, 70, 'Resume', () => game.resume(), { color: '#00c853', size: 30 });
    this.button(ctx, W / 2 - 150, 410, 300, 60, 'Quit to menu', () => game.toTitle(), { color: '#2a3166' });
    this.button(ctx, W / 2 - 150, 490, 300, 50, 'Arena & powers', () => game.openBrief(), { color: '#6a1b9a', size: 20 });
    if (Fullscreen.can) this.button(ctx, W + SCREEN.ex - 200, 30, 170, 46, Fullscreen.on ? 'Exit fullscreen' : 'Fullscreen',
      () => Fullscreen.toggle(), { color: '#2a3166', size: 18 });
    this.muteButton(ctx, W + SCREEN.ex - (Fullscreen.can ? 236 : 56), 53, 24);
    this.slider(ctx, 30 - SCREEN.ex, 30, 252, 'Sound', 'soundVol', 'soundMute');
    this.slider(ctx, 30 - SCREEN.ex, 86, 252, 'Music', 'musicVol', 'musicMute');
    if (View.mode === '3d') { // the match camera (first person: one player only)
      const c = Render3D.camFor(game.match);
      this.button(ctx, 30 - SCREEN.ex, 148, 200, 46, `Camera: ${c.name}`, () => Render3D.setCam(null, game.match), { color: '#6a1b9a', size: 17 });
      this.gfxButton(ctx, 30 - SCREEN.ex, 206, 252, 46, false);
    }
    const out = game.match.humanOut && !game.match.winner && !game.match.over;
    if (out) this.button(ctx, W / 2 - 150, 560, 300, 50, 'Skip to results', () => { game.unpause(); game.resumeT = 0; game.match.finishEarly(); },
      { color: '#00a344', size: 20 });
    else if (DEV && !game.match.winner) this.button(ctx, W / 2 - 150, 560, 300, 40, 'TEST: win this match', () => { game.unpause(); game.match.devWin(); },
      { color: '#7a1f3a', size: 17 });
    this.keyHint(ctx, 'P or ESC resume  ·  C camera  ·  I arena info  ·  Q quit  ·  M mute', 630);
  },

  drawOut(ctx, match, game) {
    this.dim(ctx, 0.45);
    this.panel(ctx, W / 2 - 230, 210, 460, 300, '#ff5d73');
    this.title(ctx, 'SCRAPPED!', 270, 50);
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    const co = match.coop, dmg = match.players.filter(p => p.ctrl).reduce((n, p) => n + (p.dmg || 0), 0);
    ctx.fillText(match.boss ? (co ? `You two dealt ${dmg} damage` : `You dealt ${match.players[0].dmg} damage`) : `You finished ${ordinal(match.players[0].place)}`, W / 2, 330);
    this.button(ctx, W / 2 - 200, 380, 190, 70, 'Results', () => match.finishEarly(), { color: '#00c853', size: 26 });
    this.button(ctx, W / 2 + 10, 380, 190, 70, 'Watch', () => { match.watching = true; }, { color: '#2a3166', size: 26 });
    this.keyHint(ctx, 'ENTER results  ·  W watch', 480);
  },

  // Watching the rest of the match after being scrapped: a way out to the results at any time. (Bottom right, where the
  // push and ability buttons were: tips and toasts take the bottom middle.)
  drawWatching(ctx, match) {
    if (match.net) { this.title(ctx, 'SCRAPPED! WATCHING THE REST', H - 40, 22, W / 2, 'center', '#ffffff'); return; }
    this.button(ctx, W + SCREEN.ex - 270, H - 70, 240, 48, 'Skip to results  ⏎', () => match.finishEarly(), { color: '#00a344', size: 20 });
  },

  // Victory moment over the arena: banner, then the player's rewards counting up.
  drawVictory(ctx, match, game) {
    const t = match.victoryT - Match.VICTORY_ARRIVE, w = match.winner, res = game.results;
    if (t < 0) return;

    const pop = 1 + Math.max(0, 0.25 - t) * 2.4; // banner slams in, then settles
    ctx.save();
    ctx.translate(W / 2, 150);
    ctx.scale(pop, pop);
    if (match.teams) { // 2v2: the team wins
      const tm = TEAMS[match.winTeam], mine = match.winTeam === match.me.team, pvp = match.versus();
      this.title(ctx, pvp ? `${tm.name} WINS!` : mine ? (match.teams.coop ? 'YOU BOTH WIN!' : 'YOUR TEAM WINS!') : `${tm.name} WINS!`, 0, mine || pvp ? 70 : 58, 0, 'center', tm.color);
      if (pvp) { ctx.font = 'italic 900 26px system-ui, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.fillText(match.teamTags(match.winTeam), 0, 60); }
    } else if (match.net && w.pn && !w.human) this.title(ctx, `${w.name} WINS!`, 0, 56, 0, 'center', this.COOP[w.pn - 1].color); // (online: by name)
    else if (match.coop && w.pn && !match.net) this.title(ctx, `${this.COOP[w.pn - 1].tag} WINS!`, 0, 76, 0, 'center', this.COOP[w.pn - 1].color); // (Versus: a player)
    else this.title(ctx, w.human ? 'YOU WIN!' : `${w.char.name.toUpperCase()} WINS!`, 0, w.human ? 76 : 58, 0, 'center', w.human ? '#ffcc33' : w.char.color);
    ctx.restore();
    if (res && res.set) { // Versus: the set's score instead of coins
      if (t > 0.5) this.drawSetScore(ctx, res, H - 150, clamp((t - 0.5) / 0.35, 0, 1));
      if (t > 1) {
        this.hint(ctx, Input.touch ? 'Tap to continue' : 'ENTER to continue', H - 18);
        this.buttons.push({ x: 0, y: 0, w: W, h: H, onClick: () => { match.over = true; } });
      }
      return;
    }
    if (!w.human && res && !match.teams) {
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(`You finished ${ordinal(res.place)}`, W / 2, 210);
    }

    if (res && t > 0.5) {
      const k = clamp((t - 0.5) / 0.35, 0, 1), slide = (1 - k * k * (3 - 2 * k)) * 220;
      const rows = [res.vaultRun ? [`Bolts sunk ×${res.vaultRun.sunk}`, `+${res.placeCoins}`]
        : [match.teams ? (res.won ? 'Team win' : 'Team loss') : `${ordinal(res.place)} place`, `+${res.placeCoins}`]];
      if (res.koCoins) rows.push([`Knockouts ×${res.kos}`, `+${res.koCoins}`]);
      if (res.mult !== 1) rows.push([`${match.level.name} bonus`, `×${res.mult}`]);
      if (res.cup) rows.push(['Cup stage', `×${CUP.coinScale}`]);
      if (res.cup && res.cup.final) rows.push(['Cup bonus', `+${res.cup.bonus}`]);

      const bw = 400, bh = 72 + rows.length * 26, bx = W / 2 - bw / 2, by = H - bh - 64 + slide;
      ctx.fillStyle = 'rgba(16,20,46,0.92)';
      roundRect(ctx, bx, by, bw, bh, 18); ctx.fill();
      ctx.strokeStyle = '#ffcc33';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.font = 'bold 19px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      rows.forEach(([a, b], n) => {
        const ry = by + 28 + n * 26;
        ctx.globalAlpha = clamp((t - 0.8 - n * 0.2) * 4, 0, 1);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.textAlign = 'left';
        ctx.fillText(a, bx + 26, ry);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'right';
        ctx.fillText(b, bx + bw - 26, ry);
      });
      ctx.globalAlpha = 1;

      // total counts up once the rows are in
      const c = clamp((t - 1.5) / 1, 0, 1);
      const shown = Math.round(res.coins * c);
      const tick = Math.floor(c * 12);
      if (c > 0 && c < 1 && tick !== this.coinTick) { this.coinTick = tick; Sound.click(); }
      coinIcon(ctx, ARENA.CX - 62, by + bh - 28, 15);
      ctx.font = 'italic 900 34px system-ui, sans-serif';
      ctx.fillStyle = '#ffcc33';
      ctx.textAlign = 'left';
      ctx.fillText(`+${shown}`, ARENA.CX - 38, by + bh - 26);
    }

    if (t > 1) {
      this.hint(ctx, Input.touch ? 'Tap to continue' : 'ENTER to continue', H - 18);
      this.buttons.push({ x: 0, y: 0, w: W, h: H, onClick: () => { match.over = true; } });
    }
  },

  // Match report: straight after every match. A win celebrates; a loss is a slumped, smoking bot in the rain.
  // Either way it shows how you played, with personal bests marked.
  drawReport(ctx, res, game) {
    const pvp = res.versus; // (3 or 4 local players on both teams: a win for somebody either way)
    const t = this.time - game.reportShown, win = res.won || pvp, s = res.stats, bot = res.bot;
    const vr = res.vaultRun, close = !win && (vr ? vr.cleared >= vr.target - 1 : res.place === 2);
    // mood backdrop
    const g = ctx.createRadialGradient(330, 380, 40, 330, 380, 700);
    g.addColorStop(0, win ? 'rgba(255,204,51,0.32)' : 'rgba(120,40,60,0.35)');
    g.addColorStop(1, win ? 'rgba(255,204,51,0)' : 'rgba(5,6,15,0.7)');
    ctx.fillStyle = g;
    ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, H);
    if (win) { // turning light rays behind the bot, and confetti
      ctx.save();
      ctx.translate(330, 380);
      ctx.rotate(t * 0.25);
      ctx.fillStyle = 'rgba(255,230,140,0.08)';
      for (let k = 0; k < 12; k++) {
        ctx.rotate(Math.PI / 6);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-60, -600); ctx.lineTo(60, -600); ctx.fill();
      }
      ctx.restore();
      const colors = ['#ffcc33', '#ff5d73', '#4cc9f0', '#7bd88f', '#c77dff', bot.color];
      for (let k = 0; k < 60; k++) {
        const x = (hash(k) * W + Math.sin(t * 2 + k) * 30), y = ((hash(k + 9) * H + t * (70 + hash(k + 3) * 90)) % (H + 40)) - 20;
        ctx.fillStyle = colors[k % colors.length];
        ctx.save(); ctx.translate(x, y); ctx.rotate(t * 3 + k);
        ctx.fillRect(-5, -2, 10, 4 * Math.abs(Math.cos(t * 4 + k)) + 1);
        ctx.restore();
      }
    } else { // rain
      ctx.strokeStyle = 'rgba(160,180,220,0.18)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 70; k++) {
        const x = (hash(k) * W + t * 60) % W, y = (hash(k + 40) * H + t * 600) % H;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 6, y + 18); ctx.stroke();
      }
    }

    // titles
    const pop = 1 + Math.max(0, 0.3 - t) * 2, wr = res.winner;
    // local players against each other: the winning team, or (free for all) the winning player or bot
    const pvpName = !pvp ? '' : res.teams ? TEAMS[res.winTeam].name : wr ? (wr.pn ? (res.online ? (wr.human ? 'YOU' : wr.name) : this.COOP[wr.pn - 1].tag) : wr.char.name.toUpperCase()) : 'NOBODY';
    const pvpColor = !pvp ? '' : res.teams ? TEAMS[res.winTeam].color : wr ? (wr.pn ? this.COOP[wr.pn - 1].color : wr.char.color) : '#ffffff';
    const title = pvp ? `${pvpName} ${pvpName === 'YOU' ? 'WIN' : 'WINS'}!` : vr ? (win ? 'VAULT CRACKED!' : close ? 'SO CLOSE!' : "TIME'S UP...")
      : win ? (!res.boss ? 'VICTORY!' : res.boss.broken ? 'BOSS BROKEN!' : 'MOST DAMAGE!')
        : res.boss && !res.boss.broken ? 'CRUSHED...' : close ? 'SO CLOSE!' : 'SCRAPPED...';
    ctx.save();
    ctx.translate(W / 2, 78);
    ctx.scale(pop, pop);
    this.title(ctx, title, 0, title.length > 18 ? 56 : 74, 0, 'center', pvp ? pvpColor : win ? '#ffcc33' : close ? '#ffffff' : '#ff6b81');
    ctx.restore();
    const co = res.locals && res.locals.length > 1 ? res.locals : null; // (local co-op: a column of numbers per player)
    const lines = pvp ? ['Friends today, rivals tomorrow.', 'Bragging rights earned.', 'Rematch? You know you want one.']
      : co ? (win ? ['Teamwork makes the scrap work!', 'Two sleds, one wall of steel.', 'Nobody gets past you two.']
      : ['Back to the scrap heap... together.', 'Regroup, retighten, rematch.'])
      : win ? ['The junkyard is yours!', 'Shiny. Polished. Unbeatable.', 'Nobody gets past that sled.']
      : close ? ['Just one bolt away from the win.', 'Next time it\'s yours.']
        : ['Back to the scrap heap... for now.', 'Even the best bots rust sometimes.', 'Tighten your bolts and try again.'];
    const sub = res.online ? `Online  ·  ${res.teams ? '2 vs 2' : 'free for all'}  ·  you finished ${ordinal(res.place)}`
      : vr ? `You cleared ${vr.cleared} of the ${vr.target} holes needed`
      : co && res.boss ? `${res.boss.name} ${res.boss.broken ? res.boss.words.broken : 'won this round'}  ·  you two dealt ${co.reduce((n, h) => n + (h.stats.dmg || 0), 0)} damage`
      : pvp && !res.teams ? `Versus  ·  free for all, ${co.length} players  ·  round ${res.set ? res.set.round : 1}`
      : pvp ? `Local ${co.length}-player  ·  ${co.filter(h => h.team === res.winTeam).map(h => 'P' + h.pn).join(' + ')} won it for the ${TEAMS[res.winTeam].name.toLowerCase()}`
      : co ? `Local co-op  ·  ${res.won ? 'your team won' : `the ${TEAMS[res.winTeam].name.toLowerCase()} won`}`
      : res.boss && res.boss.solo ? `${res.boss.name} ${res.boss.broken ? res.boss.words.broken : 'won this round'}  ·  you dealt ${res.stats.dmg} damage`
      : res.boss ? `${res.boss.name} ${res.boss.broken ? 'is broken' : 'won this round'}  ·  you finished ${ordinal(res.place)} of ${res.players}`
        : res.teams ? `2v2  ·  ${res.won ? 'your team won' : `the ${TEAMS[res.winTeam].name.toLowerCase()} won`}`
          : `You finished ${ordinal(res.place)} of ${res.players}`;
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(sub, W / 2, 136);
    ctx.font = 'italic 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(lines[Math.floor(hash(res.coins + res.stats.hits) * lines.length)], W / 2, 164);

    // your bot: bouncing and glowing, or slumped and smoking
    const bx = 330, by = 420;
    if (co) this.drawCoopPair(ctx, res, win, t);
    else if (win) {
      const hop = -Math.abs(Math.sin(t * 4)) * 22;
      ctx.save(); ctx.shadowColor = bot.color; ctx.shadowBlur = 40;
      this.botOnSled(ctx, bx, by + hop, 80, bot.color, 250, true, this.time, bx, by - 300, bot.id, sledDesign(bot.id));
      ctx.restore();
      if (res.place === 1) trophy(ctx, bx + 170, by - 150 + Math.sin(t * 3) * 6, 50, '#ffcc33');
    } else {
      const grey = '#6b7280', pic = Render3D.look(bot.id);
      if (pic) { // the Blender bot in its sled, tipped over and dimmed
        const w = 330;
        ctx.save();
        ctx.translate(bx, by - 40);
        ctx.rotate(-0.2);
        ctx.drawImage(pic.rider, -w / 2, -w / 2, w, w);
        ctx.globalAlpha = close ? 0.25 : 0.45; // (greyed out, more so after a heavy loss)
        ctx.drawImage(pic.riderDark, -w / 2, -w / 2, w, w);
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(bx, by + 20);
        ctx.rotate(-0.22);
        drawSled(ctx, 0, 40, 250, 40, '#4b5060', false, false, 0);
        ctx.strokeStyle = '#1b1d26'; // a crack across the sled
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(-20, 22); ctx.lineTo(0, 40); ctx.lineTo(-12, 58); ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.translate(bx + 10, by - 40);
        ctx.rotate(0.35);
        ctx.globalAlpha = 0.9;
        drawBot(ctx, 0, 0, 74, close ? bot.color : grey, 60, 400, bot.id); // looking down at the floor
        ctx.restore();
      }
      for (let k = 0; k < 6; k++) { // smoke rising from it
        const f = (t * 0.5 + k / 6) % 1;
        ctx.fillStyle = `rgba(150,150,160,${0.35 * (1 - f)})`;
        ctx.beginPath(); ctx.arc(bx + 40 + Math.sin(f * 6 + k) * 18, by - 110 - f * 160, 14 + f * 26, 0, Math.PI * 2); ctx.fill();
      }
      if (Math.floor(t * 3) % 4 === 0) { // sparks
        ctx.fillStyle = '#ffcc33';
        for (let k = 0; k < 4; k++) ctx.fillRect(bx - 30 + hash(k + Math.floor(t * 6)) * 80, by - 50 + hash(k + 5) * 40, 4, 4);
      }
    }
    if (!co) {
      ctx.font = 'italic 900 34px system-ui, sans-serif';
      ctx.fillStyle = win ? '#ffffff' : 'rgba(255,255,255,0.6)';
      ctx.textAlign = 'center';
      ctx.fillText(bot.name.toUpperCase(), bx, 600);
    }

    // stats card
    const mmss = v => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
    const each = f => [null, null, null, co.map(h => h.stats[f] || 0)]; // (co-op: [label, '', key, format, a value per player])
    const rows = co ? [
      pvp ? ['Winner', res.teams ? TEAMS[res.winTeam].name : wr ? `${pvpName}${wr.pn ? ' · ' + wr.char.name : ''}` : 'Nobody']
        : [res.boss ? res.boss.words.board[0] : 'Team', res.boss ? (res.boss.broken ? res.boss.words.board[1] : res.boss.words.board[2]) : res.won ? 'Won' : 'Lost'],
      res.online && !res.teams ? ['Your place', ordinal(res.place)] : pvp && !res.teams ? ['Set', res.set ? `round ${res.set.round}  ·  ${res.set.need > 1 ? `first to ${res.set.need}` : 'one round'}` : '-']
      : pvp ? ['Lives left', `${TEAMS[0].name.split(' ')[0]} ${res.teamLives[0]}  ·  ${TEAMS[1].name.split(' ')[0]} ${res.teamLives[1]}`] : ['Team lives left', `${s.lives} / ${res.maxLives}`],
      ['Bolts hit', ...each('hits')],
      ['SMASH hits', ...each('smashes')],
      ...(res.boss ? [['Damage to the boss', ...each('dmg')]] : [['Rival cores hit', ...each('goals')], ['Knockouts', ...each('kos')]]),
      ['Abilities used', ...each('abilities')],
      ['Power-ups grabbed', ...each('powerups')],
    ] : vr ? [
      ['Holes cleared', s.cleared, 'cleared'],
      ['Bolts sunk', s.sunk, 'sunk'],
      ['Bolts hit', s.hits, 'hits'],
      ['SMASH hits', s.smashes, 'smashes'],
      ['Abilities used', s.abilities],
      ['Power-ups grabbed', s.powerups],
    ] : [
      res.teams ? ['Team', res.won ? 'Won' : 'Lost'] : res.boss && res.boss.solo ? [res.boss.words.board[0], res.boss.broken ? res.boss.words.board[1] : res.boss.words.board[2]]
        : ['Finished', `${ordinal(res.place)} of ${res.players}`],
      ['Lives left', `${s.lives} / ${res.maxLives}`],
      ['Bolts hit', s.hits, 'hits'],
      ['SMASH hits', s.smashes, 'smashes'],
      ...(res.boss ? [['Damage to the boss', s.dmg, 'dmg']] : [['Rival cores hit', s.goals, 'goals'], ['Knockouts', s.kos, 'kos']]),
      ['Abilities used', s.abilities],
      ['Power-ups grabbed', s.powerups],
      ['Time survived', s.alive, 'alive', mmss],
    ];
    const px = 640, py = 196, pw = 560, rh = 36, ph = 30 + rows.length * rh;
    ctx.fillStyle = 'rgba(16,20,46,0.9)';
    roundRect(ctx, px, py, pw, ph, 18); ctx.fill();
    ctx.strokeStyle = win ? '#ffcc33' : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.textBaseline = 'middle';
    // co-op: a column per player (their numbers right-aligned on colX), headed by a tab on the card's top edge
    const csp = co && co.length > 2 ? 76 : 110, colX = j => px + pw - 40 - (co.length - 1 - j) * csp;
    if (co) co.forEach((h, j) => {
      const x = colX(j), P = this.COOP[h.pn - 1];
      ctx.fillStyle = P.color;
      roundRect(ctx, x - 44, py - 13, 56, 26, 8); ctx.fill();
      ctx.fillStyle = '#10142e';
      ctx.font = 'italic 900 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(h.human && res.online ? 'YOU' : P.tag, x - 16, py + 1);
    });
    rows.forEach(([label, val, key, fmt, vals], n) => {
      const ry = py + 32 + n * rh, k = clamp((t - 0.4 - n * 0.12) * 4, 0, 1);
      if (k <= 0) return;
      ctx.globalAlpha = k;
      if (n % 2) { ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(px + 10, ry - rh / 2, pw - 20, rh); }
      ctx.font = '19px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.textAlign = 'left';
      ctx.fillText(label, px + 28, ry);
      const count = v => { // numbers count up
        if (typeof v !== 'number') return v;
        const c = clamp((t - 0.5 - n * 0.12) / 0.6, 0, 1);
        return fmt ? fmt(v * c) : Math.round(v * c);
      };
      const shown = count(val);
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      if (vals) co.forEach((h, j) => { ctx.fillStyle = this.COOP[h.pn - 1].color; ctx.fillText(count(vals[j]), colX(j), ry); }); // co-op: one column each
      else ctx.fillText(shown, px + pw - 28, ry);
      if (!co && key && res.bests.includes(key) && t > 1.2 + n * 0.12) { // personal best
        const tw = ctx.measureText(String(shown)).width + 8;
        ctx.font = 'bold 13px system-ui, sans-serif';
        ctx.fillStyle = '#7CFC9A';
        roundRect(ctx, px + pw - 28 - tw - 104, ry - 11, 92, 22, 11); ctx.fill();
        ctx.fillStyle = '#10142e';
        ctx.textAlign = 'center';
        ctx.fillText('NEW BEST!', px + pw - 28 - tw - 58, ry + 1);
      }
      ctx.globalAlpha = 1;
    });

    // coins earned
    const cy = py + ph + 34, c = clamp((t - 1.4) / 0.8, 0, 1);
    coinIcon(ctx, px + 30, cy, 15);
    ctx.font = 'italic 900 30px system-ui, sans-serif';
    ctx.fillStyle = '#ffcc33';
    ctx.textAlign = 'left';
    ctx.fillText(`+${Math.round(res.coins * c)} coins`, px + 54, cy + 2);
    if (res.unlocks.length || res.vaultOpened) {
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillStyle = '#7CFC9A';
      ctx.textAlign = 'right';
      ctx.fillText(res.vaultOpened ? 'Something golden opened...' : 'NEW BOT UNLOCKED!', px + pw, cy + 2);
    }

    this.button(ctx, W / 2 - 150, H - 96, 300, 64, 'CONTINUE', () => game.reportContinue(), { color: win ? '#00c853' : '#3d5afe', size: 28 });
    this.keyHint(ctx, 'ENTER continue', H - 18);
  },

  // The co-op match report's bots side by side (two to four): the winners hopping, the losers tipped over and dimmed.
  drawCoopPair(ctx, res, win, t) {
    const hs = res.locals, n = hs.length, big = n <= 2, sp = big ? 240 : n === 3 ? 170 : 140;
    hs.forEach((h, j) => {
      const c = h.char, x = 330 + (j - (n - 1) / 2) * sp, y = 410, pic = Render3D.look(c.id);
      const won = res.versus ? (res.teams ? h.team === res.winTeam : !!res.winner && res.winner.pn === h.pn) : win, sz = big ? 56 : n === 3 ? 38 : 30, w = big ? 230 : n === 3 ? 160 : 130;
      if (won) {
        const hop = -Math.abs(Math.sin(t * 4 + j * 0.9)) * 18;
        ctx.save(); ctx.shadowColor = c.color; ctx.shadowBlur = 30;
        this.botOnSled(ctx, x, y + hop, sz, c.color, sz * 3.4, true, this.time + j, x, y - 300, c.id, res.online ? h.design : sledDesign(c.id));
        ctx.restore();
      } else if (pic) {
        ctx.save();
        ctx.translate(x, y - 30);
        ctx.rotate(j % 2 ? 0.18 : -0.18);
        ctx.drawImage(pic.rider, -w / 2, -w / 2, w, w);
        ctx.globalAlpha = 0.45;
        ctx.drawImage(pic.riderDark, -w / 2, -w / 2, w, w);
        ctx.restore();
      } else this.botOnSled(ctx, x, y, sz, LOCKED_GREY, sz * 3.4, false, 0, x, y + 300, c.id);
      // whose bot: the player's tag and the bot's name
      const P = this.COOP[h.pn - 1];
      ctx.fillStyle = P.color;
      roundRect(ctx, x - 26, 504, 52, 26, 8); ctx.fill();
      ctx.fillStyle = '#10142e';
      ctx.font = 'italic 900 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(h.human && res.online ? 'YOU' : P.tag, x, 518);
      ctx.font = `italic 900 ${big ? 28 : 20}px system-ui, sans-serif`;
      ctx.fillStyle = won ? '#ffffff' : 'rgba(255,255,255,0.6)';
      ctx.fillText(c.name.toUpperCase(), x, 556, sp - 10);
      if (res.online && !h.human) { ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = P.color; ctx.fillText(h.name, x, 582, sp - 10); }
    });
    if (win && !res.versus) trophy(ctx, 330, 230 + Math.sin(t * 3) * 6, 40, '#ffcc33');
  },

  drawResults(ctx, res, game) {
    if (res.set) { this.drawResultsVersus(ctx, res, game); return; }
    const vr = res.vaultRun; // (the Gold Vault is a solo run against the clock: no places, just holes cleared)
    const co = res.locals && res.locals.length > 1;
    this.title(ctx, vr ? (res.won ? 'VAULT CLEARED!' : 'TIME\'S UP') : res.versus ? `${TEAMS[res.winTeam].name} WINS!` : co ? (res.won ? 'YOU BOTH WIN!' : 'YOU BOTH LOST') : res.teams ? (res.won ? 'YOUR TEAM WINS!' : 'YOUR TEAM LOST') : res.place === 1 ? 'YOU WIN!'
      : res.boss && res.boss.solo ? 'YOU LOST' : `${ordinal(res.place).toUpperCase()} PLACE`, 80, 70);
    const tight = res.unlocks.length > 0; // squeeze the rows to make room for the unlock panel
    const step = tight ? 60 : 70, rh = tight ? 52 : 60;
    res.ranking.forEach((p, k) => {
      const y = 140 + k * step, x = W / 2 - 300;
      ctx.fillStyle = p.pn ? '#2f3a80' : '#232a5c';
      roundRect(ctx, x, y, 600, rh, 14);
      ctx.fill();
      if (co && p.pn) { // co-op: each player's row edged in their color
        ctx.fillStyle = this.COOP[p.pn - 1].color;
        roundRect(ctx, x, y, 8, rh, 4); ctx.fill();
      }
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = k === 0 ? '#ffcc33' : '#ffffff';
      if (vr) coinIcon(ctx, x + 45, y + rh / 2, 15);
      else ctx.fillText(ordinal(p.place), x + 20, y + rh / 2);
      drawBot(ctx, x + 115, y + rh / 2 + 2, 20, p.char.color, x + 300, y + rh / 2, p.char.id);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.char.name + (p.pn ? (co ? (p.ctrl ? `  (P${p.pn})` : '  (bot partner)') : '  (you)') : ''), x + 150, y + rh / 2);
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.textAlign = 'right';
      ctx.fillText(vr ? `${vr.cleared} / ${vr.target} holes cleared` : `${p.kos} KO${p.kos === 1 ? '' : 's'}`, x + 580, y + rh / 2);
    });

    const cy = tight ? 396 : 440;
    ctx.textAlign = 'center';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(res.vaultRun ? `Bolts sunk ${res.vaultRun.sunk} × ${VAULT.coins}  ×${res.mult}`
      : `Placement ${res.placeCoins} + KOs ${res.koCoins}  ×${res.mult}`, W / 2, cy);
    coinIcon(ctx, W / 2 - 60, cy + 38, 16);
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillStyle = '#ffcc33';
    ctx.textAlign = 'left';
    ctx.fillText(`+${res.coins}`, W / 2 - 34, cy + 40);

    if (tight) this.drawUnlockPanel(ctx, res, W / 2 - 260, 474, 520);
    else if (res.vault && res.place !== 1 && !Save.data.unlocked.includes(VAULT_STAGE.rival)) this.hint(ctx, res.vaultRun ? `Clear ${res.vaultRun.target} holes in the Gold Vault to unlock its bot` : 'Beat Nugget in the Gold Vault to unlock him', cy + 88);
    else this.drawNextBuy(ctx, cy + 76);

    const bw = 190, gap = 14, x0 = W / 2 - (4 * bw + 3 * gap) / 2;
    this.button(ctx, x0, H - 120, bw, 66, res.vault ? 'Again' : 'Rematch', () => game.rematch(), { color: '#00c853', size: 24 });
    this.button(ctx, x0 + (bw + gap), H - 120, bw, 66, 'Change bot', () => game.changeBot(), { color: '#3d5afe', size: 24 });
    this.button(ctx, x0 + 2 * (bw + gap), H - 120, bw, 66, 'Shop', () => game.toShop(), { color: '#f59e0b', size: 24 });
    this.button(ctx, x0 + 3 * (bw + gap), H - 120, bw, 66, 'Menu', () => game.toTitle(), { color: '#2a3166', size: 24 });
    this.keyHint(ctx, 'ENTER rematch  ·  C change bot  ·  S shop  ·  ESC menu', H - 30);
  },

  // Versus: who's who in the set (s.wins keys: 'p' + a seat, or 't' + a team in 2v2), as [key, name, color, tag].
  setEntries(res) {
    const s = res.set;
    if (s.team) return [0, 1].map(t => ['t' + t, TEAMS[t].name, TEAMS[t].color, res.ranking.filter(p => p.team === t && p.pn).map(p => 'P' + p.pn).join(' + ')]);
    return [...res.ranking].sort((a, b) => a.k - b.k)
      .map(p => ['p' + p.k, p.pn ? `${this.COOP[p.pn - 1].tag} ${p.char.name}` : p.char.name, p.pn ? this.COOP[p.pn - 1].color : '#8a93a8', p.pn ? '' : 'BOT']);
  },
  setName(res, key) { const e = this.setEntries(res).find(e => e[0] === key); return e ? e[1].toUpperCase() : 'NOBODY'; },

  // Versus: the set's score, a card per player (or team) with a pip per round win needed, filled as they're won
  // (this round's newest one popping). a: how far it has slid in (0-1).
  drawSetScore(ctx, res, y, a = 1) {
    const s = res.set, es = this.setEntries(res), cw = s.team ? 300 : 220, gap = 14, tw = es.length * cw + (es.length - 1) * gap, x0 = W / 2 - tw / 2;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(0, (1 - a) * 60);
    ctx.font = 'italic 900 15px system-ui, sans-serif'; ctx.fillStyle = '#ffcc33'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.over ? 'SET OVER' : s.need > 1 ? `FIRST TO ${s.need} ROUNDS  ·  ROUND ${s.round}` : 'ONE ROUND', W / 2, y - 14);
    es.forEach(([key, name, color, sub], j) => {
      const x = x0 + j * (cw + gap), won = s.wins[key] || 0, champ = s.champ === key;
      ctx.fillStyle = 'rgba(16,20,46,0.92)'; this.skewBox(ctx, x, y, cw, 76, 8); ctx.fill();
      ctx.lineWidth = champ ? 4 : 2; ctx.strokeStyle = champ ? '#ffcc33' : color; ctx.stroke();
      ctx.font = 'italic 900 17px system-ui, sans-serif'; ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(name.toUpperCase(), x + 18, y + 22, cw - 36 - (sub ? 50 : 0));
      if (sub) { ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.textAlign = 'right'; ctx.fillText(sub, x + cw - 16, y + 22); }
      for (let n = 0; n < s.need; n++) { // a pip per win needed
        const px = x + 26 + n * 30, py = y + 52, on = n < won, fresh = on && n === won - 1 && s.last === key;
        const r = 10 * (fresh ? 1 + Math.max(0, 0.3 - (this.time % 2) * 0.3) : 1);
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = on ? color : 'rgba(255,255,255,0.12)'; ctx.fill();
        ctx.lineWidth = fresh ? 3 : 2; ctx.strokeStyle = fresh ? '#ffffff' : on ? color : 'rgba(255,255,255,0.3)'; ctx.stroke();
      }
      if (champ) { ctx.font = '15px Bungee, system-ui, sans-serif'; ctx.fillStyle = '#ffcc33'; ctx.textAlign = 'right'; ctx.fillText('CHAMP', x + cw - 16, y + 53); }
    });
    ctx.restore();
  },

  // Versus results: who took the round (or the set), the set's score, this round's places, and what's next.
  drawResultsVersus(ctx, res, game) {
    const s = res.set, champ = s.over && this.setName(res, s.champ), round = s.last ? this.setName(res, s.last) : null;
    this.title(ctx, champ ? `${champ} WINS THE SET!` : round ? `${round} TAKES ROUND ${s.round}` : `ROUND ${s.round}: NO WINNER`, 74, champ ? 52 : 44, W / 2, 'center', '#ffcc33');
    this.drawSetScore(ctx, res, 140);
    res.ranking.forEach((p, k) => { // this round's places, compact
      const y = 270 + k * 52, x = W / 2 - 260;
      ctx.fillStyle = p.pn ? '#2f3a80' : '#232a5c'; roundRect(ctx, x, y, 520, 44, 12); ctx.fill();
      if (p.pn) { ctx.fillStyle = this.COOP[p.pn - 1].color; roundRect(ctx, x, y, 8, 44, 4); ctx.fill(); }
      ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = k === 0 ? '#ffcc33' : '#ffffff'; ctx.fillText(ordinal(p.place), x + 20, y + 22);
      drawBot(ctx, x + 100, y + 24, 16, p.char.color, x + 300, y + 22, p.char.id);
      ctx.fillStyle = '#ffffff'; ctx.fillText(p.char.name + (p.pn ? `  (P${p.pn})` : ''), x + 130, y + 22);
      ctx.font = '16px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.textAlign = 'right';
      ctx.fillText(`${p.kos} KO${p.kos === 1 ? '' : 's'}`, x + 500, y + 22);
    });
    const bw = 200, gap = 14, x0 = W / 2 - (4 * bw + 3 * gap) / 2;
    this.button(ctx, x0, H - 120, bw, 66, s.over ? 'New set' : 'Next round', () => game.rematch(), { color: '#00c853', size: 24 });
    this.button(ctx, x0 + (bw + gap), H - 120, bw, 66, 'Change arena', () => game.toArena(true), { color: '#8b3ff7', size: 22 });
    this.button(ctx, x0 + 2 * (bw + gap), H - 120, bw, 66, 'Change bots', () => game.changeBot(), { color: '#3d5afe', size: 22 });
    this.button(ctx, x0 + 3 * (bw + gap), H - 120, bw, 66, 'Menu', () => game.toTitle(), { color: '#2a3166', size: 24 });
    this.keyHint(ctx, `ENTER ${s.over ? 'new set' : 'next round'}  ·  A change arena  ·  C change bots  ·  ESC menu`, H - 30);
  },

  // Progress toward the next cosmetic: the reason to play one more.
  drawNextBuy(ctx, by) {
    const sd = Save.data;
    const next = [
      ...BOLT_SKINS.filter(s => !s.earn && !sd.skins.includes(s.id)).map(s => ({ name: `${s.name} bolt`, cost: s.cost, color: s.trail })),
      ...SLED_DESIGNS.filter(d => sd.unlocked.includes(d.bot) && !sd.designs.includes(d.bot + '__' + d.id)).map(d => ({ name: d.name, cost: d.cost, color: '#f59e0b' })),
    ].sort((a, b) => a.cost - b.cost);
    const affordable = next.filter(x => x.cost <= sd.coins), goal = next.find(x => x.cost > sd.coins);
    const bx = W / 2 - 200;
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    if (affordable.length) {
      // something is already buyable: point at it
      const a = affordable[affordable.length - 1];
      ctx.fillStyle = '#00c853';
      roundRect(ctx, bx, by, 400, 22, 11); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`You can afford ${a.name}${affordable.length > 1 ? ` + ${affordable.length - 1} more` : ''}!`, W / 2, by + 12);
    } else if (goal) {
      const f = Math.min(1, sd.coins / goal.cost);
      ctx.fillStyle = '#232a5c';
      roundRect(ctx, bx, by, 400, 22, 11); ctx.fill();
      ctx.fillStyle = goal.color;
      roundRect(ctx, bx, by, Math.max(22, 400 * f), 22, 11); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`Next unlock: ${goal.name}  ${sd.coins}/${goal.cost}`, W / 2, by + 12);
    }
  },
};

function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][n] || 'th');
}
