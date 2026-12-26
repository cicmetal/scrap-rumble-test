// Themed floors: a detailed drawing of each stage theme's floor (steel tread plates, concrete, ice slabs, basalt hexes,
// marble...) and a matching bump map, so the 3D floor's seams, rivets and cracks catch the light. Each is drawn once
// and kept. Floor coordinates run 0..S (the play area); the canvases also cover the 16-unit rim round it, so they map
// straight onto the 3D floor plane (see Render3D.build) and the match draws just the play area (Match.drawArena).
const Floors = {
  RES: 1024,
  PAD: 16,
  cache: {},

  get(id) {
    if (id === 'neon') return null; // (the neon arena stays dark glass)
    return this.cache[id] || (this.cache[id] = this.make(id));
  },

  make(id) {
    const S = ARENA.S, pad = this.PAD, full = S + pad * 2, k = this.RES / full;
    const canvas = () => {
      const c = document.createElement('canvas');
      c.width = c.height = this.RES;
      const g = c.getContext('2d');
      g.setTransform(k, 0, 0, k, pad * k, pad * k);
      return [c, g];
    };
    const [color, g] = canvas(), [bump, b] = canvas();
    const th = THEMES[id] || THEMES.yard;
    b.fillStyle = '#9a9a9a'; b.fillRect(-pad, -pad, full, full); // (the rim sits a little higher than the floor)
    b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
    g.fillStyle = th.floor; g.fillRect(0, 0, S, S);
    let seed = 0;
    for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = () => { // mulberry32: the same floor every time
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const f = { g, b, S, rnd, th, id };
    (this.STYLES[id] || this.STYLES.yard).call(this, f);
    return { color, bump, pad, full };
  },

  // ---------- shared pieces ----------

  shade(hex, amt) { // lighten (amt > 0) or darken a color
    const c = parseInt(hex.slice(1), 16), t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    const ch = s => Math.round(((c >> s) & 255) + (t - ((c >> s) & 255)) * p);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  },

  // A bevelled plate: a slightly varied fill, a light top-left edge, a dark bottom-right edge, a seam round it.
  plate(f, x, y, w, h, base, vary = 0.05, gap = 3) {
    const { g, b, rnd } = f, v = (rnd() - 0.5) * 2 * vary;
    g.fillStyle = this.shade(base, v); g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x, y, w, 3); g.fillRect(x, y, 3, h);
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, y + h - 3, w, 3); g.fillRect(x + w - 3, y, 3, h);
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = gap; g.strokeRect(x, y, w, h);
    b.fillStyle = '#8c8c8c'; b.fillRect(x, y, w, h);
    b.fillStyle = '#a8a8a8'; b.fillRect(x, y, w, 2.5); b.fillRect(x, y, 2.5, h);
    b.fillStyle = '#6a6a6a'; b.fillRect(x, y + h - 2.5, w, 2.5); b.fillRect(x + w - 2.5, y, 2.5, h);
    b.strokeStyle = '#303030'; b.lineWidth = gap; b.strokeRect(x, y, w, h);
  },

  rivet(f, x, y, r = 3.4) {
    const { g, b } = f;
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.arc(x + 0.8, y + 0.8, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.4, 0, Math.PI * 2); g.fill();
    b.fillStyle = '#e8e8e8'; b.beginPath(); b.arc(x, y, r, 0, Math.PI * 2); b.fill();
  },

  rivets(f, x, y, w, h, inset = 12) {
    for (const [ox, oy] of [[inset, inset], [w - inset, inset], [inset, h - inset], [w - inset, h - inset]]) this.rivet(f, x + ox, y + oy);
  },

  grit(f, n = 2600, a = 0.07) { // fine specks of dirt and wear
    const { g, S, rnd } = f;
    for (let k = 0; k < n; k++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${a * 1.6})` : `rgba(255,255,255,${a})`;
      const s = 0.8 + rnd() * 1.8;
      g.fillRect(rnd() * S, rnd() * S, s, s);
    }
  },

  stains(f, n, color, rMin = 30, rMax = 90) { // soft blotches: rust, oil, soot, water
    const { g, S, rnd } = f;
    for (let k = 0; k < n; k++) {
      const x = rnd() * S, y = rnd() * S, r = rMin + rnd() * (rMax - rMin);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.save(); g.translate(x, y); g.scale(1, 0.5 + rnd() * 0.8); g.translate(-x, -y);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  },

  scratches(f, n, color = 'rgba(255,255,255,0.06)', len = 70) {
    const { g, S, rnd } = f;
    g.strokeStyle = color; g.lineWidth = 1.2; g.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI, l = 20 + rnd() * len;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  },

  // Diamond tread: rows of little raised lozenges in alternating directions.
  tread(f, x, y, w, h, step = 15) {
    const { g, b } = f;
    let row = 0;
    for (let yy = y + 10; yy < y + h - 6; yy += step * 0.6, row++) {
      for (let xx = x + 10 + (row % 2) * step / 2; xx < x + w - 6; xx += step) {
        const a = (row + Math.round(xx / step)) % 2 ? 0.6 : -0.6;
        for (const [c, col] of [[g, 'rgba(255,255,255,0.075)'], [b, '#b4b4b4']]) {
          c.save(); c.translate(xx, yy); c.rotate(a);
          c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, step * 0.36, 1.8, 0, 0, Math.PI * 2); c.fill();
          c.restore();
        }
      }
    }
  },

  // A grate: a frame with slots (it reads as a drain or a vent)
  grate(f, x, y, w, h, vertical = false) {
    const { g, b } = f;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2; g.strokeRect(x, y, w, h);
    b.fillStyle = '#3c3c3c'; b.fillRect(x, y, w, h);
    const n = Math.floor((vertical ? h : w) / 9);
    for (let k = 0; k < n; k++) {
      const [sx, sy, sw, sh] = vertical ? [x + 3, y + 4 + k * 9, w - 6, 4] : [x + 4 + k * 9, y + 3, 4, h - 6];
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(sx, sy, sw, sh);
      b.fillStyle = '#9a9a9a'; b.fillRect(sx, sy, sw, sh);
    }
  },

  crack(f, x, y, steps, len, gc, bw = 2) { // a jagged line, on both canvases
    const { g, b, rnd } = f, pts = [[x, y]];
    let a = rnd() * Math.PI * 2;
    for (let s = 0; s < steps; s++) { a += (rnd() - 0.5) * 1.3; x += Math.cos(a) * len; y += Math.sin(a) * len; pts.push([x, y]); }
    for (const [c, col, w] of [[g, gc, bw * 0.7], [b, '#404040', bw]]) {
      c.strokeStyle = col; c.lineWidth = w; c.lineJoin = 'round';
      c.beginPath(); pts.forEach(([px, py], k) => k ? c.lineTo(px, py) : c.moveTo(px, py)); c.stroke();
    }
  },

  // ---------- the themes ----------

  STYLES: {
    // The Sky Shipyard / the scrapyard: steel diamond-plate, riveted, rust and scuffs
    yard(f) {
      const n = 4, p = f.S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        this.plate(f, i * p, j * p, p, p, f.th.floor, 0.07);
        this.tread(f, i * p + 8, j * p + 8, p - 16, p - 16);
        this.rivets(f, i * p, j * p, p, p);
      }
      this.stains(f, 10, 'rgba(150,80,40,0.12)', 20, 70);
      this.stains(f, 6, 'rgba(0,0,0,0.22)', 40, 100);
      this.scratches(f, 70);
      // the yard's sign painted in the middle, a cog round a hexagon rivet; berth lines from it to the walls; worn thin
      const { g, b, S, rnd } = f, c = S / 2, TAU = Math.PI * 2, poly = (x, n, r, a0 = 0) => { x.beginPath(); for (let k = 0; k < n; k++) x.lineTo(c + Math.cos(a0 + k / n * TAU) * r, c + Math.sin(a0 + k / n * TAU) * r); x.closePath(); };
      const cog = x => { x.beginPath(); for (let k = 0; k <= 96; k++) { const a = k / 96 * TAU, r = k % 8 < 4 ? 112 : 94; x.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); } x.closePath(); x.moveTo(c + 74, c); x.arc(c, c, 74, 0, TAU, true); };
      g.fillStyle = 'rgba(255,150,54,0.5)'; cog(g); g.fill(); b.fillStyle = '#9c9c9c'; cog(b); b.fill(); g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; cog(g); g.stroke();
      g.fillStyle = 'rgba(46,160,168,0.5)'; poly(g, 6, 58, 0.52); g.fill(); g.stroke(); g.fillStyle = 'rgba(240,226,196,0.42)'; g.beginPath(); g.arc(c, c, 24, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(240,226,196,0.26)'; g.lineWidth = 7; g.setLineDash([26, 18]); for (let k = 0; k < 4; k++) { const a = k * TAU / 4; g.beginPath(); g.moveTo(c + Math.cos(a) * 140, c + Math.sin(a) * 140); g.lineTo(c + Math.cos(a) * (c - 40), c + Math.sin(a) * (c - 40)); g.stroke(); } g.setLineDash([]);
      g.save(); g.globalAlpha = 0.5; for (let k = 0; k < 120; k++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * 118; g.fillStyle = f.th.floor; g.beginPath(); g.ellipse(c + Math.cos(a) * r, c + Math.sin(a) * r, 1 + rnd() * 5, 1 + rnd() * 2.5, rnd() * 3, 0, TAU); g.fill(); } g.restore();
      this.grit(f);
    },

    // The Compactor's pit: heavier plates, soot, scorch and deep gouges from its feet
    crusher(f) {
      const n = 4, p = f.S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        this.plate(f, i * p, j * p, p, p, f.th.floor, 0.08, 4);
        this.tread(f, i * p + 8, j * p + 8, p - 16, p - 16, 18);
        this.rivets(f, i * p, j * p, p, p, 14);
      }
      this.stains(f, 9, 'rgba(0,0,0,0.35)', 40, 110);
      this.stains(f, 5, 'rgba(255,51,85,0.07)', 60, 140);
      for (let k = 0; k < 10; k++) this.crack(f, f.rnd() * f.S, f.rnd() * f.S * 0.5, 4, 22, 'rgba(0,0,0,0.6)', 3);
      this.scratches(f, 110, 'rgba(255,255,255,0.07)', 90);
      this.grit(f, 3200);
    },

    // Rustbeard's Cove: a ship's deck. Long planks running across in staggered rows, tarred seams, grain, knots and
    // nail heads, sun-bleached and salt-stained, with a compass rose painted in the middle.
    pirate(f) {
      const { g, b, S, rnd } = f, rows = 20, h = S / rows, woods = ['#8a6440', '#7d5a38', '#946b44', '#80603e', '#735234'];
      for (let r = 0; r < rows; r++) {
        let x = -rnd() * 200;
        while (x < S) {
          const w = 170 + rnd() * 190, x0 = Math.max(0, x), x1 = Math.min(S, x + w), y = r * h;
          g.fillStyle = this.shade(woods[Math.floor(rnd() * woods.length)], (rnd() - 0.5) * 0.12); g.fillRect(x0, y, x1 - x0, h);
          b.fillStyle = '#8a8a8a'; b.fillRect(x0, y, x1 - x0, h);
          for (let k = 0; k < 5; k++) { // the grain: long thin streaks along the plank
            const gy = y + 3 + rnd() * (h - 6), gx = x0 + rnd() * (x1 - x0) * 0.4, gl = (x1 - x0) * (0.3 + rnd() * 0.6);
            g.strokeStyle = `rgba(40,22,10,${0.12 + rnd() * 0.14})`; g.lineWidth = 0.8 + rnd() * 1.2;
            g.beginPath(); g.moveTo(gx, gy); g.bezierCurveTo(gx + gl * 0.3, gy + (rnd() - 0.5) * 4, gx + gl * 0.7, gy + (rnd() - 0.5) * 4, gx + gl, gy + (rnd() - 0.5) * 3); g.stroke();
          }
          if (rnd() < 0.35) { // a knot
            const kx = x0 + 20 + rnd() * Math.max(1, x1 - x0 - 40), ky = y + h / 2 + (rnd() - 0.5) * h * 0.4;
            g.fillStyle = 'rgba(50,28,12,0.55)'; g.beginPath(); g.ellipse(kx, ky, 6 + rnd() * 4, 3 + rnd() * 2, 0, 0, Math.PI * 2); g.fill();
            g.strokeStyle = 'rgba(50,28,12,0.25)'; g.lineWidth = 1; g.beginPath(); g.ellipse(kx, ky, 11, 5.5, 0, 0, Math.PI * 2); g.stroke();
          }
          g.fillStyle = 'rgba(255,240,210,0.07)'; g.fillRect(x0, y, x1 - x0, 2.5); // (a sunlit edge)
          for (const nx of [x0 + 9, x1 - 9]) if (nx > 4 && nx < S - 4) for (const ny of [y + h * 0.3, y + h * 0.7]) this.rivet(f, nx, ny, 2.2);
          if (x + w < S) { g.fillStyle = '#2a1a10'; g.fillRect(x + w - 1.5, y, 3, h); b.fillStyle = '#303030'; b.fillRect(x + w - 1.5, y, 3, h); } // (the butt joint)
          x += w;
        }
        g.fillStyle = '#24170e'; g.fillRect(0, r * h - 1.5, S, 3); // the tarred seam between rows
        b.fillStyle = '#2a2a2a'; b.fillRect(0, r * h - 1.5, S, 3);
      }
      this.stains(f, 14, 'rgba(255,250,235,0.10)', 40, 120); // sun-bleached patches
      this.stains(f, 8, 'rgba(30,18,8,0.18)', 30, 90);       // water and tar stains
      // the compass rose: rings, eight points (the four main ones long), N in gold
      const cx = S / 2, cy = S / 2;
      for (const [c, col, lw] of [[g, 'rgba(242,232,208,0.55)', 3], [b, '#5a5a5a', 3]]) {
        c.strokeStyle = col; c.lineWidth = lw;
        for (const rr of [104, 92]) { c.beginPath(); c.arc(cx, cy, rr, 0, Math.PI * 2); c.stroke(); }
      }
      for (let k = 0; k < 72; k++) { // ticks round the ring
        const a = k / 72 * Math.PI * 2, r0 = k % 9 ? 96 : 92;
        g.strokeStyle = 'rgba(242,232,208,0.45)'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * 104, cy + Math.sin(a) * 104); g.stroke();
      }
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 - Math.PI / 2, len = k % 2 ? 62 : 128, wd = k % 2 ? 11 : 17;
        for (const half of [-1, 1]) {
          const side = a + half * Math.PI / 2;
          g.fillStyle = half < 0 ? (k === 0 ? 'rgba(214,160,52,0.85)' : 'rgba(236,226,200,0.75)') : (k === 0 ? 'rgba(160,110,30,0.85)' : 'rgba(150,40,40,0.6)');
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); g.lineTo(cx + Math.cos(side) * wd, cy + Math.sin(side) * wd); g.closePath(); g.fill();
        }
        b.fillStyle = '#9c9c9c'; b.beginPath(); b.moveTo(cx + Math.cos(a - 1.57) * wd, cy + Math.sin(a - 1.57) * wd); b.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); b.lineTo(cx + Math.cos(a + 1.57) * wd, cy + Math.sin(a + 1.57) * wd); b.fill();
      }
      g.fillStyle = 'rgba(214,160,52,0.9)'; g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill();
      g.font = 'bold 26px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(214,160,52,0.85)';
      g.fillText('N', cx, cy - 146);
      this.scratches(f, 90, 'rgba(255,240,210,0.06)', 60);
      this.grit(f, 2600, 0.06);
    },

    // Sky Foundry: poured concrete slabs, oil, painted walkway edges, floor grates
    factory(f) {
      const n = 8, p = f.S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) this.plate(f, i * p, j * p, p, p, f.th.floor, 0.06, 2);
      this.grit(f, 5200, 0.09);
      this.stains(f, 12, 'rgba(0,0,0,0.3)', 18, 60);
      this.stains(f, 5, 'rgba(70,40,110,0.10)', 20, 50); // (oil's rainbow sheen)
      const { g } = f, S = f.S;
      g.fillStyle = 'rgba(242,194,48,0.22)';
      for (const v of [0, S - 10]) { g.fillRect(v, 120, 10, S - 240); g.fillRect(120, v, S - 240, 10); }
      for (const [x, y] of [[p * 2, p * 2], [p * 5, p * 2], [p * 2, p * 5], [p * 5, p * 5]]) this.grate(f, x + 8, y + 8, p - 16, p - 16, true);
    },

    // The Clockwork Forest: a parquet of walnut boards laid in squares, a great clock face inlaid in the middle in
    // brass and pale wood, brass strips from it to the edges, leaves blown in along the walls. Calm and dark, so bolts show.
    jungle(f) {
      const { g, b, S, rnd } = f, n = 8, q = S / n, c = S / 2, TAU = Math.PI * 2;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { // squares of four boards, turned a quarter each time
        for (let k = 0; k < 4; k++) { const w = q / 4; if ((i + j) % 2) this.plate(f, i * q + k * w, j * q, w, q, f.th.floor, 0.1, 1.6); else this.plate(f, i * q, j * q + k * w, q, w, f.th.floor, 0.1, 1.6); }
      }
      g.save(); g.globalAlpha = 0.16; g.lineWidth = 0.8; // the grain
      for (let k = 0; k < 1500; k++) { const i = Math.floor(rnd() * n), j = Math.floor(rnd() * n), v = (i + j) % 2, x = i * q + rnd() * q, y = j * q + rnd() * q, l = 14 + rnd() * 40; g.strokeStyle = k % 3 ? '#2a170c' : '#c89a6a'; g.beginPath(); g.moveTo(x, y); if (v) g.lineTo(x + rnd() * 2 - 1, Math.min((j + 1) * q, y + l)); else g.lineTo(Math.min((i + 1) * q, x + l), y + rnd() * 2 - 1); g.stroke(); }
      g.restore();
      const brass = (lw, path) => { for (const [x, col, w] of [[g, 'rgba(0,0,0,0.4)', lw + 2.5], [g, '#94692e', lw], [g, 'rgba(255,220,140,0.35)', lw * 0.35], [b, '#c4c4c4', lw]]) { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); path(x); x.stroke(); } };
      const disc = (r, col, bc) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill(); b.fillStyle = bc; b.beginPath(); b.arc(c, c, r, 0, TAU); b.fill(); };
      disc(168, '#35231a', '#808080'); disc(140, '#573d2c', '#8c8c8c');
      for (let k = 0; k < 12; k++) { // the face: twelve staves of paler wood, a mark on each hour
        const a = k / 12 * TAU; g.fillStyle = k % 2 ? 'rgba(255,220,170,0.09)' : 'rgba(0,0,0,0.09)'; g.beginPath(); g.moveTo(c, c); g.arc(c, c, 138, a, a + TAU / 12); g.fill();
        const L = k % 3 ? 16 : 30; brass(k % 3 ? 4 : 7, x => { x.moveTo(c + Math.cos(a) * 130, c + Math.sin(a) * 130); x.lineTo(c + Math.cos(a) * (130 - L), c + Math.sin(a) * (130 - L)); });
      }
      for (let k = 0; k < 60; k++) { const a = k / 60 * TAU; brass(1.6, x => { x.moveTo(c + Math.cos(a) * 149, c + Math.sin(a) * 149); x.lineTo(c + Math.cos(a) * 160, c + Math.sin(a) * 160); }); }
      brass(6, x => x.arc(c, c, 168, 0, TAU)); brass(4, x => x.arc(c, c, 142, 0, TAU));
      brass(3.5, x => { for (let k = 0; k <= 80; k++) { const a = k / 80 * TAU, r = k % 4 < 2 ? 64 : 53; x[k ? 'lineTo' : 'moveTo'](c + Math.cos(a) * r, c + Math.sin(a) * r); } }); brass(3, x => x.arc(c, c, 40, 0, TAU)); brass(4, x => x.arc(c, c, 9, 0, TAU));
      for (let k = 0; k < 4; k++) { const a = k * TAU / 4; brass(4, x => { x.moveTo(c + Math.cos(a) * 168, c + Math.sin(a) * 168); x.lineTo(c + Math.cos(a) * c, c + Math.sin(a) * c); }); }
      brass(5, x => x.rect(26, 26, S - 52, S - 52));
      this.stains(f, 16, 'rgba(20,10,4,0.2)', 30, 90);
      for (let k = 0; k < 70; k++) { // leaves, blown up against the walls
        const e = Math.pow(rnd(), 2.2) * 150 + 6, u = rnd() * S, s = k % 4, x = s === 0 ? u : s === 1 ? S - e : s === 2 ? u : e, y = s === 0 ? e : s === 1 ? u : s === 2 ? S - e : u, l = 6 + rnd() * 7;
        g.save(); g.translate(x, y); g.rotate(rnd() * TAU); g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(1.5, 2, l, l * 0.45, 0, 0, TAU); g.fill();
        g.fillStyle = ['rgba(214,130,44,0.8)', 'rgba(188,82,34,0.8)', 'rgba(196,168,60,0.75)'][k % 3]; g.beginPath(); g.ellipse(0, 0, l, l * 0.45, 0, 0, TAU); g.fill(); g.strokeStyle = 'rgba(60,24,8,0.4)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore();
      }
      this.grit(f, 2200, 0.05);
    },

    // Summit Rescue: the station's ice rink, one sheet of polished ice. Clear, deeper patches and clouds of frost in
    // it, fine white cracks, Patch's heartbeat running across it to a medic's plus in a ring, frozen in the middle (where the ice breaks: LAKE in sky.js),
    // snow drifted in along the walls and heaped in the corners.
    ice(f) {
      const { g, b, S, rnd } = f, c = S / 2;
      const base = g.createRadialGradient(c, c, 40, c, c, S * 0.75);
      base.addColorStop(0, this.shade(f.th.floor, 0.14)); base.addColorStop(1, this.shade(f.th.floor, -0.06));
      g.fillStyle = base; g.fillRect(0, 0, S, S);
      this.stains(f, 14, 'rgba(30,60,90,0.22)', 40, 110);     // clear, deep ice
      this.stains(f, 22, 'rgba(235,245,252,0.16)', 30, 90);   // frost clouds
      for (let k = 0; k < 26; k++) this.crack(f, rnd() * S, rnd() * S, 6, 16, 'rgba(240,250,255,0.42)', 1.4);
      // the emblem, painted under the ice: a plus in a ring, a heartbeat running out of it to both sides
      const plus = (x, q, p) => { x.beginPath(); [[-p, -q], [p, -q], [p, -p], [q, -p], [q, p], [p, p], [p, q], [-p, q], [-p, p], [-q, p], [-q, -p], [-p, -p]].forEach(([u, v], k) => x[k ? 'lineTo' : 'moveTo'](c + u, c + v)); x.closePath(); };
      g.fillStyle = 'rgba(120,240,228,0.2)'; plus(g, 62, 21); g.fill(); g.lineJoin = 'round'; g.lineCap = 'round';
      for (const [x, col, lw] of [[g, 'rgba(225,255,252,0.36)', 4], [b, '#6a6a6a', 4]]) {
        x.strokeStyle = col; x.lineWidth = lw; plus(x, 62, 21); x.stroke(); for (const r of [104, 92]) { x.beginPath(); x.arc(c, c, r, 0, Math.PI * 2); x.stroke(); }
        for (const s of [-1, 1]) { x.beginPath(); [[104, 0], [150, 0], [164, -16], [178, 0], [196, 0], [208, 14], [224, -62], [242, 44], [254, 0], [276, 0], [292, -20], [308, 0], [S / 2 - 34, 0]].forEach(([u, v], k) => x[k ? 'lineTo' : 'moveTo'](c + s * u, c + v)); x.stroke(); }
      }
      // snow drifted in along the walls and heaped in the corners
      for (const [x0, y0, x1, y1] of [[0, 0, 0, 34], [0, S, 0, S - 34], [0, 0, 34, 0], [S, 0, S - 34, 0]]) {
        const gr = g.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, 'rgba(240,246,252,0.75)'); gr.addColorStop(1, 'rgba(240,246,252,0)');
        g.fillStyle = gr; g.fillRect(0, 0, S, S);
      }
      for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S]]) {
        const gr = g.createRadialGradient(x, y, 60, x, y, 190);
        gr.addColorStop(0, 'rgba(242,247,252,0.9)'); gr.addColorStop(1, 'rgba(242,247,252,0)');
        g.fillStyle = gr; g.fillRect(0, 0, S, S);
      }
      g.fillStyle = 'rgba(255,255,255,0.5)'; // sparkle
      for (let k = 0; k < 900; k++) g.fillRect(rnd() * S, rnd() * S, 1.2, 1.2);
      const sheen = g.createLinearGradient(0, 0, S, S); // a glassy streak across the sheet
      sheen.addColorStop(0.3, 'rgba(255,255,255,0)'); sheen.addColorStop(0.45, 'rgba(255,255,255,0.08)'); sheen.addColorStop(0.6, 'rgba(255,255,255,0)');
      g.fillStyle = sheen; g.fillRect(0, 0, S, S);
    },

    // The Bomb Foundry: cast-iron plates, scorched; casting channels of lava run in from the corner crucibles to a ring
    // in the middle round a cast-iron bomb, hazard strips along the walls. Dark, so bolts show.
    lava(f) {
      const { g, b, S, rnd } = f, n = 6, q = S / n, c = S / 2, TAU = Math.PI * 2;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { this.plate(f, i * q, j * q, q, q, f.th.floor, 0.07); this.rivets(f, i * q, j * q, q, q); }
      this.stains(f, 14, 'rgba(0,0,0,0.3)', 40, 110); this.stains(f, 8, 'rgba(150,70,30,0.12)', 40, 90); // (soot, rust)
      const disc = (r, col, bc) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill(); b.fillStyle = bc; b.beginPath(); b.arc(c, c, r, 0, TAU); b.fill(); };
      disc(150, '#26252d', '#6c6c6c');
      const lines = x => { x.beginPath(); x.arc(c, c, 128, 0, TAU); for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [[90, 90], [112, 112], [150, 112], [190, 152], [190, 190], [290, 290], [380, 380]]; p.forEach(([u, v], k) => x[k ? 'lineTo' : 'moveTo'](c + sx * u, c + sy * v)); } };
      g.lineJoin = b.lineJoin = 'round'; // the channels: an iron lip, a dark bed, the melt glowing in it
      for (const [col, w] of [['rgba(255,96,24,0.10)', 58], ['rgba(255,96,24,0.12)', 38], ['#4c4a55', 24], ['#1c1216', 17], ['#b8380e', 10], ['#ff8a2c', 5]]) { g.strokeStyle = col; g.lineWidth = w; lines(g); g.stroke(); }
      for (const [col, w] of [['#b0b0b0', 24], ['#4a4a4a', 16]]) { b.strokeStyle = col; b.lineWidth = w; lines(b); b.stroke(); }
      disc(116, '#2c2b34', '#8a8a8a');
      // the emblem, cast in the iron: a round bomb with a lit fuse
      const bomb = x => { x.beginPath(); x.arc(c - 6, c + 12, 58, 0, TAU); }, fuse = x => { x.beginPath(); x.moveTo(c + 40, c - 38); x.quadraticCurveTo(c + 58, c - 72, c + 76, c - 50); };
      g.fillStyle = '#15141a'; bomb(g); g.fill(); b.fillStyle = '#b8b8b8'; bomb(b); b.fill(); g.strokeStyle = 'rgba(255,150,80,0.55)'; g.lineWidth = 4; bomb(g); g.stroke();
      g.save(); g.translate(c + 36, c - 34); g.rotate(0.8); g.fillStyle = '#7a5a2c'; g.fillRect(-17, -11, 34, 20); g.restore();
      g.strokeStyle = '#9a8460'; g.lineWidth = 6; g.lineCap = 'round'; fuse(g); g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 9; g.beginPath(); g.arc(c - 6, c + 12, 42, Math.PI * 1.05, Math.PI * 1.4); g.stroke();
      g.fillStyle = 'rgba(255,190,90,0.85)'; g.beginPath(); for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, r = k % 2 ? 6 : 15; g.lineTo(c + 78 + Math.cos(a) * r, c - 48 + Math.sin(a) * r); } g.closePath(); g.fill();
      for (const v of [0, S - 12]) for (let u = 120; u < S - 120; u += 24) for (const [x, y, w, h] of [[u, v, 24, 12], [v, u, 12, 24]]) { // hazard strips
        g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#1e1d24'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(224,160,40,0.55)'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.5, y + h); g.lineTo(x + w, y); g.lineTo(x + w * 0.5, y); g.closePath(); g.fill(); g.restore();
      }
      this.grit(f, 3000, 0.06);
    },

    // The Thunder Works: rain-soaked steel with drain channels and a wet sheen
    storm(f) {
      const { g, S, rnd } = f, n = 4, p = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        this.plate(f, i * p, j * p, p, p, f.th.floor, 0.05);
        this.rivets(f, i * p, j * p, p, p);
      }
      for (let k = 1; k < n; k++) { this.grate(f, k * p - 7, 30, 14, S - 60, true); }
      for (let k = 0; k < 26; k++) { // streaks of standing water catching the sky
        const x = rnd() * S, y = rnd() * S, l = 60 + rnd() * 120, gr = g.createLinearGradient(x, y, x + 10, y + l);
        gr.addColorStop(0, 'rgba(170,210,255,0)'); gr.addColorStop(0.5, 'rgba(170,210,255,0.08)'); gr.addColorStop(1, 'rgba(170,210,255,0)');
        g.fillStyle = gr; g.fillRect(x, y, 6 + rnd() * 10, l);
      }
      // Volt's sign in the middle, a lightning bolt in a ring; busbars of copper from it out to the thrusters, insulated in yellow
      const { b } = f, c = S / 2, TAU = Math.PI * 2, bars = x => { x.beginPath(); for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (const o of [-1, 1]) [[84 + o * 7, 84 - o * 7], [150 + o * 7, 150 - o * 7], [190 + o * 11, 150 - o * 7], [270 + o * 11, 230 - o * 11], [270 + o * 11, 272 - o * 11], [380, 380 - o * 11]].forEach(([u, v], k) => x[k ? 'lineTo' : 'moveTo'](c + sx * u, c + sy * v)); };
      g.lineJoin = b.lineJoin = 'round'; for (const [col, w] of [['rgba(0,0,0,0.45)', 13], ['#7a5230', 7], ['rgba(255,190,120,0.5)', 2]]) { g.strokeStyle = col; g.lineWidth = w; bars(g); g.stroke(); } b.strokeStyle = '#b8b8b8'; b.lineWidth = 7; bars(b); b.stroke();
      const disc = (r, col, bc) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill(); b.fillStyle = bc; b.beginPath(); b.arc(c, c, r, 0, TAU); b.fill(); }, ring = (r, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke(); };
      disc(124, '#1b2337', '#8e8e8e'); for (let k = 0; k < 36; k++) { g.fillStyle = k % 2 ? 'rgba(244,196,56,0.7)' : 'rgba(16,18,28,0.9)'; g.beginPath(); g.arc(c, c, 120, k / 36 * TAU, (k + 1) / 36 * TAU); g.arc(c, c, 106, (k + 1) / 36 * TAU + 0.06, k / 36 * TAU + 0.06, true); g.closePath(); g.fill(); }
      ring(98, 9, 'rgba(110,220,255,0.10)'); ring(98, 3, 'rgba(130,230,255,0.6)');
      const bolt = x => { x.beginPath(); [[0.1, -0.5], [-0.28, 0.06], [-0.03, 0.06], [-0.14, 0.5], [0.28, -0.12], [0.04, -0.12], [0.26, -0.5]].forEach(([u, v]) => x.lineTo(c + u * 150, c + v * 150)); x.closePath(); };
      g.strokeStyle = 'rgba(255,214,70,0.16)'; g.lineWidth = 12; bolt(g); g.stroke(); g.fillStyle = 'rgba(255,208,62,0.78)'; bolt(g); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.stroke(); b.fillStyle = '#b0b0b0'; bolt(b); b.fill();
      this.stains(f, 8, 'rgba(0,0,0,0.25)', 40, 90);
      this.grit(f, 2000, 0.06);
    },

    // Gravity Well: a tech floor of ring panels round the well, seams glowing faintly pink
    magnet(f) {
      const { g, b, S, rnd } = f, cx = S / 2, cy = S / 2;
      g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip();
      for (let r = 70, ring = 0; r < 560; r += 52, ring++) {
        const n = 6 + ring * 3;
        for (let k = 0; k < n; k++) {
          const a0 = k * Math.PI * 2 / n + ring * 0.2, a1 = a0 + Math.PI * 2 / n;
          const seg = c => { c.beginPath(); c.arc(cx, cy, r + 52, a0, a1); c.arc(cx, cy, r, a1, a0, true); c.closePath(); };
          g.fillStyle = this.shade(f.th.floor, (rnd() - 0.5) * 0.12 + (ring % 2 ? 0.04 : 0)); seg(g); g.fill();
          g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; seg(g); g.stroke();
          b.fillStyle = '#8a8a8a'; seg(b); b.fill(); b.strokeStyle = '#333333'; b.lineWidth = 3; seg(b); b.stroke();
          if (rnd() < 0.18) { const am = (a0 + a1) / 2; this.rivet(f, cx + Math.cos(am) * (r + 26), cy + Math.sin(am) * (r + 26), 3); }
        }
        g.strokeStyle = 'rgba(255,93,143,0.14)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
      const well = g.createRadialGradient(cx, cy, 0, cx, cy, 120);
      well.addColorStop(0, 'rgba(255,93,143,0.12)'); well.addColorStop(1, 'rgba(255,93,143,0)');
      g.fillStyle = well; g.fillRect(0, 0, S, S);
      this.grit(f, 1600, 0.05);
    },

    // The Eclipse Temple: dark marble veined with violet, a map of the stars inlaid in silver: three orbits round a great
    // star in the middle, constellations joined up between them. Dark and calm, so the black hole and the bolts stand out.
    space(f) {
      const { g, b, S, rnd } = f, n = 6, q = S / n, c = S / 2, TAU = Math.PI * 2;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) this.plate(f, i * q, j * q, q, q, (i + j) % 2 ? f.th.floor : '#2c2746', 0.05, 2);
      for (let k = 0; k < 34; k++) this.crack(f, rnd() * S, rnd() * S, 7, 26, k % 3 ? 'rgba(150,120,230,0.13)' : 'rgba(220,215,255,0.12)', 1.3); // the marble's veins
      this.stains(f, 12, 'rgba(90,50,190,0.12)', 60, 140);
      const silver = (lw, path, a = 0.62) => { for (const [x, col, w] of [[g, 'rgba(0,0,0,0.45)', lw + 2.5], [g, `rgba(176,174,220,${a})`, lw], [b, '#c0c0c0', lw]]) { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); path(x); x.stroke(); } };
      const star = (x, y, r, col, spin = 0) => { g.fillStyle = col; g.beginPath(); for (let k = 0; k < 16; k++) { const a = spin + k / 16 * TAU, d = k % 2 ? r * 0.2 : k % 4 ? r * 0.5 : r; g.lineTo(x + Math.sin(a) * d, y - Math.cos(a) * d); } g.closePath(); g.fill(); };
      for (const [r, w] of [[150, 4], [235, 3], [330, 3]]) silver(w, x => x.arc(c, c, r, 0, TAU));
      for (let k = 0; k < 72; k++) { const a = k / 72 * TAU, L = k % 6 ? 6 : 13; silver(1.4, x => { x.moveTo(c + Math.cos(a) * 330, c + Math.sin(a) * 330); x.lineTo(c + Math.cos(a) * (330 - L), c + Math.sin(a) * (330 - L)); }, 0.5); }
      const wob = (a, r) => [c + Math.cos(a) * r, c + Math.sin(a) * r]; // constellations, between the orbits
      for (let k = 0; k < 6; k++) { let a = k / 6 * TAU + 0.15; const P = []; for (let j = 0; j < 5; j++) { P.push(wob(a, 175 + rnd() * 135)); a += 0.12 + rnd() * 0.1; } silver(1.2, x => P.forEach(([u, v], j) => x[j ? 'lineTo' : 'moveTo'](u, v)), 0.38); P.forEach(([u, v], j) => star(u, v, j % 2 ? 6 : 10, 'rgba(226,222,255,0.75)')); }
      for (const [a, r, s, col] of [[0.7, 150, 9, '#5ad8cc'], [2.9, 235, 13, '#8a5cf0'], [5.2, 235, 8, '#c8c4ee'], [4.1, 330, 16, '#4c57b0'], [1.5, 330, 9, '#5ad8cc']]) { const [x, y] = wob(a, r); g.fillStyle = 'rgba(0,0,0,0.5)'; g.beginPath(); g.arc(x, y, s + 3, 0, TAU); g.fill(); g.fillStyle = col; g.globalAlpha = 0.7; g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill(); g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(x + s * 0.3, y + s * 0.3, s, 0, TAU); g.arc(x, y, s, 0, TAU, true); g.fill('evenodd'); } // the planets on their orbits
      // a great star in the middle (never anything dark and round there: it would pass for a second black hole)
      star(c, c, 128, 'rgba(120,112,190,0.42)', Math.PI / 8); star(c, c, 128, 'rgba(198,194,240,0.5)'); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU, d = k % 2 ? 64 : 128; silver(1.2, x => { x.moveTo(c, c); x.lineTo(c + Math.sin(a) * d, c - Math.cos(a) * d); }, 0.3); }
      silver(2.5, x => x.arc(c, c, 60, 0, TAU), 0.5);
      for (const [x, y] of [[52, 52], [S - 52, 52], [52, S - 52], [S - 52, S - 52], [c, 40], [c, S - 40], [40, c], [S - 40, c]]) star(x, y, 20, 'rgba(200,196,240,0.5)');
      silver(3, x => x.rect(20, 20, S - 40, S - 40), 0.5); this.stains(f, 8, 'rgba(0,0,0,0.22)', 40, 100); this.grit(f, 2200, 0.05);
    },

    // The Scrap Dig: big sheets of old plate laid over the sand and bolted down, patched with tin and painted scraps, rust creeping in
    // from their edges, sand blown into the corners; stencilled hazard corners and Rusty's cog by each goal.
    egypt(f) {
      const { g, b, S, rnd } = f, TAU = Math.PI * 2, n = 5, h = S / n, sheets = ['#885c3c', '#7e5436', '#90643f', '#774e33', '#845e3f'];
      for (let r = 0; r < n; r++) for (let x = r % 2 ? -h * 0.5 : 0; x < S;) {
        const w = h * (0.95 + rnd() * 0.75), x0 = Math.max(0, x), x1 = Math.min(S, x + w), y = r * h; this.plate(f, x0, y, x1 - x0, h, sheets[Math.floor(rnd() * 5)], 0.05, 3);
        for (let k = 0; k < 7; k++) { // rust, creeping in from the seams
          const e = rnd() < 0.5, px = e ? (rnd() < 0.5 ? x0 : x1) : x0 + rnd() * (x1 - x0), py = e ? y + rnd() * h : y + (rnd() < 0.5 ? 0 : h), q = 16 + rnd() * 44, gr = g.createRadialGradient(px, py, 0, px, py, q); gr.addColorStop(0, `rgba(108,46,20,${0.2 + rnd() * 0.24})`); gr.addColorStop(1, 'rgba(108,46,20,0)'); g.save(); g.beginPath(); g.rect(x0, y, x1 - x0, h); g.clip(); g.fillStyle = gr; g.fillRect(px - q, py - q, 2 * q, 2 * q); g.restore();
        }
        for (const bx of [x0 + 13, x1 - 13]) for (const by of [y + 13, y + h - 13]) { g.fillStyle = 'rgba(40,20,10,0.5)'; g.beginPath(); g.arc(bx + 1, by + 1.5, 5, 0, TAU); g.fill(); g.fillStyle = '#c89a62'; g.beginPath(); g.arc(bx, by, 4, 0, TAU); g.fill(); b.fillStyle = '#c4c4c4'; b.beginPath(); b.arc(bx, by, 4, 0, TAU); b.fill(); }
        x += w;
      }
      const patch = (x, y, w, hh, a, c) => { for (const q of [g, b]) { q.save(); q.translate(x, y); q.rotate(a); } g.fillStyle = 'rgba(30,14,6,0.35)'; g.fillRect(-w / 2 + 2, -hh / 2 + 3, w, hh); g.fillStyle = c; g.fillRect(-w / 2, -hh / 2, w, hh); b.fillStyle = '#9c9c9c'; b.fillRect(-w / 2, -hh / 2, w, hh); for (let k = 0; k < w / 9; k++) { g.fillStyle = k % 2 ? 'rgba(255,240,210,0.09)' : 'rgba(40,20,8,0.13)'; g.fillRect(-w / 2 + k * 9, -hh / 2, 5, hh); b.fillStyle = k % 2 ? '#b0b0b0' : '#868686'; b.fillRect(-w / 2 + k * 9, -hh / 2, 5, hh); } for (const sx of [-1, 1]) for (const sy of [-1, 1]) { g.fillStyle = '#e0b070'; g.beginPath(); g.arc(sx * (w / 2 - 7), sy * (hh / 2 - 7), 3, 0, TAU); g.fill(); } g.restore(); b.restore(); };
      patch(S * 0.25, S * 0.3, 104, 74, 0.14, '#7f8f80'); patch(S * 0.76, S * 0.69, 116, 70, -0.1, '#6f8a84'); patch(S * 0.71, S * 0.24, 84, 88, 0.3, '#b98c58'); patch(S * 0.29, S * 0.74, 92, 66, -0.24, '#c0883c');
      for (let side = 0; side < 4; side++) { // by each goal: his cog, stencilled between two bars
        g.save(); g.translate(S / 2, S / 2); g.rotate(side * Math.PI / 2); g.translate(0, S / 2 - 96); g.fillStyle = 'rgba(248,214,150,0.5)'; g.beginPath();
        for (let k = 0; k < 40; k++) { const a = (k + 0.5) / 40 * TAU, r = k % 4 < 2 ? 27 : 21; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.arc(0, 0, 11, 0, TAU, true); g.fill(); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(s * (46 + k * 24), 9); g.lineTo(s * (58 + k * 24), 9); g.lineTo(s * (64 + k * 24), -9); g.lineTo(s * (52 + k * 24), -9); g.fill(); } g.restore();
      }
      for (const [cx, cy] of [[0, 0], [S, 0], [0, S], [S, S]]) { const q = g.createRadialGradient(cx, cy, 90, cx, cy, 235); q.addColorStop(0, 'rgba(236,198,134,0.95)'); q.addColorStop(0.55, 'rgba(230,190,124,0.6)'); q.addColorStop(1, 'rgba(230,190,124,0)'); g.fillStyle = q; g.fillRect(Math.min(cx, S - 240), Math.min(cy, S - 240), 240, 240); }
      for (let k = 0; k < 9; k++) { const x = rnd() * S, y = rnd() * S, q = 40 + rnd() * 70, gr = g.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, 'rgba(236,200,140,0.3)'); gr.addColorStop(1, 'rgba(236,200,140,0)'); g.fillStyle = gr; g.fillRect(x - q, y - q, 2 * q, 2 * q); }
      this.grit(f, 2600, 0.06);
    },

    // The Blossom Castle: rose-grey courtyard stones in rings, a great five-petalled blossom inlaid in the middle, hearts by each goal,
    // petals blown into the joints.
    garden(f) {
      const { g, b, S, rnd } = f, c = S / 2, TAU = Math.PI * 2, cols = ['#8e7084', '#85697e', '#977a8d', '#8a6c85'], seg = (x, a0, a1, r0, r1) => { x.beginPath(); x.arc(c, c, r1, a0, a1); x.arc(c, c, r0, a1, a0, true); x.closePath(); };
      g.save(); b.save(); for (const x of [g, b]) { x.beginPath(); x.rect(0, 0, S, S); x.clip(); }
      for (let r = 0, k = 0; r < S * 0.75; k++) { const h = 46 + (k % 2) * 8, n = Math.max(1, Math.round(TAU * (r + h / 2) / 92)); for (let j = 0; j < n; j++) { const a0 = (j + (k % 2) * 0.5) / n * TAU, a1 = a0 + TAU / n; seg(g, a0, a1, r, r + h); g.fillStyle = this.shade(cols[Math.floor(rnd() * 4)], (rnd() - 0.5) * 0.1); g.fill(); g.strokeStyle = 'rgba(70,40,64,0.55)'; g.lineWidth = 3; g.stroke(); seg(b, a0, a1, r, r + h); b.fillStyle = '#8a8a8a'; b.fill(); b.strokeStyle = '#4a4a4a'; b.lineWidth = 3.5; b.stroke(); } r += h; }
      const petal = (x, y, s, a) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 0.62, -s * 0.3, s * 0.5, -s * 0.95, s * 0.1, -s); g.lineTo(0, -s * 0.88); g.lineTo(-s * 0.1, -s); g.bezierCurveTo(-s * 0.5, -s * 0.95, -s * 0.62, -s * 0.3, 0, 0); g.restore(); };
      for (let k = 0; k < 5; k++) { petal(c, c, 150, k / 5 * TAU); g.fillStyle = 'rgba(214,120,164,0.5)'; g.fill(); g.strokeStyle = 'rgba(255,214,232,0.75)'; g.lineWidth = 4; g.stroke(); }
      for (let k = 0; k < 15; k++) { const a = k / 15 * TAU + 0.2, r = k % 3 ? 44 : 56; g.strokeStyle = 'rgba(255,226,150,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); g.stroke(); g.fillStyle = 'rgba(255,226,150,0.85)'; g.beginPath(); g.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, 5, 0, TAU); g.fill(); }
      const heart = (x, y, s) => { g.beginPath(); g.moveTo(x, y + s * 0.9); g.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.8, y - s * 1.1, x, y - s * 0.35); g.bezierCurveTo(x + s * 0.8, y - s * 1.1, x + s * 1.5, y - s * 0.1, x, y + s * 0.9); };
      for (let side = 0; side < 4; side++) { const a = side * Math.PI / 2; for (const [u, s] of [[0, 22], [-52, 12], [52, 12]]) { g.save(); g.translate(c, c); g.rotate(a); heart(u, c - 92, s); g.fillStyle = 'rgba(224,96,144,0.6)'; g.fill(); g.strokeStyle = 'rgba(255,220,234,0.7)'; g.lineWidth = 2.5; g.stroke(); g.restore(); } }
      for (let k = 0; k < 150; k++) { const x = rnd() * S, y = rnd() * S; petal(x, y, 6 + rnd() * 5, rnd() * TAU); g.fillStyle = `rgba(255,${190 + Math.floor(rnd() * 40)},${214 + Math.floor(rnd() * 20)},${0.35 + rnd() * 0.35})`; g.fill(); }
      g.restore(); b.restore(); this.grit(f, 1400, 0.05);
    },

    // The Hall of Mirrors: polished black and slate marble laid in diamonds, thin silver inlays, a compass star in the middle. Dark, so
    // the bolts shine.
    mirror(f) {
      const { g, b, S, rnd } = f, c = S / 2, TAU = Math.PI * 2, n = 8, h = S / n; g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip();
      for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) for (const o of [0, 1]) { const x = (i + o * 0.5 + 0.5) * h, y = (j + o * 0.5 + 0.5) * h, q = h / 2; g.fillStyle = this.shade(o ? '#3c3f50' : '#1c1d27', (rnd() - 0.5) * 0.06); g.beginPath(); g.moveTo(x, y - q); g.lineTo(x + q, y); g.lineTo(x, y + q); g.lineTo(x - q, y); g.closePath(); g.fill(); g.strokeStyle = 'rgba(180,190,220,0.28)'; g.lineWidth = 1.5; g.stroke(); b.strokeStyle = '#6a6a6a'; b.lineWidth = 2; b.beginPath(); b.moveTo(x, y - q); b.lineTo(x + q, y); b.lineTo(x, y + q); b.lineTo(x - q, y); b.closePath(); b.stroke(); }
      for (let k = 0; k < 90; k++) { let x = rnd() * S, y = rnd() * S, a = rnd() * TAU; g.strokeStyle = `rgba(200,206,230,${0.05 + rnd() * 0.12})`; g.lineWidth = 0.6 + rnd() * 1.4; g.beginPath(); g.moveTo(x, y); for (let q = 0; q < 9; q++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); } g.stroke(); }
      g.restore(); const silver = (w, a) => { g.strokeStyle = `rgba(214,222,244,${a})`; g.lineWidth = w; g.stroke(); };
      g.fillStyle = '#20222e'; g.beginPath(); g.arc(c, c, 128, 0, TAU); g.fill(); silver(4, 0.7); g.beginPath(); g.arc(c, c, 116, 0, TAU); silver(1.5, 0.5);
      for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, r = k % 2 ? 58 : k % 4 ? 84 : 112, w = 0.13; for (const s of [-1, 1]) { g.fillStyle = s > 0 ? 'rgba(196,206,232,0.62)' : 'rgba(96,104,134,0.7)'; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a + s * w) * r * 0.34, c + Math.sin(a + s * w) * r * 0.34); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); g.closePath(); g.fill(); } }
      g.beginPath(); g.rect(22, 22, S - 44, S - 44); silver(4, 0.55); g.beginPath(); g.rect(32, 32, S - 64, S - 64); silver(1.5, 0.45);
      for (let side = 0; side < 4; side++) { g.save(); g.translate(c, c); g.rotate(side * Math.PI / 2); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 20, c - 84); g.bezierCurveTo(s * 60, c - 118, s * 110, c - 70, s * 78, c - 74); g.bezierCurveTo(s * 60, c - 78, s * 74, c - 96, s * 88, c - 88); silver(3, 0.55); } g.beginPath(); g.moveTo(0, c - 106); g.lineTo(13, c - 86); g.lineTo(0, c - 66); g.lineTo(-13, c - 86); g.closePath(); silver(3, 0.65); g.restore(); }
    },

    // The Magnet Yard: heavy steel plates, warm red on one half and cold blue on the other, the lines of a magnet's field scored across
    // them from one side to the other, scuffs and scorch marks.
    scrap(f) {
      const { g, b, S, rnd } = f, c = S / 2, n = 6, h = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) this.plate(f, i * h, j * h, h, h, i < n / 2 ? '#563439' : '#33415c', 0.05, 3), [[12, 12], [h - 12, 12], [12, h - 12], [h - 12, h - 12]].forEach(([x, y]) => this.rivet(f, i * h + x, j * h + y, 3.2));
      g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip(); // the field: loops from the red pole (left) to the blue (right)
      for (let k = 1; k <= 7; k++) for (const s of [-1, 1]) { const y = k * k * 7.4 + 8, gr = g.createLinearGradient(c - 200, 0, c + 200, 0); gr.addColorStop(0, 'rgba(255,120,104,0.5)'); gr.addColorStop(0.5, 'rgba(236,226,240,0.34)'); gr.addColorStop(1, 'rgba(120,176,255,0.5)'); g.strokeStyle = gr; g.lineWidth = 3; g.beginPath(); g.moveTo(c - 92, c); g.bezierCurveTo(c - 92 - k * 34, c + s * y * 1.5, c + 92 + k * 34, c + s * y * 1.5, c + 92, c); g.stroke(); b.strokeStyle = '#5c5c5c'; b.lineWidth = 3; b.beginPath(); b.moveTo(c - 92, c); b.bezierCurveTo(c - 92 - k * 34, c + s * y * 1.5, c + 92 + k * 34, c + s * y * 1.5, c + 92, c); b.stroke(); }
      for (const [x, col] of [[c - 92, '#c84a40'], [c + 92, '#3c78d0']]) { g.fillStyle = col; g.globalAlpha = 0.85; g.beginPath(); g.arc(x, c, 26, 0, 7); g.fill(); g.globalAlpha = 1; g.strokeStyle = 'rgba(240,236,244,0.7)'; g.lineWidth = 4; g.stroke(); g.fillStyle = 'rgba(244,240,248,0.8)'; g.beginPath(); g.arc(x, c, 9, 0, 7); g.fill(); }
      g.restore(); for (let side = 0; side < 4; side++) { g.save(); g.translate(c, c); g.rotate(side * Math.PI / 2); g.fillStyle = 'rgba(255,196,60,0.4)'; for (let k = -4; k < 4; k++) { g.beginPath(); g.moveTo(k * 26, c - 66); g.lineTo(k * 26 + 13, c - 66); g.lineTo(k * 26 + 25, c - 84); g.lineTo(k * 26 + 12, c - 84); g.fill(); } g.restore(); }
      this.stains(f, 12, 'rgba(10,6,10,0.25)', 30, 100); this.stains(f, 6, 'rgba(150,70,40,0.14)', 30, 80); this.grit(f, 2400, 0.06);
    },

    // The Giant Toy Box: a foam puzzle mat, big interlocking squares in soft muted colours, a simple shape sunk into each.
    toybox(f) {
      const { g, b, S, rnd } = f, n = 5, h = S / n, cols = ['#7c5868', '#58688c', '#5c7c6c', '#86704c', '#6c5a86'], TAU = Math.PI * 2;
      const tile = (x, i, j) => { // its outline, with a knob or a notch on each inner side
        const X = i * h, Y = j * h, k = h * 0.12, s = (a, d) => (a + d) % 2 ? 1 : -1; x.beginPath(); x.moveTo(X, Y);
        const side = (x0, y0, x1, y1, on, o) => { const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0), mx = (x0 + x1) / 2, my = (y0 + y1) / 2; if (on) { const a = Math.atan2(-dy, -dx); x.lineTo(mx - dx * k * 0.6, my - dy * k * 0.6); x.arc(mx + dy * o * k * 0.75, my - dx * o * k * 0.75, k, a + o * 0.75, a - o * 0.75 + (o > 0 ? TAU : -TAU), o < 0); x.lineTo(mx + dx * k * 0.6, my + dy * k * 0.6); } x.lineTo(x1, y1); };
        side(X, Y, X + h, Y, j > 0, s(i, j)); side(X + h, Y, X + h, Y + h, i < n - 1, s(i, j)); side(X + h, Y + h, X, Y + h, j < n - 1, s(i, j)); side(X, Y + h, X, Y, i > 0, s(i, j)); x.closePath();
      };
      g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip();
      for (const pass of [0, 1]) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if ((i + j) % 2 !== pass) continue; const c = cols[(i * 2 + j * 3) % 5]; tile(g, i, j); g.fillStyle = this.shade(c, (rnd() - 0.5) * 0.06); g.fill(); g.strokeStyle = 'rgba(24,12,34,0.55)'; g.lineWidth = 4; g.stroke(); tile(b, i, j); b.fillStyle = '#8c8c8c'; b.fill(); b.strokeStyle = '#444444'; b.lineWidth = 5; b.stroke(); }
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = (i + 0.5) * h, y = (j + 0.5) * h, q = h * 0.24, k = (i * 3 + j * 2) % 5; for (const c of [g, b]) { c.beginPath(); if (k === 0) c.arc(x, y, q, 0, TAU); else if (k === 1) for (let a = 0; a < 10; a++) c.lineTo(x + Math.sin(a * Math.PI / 5) * q * (a % 2 ? 0.52 : 1.15), y - Math.cos(a * Math.PI / 5) * q * (a % 2 ? 0.52 : 1.15)); else if (k === 2) for (let a = 0; a < 3; a++) c.lineTo(x + Math.sin(a * TAU / 3) * q * 1.15, y + q * 0.15 - Math.cos(a * TAU / 3) * q * 1.15); else if (k === 3) c.rect(x - q * 0.85, y - q * 0.85, q * 1.7, q * 1.7); else { c.moveTo(x, y + q); c.bezierCurveTo(x - q * 1.7, y - q * 0.1, x - q * 0.9, y - q * 1.25, x, y - q * 0.4); c.bezierCurveTo(x + q * 0.9, y - q * 1.25, x + q * 1.7, y - q * 0.1, x, y + q); } c.closePath(); } g.fillStyle = 'rgba(255,240,220,0.13)'; g.fill(); g.strokeStyle = 'rgba(20,10,30,0.35)'; g.lineWidth = 3; g.stroke(); b.fillStyle = '#787878'; b.fill(); b.strokeStyle = '#505050'; b.lineWidth = 3; b.stroke(); }
      g.restore(); this.grit(f, 2600, 0.05);
    },

    // Rotor Deck: an anti-slip helideck: dimpled plates, chevrons pointing in from the goals
    plant(f) {
      const { g, b, S } = f, n = 4, p = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        this.plate(f, i * p, j * p, p, p, f.th.floor, 0.05);
        for (let x = i * p + 14; x < (i + 1) * p - 8; x += 12) for (let y = j * p + 14; y < (j + 1) * p - 8; y += 12) {
          g.fillStyle = 'rgba(255,255,255,0.06)'; g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
          b.fillStyle = '#b0b0b0'; b.beginPath(); b.arc(x, y, 2.2, 0, Math.PI * 2); b.fill();
        }
      }
      g.fillStyle = 'rgba(255,169,77,0.16)';
      for (let k = 0; k < 4; k++) { // chevrons
        g.save(); g.translate(S / 2, S / 2); g.rotate(k * Math.PI / 2);
        for (let c = 0; c < 3; c++) { g.beginPath(); g.moveTo(-26, -260 + c * 22); g.lineTo(0, -244 + c * 22); g.lineTo(26, -260 + c * 22); g.lineTo(26, -250 + c * 22); g.lineTo(0, -234 + c * 22); g.lineTo(-26, -250 + c * 22); g.closePath(); g.fill(); }
        g.restore();
      }
      this.stains(f, 8, 'rgba(0,0,0,0.28)', 30, 80);
      this.scratches(f, 50);
      this.grit(f, 2000);
    },

    // Lights Out: an old loading bay: asphalt-dark plates, faded paint, tyre marks
    night(f) {
      const { g, S, rnd } = f, n = 4, p = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) this.plate(f, i * p, j * p, p, p, f.th.floor, 0.04, 2);
      this.grit(f, 7000, 0.08);
      g.fillStyle = 'rgba(255,233,160,0.12)'; // faded bay lines
      for (let k = 1; k < 4; k++) for (let y = 30; y < S - 30; y += 46) g.fillRect(k * p - 3, y, 6, 26);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 9;
      for (let k = 0; k < 6; k++) { // tyre marks
        const x = rnd() * S, y = rnd() * S;
        g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 80, y - 40, x + 140, y + 60, x + 220 * (rnd() - 0.2), y + 120); g.stroke();
      }
      this.stains(f, 10, 'rgba(0,0,0,0.3)', 30, 90);
    },

    // The Junk King's hall: polished marble checks with gold inlay
    king(f) {
      const { g, b, S, rnd } = f, n = 8, p = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const dark = (i + j) % 2;
        this.plate(f, i * p, j * p, p, p, dark ? '#261d3c' : '#463a68', 0.04, 2);
        g.strokeStyle = dark ? 'rgba(180,108,255,0.10)' : 'rgba(255,255,255,0.09)'; g.lineWidth = 1.2; // veins
        for (let v = 0; v < 2; v++) {
          const x = i * p + rnd() * p, y = j * p;
          g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + (rnd() - 0.5) * 60, y + p * 0.3, x + (rnd() - 0.5) * 60, y + p * 0.7, x + (rnd() - 0.5) * 40, y + p); g.stroke();
        }
      }
      g.strokeStyle = 'rgba(255,215,0,0.38)'; g.lineWidth = 2;
      for (let k = 0; k <= n; k++) { g.beginPath(); g.moveTo(k * p, 0); g.lineTo(k * p, S); g.stroke(); g.beginPath(); g.moveTo(0, k * p); g.lineTo(S, k * p); g.stroke(); }
      g.fillStyle = 'rgba(255,215,0,0.5)';
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { g.save(); g.translate(i * p, j * p); g.rotate(Math.PI / 4); g.fillRect(-4, -4, 8, 8); g.restore(); b.fillStyle = '#c0c0c0'; b.fillRect(i * p - 4, j * p - 4, 8, 8); }
      const shine = g.createLinearGradient(0, 0, S, S);
      shine.addColorStop(0.2, 'rgba(255,255,255,0)'); shine.addColorStop(0.4, 'rgba(255,255,255,0.05)'); shine.addColorStop(0.6, 'rgba(255,255,255,0)');
      g.fillStyle = shine; g.fillRect(0, 0, S, S);
    },

    // The Gold Vault: gold-trimmed plates with embossed panels
    gold(f) {
      const { g, b, S } = f, n = 4, p = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = i * p, y = j * p;
        this.plate(f, x, y, p, p, f.th.floor, 0.05);
        g.strokeStyle = 'rgba(255,215,0,0.28)'; g.lineWidth = 3; g.strokeRect(x + 18, y + 18, p - 36, p - 36);
        g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2; g.strokeRect(x + 22, y + 22, p - 44, p - 44);
        b.strokeStyle = '#c4c4c4'; b.lineWidth = 3; b.strokeRect(x + 18, y + 18, p - 36, p - 36);
        g.save(); g.translate(x + p / 2, y + p / 2); g.rotate(Math.PI / 4);
        g.fillStyle = 'rgba(255,215,0,0.12)'; g.fillRect(-24, -24, 48, 48);
        g.strokeStyle = 'rgba(255,215,0,0.3)'; g.lineWidth = 2; g.strokeRect(-24, -24, 48, 48);
        g.restore();
        this.rivets(f, x, y, p, p, 9);
      }
      this.scratches(f, 40, 'rgba(255,230,150,0.07)');
      this.grit(f, 1500, 0.05);
    },
  },
};
