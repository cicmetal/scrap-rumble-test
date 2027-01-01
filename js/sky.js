// Sky arena hazards: each stage's signature piece (STAGES[k].sky lists them). Each class keeps all of itself
// together: its physics (update every frame; collide: every sub-step for a free bolt; floor: once per frame for a
// free bolt, true if it bent the bolt's path), its stage events (event), the flat view (draw: floor markings always,
// the thing itself only when solid; the 3D view paints the floor with solid false) and the 3D view (build3d once,
// place3d every frame).
// Positions are arena coordinates; in 3D, x stays x and y becomes z (both relative to the arena's middle).

const SKY_SAYS = { // stage event warnings for the sky hazards (see Match.updateEvents)
  barrage: ['BARRAGE!', '#ffcc33'], surge: ['GRAVITY SURGE!', '#c77dff'],
};// (and a line under it on what it does, when it isn't obvious)

// A bonus bolt flying out of a hazard (an extra: not replaced once it's scored), if the field has room for it:
// fewer than `cap` bolts in all (and the difficulty's cap, see BOLTS), and fewer than SKY_EXTRAS of them extras
// (regular bolts keep respawning). burst: part of a big hazard moment (barrage, eruption), which may go over the
// caps for a while (by BOLTS.burst at most, and never past SKY_BURST_MAX).
const SKY_EXTRAS = 3, SKY_BURST_MAX = 11;
function skyBolt(m, x, y, a, cap, speedK = 0.7, burst = false) {
  const n = m.fieldCount(); // (Split Bolt's extras don't count)
  if (burst) { if (n >= Math.min(SKY_BURST_MAX, m.boltCap(99) + BOLTS.burst[m.difficulty]) || m.endTimer > 0 || !m.alivePlayers().length) return null; }
  else if (n >= m.boltCap(cap) || m.balls.filter(b => b.extra && !b.split).length >= SKY_EXTRAS || m.endTimer > 0 || !m.alivePlayers().length) return null;
  const speed = Math.min(m.speedCap() * speedK, CFG.ballSpeed * PACE.launch[m.difficulty] * (1 + m.time / CFG.spawnRamp));
  return m.spawnBall(x, y, Math.cos(a) * speed, Math.sin(a) * speed, -1, true);
}
const at3 = (o, x, y, h = 0) => o.position.set(x - ARENA.CX, h, y - ARENA.CY);

// A bolt against a box turned by a (hl, hw: half its length and width): pushes it out and bounces it; the way it bounced ([nx, ny]), or null.
function turnedBox(b, x, y, a, hl, hw) {
  const c = Math.cos(a), s = Math.sin(a), dx = b.x - x, dy = b.y - y, u = dx * c + dy * s, w = dy * c - dx * s;
  let cu = clamp(u, -hl, hl), cw = clamp(w, -hw, hw), nu = u - cu, nw = w - cw, d = Math.hypot(nu, nw); if (d >= b.r) return null;
  if (d < 0.01) { d = 1; if (hl - Math.abs(u) < hw - Math.abs(w)) { nu = Math.sign(u) || 1; nw = 0; cu = nu * hl; } else { nu = 0; nw = Math.sign(w) || 1; cw = nw * hw; } } // (its middle is inside: out by the nearest side)
  nu /= d; nw /= d; const nx = nu * c - nw * s, ny = nu * s + nw * c, eu = cu + nu * (b.r + 0.5), ew = cw + nw * (b.r + 0.5);
  b.x = x + eu * c - ew * s; b.y = y + eu * s + ew * c;
  const vn = b.vx * nx + b.vy * ny; if (vn < 0) { b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; b.curve = null; }
  return [nx, ny];
}

// ---------- Frost Shelf: the frozen lake ----------
// One sheet of slippery ice over a lake (sleds slide on it, see Match.move). Now and then the ice in the middle, where
// the outpost's snowflake is, cracks (white cracks spread across the emblem: the warning) and BREAKS open into icy
// water: a bolt that rolls in sinks and is gone (a regular one comes back from a chute, a bonus one doesn't), and the
// hole tugs a little at bolts passing near it. A while later a COLD WIND gusts across the arena from a random side:
// it blows every bolt along with it and freezes the hole over again as it goes.
const LAKE = { r: 100, first: 9, solid: [11, 15], crack: 1.8, open: 7, wind: 3.6, gust: 560, pull: 170, sink: 0.8, settle: 1.4 };
class SkyFrost {
  constructor(m) {
    this.m = m;
    this.x = ARENA.CX; this.y = ARENA.CY;
    this.state = 'solid'; // solid -> crack -> open -> wind (freezing over) -> solid
    this.t = LAKE.first;
    this.freeze = 1;   // over the hole: 1 solid ice, 0 open water
    this.newIce = 0;   // the fresh ice over the hole, fading into the old floor
    this.wind = null;  // { a, dx, dy } while it blows
    this.sinks = [];   // bolts going under: { x, y, t, rot }
    this.edge = Array.from({ length: 30 }, () => rand(0.9, 1.07)); // the broken edge's jagged outline
    this.cracks = Array.from({ length: 11 }, (_, k) => { // crack lines from the middle out to the edge
      let a = k / 11 * Math.PI * 2 + rand(-0.15, 0.15), r = 0;
      const pts = [[0, 0]];
      while (r < LAKE.r) { r += rand(14, 24); a += rand(-0.25, 0.25); pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      return pts;
    });
  }
  intro() {
    const m = this.m;
    m.tip('lake', this.x, this.y, 10, 'THIN ICE', 'Sleds slide! The middle breaks open now and then: bolts that fall in are gone.', '#9fdcff', m.countdown + 3.5);
  }
  windK() { // how hard the wind blows right now (0..1: gusting in, then dying away)
    if (this.state !== 'wind') return 0;
    const p = 1 - this.t / LAKE.wind;
    return Math.max(0, Math.min(1, p * 5, (1 - p) * 3));
  }
  update(dt) {
    const m = this.m, { x, y } = this;
    this.t -= dt;
    for (const s of this.sinks) s.t += dt;
    this.sinks = this.sinks.filter(s => s.t < LAKE.sink);
    if (this.state === 'solid') {
      this.newIce = Math.max(0, this.newIce - dt / LAKE.settle);
      if (this.t <= 0) { this.state = 'crack'; this.t = LAKE.crack; Sound.fx('crack', 1); m.notice('CRACKING!', '#bfe9ff'); }
    } else if (this.state === 'crack') {
      if (Math.random() < dt * 6) { Sound.fx('crack', 0.7); m.burst(x + rand(-70, 70), y + rand(-70, 70), '#e8f6ff', 5, 120); }
      m.shake = Math.max(m.shake, 1.5);
      if (this.t <= 0) { // it gives way
        this.state = 'open'; this.t = LAKE.open; this.freeze = 0; this.newIce = 0;
        m.burst(x, y, '#ffffff', 30, 320); m.burst(x, y, '#9fdcff', 24, 240);
        m.rings.push({ x, y, r: 20, max: LAKE.r * 1.6, color: '#bfe9ff' });
        m.shake = Math.max(m.shake, 7);
        Sound.fx('shatter'); Sound.fx('erupt', 0.6);
      }
    } else if (this.state === 'open') {
      if (this.t <= 0) { // the cold wind, from a random side
        const a = rand(0, Math.PI * 2);
        this.wind = { a, dx: Math.cos(a), dy: Math.sin(a) };
        this.state = 'wind'; this.t = LAKE.wind;
        m.notice('COLD WIND!', '#dff6ff');
        m.tip('wind', x - this.wind.dx * 210, y - this.wind.dy * 210, 10, 'COLD WIND', 'Blows every bolt its way and freezes the hole over.', '#dff6ff', 3.5);
        Sound.fx('boost', 1); Sound.fx('warp', 0.8);
      }
    } else if (this.state === 'wind') {
      this.freeze = Math.min(1, (1 - this.t / LAKE.wind) / 0.7); // (frozen solid by 70% of the way through)
      const w = this.windK(), W = this.wind;
      for (let k = 0; k < dt * 70 * w; k++) { // snow streaming across the floor
        const px = ARENA.CX + rand(-ARENA.S / 2, ARENA.S / 2), py = ARENA.CY + rand(-ARENA.S / 2, ARENA.S / 2);
        m.particles.push({ x: px, y: py, vx: W.dx * rand(500, 700), vy: W.dy * rand(500, 700), life: 0.5, max: 0.5, color: '#ffffff', size: rand(2, 4) });
      }
      if (this.t <= 0) { this.state = 'solid'; this.t = rand(...LAKE.solid); this.freeze = 1; this.newIce = 1; this.wind = null; Sound.fx('crack', 0.5); }
    }
    // bolts that roll into the open water sink and are gone
    const open = 1 - this.freeze;
    if ((this.state === 'open' || this.state === 'wind') && open > 0.1) {
      for (let k = m.balls.length - 1; k >= 0; k--) {
        const b = m.balls[k];
        if (b.held || b.grab || b.scoring !== -1 || b.inWell > 0) continue;
        if (Math.hypot(b.x - x, b.y - y) > LAKE.r * open * 0.92 - b.r * 0.4) continue;
        m.balls.splice(k, 1);
        this.sinks.push({ x: b.x, y: b.y, t: 0, rot: b.rot || 0 });
        m.burst(b.x, b.y, '#9fdcff', 20, 220); m.burst(b.x, b.y, '#ffffff', 10, 160);
        m.rings.push({ x: b.x, y: b.y, r: 6, max: 50, color: '#bfe9ff' });
        Sound.fx('swallow', 0.9);
      }
    }
  }
  floor(b, dt) {
    let bent = false;
    if (this.state === 'open') { // the hole tugs at bolts passing close
      const dx = this.x - b.x, dy = this.y - b.y, d = Math.hypot(dx, dy), R = LAKE.r * 1.9;
      if (d < R && d > 1) { const f = LAKE.pull * (1 - d / R) * dt / d; b.vx += dx * f; b.vy += dy * f; bent = true; }
    }
    const w = this.windK();
    if (w > 0) { b.vx += this.wind.dx * LAKE.gust * w * dt; b.vy += this.wind.dy * LAKE.gust * w * dt; bent = true; } // (it turns them its way)
    return bent;
  }
  freshIce(ctx, a) { // new clear ice: darker blue in the middle where it's deep, frosting paler toward the edge
    const g = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, LAKE.r);
    g.addColorStop(0, `rgba(70,140,180,${0.75 * a})`); g.addColorStop(0.7, `rgba(130,190,220,${0.7 * a})`); g.addColorStop(1, `rgba(215,240,252,${0.8 * a})`);
    return g;
  }
  // (flat on the floor, so the same drawing is the 3D view's floor too; solid: the flat view's sinking bolts)
  draw(ctx, solid) {
    const { x, y } = this, R = LAKE.r, t = this.m.time;
    const path = s => {
      ctx.beginPath();
      this.edge.forEach((e, k) => { const a = k / this.edge.length * Math.PI * 2; ctx.lineTo(x + Math.cos(a) * R * e * s, y + Math.sin(a) * R * e * s); });
      ctx.closePath();
    };
    if (this.state === 'crack') { // cracks racing out across the emblem, water darkening under them
      const k = 1 - this.t / LAKE.crack;
      ctx.fillStyle = `rgba(20,60,90,${k * 0.3})`; path(1); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (const c of this.cracks) {
        const n = Math.max(1, Math.round(c.length * Math.min(1, k * 1.3)));
        ctx.beginPath();
        for (let i = 0; i < n; i++) ctx.lineTo(x + c[i][0], y + c[i][1]);
        ctx.stroke();
      }
      if (k > 0.6) { ctx.strokeStyle = `rgba(255,255,255,${(k - 0.6) * 2})`; ctx.lineWidth = 3; path(1); ctx.stroke(); }
    }
    if (this.state === 'open' || this.state === 'wind') {
      const s = 1 - this.freeze;
      ctx.fillStyle = this.freshIce(ctx, 1); path(1); ctx.fill(); // fresh ice freezing in from the edge
      ctx.strokeStyle = 'rgba(244,251,255,0.95)'; ctx.lineWidth = 6; path(1.02); ctx.stroke(); // crushed white ice round the broken edge
      if (s > 0.01) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * s);
        g.addColorStop(0, '#03101c'); g.addColorStop(0.55, '#0a2f48'); g.addColorStop(0.9, '#17587a'); g.addColorStop(1, '#4f9cc0');
        ctx.fillStyle = g; path(s); ctx.fill();
        ctx.strokeStyle = 'rgba(170,225,255,0.28)'; ctx.lineWidth = 2;
        for (let k = 0; k < 3; k++) { const r = (t * 22 + k * R / 3) % (R * s); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); } // ripples
      }
    }
    if (this.newIce > 0) { // the hole's fresh ice, settling into the old sheet
      ctx.fillStyle = this.freshIce(ctx, this.newIce); path(1); ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${this.newIce * 0.7})`; ctx.lineWidth = 3; path(1); ctx.stroke();
    }
    for (const s of this.sinks) { // rings where a bolt went under (and the bolt itself going down, flat view)
      const f = s.t / LAKE.sink;
      ctx.strokeStyle = `rgba(200,240,255,${1 - f})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, 8 + f * 26, 0, Math.PI * 2); ctx.stroke();
      if (solid) { ctx.globalAlpha = 1 - f; drawNut(ctx, s.x, s.y, CFG.ballRadius * (1 - f * 0.6), s.rot + f * 3, '#5d6f80'); ctx.globalAlpha = 1; }
    }
    const w = this.windK();
    if (w > 0) { // big pale chevrons sweeping across the floor, the way it blows
      const h = ARENA.S / 2, W = this.wind;
      ctx.strokeStyle = `rgba(255,255,255,${0.32 * w})`; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let row = -4; row <= 4; row++) for (let col = 0; col < 7; col++) {
        const along = ((t * 460 + col * 170 + (row & 1) * 85) % 1190) - 595, side = row * 95;
        const cx = x + W.dx * along - W.dy * side, cy = y + W.dy * along + W.dx * side;
        if (Math.abs(cx - x) > h - 30 || Math.abs(cy - y) > h - 30) continue;
        const bx = cx - W.dx * 18, by = cy - W.dy * 18;
        ctx.beginPath();
        ctx.moveTo(bx - W.dy * 20, by + W.dx * 20); ctx.lineTo(cx, cy); ctx.lineTo(bx + W.dy * 20, by - W.dx * 20);
        ctx.stroke();
      }
    }
  }
  build3d(R) {
    const env = R.metalEnv(), ice = R.jungleMat({ name: 'Ice' }), o = { chunks: [], floes: [], nuts: [], streaks: [], flecks: [] };
    const g = o.g = new THREE.Group();
    at3(g, this.x, this.y);
    R.root.add(g);
    const shadow = s => { s.castShadow = s.receiveShadow = true; return s; };
    // a glossy dark sheen over the water (the floor drawing has the water's colors)
    o.water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r, 48), new THREE.MeshStandardMaterial({ color: '#0a2c44', transparent: true, opacity: 0.5,
      roughness: 0.04, metalness: 0.6, envMap: env, envMapIntensity: 1.3, depthWrite: false }));
    o.water.rotation.x = -Math.PI / 2; o.water.position.y = 0.6;
    g.add(o.water);
    for (let k = 0; k < 20; k++) { // broken slabs heaved up round the edge
      const a = k / 20 * Math.PI * 2 + rand(-0.08, 0.08), e = this.edge[Math.round(a / (Math.PI * 2) * this.edge.length) % this.edge.length];
      const s = shadow(new THREE.Mesh(new THREE.IcosahedronGeometry(rand(8, 14), 0), ice)), r = LAKE.r * e + rand(-3, 6);
      s.scale.set(rand(0.9, 1.3), rand(0.28, 0.45), rand(0.7, 1));
      s.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      s.rotation.set(rand(-0.4, 0.4), -a + rand(-0.5, 0.5), rand(-0.3, 0.3));
      g.add(s);
      o.chunks.push({ s, y: rand(1, 3), ph: rand(0, 6) });
    }
    for (let k = 0; k < 6; k++) { // floes bobbing in the water
      const s = shadow(new THREE.Mesh(new THREE.CylinderGeometry(rand(9, 15), rand(10, 16), 3, 7), ice));
      g.add(s);
      o.floes.push({ s, a0: rand(0, Math.PI * 2), r0: rand(0.2, 0.62), sp: rand(0.15, 0.4) * (k % 2 ? 1 : -1) });
    }
    const steel = mat3('#7d8794', { metalness: 0.8, roughness: 0.35, envMap: env });
    for (let k = 0; k < 4; k++) { // bolts going under
      const s = new THREE.Mesh(new THREE.CylinderGeometry(CFG.ballRadius, CFG.ballRadius, 6, 6), steel);
      s.visible = false;
      g.add(s);
      o.nuts.push(s);
    }
    for (let k = 0; k < 40; k++) { // the wind: long pale streaks and snow flying with it
      const s = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#f4fbff', transparent: true, opacity: 0, depthWrite: false }));
      R.root.add(s);
      o.streaks.push({ s, along: Math.random(), side: rand(-1, 1), h: rand(8, 80), len: rand(50, 140), sp: rand(0.7, 1.2) });
    }
    for (let k = 0; k < 60; k++) {
      const s = R.halo('#ffffff', rand(6, 11));
      R.root.add(s);
      o.flecks.push({ s, along: Math.random(), side: rand(-1, 1), h: rand(5, 90), sp: rand(0.8, 1.4), ph: rand(0, 6) });
    }
    return o;
  }
  place3d(R, o) {
    const t = this.m.time, open = this.state === 'open' || this.state === 'wind', s = open ? 1 - this.freeze : 0;
    o.water.visible = s > 0.01;
    o.water.scale.setScalar(Math.max(0.01, s));
    for (const c of o.chunks) { // (they settle back down as it freezes over)
      c.s.visible = open && this.freeze < 0.98;
      c.s.position.y = (c.y + Math.sin(t * 2 + c.ph) * 0.6) * (1 - this.freeze) - this.freeze * 3;
    }
    for (const f of o.floes) {
      f.s.visible = s > 0.35;
      const a = f.a0 + t * f.sp, r = LAKE.r * s * f.r0;
      f.s.position.set(Math.cos(a) * r, 0.8 + Math.sin(t * 1.7 + f.a0) * 0.5, Math.sin(a) * r);
      f.s.rotation.set(Math.sin(t * 1.3 + f.a0) * 0.06, a * 1.3, 0);
    }
    o.nuts.forEach((n, k) => {
      const sk = this.sinks[this.sinks.length - 1 - k];
      n.visible = !!sk;
      if (!sk) return;
      const f = sk.t / LAKE.sink;
      n.position.set(sk.x - this.x, 5 - f * 11, sk.y - this.y);
      n.rotation.set(f * 1.1, sk.rot, f * 0.7);
      n.scale.setScalar(1 - f * 0.4);
    });
    const w = this.windK(), W = this.wind, h = ARENA.S / 2, L = ARENA.S * 1.5;
    const fly = (e, speed, hgt) => { // where a streak or fleck is along the wind (null: outside the arena)
      const fr = (t * e.sp * speed + e.along) % 1, along = fr * L - L / 2, side = e.side * h * 1.25;
      const px = W.dx * along - W.dy * side, py = W.dy * along + W.dx * side;
      if (Math.abs(px) > h - 10 || Math.abs(py) > h - 10) return null;
      at3(e.s, this.x + px, this.y + py, hgt);
      return fr;
    };
    for (const e of o.streaks) {
      const fr = w > 0.02 ? fly(e, 0.65, e.h) : null;
      e.s.visible = fr !== null;
      if (fr === null) continue;
      e.s.rotation.set(0, -W.a, 0);
      e.s.scale.set(e.len * (0.4 + w * 0.6), 1.4, 1.4);
      e.s.material.opacity = w * 0.6 * Math.sin(Math.PI * fr);
    }
    for (const e of o.flecks) {
      const fr = w > 0.02 ? fly(e, 0.8, e.h + Math.sin(t * 5 + e.ph) * 6) : null;
      e.s.visible = fr !== null;
      if (fr !== null) e.s.material.opacity = w * 0.9 * Math.sin(Math.PI * fr);
    }
  }
}

// ---------- the Bomb Foundry: the erupting corners ----------
// Each corner pillar cups a pool of lava. Now and then one of them (never the same one twice running) rumbles: its
// lava glows hotter, the ground shakes and dashed lines show the five ways it will fire. Then it ERUPTS: a fountain
// of lava out of its top, and five new bolts shot out one after another, sweeping across the field in a fan.
// speed: the top speed a shot may reach (x the difficulty's cap); kick: how much faster than a normal launch it blasts out
const ERUPT = { first: 8, every: [10, 14], warn: 2.2, gap: 0.35, bolts: 5, fan: 0.3, speed: 0.9, kick: 1.6 };
ERUPT.blast = ERUPT.gap * ERUPT.bolts + 0.8; // (the fountain: through every shot, then dying down)
class SkyEruption {
  constructor(m) {
    this.m = m;
    this.state = 'idle'; this.t = ERUPT.first;
    this.k = -1;     // the corner rumbling or erupting
    this.blast = 0;  // seconds left of the fountain
    this.bombs = []; // lava blobs flung out of it (3D): { a, sp, up, t }
  }
  pillar() { return this.m.pillars[this.k]; }
  dirs() { // the five ways it fires: a fan centred on the middle of the field
    const pl = this.pillar(), a0 = Math.atan2(-pl.sy, -pl.sx);
    return Array.from({ length: ERUPT.bolts }, (_, j) => a0 + (j - (ERUPT.bolts - 1) / 2) * ERUPT.fan);
  }
  update(dt) {
    const m = this.m;
    this.blast = Math.max(0, this.blast - dt);
    this.kick = Math.max(0, (this.kick || 0) - dt * 4); // (each shot: the fountain surges)
    for (const b of this.bombs) b.t += dt;
    this.bombs = this.bombs.filter(b => b.t < 1.6);
    this.t -= dt;
    if (this.state === 'idle' && this.t <= 0) {
      const ks = [0, 1, 2, 3].filter(k => k !== this.k);
      this.k = pick(ks); this.state = 'warn'; this.t = ERUPT.warn;
      const pl = this.pillar();
      m.notice('ERUPTING!', '#ff7a2f');
      m.tip('erupt', pl.x - pl.sx * 150, pl.y - pl.sy * 150, 10, 'ERUPTION', 'This corner is about to blow and shoot out a burst of bolts!', '#ff7a2f', ERUPT.warn + 1);
      Sound.fx('charge', 0.9); Sound.fx('erupt', 0.4);
    } else if (this.state === 'warn') {
      m.shake = Math.max(m.shake, 2 + 3 * (1 - this.t / ERUPT.warn));
      const pl = this.pillar();
      if (Math.random() < dt * 14) m.burst(pl.x - pl.sx * rand(40, 70), pl.y - pl.sy * rand(40, 70), pick(['#ff7a2f', '#ffb347']), 3, 120);
      if (this.t <= 0) this.erupt();
    } else if (this.state === 'firing' && this.t <= 0) { // the next bolt, sweeping across the fan
      this.fire(this.dirs()[this.shot]);
      if (++this.shot >= ERUPT.bolts) { this.state = 'idle'; this.t = rand(...ERUPT.every); }
      else this.t = ERUPT.gap;
    }
  }
  fire(a) { // one bolt out of the pillar's side, with a kick of lava
    const m = this.m, pl = this.pillar(), out = CFG.pillar + CFG.ballRadius + 8;
    const speed = Math.min(m.speedCap() * ERUPT.speed, ERUPT.kick * CFG.ballSpeed * PACE.launch[m.difficulty] * (1 + m.time / CFG.spawnRamp));
    const x = pl.x + Math.cos(a) * out, y = pl.y + Math.sin(a) * out;
    m.burst(x, y, '#ff7a2f', 14, 280); m.burst(x, y, '#ffe066', 6, 200);
    m.shake = Math.max(m.shake, 5);
    this.kick = 1;
    Sound.fx('cannon', 0.8);
    // (only while the field has room: the difficulty's cap, plus its burst allowance)
    const room = m.fieldCount() < Math.min(SKY_BURST_MAX, m.boltCap(99) + BOLTS.burst[m.difficulty]);
    if (room && m.endTimer <= 0 && m.alivePlayers().length) m.spawnBall(x, y, Math.cos(a) * speed, Math.sin(a) * speed, -1, true);
  }
  erupt() {
    const m = this.m, pl = this.pillar();
    this.state = 'firing'; this.shot = 0; this.t = 0.15; this.blast = ERUPT.blast;
    m.shake = Math.max(m.shake, 10);
    const [mx, my] = [pl.x - pl.sx * 60, pl.y - pl.sy * 60];
    m.burst(mx, my, '#ff7a2f', 40, 420); m.burst(mx, my, '#ffe066', 20, 300);
    m.rings.push({ x: mx, y: my, r: 20, max: 220, color: '#ff7a2f' });
    m.notice('ERUPTION!', '#ffb347');
    Sound.fx('erupt');
    this.bombs = Array.from({ length: 22 }, () => ({ a: rand(0, Math.PI * 2), sp: rand(60, 220), up: rand(320, 520), t: rand(-1.8, 0) })); // (flung out all through it)
  }
  draw(ctx) { // (flat on the floor: the same in both views) the warning: a pulsing ring and the lines it will fire along
    if (this.state !== 'warn' && this.state !== 'firing') return;
    const pl = this.pillar(), t = this.m.time, k = this.state === 'warn' ? 1 - this.t / ERUPT.warn : 1, out = CFG.pillar + 10;
    ctx.strokeStyle = `rgba(255,122,47,${0.45 + Math.sin(t * 22) * 0.35})`;
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(pl.x, pl.y, CFG.pillar + 14 + Math.sin(t * 22) * 4, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3; ctx.setLineDash([12, 10]);
    for (const a of this.dirs().slice(this.state === 'firing' ? this.shot : 0)) { // (the shots still to come)
      ctx.beginPath(); ctx.moveTo(pl.x + Math.cos(a) * out, pl.y + Math.sin(a) * out);
      ctx.lineTo(pl.x + Math.cos(a) * (out + 90 + 120 * k), pl.y + Math.sin(a) * (out + 90 + 120 * k)); ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  build3d(R) { // per corner: a glow over its pool; one fountain and its lava blobs, moved to whichever corner erupts
    const glows = this.m.pillars.map(pl => {
      const halo = R.halo('#ff7a2f', 240), light = new THREE.PointLight('#ff6a20', 0, 420, 2);
      at3(halo, pl.x, pl.y, 112); at3(light, pl.x, pl.y, 150);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(92, 40), new THREE.MeshBasicMaterial({ color: '#ffc04a', transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending }));
      pool.rotation.x = -Math.PI / 2;
      at3(pool, pl.x, pl.y, 103); // (over the pillar's lava pool: it boils up white-hot before it blows)
      R.root.add(halo, light, pool);
      return { halo, light, pool };
    });
    const g = new THREE.Group();
    const colMat = new THREE.MeshBasicMaterial({ color: '#ff8c3a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const column = new THREE.Mesh(new THREE.CylinderGeometry(22, 46, 1, 20, 1, true), colMat);
    const coreMat = new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(9, 24, 1, 16, 1, true), coreMat);
    g.add(column, core);
    const blobMat = new THREE.MeshBasicMaterial({ color: '#ff7a2f' }), hotMat = new THREE.MeshBasicMaterial({ color: '#ffd27a' });
    const blobs = Array.from({ length: 22 }, (_, k) => {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(4, 8), 1), k % 3 ? blobMat : hotMat);
      g.add(s);
      return s;
    });
    R.root.add(g);
    return { glows, g, column, colMat, core, coreMat, blobs };
  }
  place3d(R, o) {
    const t = this.m.time, warn = this.state === 'warn';
    o.glows.forEach((gl, k) => {
      const on = k === this.k ? (warn ? 0.5 + 0.5 * (1 - this.t / ERUPT.warn) + Math.sin(t * 22) * 0.2 : this.blast / ERUPT.blast) : 0;
      gl.halo.material.opacity = 0.25 + on * 0.75;
      gl.light.intensity = 0.4 + on * 4;
      gl.pool.material.opacity = Math.min(1, on * 0.9);
    });
    o.g.visible = this.blast > 0 || this.bombs.length > 0;
    if (!o.g.visible) return;
    const pl = this.pillar(), f = this.blast / ERUPT.blast, h = 320 * Math.sin(Math.min(1, (1 - f) * 3) * Math.PI / 2) * Math.min(1, f * 2.5);
    at3(o.g, pl.x, pl.y, 104);
    for (const [mesh, mat, w] of [[o.column, o.colMat, 1], [o.core, o.coreMat, 0.8]]) {
      mesh.visible = h > 2;
      const kw = w * (0.8 + Math.sin(t * 40) * 0.08 + this.kick * 0.5);
      const hh = h * w * (1 + this.kick * 0.3);
      mesh.scale.set(kw, hh, kw);
      mesh.position.y = hh / 2;
      mat.opacity = 0.85 * Math.min(1, f * 2);
    }
    o.blobs.forEach((s, k) => { // flung up and out, falling back down onto the field round the corner
      const b = this.bombs[k];
      s.visible = !!b && b.t > 0;
      if (!s.visible) return;
      const y = b.up * b.t - 500 * b.t * b.t;
      if (y < -104) { s.visible = false; return; }
      s.position.set(Math.cos(b.a) * b.sp * b.t, y, Math.sin(b.a) * b.sp * b.t);
    });
  }
}

// ---------- the Eclipse Temple: the black hole ----------
// A living black hole. It drifts round the arena, breathing bigger and smaller, and bends every bolt passing near
// toward itself (harder the closer). A bolt that falls into its core is swallowed and KEPT (pips round it count
// them; it swells with each), while a fresh bolt comes in to replace it. Once it holds WELL.feed[difficulty] it goes
// critical (it shudders and flashes for WELL.warn seconds), then SUPERNOVA: it blasts every bolt nearby away and
// sprays the ones it ate out in a ring, collapses, and a few seconds later reopens somewhere else (a marker shows
// where, just before). If it goes too long without filling up it blinks: collapses, taking its meal along, and
// pops up elsewhere. The Gravity Surge event makes it pull twice as hard and swell for a few seconds.
const WELL = { feed: [3, 3, 4], warn: 1.6, gone: 3.2, blinkAfter: 15, speed: 38, core: 25, reach: 230, pull: 600, roam: 210 };
class SkyWell {
  constructor(m) {
    Object.assign(this, { m, x: ARENA.CX, y: ARENA.CY, tx: ARENA.CX, ty: ARENA.CY, core: WELL.core, reach: WELL.reach,
      pull: WELL.pull, surge: 0, a: 0, state: 'open', t: 0, grow: 1, size: 1, eaten: [], nx: 0, ny: 0 });
  }
  get need() { return WELL.feed[this.m.difficulty] || 4; }
  spot() { // somewhere new, clear of the middle of where it was
    const R = WELL.roam;
    for (let k = 0; k < 12; k++) {
      const x = ARENA.CX + rand(-R, R), y = ARENA.CY + rand(-R, R);
      if (Math.hypot(x - this.x, y - this.y) > 180) return [x, y];
    }
    return [ARENA.CX, ARENA.CY];
  }
  update(dt) {
    const m = this.m;
    this.surge = Math.max(0, this.surge - dt);
    this.t += dt;
    this.a += dt * (this.state === 'critical' ? 7 : this.surge > 0 ? 3 : 1.4);
    if (this.state === 'open') {
      // drift toward a waypoint, picking a new one on arrival
      const dx = this.tx - this.x, dy = this.ty - this.y, d = Math.hypot(dx, dy);
      if (d < 8) [this.tx, this.ty] = this.spot();
      else { const s = Math.min(d, WELL.speed * dt); this.x += dx / d * s; this.y += dy / d * s; }
      this.grow = Math.min(1, this.grow + dt * 1.6); // (opening up)
      if (this.eaten.length >= this.need) { this.state = 'critical'; this.t = 0; m.notice('CRITICAL!', '#ff5d8f'); Sound.fx('charge', 1); }
      else if (this.t > WELL.blinkAfter) { this.state = 'blink'; this.t = 0; }
    } else if (this.state === 'critical') {
      m.shake = Math.max(m.shake, 2 + this.t * 3);
      if (this.t >= WELL.warn) this.supernova();
    } else if (this.state === 'blink') { // shrinks away, then pops up somewhere else with its meal
      this.grow = Math.max(0, this.grow - dt * 3);
      if (this.grow <= 0) { [this.x, this.y] = this.spot(); [this.tx, this.ty] = this.spot(); this.state = 'open'; this.t = 0; m.burst(this.x, this.y, '#c77dff', 20, 240); Sound.fx('swallow', 0.6); }
    } else if (this.state === 'gone') {
      if (this.t >= WELL.gone) { this.x = this.nx; this.y = this.ny; [this.tx, this.ty] = this.spot(); this.state = 'open'; this.t = 0; this.grow = 0;
        m.burst(this.x, this.y, '#c77dff', 26, 300); m.rings.push({ x: this.x, y: this.y, r: 10, max: 160, color: '#c77dff' }); Sound.fx('swallow', 0.9); }
    }
    // its size: breathing, swelling with each bolt it holds (and in a surge), a shudder when critical
    const breathe = 1 + Math.sin(m.time * 0.9) * 0.18, fed = 1 + this.eaten.length * 0.09, sw = this.surge > 0 ? 1.25 : 1;
    const shiver = this.state === 'critical' ? 1 + Math.sin(m.time * 40) * 0.08 + this.t * 0.15 : 1;
    this.size = (this.state === 'gone' ? 0 : this.grow) * breathe * fed * sw * shiver;
    this.core = WELL.core * Math.max(0.2, this.size);
    this.reach = WELL.reach * Math.max(0.2, this.size);
    for (const b of this.eaten) { b.x = this.x; b.y = this.y; } // (carried inside it)
  }
  supernova() {
    const m = this.m, n = this.eaten.length, a0 = rand(0, Math.PI * 2);
    for (const b of m.balls) { // everything near is blasted away
      if (b.inWell > 0 || b.held || b.grab || b.scoring !== -1) continue;
      const dx = b.x - this.x, dy = b.y - this.y, d = Math.hypot(dx, dy);
      if (d > 230 || d < 1) continue;
      const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 360) * 1.2);
      b.vx = dx / d * sp; b.vy = dy / d * sp; b.curve = null;
    }
    this.eaten.forEach((b, k) => { // and the meal sprays out in an even ring
      const a = a0 + k * Math.PI * 2 / n, sp = m.speedCap() * 0.75, out = this.core + b.r + 6;
      b.inWell = 0; b.extra = true; // (they're a burst: once they're scored, the field settles back to its usual count)
      b.x = this.x + Math.cos(a) * out; b.y = this.y + Math.sin(a) * out;
      b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp; b.trail = [];
    });
    this.eaten = [];
    m.shake = Math.max(m.shake, 14);
    m.burst(this.x, this.y, '#ffffff', 30, 420);
    m.burst(this.x, this.y, '#ff5d8f', 40, 520);
    m.burst(this.x, this.y, '#c77dff', 40, 360);
    m.rings.push({ x: this.x, y: this.y, r: 20, max: 380, color: '#ff9ed0' });
    m.notice('SUPERNOVA!', '#ff9ed0');
    Sound.fx('erupt');
    this.state = 'gone'; this.t = 0;
    [this.nx, this.ny] = this.spot();
  }
  event(name) { if (name === 'surge') this.surge = 5; }
  active() { return this.state === 'open' || this.state === 'critical'; }
  floor(b, dt) {
    if (b.inWell > 0 || !this.active()) return false;
    const dx = this.x - b.x, dy = this.y - b.y, d = Math.hypot(dx, dy);
    if (d >= this.reach || d < 1) return false;
    const f = this.pull * (this.surge > 0 ? 2 : 1) * (1 - d / this.reach) ** 1.5 * dt / d;
    b.vx += dx * f; b.vy += dy * f;
    return true;
  }
  collide(b) {
    if (b.inWell > 0 || this.state !== 'open' || Math.hypot(b.x - this.x, b.y - this.y) > this.core) return;
    b.inWell = 1; // kept until the supernova (Match.updateSpawning sends in a replacement meanwhile)
    b.vx = b.vy = 0;
    b.curve = null; b.spin = 0;
    this.eaten.push(b);
    this.t = Math.min(this.t, WELL.blinkAfter - 6); // (a meal keeps it here a little longer)
    this.m.burst(this.x, this.y, '#ff9ed0', 14, 160);
    Sound.fx('swallow', 0.8);
  }
  draw(ctx, solid) {
    const t = this.m.time, { x, y } = this;
    if (this.state === 'gone') { // where it will reopen: a ring closing in, for the last moments
      const left = WELL.gone - this.t;
      if (left < 1.6) {
        const k = left / 1.6;
        ctx.strokeStyle = `rgba(199,125,255,${0.8 - k * 0.5})`; ctx.lineWidth = 4; ctx.setLineDash([12, 10]);
        ctx.beginPath(); ctx.arc(this.nx, this.ny, 30 + k * 90, t * 2, t * 2 + Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
      return;
    }
    const crit = this.state === 'critical', flash = crit && Math.floor(t * 12) % 2;
    const g = ctx.createRadialGradient(x, y, this.core, x, y, this.reach); // the swirl of its pull on the floor
    g.addColorStop(0, flash ? 'rgba(255,93,143,0.6)' : `rgba(199,125,255,${this.surge > 0 ? 0.45 : 0.28})`); g.addColorStop(1, 'rgba(199,125,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, this.reach, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,158,208,0.35)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 5; k++) {
      const r = this.core + ((k / 5 + t * 0.25) % 1) * (this.reach - this.core); // arcs sliding inward
      ctx.globalAlpha = 0.6 * (r / this.reach);
      ctx.beginPath(); ctx.arc(x, y, this.reach + this.core - r, this.a + k, this.a + k + 2.4); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // its meal: a pip round it for each bolt it can hold, lit for each it has
    const n = this.need, pr = this.core + 26;
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (k - (n - 1) / 2) * 0.42, full = k < this.eaten.length;
      ctx.fillStyle = full ? (flash ? '#ffffff' : '#ff5d8f') : 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * pr, y + Math.sin(a) * pr, full ? 7 : 5, 0, Math.PI * 2); ctx.fill();
    }
    if (crit) { // the blast radius, closing in
      ctx.strokeStyle = flash ? '#ffffff' : '#ff5d8f'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, 230 * (1 - this.t / WELL.warn * 0.4), 0, Math.PI * 2); ctx.stroke();
    }
    if (!solid) return;
    ctx.fillStyle = '#05030a';
    ctx.beginPath(); ctx.arc(x, y, this.core, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ff9ed0';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  build3d(R) {
    const g = new THREE.Group();
    const hole = new THREE.Mesh(new THREE.SphereGeometry(this.core, 24, 16), new THREE.MeshBasicMaterial({ color: 0x020104 }));
    hole.position.y = 26;
    const c = document.createElement('canvas'); // the glowing disc of stuff falling in
    c.width = c.height = 256;
    const gc = c.getContext('2d'), gr = gc.createRadialGradient(128, 128, 30, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,230,250,1)'); gr.addColorStop(0.3, 'rgba(255,120,200,0.9)'); gr.addColorStop(0.65, 'rgba(150,80,255,0.5)'); gr.addColorStop(1, 'rgba(80,40,160,0)');
    gc.fillStyle = gr; gc.fillRect(0, 0, 256, 256);
    gc.strokeStyle = 'rgba(255,255,255,0.35)'; gc.lineWidth = 3;
    for (let k = 0; k < 6; k++) { gc.beginPath(); gc.arc(128, 128, 40 + k * 14, k, k + 2); gc.stroke(); }
    const diskMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const disk = new THREE.Mesh(new THREE.RingGeometry(this.core * 1.05, this.core * 3.6, 64), diskMat);
    disk.rotation.x = -Math.PI / 2 + 0.35;
    disk.position.y = 26;
    const glow = R.halo('#c77dff', 150);
    glow.position.y = 26;
    const light = new THREE.PointLight('#c77dff', 1.2, 320);
    light.position.y = 50;
    g.add(hole, disk, glow, light);
    at3(g, this.x, this.y);
    R.root.add(g);
    return { g, disk, light, diskMat };
  }
  place3d(R, o) {
    const crit = this.state === 'critical', s = Math.max(0.001, this.size);
    at3(o.g, this.x, this.y);
    o.g.scale.setScalar(s);
    o.g.visible = this.size > 0.02;
    o.disk.rotation.z = this.a;
    o.diskMat.color.set(crit && Math.floor(this.m.time * 12) % 2 ? '#ff5d8f' : '#ffffff');
    o.light.intensity = crit ? 3 + Math.sin(this.m.time * 30) : this.surge > 0 ? 2.2 + Math.sin(this.m.time * 12) * 0.5 : 1.2;
  }
}

// ---------- Lights Out: warp gates ----------
// One linked pair at a time. It opens at two spots far apart (sparks show where, just before), stays a while, then
// collapses, and the next pair opens somewhere else (the colors take turns). A bolt rolling into one comes out of its
// twin, still going the same way.
const GATES = { open: [8, 11], shut: [2, 3], grow: 0.5 };
class SkyGates {
  constructor(m) {
    this.m = m;
    this.list = [0, 1].map(() => ({ x: ARENA.CX, y: ARENA.CY, r: 17, pair: 0, flash: 0, a: rand(0, 6), s: 0 }));
    this.list.forEach((gt, k) => { gt.twin = this.list[k ^ 1]; });
    this.state = 'shut'; this.t = 1.5; this.pair = 1;
    this.place();
  }
  place() { // two spots well apart, clear of the beacons and the middle
    const m = this.m, ok = (x, y) => Math.hypot(x - ARENA.CX, y - ARENA.CY) > 90 && m.bumpers.every(bp => Math.hypot(bp.x - x, bp.y - y) > 70);
    for (let k = 0; k < 40; k++) {
      const a = [ARENA.CX + rand(-230, 230), ARENA.CY + rand(-230, 230)], b = [ARENA.CX + rand(-230, 230), ARENA.CY + rand(-230, 230)];
      if (ok(...a) && ok(...b) && Math.hypot(a[0] - b[0], a[1] - b[1]) > 260) { [this.list[0].x, this.list[0].y] = a; [this.list[1].x, this.list[1].y] = b; return; }
    }
  }
  update(dt) {
    this.t -= dt;
    if (this.state === 'shut' && this.t <= 0) { this.state = 'opening'; this.pair ^= 1; for (const g of this.list) g.pair = this.pair; Sound.fx('warp', 0.5); }
    else if (this.state === 'opening') { for (const g of this.list) g.s = Math.min(1, g.s + dt / GATES.grow); if (this.list[0].s >= 1) { this.state = 'open'; this.t = rand(...GATES.open); } }
    else if (this.state === 'open' && this.t <= 0) this.state = 'closing';
    else if (this.state === 'closing') { for (const g of this.list) g.s = Math.max(0, g.s - dt / GATES.grow); if (this.list[0].s <= 0) { this.state = 'shut'; this.t = rand(...GATES.shut); this.place(); } }
    for (const g of this.list) { g.flash = Math.max(0, g.flash - dt); g.a += dt * 3; }
    for (const b of this.m.balls) if (b.warpT > 0) b.warpT -= dt;
  }
  collide(b) {
    if (b.warpT > 0 || this.state !== 'open') return;
    for (const g of this.list) {
      if (Math.hypot(b.x - g.x, b.y - g.y) > g.r) continue;
      const tw = g.twin, sp = Math.hypot(b.vx, b.vy) || 1;
      b.x = tw.x + b.vx / sp * (tw.r + b.r + 4);
      b.y = tw.y + b.vy / sp * (tw.r + b.r + 4);
      b.warpT = 0.6;
      b.trail = [];
      g.flash = tw.flash = 0.3;
      this.m.burst(g.x, g.y, this.color(g), 12, 180);
      this.m.burst(b.x, b.y, this.color(g), 12, 180);
      Sound.fx('warp', 0.8);
      return;
    }
  }
  color(g) { return g.pair ? '#ffa94d' : '#5eead4'; }
  draw(ctx) { // (flat on the floor: the same in both views)
    const t = this.m.time;
    for (const g of this.list) {
      const c = this.color(g);
      if (this.state === 'shut') { // sparks where the next pair will open, just before
        if (this.t < 1) { ctx.fillStyle = this.pair ? '#5eead4' : '#ffa94d'; for (let k = 0; k < 5; k++) { const a = t * 6 + k * 1.26, r = 10 + (k % 2) * 10; ctx.beginPath(); ctx.arc(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r, 2.5, 0, Math.PI * 2); ctx.fill(); } }
        continue;
      }
      ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.s, g.s); ctx.translate(-g.x, -g.y);
      ctx.fillStyle = 'rgba(5,6,15,0.85)';
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r + 6, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.shadowColor = c; ctx.shadowBlur = 18;
      ctx.strokeStyle = g.flash > 0 ? '#ffffff' : c;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r + 3, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = c;
      ctx.lineWidth = 2.5;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(g.x, g.y, g.r * (0.3 + k * 0.22), g.a + k * 2, g.a + k * 2 + 2.6); ctx.stroke(); }
      ctx.restore();
    }
  }
  build3d(R) {
    return this.list.map(g => {
      const c = this.color(g), grp = new THREE.Group();
      const ringMat = new THREE.MeshBasicMaterial({ color: c });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(g.r + 6, 3.5, 10, 36), ringMat);
      ring.position.y = g.r + 10;
      // (it stands up facing the arena's middle)
      grp.rotation.y = Math.atan2(ARENA.CX - g.x, ARENA.CY - g.y);
      const swirl = new THREE.Mesh(new THREE.CircleGeometry(g.r + 4, 32), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
      swirl.position.y = g.r + 10;
      if (R.mirrorMat && this.m.stage.theme === 'mirror') { const mir = new THREE.Mesh(new THREE.CircleGeometry(g.r + 5, 32), R.mirrorMat); mir.position.set(0, g.r + 10, -0.6); mir.userData.shared = true; mir.userData.ownGeo = true; grp.add(mir); } // (the Hall of Mirrors: a magic mirror)
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(10, 14, 8, 12), mat3('#2a2f40', { metalness: 0.6 }));
      foot.position.y = 4;
      const halo = R.halo(c, 110);
      halo.position.y = g.r + 10;
      grp.add(ring, swirl, foot, halo);
      at3(grp, g.x, g.y);
      R.root.add(grp);
      return { grp, ring, ringMat, swirl, swirlMat: swirl.material, halo, g };
    });
  }
  place3d(R, parts) {
    for (const p of parts) {
      const g = p.g, c = this.color(g);
      p.grp.visible = g.s > 0.02;
      if (!p.grp.visible) continue;
      at3(p.grp, g.x, g.y);
      p.grp.rotation.y = Math.atan2(ARENA.CX - g.x, ARENA.CY - g.y);
      p.grp.scale.setScalar(Math.max(0.01, g.s));
      p.swirlMat.color.set(c);
      p.halo.material.color && p.halo.material.color.set(c);
      p.ring.rotation.z = g.a;
      p.ringMat.color.set(g.flash > 0 ? '#ffffff' : c);
      p.swirl.scale.setScalar(1 + Math.sin(p.g.a * 2) * 0.06);
    }
  }
}

// ---------- Neon World: the lights ----------
// The whole arena glows in one neon color pair (its strips, LEDs, floor grid, a colored light flooding the deck, the
// bolts' glow) out in a synthwave world (a glowing grid to the horizon, a neon skyline, a striped sun). Now and then the
// neon stutters (a few slow, soft dips) and fades into a NEW color pair. Every cutEvery-th time it's a
// POWER CUT instead: after the strobe it all goes dark for a few seconds (only the bots' headlights show the bolts),
// then flickers back on in a new color.
// first/every: seconds before the first shift and between shifts; strobe: how long it flickers; cut: how long a power
// cut stays dark; back: its flicker coming back on.
// floor / lamp / bolt: what does NOT shift color, so bolts always stand out from the floor: the floor's art (its grid
// and traces) and the light over the deck keep one cool color pair, and the bolts glow near-white.
// pulse / depth: the stutter's soft dips per second (kept well under the 3-flashes-a-second photosensitivity limit)
// and how far each dips; colors fade into each other, never jump.
const NEON = { first: [7, 9], every: [9, 13], strobe: 1.4, cutEvery: 3, cut: [3.5, 4.5], back: 0.9, pulse: 2, depth: 0.45,
  floor: ['#2f6bff', '#8a4dff'], lamp: '#b9b4ff', bolt: '#eaf2ff',
  colors: [['#00f0ff', '#ff2fd6'], ['#ff2fd6', '#00f0ff'], ['#7dff3a', '#9b5cff'], ['#ffb020', '#ff3b8b'], ['#9b5cff', '#3affc8'], ['#ff3355', '#ffd23f']] };
const neonMix = (a, b, k) => { // blend two '#rrggbb' colors
  const p = (h, i) => parseInt(h.slice(i, i + 2), 16), c = i => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0');
  return '#' + c(1) + c(3) + c(5);
};
class SkyNeon {
  constructor(m) {
    Object.assign(this, { m, ci: 0, next: 0, state: 'on', t: rand(...NEON.first), n: 0, cut: false });
    this.glow = m.neonGlow = { color: NEON.colors[0][0], color2: NEON.colors[0][1], level: 1 };
  }
  intro() {
    this.m.tip('neon', ARENA.CX, ARENA.CY, 40, 'INSIDE THE ARCADE', 'The lights flicker into new colors. Every third time the POWER CUTS OUT: watch the headlights!', '#00f0ff', this.m.countdown + 3.5);
  }
  set(ci, level) { const [a, b] = NEON.colors[ci]; Object.assign(this.glow, { color: a, color2: b, level }); }
  update(dt) {
    const m = this.m, N = NEON, t = m.time;
    this.t -= dt;
    if (this.state === 'on') {
      this.set(this.ci, 1);
      if (this.t > 0) return;
      this.n++; this.cut = this.n % N.cutEvery === 0;
      do this.next = Math.floor(rand(0, N.colors.length)); while (this.next === this.ci);
      this.state = 'strobe'; this.t = N.strobe;
      m.notice(this.cut ? 'POWER CUT!' : 'COLOR SHIFT!', this.cut ? '#ffffff' : NEON.colors[this.next][0]);
      Sound.fx('shortOut');
    } else if (this.state === 'strobe' || this.state === 'back') { // stuttering: slow, soft pulses (photosensitive-safe)
      const dur = this.state === 'strobe' ? N.strobe : N.back, e = Math.min(dur, dur - this.t), u = e / dur;
      const ease = u * u * (3 - 2 * u), dip = N.depth * Math.sin(Math.PI * u) * (0.5 - 0.5 * Math.cos(2 * Math.PI * N.pulse * e)); // (no dip at either end: no jump)
      if (this.state === 'back') this.glow.level = ease * (1 - dip); // (powering back up, in the new colors)
      else if (this.cut) this.glow.level = (1 - ease) * (1 - dip); // (dying)
      else { // fading into the new colors
        const [a, b] = NEON.colors[this.ci], [c, d] = NEON.colors[this.next];
        Object.assign(this.glow, { color: neonMix(a, c, ease), color2: neonMix(b, d, ease), level: 1 - dip });
      }
      if (this.t > 0) return;
      if (this.state === 'strobe' && this.cut) { this.state = 'dark'; this.t = rand(...N.cut); this.set(this.next, 0); Sound.fx('shortOut'); }
      else { this.state = 'on'; this.ci = this.next; this.t = rand(...N.every); this.set(this.ci, 1); Sound.power(); }
    } else if (this.state === 'dark') { // pitch dark (no sparks: they'd be flashes)
      this.set(this.next, 0);
      if (this.t <= 0) { this.state = 'back'; this.t = N.back; }
    }
  }
  collide() {}
  draw() {} // (the floor's neon art reads the colors: Match.drawArena)
  build3d(R) {
    const scene = R.scene, B = { mats: [], skyline: [] };
    // the light flooding the deck in the neon's color (one light, there from the start: no shader rebuilds later)
    const lamp = new THREE.PointLight('#00f0ff', 0, 1700, 1.4);
    lamp.position.set(0, 460, 60);
    scene.add(lamp);
    // the floor glows: its neon art lights itself up (dimming with the power)
    const floor = R.root.children.find(o => o.material && o.material.map === R.floorTex);
    if (floor) { floor.material.emissive = new THREE.Color('#ffffff'); floor.material.emissiveMap = R.floorTex; floor.material.emissiveIntensity = 0.9; }
    if (R.homeOf(this.m)) return { lamp, floor, B }; // (the rest of the world is the arcade machine's: Render3D.buildArcade)
    // the night: deep violet at the horizon to black overhead, a little haze far off
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#000000'); grad.addColorStop(0.55, '#0a0420'); grad.addColorStop(0.85, '#2a0a44'); grad.addColorStop(1, '#3a0e50');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    scene.background = new THREE.CanvasTexture(c);
    scene.fog = new THREE.Fog('#12052a', 1900, 5000);
    R.camera.far = 7000; R.camera.updateProjectionMatrix(); // (to the sun)
    // the grid under the world, running off to the horizon
    const grid = new THREE.GridHelper(10000, 64, '#ffffff', '#ffffff'); // (white: its material's color tints it)
    grid.material.transparent = true; grid.material.opacity = 0.7;
    grid.position.y = -150;
    scene.add(grid);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(10000, 10000), new THREE.MeshBasicMaterial({ color: '#06020e' }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -152; // (dark under the grid: the sun sets behind it)
    scene.add(ground);
    // the striped synthwave sun sinking behind the far side
    const sc = document.createElement('canvas');
    sc.width = sc.height = 256;
    const sg = sc.getContext('2d'), sgr = sg.createLinearGradient(0, 0, 0, 256);
    sgr.addColorStop(0, '#ffe45e'); sgr.addColorStop(0.5, '#ff6a3d'); sgr.addColorStop(1, '#ff2fd6');
    sg.fillStyle = sgr; sg.beginPath(); sg.arc(128, 128, 126, 0, Math.PI * 2); sg.fill();
    sg.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 8; k++) { const y = 140 + k * 15, h = 2 + k * 1.3; sg.fillRect(0, y, 256, h); }
    const sun = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, fog: false, depthWrite: false }));
    sun.position.set(200, 380, -4500); // (inside the camera's reach)
    scene.add(sun);
    const halo = R.halo('#ff4fa0', 4200);
    halo.material.opacity = 0.4; halo.material.fog = false;
    halo.position.set(200, 380, -4560);
    scene.add(halo);
    // the neon skyline: dark towers outlined in neon, on three sides (none in front of the camera, and a gap in the
    // middle of the far side where the sun sets)
    const rnd = R.seeded(9090), dark = new THREE.MeshBasicMaterial({ color: '#05030c' });
    for (let k = 0; k < 60; k++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.5, r = 2700 + rnd() * 1500;
      const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.9 - 300;
      if (z > -300 && Math.abs(x) < 2400) continue;
      if (z < -1500 && Math.abs(x - 200) < 1300) continue;
      const w = 160 + rnd() * 260, d = 160 + rnd() * 260, h = 350 + rnd() * rnd() * 1700;
      const geo = new THREE.BoxGeometry(w, h, d), body = new THREE.Mesh(geo, dark);
      body.position.set(x, -150 + h / 2, z); body.rotation.y = rnd() * 0.6;
      const pair = Math.floor(rnd() * 2), lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: '#00f0ff' }));
      body.add(lines);
      scene.add(body);
      B.skyline.push({ mat: lines.material, pair, ph: rnd() * 6 });
      if (rnd() < 0.5) { // a glowing band near its top
        const band = new THREE.Mesh(new THREE.BoxGeometry(w + 4, 14, d + 4), new THREE.MeshBasicMaterial({ color: '#ff2fd6' }));
        band.position.y = h / 2 - 40 - rnd() * 80; body.add(band);
        B.skyline.push({ mat: band.material, pair: 1 - pair, ph: rnd() * 6 });
      }
    }
    return { lamp, floor, grid, B };
  }
  place3d(R, o) {
    const { color, color2, level } = this.glow, t = this.m.time;
    o.lamp.color.set(NEON.lamp); o.lamp.intensity = 1.5 * level; // (one color: the deck doesn't change hue)
    if (o.floor) o.floor.material.emissiveIntensity = 0.9 * level;
    if (o.grid) o.grid.material.color.set(color).multiplyScalar(0.25 + 0.75 * level);
    for (const s of o.B.skyline) s.mat.color.set(s.pair ? color2 : color).multiplyScalar((0.15 + 0.85 * level) * (0.75 + 0.25 * Math.sin(t * 1.3 + s.ph)));
    if (R.neonAccent) R.neonAccent.color.set(color).multiplyScalar(0.05 + 0.95 * level);
    for (const mo of R.mouths) {
      mo.ringMat.color.set(color); mo.ringMat.emissive.set(color);
      if (mo.halo) { mo.halo.material.color.set(color); mo.halo.visible = level > 0.3; }
    }
  }
}

// ---------- the Scrap Dig: the rising pyramid ----------
// An old machine, a pyramid of rusty plates, sleeps under a sealed hatch in the middle of the dig's floor. Now and then the ground rumbles and
// the hatch's seams glow (a warning), then the pyramid RISES out of the sand, slowly: its footprint at floor level
// grows as more of it comes up, a diamond with its corners pointing at the four goals, so bolts glance off its
// sloping sides toward the side walls. A bolt it comes up under is shoved out of the way. It stands a while, its
// golden capstone shining, then sinks back down and sleeps again.
// Once it's up, an iron door slides open in each of its four faces and it turns gun: one face at a time glows (a
// warning, and a dashed aim streak on the floor) and shoots a bolt straight out, going round the faces; every fourth
// shot all four fire at once (a volley, which may overfill the field for a moment). The doors
// shut again before it sinks.
// r: the footprint's corner-to-middle reach when it's all the way up; h: its full height (3D). open/shut: the doors'
// slide (s); fire: between shots; charge: the glow before one; volley: every how many shots all four fire; cap: bolts
// on the field it fills up to; speed: shot speed (of the arena's bolt speed).
const PYRAMID = { r: 132, h: 150, first: [5, 7], warn: 1.6, rise: 6, stay: [11, 15], sink: 3.5, down: [7, 10],
  open: 0.8, shut: 0.9, fire: 2.1, charge: 0.7, volley: 4, cap: 7, speed: 0.68 };
const PYR_FACES = [0, 1, 2, 3].map(k => Math.PI / 4 + k * Math.PI / 2); // (the faces look at the arena's corners)
class SkyPyramid {
  constructor(m) {
    Object.assign(this, { m, x: ARENA.CX, y: ARENA.CY, state: 'down', t: rand(...PYRAMID.first), k: 0, flash: 0,
      door: 0, face: Math.floor(rand(0, 4)), shots: 0, gun: 0, glow: [0, 0, 0, 0] });
  }
  intro() {
    this.m.tip('pyramid', this.x, this.y, 10, 'THE BURIED MACHINE', 'It rises out of the floor, opens its doors and SHOOTS bolts out of its sides!', '#f2c040', this.m.countdown + 3.5);
  }
  // The faces about to fire: the next one round, or all four on a volley.
  next() { return (this.shots + 1) % PYRAMID.volley === 0 ? [0, 1, 2, 3] : [this.face]; }
  // Its doors: open while it stands up (sliding open at first, shut again before it sinks), the guns going between.
  tickGuns(dt) {
    const m = this.m, P = PYRAMID;
    const want = this.state === 'up' && this.t > P.shut ? 1 : 0;
    this.door = want ? Math.min(1, this.door + dt / P.open) : Math.max(0, this.door - dt / P.shut);
    for (let f = 0; f < 4; f++) this.glow[f] = Math.max(0, this.glow[f] - dt * 3);
    if (this.door < 1) { this.gun = Math.max(this.gun, P.charge + 0.2); return; }
    this.gun -= dt;
    const faces = this.next();
    if (this.gun < P.charge) for (const f of faces) this.glow[f] = Math.max(this.glow[f], 1 - this.gun / P.charge); // (the warning)
    if (this.gun > 0) return;
    const out = this.reach() / Math.SQRT2 + CFG.ballRadius + 3; // (out of the door, landing just past the face's foot)
    let fired = 0;
    for (const f of faces) {
      const a = PYR_FACES[f] + rand(-0.12, 0.12), b = skyBolt(m, this.x + Math.cos(a) * out, this.y + Math.sin(a) * out, a, P.cap, P.speed, faces.length > 1);
      if (!b) continue;
      fired++; this.glow[f] = 1.4;
      m.burst(b.x, b.y, '#ffc040', 10, 160);
    }
    if (fired) { Sound.launch(); if (faces.length > 1) m.notice('VOLLEY!', '#f2c040'); }
    this.shots++; this.face = (this.face + 1) % 4;
    this.gun = P.fire;
  }
  reach() { return PYRAMID.r * this.k; } // (its footprint at floor level now)
  update(dt) {
    const m = this.m, P = PYRAMID;
    this.flash = Math.max(0, this.flash - dt);
    this.t -= dt;
    if (this.state === 'down' && this.t <= 0) {
      this.state = 'warn'; this.t = P.warn;
      m.notice('THE MACHINE RISES!', '#f2c040');
      Sound.fx('erupt', 0.5);
    } else if (this.state === 'warn') {
      m.shake = Math.max(m.shake, 2.5);
      if (Math.random() < dt * 20) m.burst(this.x + rand(-1, 1) * P.r * 0.7, this.y + rand(-1, 1) * P.r * 0.7, '#e2c48a', 3, 120);
      if (this.t <= 0) { this.state = 'rise'; this.t = P.rise; }
    } else if (this.state === 'rise') {
      this.k = Math.min(1, 1 - this.t / P.rise);
      m.shake = Math.max(m.shake, 1.5);
      if (Math.random() < dt * 14) { const a = rand(0, 6.28), r = this.reach(); m.burst(this.x + Math.cos(a) * r, this.y + Math.sin(a) * r, '#e2c48a', 4, 140); }
      if (this.t <= 0) { this.state = 'up'; this.t = rand(...P.stay); this.k = 1; this.flash = 0.6; Sound.fx('charge', 0.7); }
    } else if (this.state === 'up' && this.t <= 0) {
      this.state = 'sink'; this.t = P.sink;
      Sound.fx('erupt', 0.35);
    } else if (this.state === 'sink') {
      this.k = Math.max(0, this.t / P.sink);
      if (Math.random() < dt * 10) { const a = rand(0, 6.28), r = this.reach(); m.burst(this.x + Math.cos(a) * r, this.y + Math.sin(a) * r, '#e2c48a', 3, 110); }
      if (this.t <= 0) { this.state = 'down'; this.t = rand(...P.down); this.k = 0; }
    }
    this.tickGuns(dt);
    if (this.k > 0.02) for (const b of m.balls) { // one it comes up under is shoved out (by the nearest side)
      if (b.held || b.grab || b.scoring !== -1) continue;
      this.push(b, true);
    }
  }
  // The footprint is a diamond: |dx| + |dy| <= reach. In the frame turned 45 degrees it's a square of half-side
  // reach / sqrt 2, so a bolt bounces off it like off a box there (its sides slope, so a little speed is kept).
  push(b, inside) {
    const s = this.reach() / Math.SQRT2, c = Math.SQRT1_2, dx = b.x - this.x, dy = b.y - this.y;
    const u = (dx + dy) * c, v = (dy - dx) * c; // (the turned frame)
    const cu = clamp(u, -s, s), cv = clamp(v, -s, s);
    let nu = u - cu, nv = v - cv, d = Math.hypot(nu, nv);
    if (d >= b.r) return false;
    if (d < 0.01) { // its middle is inside: out by the nearest side
      if (!inside) return false;
      const pu = s - Math.abs(u), pv = s - Math.abs(v);
      if (pu < pv) { nu = Math.sign(u) || 1; nv = 0; } else { nu = 0; nv = Math.sign(v) || 1; }
      d = 1;
    }
    nu /= d; nv /= d;
    const nx = (nu - nv) * c, ny = (nu + nv) * c; // (back to the arena's frame)
    const bu = cu + nu * (b.r + 0.5), bv = cv + nv * (b.r + 0.5);
    b.x = this.x + (bu - bv) * c; b.y = this.y + (bu + bv) * c;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) { b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; b.vx *= CFG.wallBounce; b.vy *= CFG.wallBounce; Sound.wall(Math.hypot(b.vx, b.vy)); }
    return true;
  }
  collide(b) { if (this.k > 0.02) this.push(b, false); }
  draw(ctx, solid) {
    const { x, y } = this, t = this.m.time, R = PYRAMID.r;
    const diamond = r => { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); };
    // the hatch: a carved diamond seam in the floor, glowing while it wakes
    const wake = this.state === 'warn' ? 0.5 + Math.sin(t * 18) * 0.4 : this.state === 'rise' && this.k < 0.3 ? 0.6 : 0;
    ctx.strokeStyle = wake ? `rgba(255,200,80,${wake})` : 'rgba(60,40,20,0.45)'; ctx.lineWidth = wake ? 5 : 3;
    diamond(R + 2); ctx.stroke();
    if (this.k > 0.02) { // sand heaped round its foot
      ctx.strokeStyle = 'rgba(226,196,138,0.55)'; ctx.lineWidth = 10; diamond(this.reach() + 6); ctx.stroke();
    }
    if (this.door >= 1) for (let f = 0; f < 4; f++) { // a charging door's aim, a glowing streak on the floor
      const g = this.glow[f];
      if (g <= 0 || g > 1) continue;
      const a = PYR_FACES[f], c = Math.cos(a), s = Math.sin(a), r0 = this.reach() / Math.SQRT2 + 8;
      ctx.strokeStyle = `rgba(255,190,60,${0.65 * g})`; ctx.lineWidth = 6; ctx.setLineDash([12, 10]);
      ctx.beginPath(); ctx.moveTo(x + c * r0, y + s * r0); ctx.lineTo(x + c * (r0 + 150), y + s * (r0 + 150)); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (!solid || this.k <= 0.02) return; // (the 3D view builds the pyramid)
    const r = this.reach();
    ctx.fillStyle = '#b8683c'; diamond(r); ctx.fill();
    ctx.fillStyle = '#8a4a2c'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.closePath(); ctx.fill(); // (the shaded faces)
    ctx.fillStyle = '#a05a34'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - r, y); ctx.lineTo(x, y + r); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,60,30,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
    ctx.fillStyle = this.flash > 0 ? '#ffffff' : '#f2c040'; diamond(r * 0.22); ctx.fill(); // the gold capstone
    if (this.door > 0) for (let f = 0; f < 4; f++) { // the doors in its faces, glowing before they fire
      const a = PYR_FACES[f], cx = x + Math.cos(a) * r * 0.36, cy = y + Math.sin(a) * r * 0.36, s = 15 * this.door, g = Math.min(1, this.glow[f]);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.fillStyle = '#c89a40'; ctx.fillRect(-s / 2 - 3, -s / 2 - 3, s + 6, s + 6);
      ctx.fillStyle = g > 0 ? `rgb(${60 + 195 * g},${30 + 160 * g},${10 + 40 * g})` : '#2a1808'; ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }
  build3d(R) {
    const g = new THREE.Group(), model = R.modelPiece('digsite', 'DgPyramid');
    // (the model: a 3 m square base, 1.5 m high, in game units x100: sized so its corners reach r, standing h tall)
    if (model) { model.scale.multiplyScalar(PYRAMID.r / Math.SQRT2 / 150); model.scale.y = 100 * PYRAMID.h / 150; g.add(model); R.rideSurface(model); }
    else { // (stand-in until the model's in: a four-sided cone)
      const cone = new THREE.Mesh(new THREE.ConeGeometry(PYRAMID.r, PYRAMID.h, 4), mat3('#d8b878', { roughness: 0.9 }));
      cone.position.y = PYRAMID.h / 2; cone.castShadow = cone.receiveShadow = true; g.add(cone);
    }
    if (model) g.rotation.y = Math.PI / 4; // (its corners at the goals)
    const glow = R.halo('#ffd060', 120);
    glow.position.y = PYRAMID.h * 0.98;
    g.add(glow);
    // the doors: one in each face, partway up. Each sits in a frame tilted to the face's slope: a gold surround, a
    // dark opening with a fire inside (that flares before it shoots) and an iron slab that slides down to open it.
    const half = PYRAMID.r / Math.SQRT2, H = PYRAMID.h, y0 = 42, tilt = Math.atan2(half, H), W = 30, DH = 32;
    const gold = mat3('#e8b440', { roughness: 0.3, metalness: 0.8, envMap: R.metalEnv(), envMapIntensity: 0.9 });
    const dark = new THREE.MeshBasicMaterial({ color: '#1a0e06' });
    const slabMat = mat3('#8a5638', { roughness: 0.7, metalness: 0.2 });
    const doors = PYR_FACES.map(a => {
      const rot = -g.rotation.y, c = Math.cos(a), s = Math.sin(a); // (the face's way out, in the turned group's frame)
      const lx = c * Math.cos(rot) - s * Math.sin(rot), lz = c * Math.sin(rot) + s * Math.cos(rot);
      const f = new THREE.Group(), d = half * (1 - y0 / H) + 0.8;
      f.position.set(lx * d, y0, lz * d);
      f.rotation.set(-tilt, Math.atan2(lx, lz), 0, 'YXZ');
      const bar = (w, h, x, y) => { const b = box3(w, h, 3, gold); b.position.set(x, y, 0.6); f.add(b); };
      bar(W + 10, 5, 0, DH / 2 + 2.5); bar(W + 10, 5, 0, -DH / 2 - 2.5); bar(5, DH, -W / 2 - 2.5, 0); bar(5, DH, W / 2 + 2.5, 0);
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(W, DH), dark);
      hole.position.z = 0.4; f.add(hole);
      const fire = R.halo('#ff9a30', 46);
      fire.position.z = 2; f.add(fire);
      const slab = box3(W + 0.5, DH + 0.5, 3.5, slabMat);
      slab.position.z = 1.4; f.add(slab);
      g.add(f);
      return { f, fire, slab };
    });
    at3(g, this.x, this.y);
    R.root.add(g);
    return { g, glow, doors, DH };
  }
  place3d(R, o) {
    o.g.visible = this.k > 0.005;
    at3(o.g, this.x, this.y, -PYRAMID.h * (1 - this.k)); // (rises out of the floor; below it, it's hidden)
    o.glow.material.opacity = this.state === 'up' ? 0.55 + Math.sin(this.m.time * 3) * 0.2 + this.flash : 0;
    o.doors.forEach((d, f) => {
      const open = this.door, g = this.glow[f];
      d.slab.position.set(0, -open * (o.DH + 1), 1.4 - open * 5); // (slides down and into the face)
      d.slab.visible = open < 0.99;
      d.fire.visible = open > 0.05;
      d.fire.material.opacity = (0.35 + Math.min(1, g) * 0.65) * open;
      d.fire.scale.setScalar(40 + Math.min(1.4, g) * 34 + Math.sin(this.m.time * 14 + f) * 3);
    });
  }
}

// ---------- the Scrap Dig: quicksand and sand gusts ----------
// Two pits of quicksand open in the floor and close again, here and there (clear of the middle and the goals). A
// bolt crossing one is dragged toward its middle and bogged down (slowed). Now and then a hot gust sweeps the
// temple from one side, sand streaming across the floor, pushing every bolt its way.
const SANDS = { pits: 2, r: 64, first: 4, life: [9, 13], gap: [2, 4], grow: 1.2, pull: 260, drag: 1.6,
  gustFirst: 12, gustEvery: [13, 18], gust: 3.2, push: 300 };
class SkySands {
  constructor(m) {
    this.m = m;
    this.pits = Array.from({ length: SANDS.pits }, (_, k) => ({ x: 0, y: 0, r: 0, t: SANDS.first + k * 2.5, on: false, life: 0, a: rand(0, 6) }));
    this.gust = null; this.gustT = SANDS.gustFirst;
  }
  intro() {}
  spot(p) { // somewhere clear of the middle (the pyramid), the goals, and the other pit
    for (let n = 0; n < 30; n++) {
      const x = ARENA.L + rand(150, ARENA.S - 150), y = ARENA.T + rand(150, ARENA.S - 150);
      if (Math.abs(x - ARENA.CX) + Math.abs(y - ARENA.CY) < PYRAMID.r + SANDS.r + 30) continue;
      if (this.pits.some(q => q !== p && q.on && Math.hypot(q.x - x, q.y - y) < SANDS.r * 3)) continue;
      return [x, y];
    }
    return [ARENA.CX + 200, ARENA.CY - 200];
  }
  update(dt) {
    const m = this.m;
    for (const p of this.pits) {
      p.t -= dt; p.a += dt * 0.9;
      if (!p.on && p.t <= 0) { [p.x, p.y] = this.spot(p); p.on = true; p.life = rand(...SANDS.life); p.t = p.life; m.tip('quicksand', p.x, p.y, 10, 'QUICKSAND', 'Drags bolts in and bogs them down.', '#e2b060'); }
      if (p.on) { // grows in, holds, shrinks away
        const age = p.life - p.t;
        p.r = SANDS.r * Math.max(0, Math.min(1, age / SANDS.grow, p.t / SANDS.grow));
        if (p.t <= 0) { p.on = false; p.r = 0; p.t = rand(...SANDS.gap); }
      }
    }
    if (this.gust) {
      if ((this.gust.t -= dt) <= 0) this.gust = null;
      else for (let k = 0; k < dt * 60; k++) { // sand streaming across
        const px = ARENA.CX + rand(-ARENA.S / 2, ARENA.S / 2), py = ARENA.CY + rand(-ARENA.S / 2, ARENA.S / 2);
        m.particles.push({ x: px, y: py, vx: this.gust.dx * rand(420, 620), vy: this.gust.dy * rand(420, 620), life: 0.5, max: 0.5, color: '#e8cf98', size: rand(2, 4) });
      }
    } else if ((this.gustT -= dt) <= 0) {
      const a = Math.floor(rand(0, 4)) * Math.PI / 2 + rand(-0.3, 0.3);
      this.gust = { dx: Math.cos(a), dy: Math.sin(a), t: SANDS.gust };
      this.gustT = rand(...SANDS.gustEvery);
      m.notice('SANDSTORM!', '#f2d8a0');
      m.tip('gust', ARENA.CX - this.gust.dx * 230, ARENA.CY - this.gust.dy * 230, 10, 'SANDSTORM', 'A hot gust pushes every bolt its way.', '#f2d8a0', 3);
      Sound.fx('boost', 0.8);
    }
  }
  gustK() { if (!this.gust) return 0; const f = 1 - this.gust.t / SANDS.gust; return Math.max(0, Math.min(1, f * 5, (1 - f) * 3)); }
  floor(b, dt) {
    let bent = false;
    for (const p of this.pits) {
      if (!p.on || p.r < 4) continue;
      const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy);
      if (d > p.r + b.r) continue;
      const f = SANDS.pull * (p.r / SANDS.r) * dt / Math.max(d, 1);
      b.vx += dx * f; b.vy += dy * f;
      const k = Math.max(0, 1 - SANDS.drag * dt); b.vx *= k; b.vy *= k; // (bogged down)
      bent = true;
    }
    const w = this.gustK();
    if (w > 0) { b.vx += this.gust.dx * SANDS.push * w * dt; b.vy += this.gust.dy * SANDS.push * w * dt; bent = true; }
    return bent;
  }
  draw(ctx) { // (flat on the floor: the same in both views) a sunken swirl of darker, wet-looking sand
    const t = this.m.time;
    for (const p of this.pits) {
      if (!p.on || p.r < 2) continue;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      g.addColorStop(0, 'rgba(44,26,10,0.96)'); g.addColorStop(0.55, 'rgba(104,68,30,0.92)'); g.addColorStop(0.86, 'rgba(226,184,112,0.95)'); g.addColorStop(1, 'rgba(236,200,132,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(38,20,8,0.6)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) { // the swirl, turning inward
        ctx.beginPath();
        for (let s = 0; s <= 24; s++) { const f = s / 24, a = p.a * 2 + k * Math.PI / 2 + f * 3.4, r = p.r * (0.95 - f * 0.8); ctx.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); }
        ctx.stroke();
      }
    }
    const w = this.gustK();
    if (w > 0) { // pale streaks of blown sand across the floor
      const W = this.gust, h = ARENA.S / 2;
      ctx.strokeStyle = `rgba(240,220,170,${0.3 * w})`; ctx.lineWidth = 3;
      for (let k = 0; k < 26; k++) {
        const along = ((t * 520 + k * 97) % (ARENA.S * 1.4)) - ARENA.S * 0.7, side = (hash(k) - 0.5) * ARENA.S;
        const cx = ARENA.CX + W.dx * along - W.dy * side, cy = ARENA.CY + W.dy * along + W.dx * side;
        if (Math.abs(cx - ARENA.CX) > h - 20 || Math.abs(cy - ARENA.CY) > h - 20) continue;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - W.dx * 50, cy - W.dy * 50); ctx.stroke();
      }
    }
  }
  build3d() { return {}; }
  place3d() {}
}

// ---------- the Blossom Castle: the great blossom ----------
// The flower on the floor is real: five petals lying flat round a gold ring. Now and then they quiver and glow (the
// warning), then stand up into a cup that turns like a revolving door: bolts bounce off the petals inside and out, get in
// and out through the gaps between them, and the golden heart in the middle knocks them about. In the end the whole
// flower BLOOMS: the petals drop open at once and everything in or near it flies outwards.
// r: where the petals stand; reach: how far they lie when flat; half: half a petal's width round the ring (radians); th: how
// thick a petal is to a bolt; core: the golden heart; spin: how fast the cup turns (radians a second); solid: how far up
// (0-1) a petal has to be to stop a bolt; kick: how fast the bloom throws bolts out (of the match's speed limit).
const BLOOM = { n: 5, r: 93, reach: 172, half: 0.36, th: 5, core: 18, first: [5, 7], warn: 1.4, rise: 0.8, stay: [11, 14], spin: 0.62,
  wind: 0.9, open: 0.4, down: [7, 10], solid: 0.35, kick: 0.72 };
class SkyBloom {
  constructor(m) {
    Object.assign(this, { m, x: ARENA.CX, y: ARENA.CY, clear: BLOOM.reach + 26, state: 'flat', t: rand(...BLOOM.first), k: 0, a: 0, w: 0, dir: pick([-1, 1]),
      flash: 0, hit: [0, 0, 0, 0, 0] });
  }
  intro() { this.m.tip('bloom', this.x, this.y, 10, 'THE GREAT BLOSSOM', 'The flower stands up and turns: bolts go in and out between its petals. Then it BLOOMS and throws them all out!', '#ff8fbe', this.m.countdown + 3.5); }
  at(k) { return this.a - Math.PI / 2 + k * Math.PI * 2 / BLOOM.n; } // (which way petal k points)
  loose(b) { return !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0); }
  update(dt) {
    const m = this.m, B = BLOOM, step = Math.PI * 2 / B.n;
    this.flash = Math.max(0, this.flash - dt);
    for (let k = 0; k < B.n; k++) this.hit[k] = Math.max(0, this.hit[k] - dt * 3);
    this.t -= dt;
    let want = 0;
    if (this.state === 'flat') {
      const rest = Math.round(this.a / step) * step; // (it settles back into its bed)
      this.a += (rest - this.a) * Math.min(1, dt * 3);
      if (this.t <= 0) { this.a = 0; this.state = 'warn'; this.t = B.warn; m.notice('THE BLOSSOM WAKES!', '#ff8fbe'); Sound.fx('charge', 0.7); }
    } else if (this.state === 'warn') {
      if (this.t <= 0) { this.state = 'rise'; this.t = B.rise; Sound.fx('boost', 0.8); }
    } else if (this.state === 'rise') {
      this.k = 1 - Math.max(0, this.t) / B.rise;
      if (this.t <= 0) { this.state = 'up'; this.k = 1; this.t = rand(...B.stay); }
    } else if (this.state === 'up') {
      want = B.spin * this.dir;
      if (this.t <= 0) { this.state = 'wind'; this.t = B.wind; Sound.fx('charge', 1); }
    } else if (this.state === 'wind') { // it turns faster and faster, glowing: the bloom's coming
      want = B.spin * 4 * this.dir;
      if (this.t <= 0) this.burstOpen();
    } else if (this.state === 'open') {
      want = 0;
      this.k = Math.max(0, this.t / B.open);
      if (this.t <= 0) { this.state = 'flat'; this.k = 0; this.t = rand(...B.down); this.dir = -this.dir; }
    }
    this.w += (want - this.w) * Math.min(1, dt * (this.state === 'open' || this.state === 'flat' ? 6 : 2.5));
    if (this.state !== 'flat') this.a += this.w * dt;
  }
  burstOpen() {
    const m = this.m;
    this.state = 'open'; this.t = BLOOM.open; this.flash = 0.6;
    for (const b of m.balls) {
      if (!this.loose(b)) continue;
      const dx = b.x - this.x, dy = b.y - this.y, d = Math.hypot(dx, dy);
      if (d > BLOOM.reach + b.r) continue;
      const a = d > 6 ? Math.atan2(dy, dx) : rand(0, Math.PI * 2), sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), m.speedCap() * BLOOM.kick));
      b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp; b.curve = null;
    }
    m.burst(this.x, this.y, '#ff8fbe', 34, 420); m.burst(this.x, this.y, '#fff0f6', 22, 300);
    m.rings.push({ x: this.x, y: this.y, r: 24, max: 210, color: '#ffb0d2' });
    Sound.fx('launch', 1); Sound.power(0.8);
  }
  // The petals are five pieces of a round wall; a bolt bounces off the nearest point of each, from inside and out.
  collide(b) {
    const m = this.m, B = BLOOM;
    if (this.k < B.solid || this.state === 'open') return;
    if (m.bounceCircle(b, this.x, this.y, B.core, 1) !== null) { this.flash = Math.max(this.flash, 0.25); Sound.wall(Math.hypot(b.vx, b.vy)); }
    const dx = b.x - this.x, dy = b.y - this.y, d = Math.hypot(dx, dy);
    if (Math.abs(d - B.r) > B.th + b.r) return;
    const at = Math.atan2(dy, dx);
    for (let k = 0; k < B.n; k++) {
      const p = this.at(k), off = Math.atan2(Math.sin(at - p), Math.cos(at - p)), q = p + clamp(off, -B.half, B.half);
      const px = this.x + Math.cos(q) * B.r, py = this.y + Math.sin(q) * B.r;
      if (m.bounceCircle(b, px, py, B.th, 1) !== null) { this.hit[k] = 1; Sound.wall(Math.hypot(b.vx, b.vy)); return; }
    }
  }
  glow() { const t = this.m.time; return this.state === 'warn' ? 0.45 + 0.4 * Math.sin(t * 13) : this.state === 'wind' ? 0.5 + 0.45 * Math.sin(t * 24) : Math.min(1, this.flash * 1.6); }
  draw(ctx, solid) {
    const { x, y } = this, B = BLOOM, g = this.glow();
    if (g > 0.02) { ctx.strokeStyle = `rgba(255,206,226,${0.8 * g})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, B.reach + 6, 0, Math.PI * 2); ctx.stroke(); }
    if (!solid) return;
    ctx.strokeStyle = '#ff8fbe'; ctx.lineWidth = B.th * 2;
    for (let k = 0; k < B.n && this.k >= B.solid; k++) { ctx.beginPath(); ctx.arc(x, y, B.r, this.at(k) - B.half, this.at(k) + B.half); ctx.stroke(); }
    ctx.fillStyle = '#f0c050'; ctx.beginPath(); ctx.arc(x, y, B.core * Math.max(0.4, this.k), 0, Math.PI * 2); ctx.fill();
  }
  build3d(R) {
    const g = new THREE.Group(), turn = new THREE.Group(), own = n => { const o = R.modelPiece('garden', n); if (o) R.rideSurface(o); return o; };
    at3(g, this.x, this.y); g.add(turn); R.root.add(g);
    if (!R.models.garden) return { g, turn, petals: [] };
    const ring = own('HgBloomRing'), pistil = own('HgPistil'); turn.add(ring); g.add(pistil);
    const petals = Array.from({ length: BLOOM.n }, (_, k) => {
      const arm = new THREE.Group(), hinge = new THREE.Group(), o = own('HgBloom'), mats = [];
      o.traverse(n => { if (n.isMesh && /^HgBloom/.test(n.material.name)) { n.material = n.material.clone(); n.material.emissive = new THREE.Color('#ff3f86'); n.material.emissiveIntensity = 0; mats.push(n.material); } });
      hinge.position.z = BLOOM.r; hinge.add(o); arm.add(hinge); arm.rotation.y = Math.PI - k * Math.PI * 2 / BLOOM.n; turn.add(arm);
      return { hinge, mats };
    });
    const halo = R.halo('#ff9ac8', 260); halo.position.y = 60; g.add(halo);
    return { g, turn, petals, pistil, halo };
  }
  place3d(R, o) {
    if (!o.pistil) return;
    const t = this.m.time, k = this.k, up = this.state === 'open' ? k * k : k < 1 ? 1 - (1 - k) ** 2.2 * Math.cos(k * 5) : 1, gl = Math.max(0, this.glow());
    o.turn.rotation.y = -this.a;
    o.petals.forEach((p, j) => {
      const quiver = this.state === 'warn' ? 0.05 + 0.045 * Math.sin(t * 26 + j * 1.9) : 0.012 * Math.sin(t * 1.3 + j * 1.3) + 0.012; // (breathing, even at rest)
      p.hinge.rotation.x = -(quiver + up * 1.36 - this.hit[j] * 0.13 * Math.cos(this.hit[j] * 9));
      for (const m of p.mats) m.emissiveIntensity = 0.5 * gl + 0.3 * this.hit[j];
    });
    o.pistil.position.y = -64 * (1 - Math.min(1, up)) - (up < 0.02 ? 6 : 0); o.pistil.visible = up > 0.02;
    o.pistil.rotation.y = this.state === 'wind' ? t * 9 : 0.25 * Math.sin(t * 1.1);
    o.pistil.scale.setScalar(100 * (1 + 0.16 * Math.min(1, this.flash * 3)));
    o.halo.material.opacity = 0.7 * gl; o.halo.scale.setScalar(240 + 160 * gl);
  }
}

// ---------- the Blossom Castle: the love string ----------
// Now and then two bolts fall in love: a ring closes in on each (the warning), then a string of heart-shaped links ties them
// together (a bolt with nobody near gets a sweetheart: a second bolt pops out beside it, and goes when the string does). Once it's taut it pulls them toward each other, so they swing round one another, and
// waltz off across the arena toward one goal, then another. It snaps after a while, or when it's stretched too far or one of the two is caught, or goes in.
// slack: how far apart they are before it pulls; snap: how far it stretches; pull: how hard (it steers, it never speeds
// them up); waltz: how fast the couple as a whole moves toward somebody's goal, turn: seconds until they pick another; near / far: how far apart two bolts may be to fall in love; hearts: how many on the string.
const LOVE = { first: [6, 9], every: [7, 10], warn: 1, life: [6, 8], slack: 95, snap: 330, pull: 1500, waltz: 135, turn: [1.8, 2.8], near: 40, far: 290, hearts: 5 };
class SkyLove {
  constructor(m) { Object.assign(this, { m, state: 'off', t: rand(...LOVE.first), a: null, b: null, max: 1, to: -1, turn: 0 }); }
  can(b) { return this.m.balls.includes(b) && b.scoring === -1 && !b.held && !b.grab && !b.fake && !(b.heavy > 0) && !(b.inWell > 0) && !(b.frozenT > 0); }
  // A lone bolt's sweetheart: a second bolt pops out beside it, only there for as long as the string is.
  meet() {
    const m = this.m, a = this.a, v = Math.hypot(a.vx, a.vy) || 1, s = pick([-1, 1]), nx = -a.vy / v * s, ny = a.vx / v * s, w = Math.atan2(a.vy, a.vx) + s * 0.5;
    if (m.balls.length >= SKY_BURST_MAX || m.endTimer > 0) return false;
    const b = m.spawnBall(clamp(a.x + nx * 26, ARENA.L + 40, ARENA.R - 40), clamp(a.y + ny * 26, ARENA.T + 40, ARENA.B - 40), Math.cos(w) * v, Math.sin(w) * v, a.owner, true);
    b.sweet = true; b.temp = LOVE.life[1] + 1; // (a passing guest: it doesn't count toward the field's caps)
    m.burst(b.x, b.y, '#ff6aa4', 16, 200);
    this.b = b; return true;
  }
  gap() { return Math.hypot(this.a.x - this.b.x, this.a.y - this.b.y); }
  off(burst) {
    if (burst) for (const b of [this.a, this.b]) this.m.burst(b.x, b.y, '#ff6aa4', 12, 200);
    if (burst) { this.m.burst((this.a.x + this.b.x) / 2, (this.a.y + this.b.y) / 2, '#ffd0e4', 16, 180); Sound.fx('swallow', 0.5); }
    if (this.b && this.b.sweet && this.m.balls.includes(this.b) && this.b.scoring === -1) { this.b.sweet = false; this.b.temp = 0.01; } // (a sweetheart goes with the string)
    this.state = 'off'; this.a = this.b = null; this.t = burst ? rand(...LOVE.every) : 1; // (came to nothing: try again soon)
  }
  update(dt) {
    const m = this.m, L = LOVE;
    this.t -= dt;
    if (this.state === 'off') {
      if (this.t > 0 || m.endTimer > 0) return;
      const free = m.balls.filter(b => this.can(b)), pairs = [];
      free.forEach((a, i) => free.slice(i + 1).forEach(b => { const d = Math.hypot(a.x - b.x, a.y - b.y); if (d > L.near && d < L.far) pairs.push([a, b]); }));
      if (!pairs.length && !free.length) { this.t = 0.4; return; }
      [this.a, this.b] = pairs.length ? pick(pairs) : [pick(free), null]; // (nobody near: it gets a sweetheart of its own, see meet)
      this.state = 'warn'; this.t = L.warn;
      m.tip('love', this.a.x, this.a.y, 10, 'BOLTS IN LOVE', 'A string of hearts ties two bolts together: they waltz from goal to goal until it snaps.', '#ff6aa4');
      Sound.fx('charge', 0.5);
      return;
    }
    if (!this.can(this.a) || (this.b && (!this.can(this.b) || this.gap() > L.snap))) { this.off(this.state === 'tied'); return; }
    if (this.state === 'warn') { if (this.t <= 0) { if (!this.b && !this.meet()) { this.off(false); return; } this.state = 'tied'; this.t = this.max = rand(...L.life); Sound.power(0.6); } }
    else if (this.t <= 0) this.off(true);
    else this.waltz(dt);
  }
  // Swinging round each other they'd stay on one spot, so the couple as a whole dances off toward a goal, then toward another.
  waltz(dt) {
    const m = this.m, alive = m.alivePlayers(), x = (this.a.x + this.b.x) / 2, y = (this.a.y + this.b.y) / 2;
    if ((this.turn -= dt) <= 0 || !alive.some(p => p.i === this.to)) { const list = alive.filter(p => p.i !== this.to); if (!list.length) return; this.to = pick(list).i; this.turn = rand(...LOVE.turn); }
    const [tx, ty] = toWorld(this.to, ARENA.S / 2, 40), d = Math.hypot(tx - x, ty - y) || 1, s = LOVE.waltz * Math.min(1, (this.max - this.t) / 0.5, d / 60) * dt;
    for (const b of [this.a, this.b]) { b.x += (tx - x) / d * s; b.y += (ty - y) / d * s; }
  }
  floor(b, dt) {
    if (this.state !== 'tied' || (b !== this.a && b !== this.b)) return false;
    const o = b === this.a ? this.b : this.a, dx = o.x - b.x, dy = o.y - b.y, d = Math.hypot(dx, dy);
    if (d <= LOVE.slack) return false;
    const f = LOVE.pull * Math.min(1, (d - LOVE.slack) / 90) * dt / d;
    const away = -(b.vx * dx + b.vy * dy) / d; // (a string holds: the tauter, the less of its way out is left, so it swings round instead)
    if (away > 0) { const k = away * Math.min(1, (d - LOVE.slack) / 90) / d; b.vx += dx * k; b.vy += dy * k; }
    b.vx += dx * f; b.vy += dy * f; b.curve = null;
    return true;
  }
  draw(ctx, solid) { // (flat on the floor: a ring round each of the two)
    if (this.state === 'off' || !this.a) return;
    const t = this.m.time, w = this.state === 'warn' ? 1 - this.t / LOVE.warn : 1, dying = this.state === 'tied' && this.t < 1.2 ? 0.55 + 0.45 * Math.sin(t * 22) : 1;
    for (const b of [this.a, this.b]) {
      if (!b) continue;
      ctx.strokeStyle = `rgba(255,74,140,${(0.35 + 0.55 * w) * dying})`; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 8 + 34 * (1 - w) + 1.5 * Math.sin(t * 8), 0, Math.PI * 2); ctx.stroke();
    }
    if (!solid || this.state !== 'tied') return;
    ctx.beginPath(); ctx.moveTo(this.a.x, this.a.y); ctx.lineTo(this.b.x, this.b.y); ctx.stroke();
  }
  build3d(R) {
    const src = R.models.garden && R.modelPiece('garden', 'HgLoveHeart'), n = LOVE.hearts, list = [];
    if (!src) return { list };
    src.updateMatrixWorld(true);
    src.traverse(q => {
      if (!q.isMesh) return;
      const im = new THREE.InstancedMesh(q.geometry, new THREE.MeshStandardMaterial({ color: '#f0104c', roughness: 0.3, emissive: '#e00040', emissiveIntensity: 0.35 }), n);
      im.frustumCulled = false; im.castShadow = true; im.visible = false; R.root.add(im); list.push({ im, rel: q.matrixWorld.clone() });
    });
    return { list, o: new THREE.Object3D(), M: new THREE.Matrix4() };
  }
  place3d(R, p) {
    const on = this.state === 'tied' && this.a && this.b, n = LOVE.hearts, t = this.m.time;
    for (const { im } of p.list) im.visible = !!on;
    if (!on || !p.o) return;
    const { a, b } = this, grow = Math.min(1, (this.max - this.t) / 0.35), d = this.gap(), taut = clamp((d - LOVE.slack) / 90, 0, 1), px = -(b.y - a.y) / (d || 1), py = (b.x - a.x) / (d || 1);
    const flick = this.t < 1.2 ? 0.82 + 0.18 * Math.sin(t * 22) : 1, size = Math.min(1, d / (n * 24)); // (closer together: smaller, so they never pile up)
    for (let k = 0; k < n; k++) {
      const f = (k + 1) / (n + 1), wave = (1 - taut * 0.8) * 10 * Math.sin(f * Math.PI) * Math.sin(t * 5 + f * 6);
      p.o.position.set(a.x + (b.x - a.x) * f + px * wave - ARENA.CX, 24 + 7 * Math.sin(f * Math.PI) + 2 * Math.sin(t * 6 + k), a.y + (b.y - a.y) * f + py * wave - ARENA.CY);
      p.o.rotation.set(-0.75, (this.m.view || 0) * Math.PI / 2, 0.18 * Math.sin(t * 4 + k * 1.3), 'YXZ'); // (leaning back, so they read as hearts from the camera)
      p.o.scale.setScalar((0.8 + 0.2 * Math.sin(t * 7 - k * 0.7)) * grow * flick * (0.4 + 0.6 * size) * (k % 2 ? 1.45 : 2));
      p.o.updateMatrix();
      for (const { im, rel } of p.list) { im.setMatrixAt(k, p.M.multiplyMatrices(p.o.matrix, rel)); im.instanceMatrix.needsUpdate = true; }
    }
  }
}

// ---------- the Giant Toy Box: the toy train ----------
// The corner drums are its tunnels. Now and then the crossing lights over two of them flash and a track lays itself over
// the floor from one to the other, piece by piece (the warning: that's where it will come). Then the train whistles and drives across. Bolts bounce off
// it and are shoved along, but the two open wagons behind the engine take one aboard: a moment later it's fired out of the engine's chimney in a
// high arc (a ring shows where it lands) and rolls on at somebody's goal.
// It brings a bolt of its own too, when there's room on the field. Behind the train the track folds up again.
// Every third one is the EXPRESS: longer and much faster. It never comes near a sled.
// s: its size (of the big train outside); gap: from one wagon to the next; hw / hl: half a car's width and length; lay: seconds the track
// takes; ride: how long a bolt stays aboard; fly: how long it's in the air; shot: how far off it comes down; out: how far into a drum it's still drawn.
const TRAIN = { s: 0.46, first: [4, 6], every: [4, 6.5], lay: 1.9, speed: 150, fast: 255, big: 3, cars: [4, 6], gap: 60, hw: 16, hl: [33, 25], ride: 1.1, fly: 0.75, shot: 175, out: 70, launch: 0.72 };
// The way from drum a to drum b (straight out of the tunnel and straight in; sw: which side of the middle it swings round on its way right across): [x, y, direction, length so far] every few units.
const trainPaths = {};
function trainPath(a, b, sw) {
  const key = a * 100 + b * 10 + sw; if (trainPaths[key]) return trainPaths[key];
  const D = [[-1, -1], [1, -1], [-1, 1], [1, 1]], h = ARENA.S / 2 - CFG.pillar * Math.SQRT1_2, far = D[a][0] !== D[b][0] && D[a][1] !== D[b][1];
  const P = D[a].map(v => v * h), Q = D[b].map(v => v * h), k = far ? 190 : 165, w = far ? (sw ? 1 : -1) * 125 * Math.SQRT1_2 : 0;
  const c1 = [P[0] - D[a][0] * k, P[1] - D[a][1] * k], c2 = [Q[0] - D[b][0] * k, Q[1] - D[b][1] * k], out = [];
  let len = 0;
  for (let i = 0; i <= 160; i++) {
    const t = i / 160, u = 1 - t, f = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], o = w * Math.sin(Math.PI * t) ** 2, x = ARENA.CX + o * D[a][1] + f[0] * P[0] + f[1] * c1[0] + f[2] * c2[0] + f[3] * Q[0], y = ARENA.CY - o * D[a][0] + f[0] * P[1] + f[1] * c1[1] + f[2] * c2[1] + f[3] * Q[1];
    if (i) { const p = out[i - 1]; len += Math.hypot(x - p[0], y - p[1]); p[2] = Math.atan2(y - p[1], x - p[0]); }
    out.push([x, y, 0, len]);
  }
  out[160][2] = out[159][2]; out.len = len;
  return trainPaths[key] = out;
}
class SkyTrain {
  constructor(m) { Object.assign(this, { m, state: 'idle', t: rand(...TRAIN.first), n: 0, a: 0, b: 3, sw: 0, d: 0, laid: 0, gone: 0, load: null, hit: 0 }); this.route(); }
  intro() { const [x, y] = this.at(this.path.len / 2); this.m.tip('train', x, y, 10, 'THE TOY TRAIN', 'It drives across on its track. Bolts in its open wagons are fired out of the chimney!', '#ffc83c', this.m.countdown + 3.5); }
  get path() { return trainPath(this.a, this.b, this.sw); }
  get express() { return this.n % TRAIN.big === TRAIN.big - 1; }
  get cars() { return TRAIN.cars[this.express ? 1 : 0]; }
  at(d) { // where the track is, d along it (straight on past its ends, into the drums)
    const P = this.path, q = clamp(d, 0, P.len); let i = 0, j = 160;
    while (j - i > 1) { const k = (i + j) >> 1; if (P[k][3] > q) j = k; else i = k; }
    const A = P[i], B = P[j], f = clamp((q - A[3]) / (B[3] - A[3] || 1), 0, 1), e = d - q, da = Math.atan2(Math.sin(B[2] - A[2]), Math.cos(B[2] - A[2])), r = A[2] + da * f;
    return [A[0] + (B[0] - A[0]) * f + Math.cos(r) * e, A[1] + (B[1] - A[1]) * f + Math.sin(r) * e, r];
  }
  route() { // between two other drums than last time, clear of the power-ups lying about
    const { a: A, b: B } = this, all = [];
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b && !(a === A && b === B) && !(a === B && b === A)) all.push([a, b]);
    for (const [a, b] of shuffle(all)) { this.a = a; this.b = b; this.sw = Math.floor(rand(0, 2)); if (this.clear()) return true; }
    return false;
  }
  clear() { const P = this.path; if ((this.m.sky || []).some(h => h.near && P.some((p, i) => i % 4 === 0 && h.near(p[0], p[1], 48)))) return false; return this.m.powerups ? this.m.powerups.every(o => P.every(p => Math.hypot(p[0] - o.x, p[1] - o.y) > 52)) : true; }
  blocks() { const P = this.path, r = []; for (let i = 0; i <= 160; i += 12) r.push([P[i][0], P[i][1], 74]); return r; } // (no power-up turns up on the line: see Match.powerupSpot)
  car(k) { return this.d - k * TRAIN.gap - (k ? 6 : 0); } // (how far along car k is; 0: the engine, 1 and 2: the open wagons)
  shown(k) { const c = this.car(k); return c > -TRAIN.out && c < this.path.len + TRAIN.out; }
  update(dt) {
    const m = this.m, T = TRAIN, len = this.path.len;
    this.hit = Math.max(0, this.hit - dt * 4);
    this.carry(dt);
    if (this.state === 'idle') {
      if ((this.t -= dt) > 0 || m.endTimer > 0) return;
      if (!this.clear() && !this.route()) { this.t = 1; return; }
      this.state = 'lay'; this.t = T.lay; this.laid = 0; this.gone = 0;
      m.notice(this.express ? 'THE EXPRESS IS COMING!' : 'TRAIN COMING!', '#ffc83c');
      Sound.count();
    } else if (this.state === 'lay') {
      this.t -= dt; this.laid = Math.min(len, len * (1 - this.t / T.lay) * 1.12);
      if (this.t <= 0) { this.state = 'run'; this.d = -40; this.laid = len; this.cargo(); Sound.tone(740, 0.5, 'triangle', 0.05, 20); Sound.tone(988, 0.5, 'triangle', 0.04, 20); }
    } else {
      const v = this.express ? T.fast : T.speed;
      this.d += v * dt;
      this.gone = Math.max(this.gone, this.car(this.cars - 1) - 40); // (the track folds up behind it)
      for (const b of m.balls) if (this.free(b)) this.push(b); // (one it drives into)
      if (this.gone >= len) { this.state = 'idle'; this.t = rand(...T.every); this.n++; this.route(); }
    }
  }
  free(b) { return !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0) && !(b.frozenT > 0); }
  open() { return this.state === 'run' && !this.load && this.car(1) > 20 && this.car(0) < this.path.len - 130; } // (room aboard, and time left to fire it; one bolt at a time)
  // A car is a box turned along the track. Bolts bounce off its sides, and are shoved along by one moving into them.
  push(b) {
    const T = TRAIN, v = this.express ? T.fast : T.speed;
    for (let k = 0; k < this.cars; k++) {
      if (!this.shown(k)) continue;
      const [x, y, r] = this.at(this.car(k)), c = Math.cos(r), s = Math.sin(r), dx = b.x - x, dy = b.y - y, hl = T.hl[k ? 1 : 0], hw = T.hw;
      if (dx * dx + dy * dy > (hl + hw + b.r) ** 2) continue;
      const u = dx * c + dy * s, w = dy * c - dx * s, cu = clamp(u, -hl, hl), cw = clamp(w, -hw, hw);
      let nu = u - cu, nw = w - cw, d = Math.hypot(nu, nw);
      if (d >= b.r) continue;
      if ((k === 1 || k === 2) && !b.fake && !(b.heavy > 0) && !b.carry && this.open()) { this.board(b, k); return true; }
      if (d < 0.01) { if (hl - Math.abs(u) < hw - Math.abs(w)) { nu = Math.sign(u) || 1; nw = 0; } else { nu = 0; nw = Math.sign(w) || 1; } d = 1; }
      nu /= d; nw /= d;
      const nx = nu * c - nw * s, ny = nu * s + nw * c, bu = cu + nu * (b.r + 0.5), bw = cw + nw * (b.r + 0.5);
      b.x = x + bu * c - bw * s; b.y = y + bu * s + bw * c;
      const vn = (b.vx - c * v) * nx + (b.vy - s * v) * ny; // (as the car sees it: it's moving)
      if (vn < 0) {
        b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; b.curve = null;
        const sp = Math.hypot(b.vx, b.vy), cap = this.m.speedCap(); if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
        this.hit = 1; Sound.wall(sp);
      }
      return true;
    }
    return false;
  }
  collide(b) { if (this.state === 'run' && this.free(b)) this.push(b); }
  cargo() { // it brings a bolt along, fired on the way across (none if the field's full)
    const [x, y, r] = this.at(this.car(1)), b = skyBolt(this.m, x, y, r, 99); if (!b) return;
    Object.assign(b, { grab: { ride: 1, h: 17 }, vx: 0, vy: 0 });
    this.load = { b, k: 1, st: 'ride', t: 0.2, x, y, tx: 0, ty: 0, gx: 0, gy: 0, from: this.path.len * rand(0.38, 0.55) };
  }
  board(b, k) {
    Object.assign(b, { grab: { ride: 1, h: 0 }, vx: 0, vy: 0, owner: -1, fire: false, curve: null, spin: 0, charged: false, glitch: 0, trail: [] });
    this.load = { b, k, st: 'ride', t: 0, x: b.x, y: b.y, tx: 0, ty: 0, gx: 0, gy: 0 };
    this.m.burst(b.x, b.y, '#ffc83c', 14, 180); Sound.fx('land', 0.5);
  }
  carry(dt) { // the bolt aboard: into the wagon, then out of the chimney
    const L = this.load, m = this.m, T = TRAIN; if (!L) return;
    const b = L.b; if (!m.balls.includes(b) || !b.grab) { this.load = null; return; }
    L.t += dt;
    if (L.st === 'ride') {
      const [x, y] = this.at(this.car(L.k)), f = Math.min(1, L.t / 0.18);
      b.x = L.x + (x - L.x) * f; b.y = L.y + (y - L.y) * f; b.grab.h = 17 * f + (L.from ? 0 : 34 * Math.sin(Math.PI * f)); b.rot += dt * 3;
      if ((L.from ? this.car(0) < L.from : L.t < T.ride) && this.car(0) < this.path.len - 40) return; // (at the latest just before the engine's in the tunnel)
      const alive = m.alivePlayers(), p = alive.length ? pick(alive) : null, [cx, cy] = this.chimney();
      [L.gx, L.gy] = p ? toWorld(p.i, rand(CFG.corner + 70, ARENA.S - CFG.corner - 70), 0) : [ARENA.CX, ARENA.CY];
      const a = Math.atan2(L.gy - cy, L.gx - cx), S = ARENA.S / 2 - 150; // (it comes down on the way to that goal, well out in the open)
      L.tx = clamp(cx + Math.cos(a) * T.shot, ARENA.CX - S, ARENA.CX + S); L.ty = clamp(cy + Math.sin(a) * T.shot, ARENA.CY - S, ARENA.CY + S);
      Object.assign(L, { st: 'fly', t: 0, x: cx, y: cy }); this.hit = 1;
      m.burst(cx, cy, '#ffffff', 16, 200); Sound.fx('cannon', 0.7);
      return;
    }
    const f = Math.min(1, L.t / T.fly);
    b.x = L.x + (L.tx - L.x) * f; b.y = L.y + (L.ty - L.y) * f; b.grab.h = 52 * (1 - f) + 320 * f * (1 - f); b.rot += dt * 8;
    if (f < 1) return;
    const a = Math.atan2(L.gy - b.y, L.gx - b.x), sp = Math.min(m.speedCap() * T.launch, CFG.ballSpeed * PACE.launch[m.difficulty] * (1 + m.time / CFG.spawnRamp));
    b.grab = null; b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp; this.load = null;
    m.burst(b.x, b.y, '#ffe9a8', 12, 170); Sound.launch();
  }
  chimney() { const [x, y, r] = this.at(this.car(0)); return [x + Math.cos(r) * 23, y + Math.sin(r) * 23]; }
  draw(ctx, solid) {
    const L = this.load, t = this.m.time;
    if (L && L.st === 'fly') { // where it comes down
      const f = L.t / TRAIN.fly; ctx.strokeStyle = `rgba(255,214,90,${0.5 + 0.5 * f})`; ctx.lineWidth = 5; ctx.setLineDash([12, 9]); ctx.lineDashOffset = -t * 50;
      ctx.beginPath(); ctx.arc(L.tx, L.ty, 15 + 26 * (1 - f), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (!solid || this.state === 'idle') return;
    ctx.fillStyle = '#e2343f';
    if (this.state === 'run') for (let k = 0; k < this.cars; k++) if (this.shown(k)) { const [x, y, r] = this.at(this.car(k)); ctx.save(); ctx.translate(x, y); ctx.rotate(r); ctx.fillRect(-TRAIN.hl[1], -TRAIN.hw, TRAIN.hl[1] * 2, TRAIN.hw * 2); ctx.restore(); }
  }
  build3d(R) {
    const T = TRAIN, own = n => { const o = R.modelPiece('toybox', n); o.scale.multiplyScalar(T.s); return R.rideSurface(o); };
    if (!R.models.toybox) return null;
    const cars = ['TbEngine', 'TbOpen', 'TbOpen', 'TbCar', 'TbCar', 'TbCar'].map(n => { const g = new THREE.Group(); g.add(own(n)); g.visible = false; R.root.add(g); return g; });
    // the track: one draw for all its pieces
    const N = 26, src = R.modelPiece('toybox', 'TbTrack'), track = []; src.scale.multiplyScalar(T.s); src.updateMatrixWorld(true);
    src.traverse(q => { if (!q.isMesh) return; const im = new THREE.InstancedMesh(q.geometry, mat3(/Steel/.test(q.material.name) ? '#8a93a8' : '#8a5230', { roughness: 0.6, metalness: 0 }), N); im.frustumCulled = false; im.receiveShadow = true; im.visible = false; R.root.add(im); track.push({ im, rel: q.matrixWorld.clone() }); });
    const puffs = Array.from({ length: 9 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.puffTexture(), color: '#ffffff', transparent: true, opacity: 0, depthWrite: false })); s.visible = false; R.root.add(s); return { s, t: -9, x: 0, z: 0 }; });
    return { cars, track, N, puffs, pn: 0, pt: 0, o: new THREE.Object3D(), M: new THREE.Matrix4() };
  }
  place3d(R, p) {
    if (!p) return;
    const T = TRAIN, t = this.m.time, on = this.state !== 'idle', len = this.path.len, run = this.state === 'run';
    p.cars.forEach((g, k) => {
      g.visible = run && k < this.cars && this.shown(k); if (!g.visible) return;
      const [x, y, r] = this.at(this.car(k)); at3(g, x, y, 3.5 + 0.7 * Math.abs(Math.sin(this.d * 0.12 + k)));
      g.rotation.y = Math.PI / 2 - r; g.rotation.z = 0.02 * Math.sin(this.d * 0.09 + k * 1.7);
      const sq = k === 0 ? 0.14 * this.hit * Math.sin(this.hit * 9) : 0; g.scale.set(1 + sq, 1 - sq, 1 + sq);
    });
    const step = len / p.N;
    for (const { im } of p.track) im.visible = on;
    if (on) for (let k = 0; k < p.N; k++) {
      const c = (k + 0.5) * step, [x, y, r] = this.at(c), f = clamp((this.laid - c) / 45, 0, 1), g = clamp((this.gone - c) / 40, 0, 1), s = f < 1 ? f * (1 + 0.9 * (1 - f)) : 1 - g * g;
      p.o.position.set(x - ARENA.CX, 0.3 + 26 * Math.sin(Math.PI * f) * (1 - f), y - ARENA.CY); p.o.rotation.set((1 - f) * 0.9, Math.PI / 2 - r, 0, 'YXZ'); p.o.scale.set(Math.max(0.001, s), Math.max(0.001, s), Math.max(0.001, s) * step / (100 * T.s)); p.o.updateMatrix();
      for (const { im, rel } of p.track) { im.setMatrixAt(k, p.M.multiplyMatrices(p.o.matrix, rel)); im.instanceMatrix.needsUpdate = true; }
    }
    if (run && this.shown(0) && this.car(0) > 0 && this.car(0) < len && t > p.pt) { p.pt = t + (this.express ? 0.09 : 0.17); const q = p.puffs[p.pn++ % 9], [x, y] = this.chimney(); Object.assign(q, { t, x: x - ARENA.CX, z: y - ARENA.CY }); }
    for (const q of p.puffs) { const f = (t - q.t) / 0.9; q.s.visible = f >= 0 && f < 1; if (q.s.visible) { q.s.position.set(q.x, 64 + 46 * f, q.z); q.s.scale.setScalar(12 + 30 * f); q.s.material.opacity = 0.7 * (1 - f); } }
    // the crossing lights over the two tunnels in use
    for (const mo of R.mouths) if (mo.lights) { const k = this.m.pillars.indexOf(mo.pl), use = on && (k === this.a || k === this.b), a = Math.sin(t * 11) > 0; mo.lights.forEach((l, j) => { const lit = use && (j === 0) === a; l.lamp.color.set(lit ? '#ffe27a' : '#4a3410'); l.halo.material.opacity = lit ? 1 : 0; }); }
  }
}

// ---------- the Magnet Yard: the two poles ----------
// A red and a blue magnet pole stand left and right of the middle. A bolt takes on the colour of the half of the floor it rolls over (a ring
// round it shows which, bit by bit): its own colour pushes it away, the other pulls it in, so it flies in big curves. Every
// so often the poles shiver and hum (the warning), then flip over and SWAP colours, and all the curves go the other way.
// at: how far from the middle; r: a pole's size; reach: how far it's felt; pull: how hard (it steers, it never speeds a bolt up);
// soak: how fast a bolt takes on the colour (per second); warn / flip: seconds the poles shiver, and take to turn over.
const POLES = { at: 92, r: 20, reach: 270, pull: 1250, soak: 2.4, first: [11, 14], every: [11, 15], warn: 1.6, flip: 0.5 };
class SkyPoles {
  constructor(m) { Object.assign(this, { m, sign: 1, k: 1, state: 'on', t: rand(...POLES.first), hit: [0, 0] }); } // (sign: 1 the red pole's on the left; k: the same, turning)
  intro() { this.m.tip('poles', ARENA.CX, ARENA.CY, 10, 'RED AND BLUE', 'Bolts take the colour of the floor. The same colour pushes them off, the other one pulls!', '#ff8a90', this.m.countdown + 3.5); }
  blocks() { return [[this.px(0), ARENA.CY, 80], [this.px(1), ARENA.CY, 80]]; }
  px(j) { return ARENA.CX + (j ? POLES.at : -POLES.at); }
  colour(j) { return (j ? -1 : 1) * this.k; } // (1 red, -1 blue)
  free(b) { return !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0) && !(b.frozenT > 0); }
  update(dt) {
    const m = this.m, P = POLES;
    for (const j of [0, 1]) this.hit[j] = Math.max(0, this.hit[j] - dt * 4);
    for (const b of m.balls) if (this.free(b)) { const to = b.x < ARENA.CX ? 1 : -1; b.pol = (b.pol || 0) + clamp(to - (b.pol || 0), -P.soak * dt, P.soak * dt); }
    this.t -= dt;
    if (this.state === 'on' && this.t <= 0) { this.state = 'warn'; this.t = P.warn; m.notice('THE POLES ARE SWAPPING!', '#e8dcff'); Sound.fx('charge', 0.9); }
    else if (this.state === 'warn' && this.t <= 0) { this.state = 'flip'; this.t = P.flip; this.sign = -this.sign; Sound.fx('zap', 0.9); for (const j of [0, 1]) { m.rings.push({ x: this.px(j), y: ARENA.CY, r: 14, max: 130, color: '#e8dcff' }); m.burst(this.px(j), ARENA.CY, '#e8dcff', 14, 220); } }
    else if (this.state === 'flip') { this.k = -this.sign + 2 * this.sign * Math.min(1, 1 - this.t / P.flip); if (this.t <= 0) { this.state = 'on'; this.k = this.sign; this.t = rand(...P.every); } }
  }
  floor(b, dt) {
    if (!b.pol) return false;
    let bent = false;
    for (const j of [0, 1]) {
      const dx = this.px(j) - b.x, dy = ARENA.CY - b.y, d = Math.hypot(dx, dy); if (d > POLES.reach || d < 1) continue;
      const f = -b.pol * this.colour(j) * POLES.pull * (1 - d / POLES.reach) * dt / d;
      b.vx += dx * f; b.vy += dy * f; bent = true;
    }
    return bent;
  }
  collide(b) {
    for (const j of [0, 1]) if (this.m.bounceCircle(b, this.px(j), ARENA.CY, POLES.r, 1) !== null) { this.hit[j] = 1; b.pol = this.colour(j) || b.pol; this.m.burst(b.x, b.y, '#e8dcff', 6, 140); Sound.wall(Math.hypot(b.vx, b.vy)); } // (it takes the pole's own colour: off it goes)
  }
  css(v, a) { return v > 0 ? `rgba(255,92,80,${a})` : `rgba(86,170,255,${a})`; }
  draw(ctx, solid) {
    const t = this.m.time, C = ARENA.CY, shiver = this.state === 'warn' ? 0.5 + 0.5 * Math.sin(t * 22) : 0;
    for (const j of [0, 1]) { // rings running in or out: which way it works on the colour of the floor round it
      const x = this.px(j), c = this.colour(j), away = c * (j ? -1 : 1) > 0;
      for (let q = 0; q < 3; q++) { let f = (t * 0.55 + q / 3) % 1; if (!away) f = 1 - f; ctx.strokeStyle = this.css(c, 0.42 * Math.sin(Math.PI * f) * (0.6 + 0.4 * Math.abs(this.k))); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, C, 30 + 62 * f, 0, Math.PI * 2); ctx.stroke(); }
      if (shiver) { ctx.strokeStyle = `rgba(240,230,255,${0.8 * shiver})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, C, 38, 0, Math.PI * 2); ctx.stroke(); }
    }
    for (const b of this.m.balls) { // each bolt's colour, and the pull of the nearer pole on it
      if (!b.pol || !this.free(b)) continue;
      const v = b.pol, a = Math.min(1, Math.abs(v)); ctx.strokeStyle = this.css(v, 0.85 * a); ctx.lineWidth = 3.5;
      for (const q of [0, 1]) { const w = t * 4 + q * Math.PI; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 9, w, w + 1.9); ctx.stroke(); }
      const j = b.x < ARENA.CX ? 0 : 1, x = this.px(j), d = Math.hypot(b.x - x, b.y - C), s = 1 - d / 190; if (s <= 0 || d < 34) continue;
      const pull = v * this.colour(j) < 0; ctx.strokeStyle = pull ? `rgba(255,240,170,${0.75 * s * a})` : `rgba(240,240,255,${0.5 * s * a})`; ctx.lineWidth = 3; ctx.setLineDash([9, 8]); ctx.lineDashOffset = (pull ? 1 : -1) * t * 70;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(x, C); ctx.stroke(); ctx.setLineDash([]);
    }
    if (solid) for (const j of [0, 1]) { ctx.fillStyle = this.css(this.colour(j), 1); ctx.beginPath(); ctx.arc(this.px(j), C, POLES.r, 0, Math.PI * 2); ctx.fill(); }
  }
  build3d(R) {
    if (!R.models.magyard) return null;
    return [0, 1].map(j => {
      const g = new THREE.Group(), ball = new THREE.Group(), own = n => R.rideSurface(R.modelPiece('magyard', n)); g.add(own('MgPole')); ball.add(own('MgPoleBall')); ball.position.y = 22; g.add(ball);
      const halo = R.halo('#ff6a58', 110); halo.position.y = 26; g.add(halo); at3(g, this.px(j), ARENA.CY); R.root.add(g); return { g, ball, halo, r: new THREE.Color('#ff5a48'), b: new THREE.Color('#4aa4ff') };
    });
  }
  place3d(R, parts) {
    if (!parts) return; const t = this.m.time;
    parts.forEach((p, j) => {
      const c = this.colour(j), warn = this.state === 'warn' ? 1 : 0; // (the ball is red on top and blue below: it turns over)
      p.ball.rotation.set((1 - c) * Math.PI / 2 + warn * 0.16 * Math.sin(t * 38 + j), 0, warn * 0.12 * Math.sin(t * 31)); p.ball.position.y = 22 + 2.4 * Math.sin(t * 2 + j * 2) + 7 * Math.sin(Math.PI * (1 - Math.abs(this.k)));
      p.ball.scale.setScalar(1 + 0.14 * this.hit[j]); p.halo.material.color.copy(c > 0 ? p.r : p.b); p.halo.material.opacity = 0.42 + 0.1 * Math.sin(t * 3 + j * 2) + 0.4 * this.hit[j] + warn * 0.35 * Math.abs(Math.sin(t * 19)); p.halo.scale.setScalar(110 + 40 * this.hit[j]);
    });
  }
}

// ---------- the Magnet Yard: the crane's car ----------
// A shadow grows on the floor and the crane's magnet lowers a scrap car there and lets it drop: the bolts under and round it are shoved aside.
// It stands about; bolts bounce off it and every hit dents it. The last one crushes it: it folds up into a cube that rattles, then
// BURSTS and throws new bolts out. If nobody finishes it off, the magnet comes slamming down on it and does it.
// hl / hw: half its length and width; hits: how many it takes; down / drop: seconds coming down, and falling the last bit; rattle: the cube's; stay:
// before the magnet crushes it; bolts: thrown out; shock: how far its landing is felt.
const CAR = { first: [6, 8], every: [7, 10], hl: 47, hw: 21, hits: 3, down: 1.9, drop: 0.28, rattle: 1, stay: 14, stamp: 0.6, bolts: [1, 2, 2], shock: 105, high: 470, hang: 62 };
class SkyCar {
  constructor(m) { Object.assign(this, { m, state: 'away', t: rand(...CAR.first), px: ARENA.CX, py: ARENA.CY, a: 0, hits: 0, jolt: 0, cool: 0, tint: 0, stamped: false }); }
  spot() { // out in the open: clear of the goals, the pillars, the poles and the power-ups
    const m = this.m, S = ARENA.S / 2 - 165;
    for (let n = 0; n < 40; n++) {
      const x = ARENA.CX + rand(-S, S), y = ARENA.CY + rand(-S, S);
      if (m.sky.some(h => h.px && h.blocks && h !== this && h.blocks().some(([a, b]) => Math.hypot(a - x, b - y) < 88)) || m.powerups.some(o => Math.hypot(o.x - x, o.y - y) < 100) || m.pillars.some(p => Math.hypot(p.x - x, p.y - y) < CFG.pillar + 80)) continue;
      this.px = x; this.py = y; this.a = rand(0, Math.PI); return true;
    }
    return false;
  }
  blocks() { return this.state === 'away' ? [] : [[this.px, this.py, 105]]; }
  there() { return this.state === 'sit' || this.state === 'stamp' || this.state === 'cube'; }
  half() { return this.state === 'cube' ? [21, 21] : [CAR.hl, CAR.hw]; }
  free(b) { return !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0) && !(b.frozenT > 0); }
  update(dt) {
    const m = this.m, C = CAR;
    this.jolt = Math.max(0, this.jolt - dt * 3.5); this.cool = Math.max(0, this.cool - dt); this.t -= dt;
    if (this.state === 'away') {
      if (this.t > 0 || m.endTimer > 0) return;
      if (!this.spot()) { this.t = 0.8; return; }
      this.state = 'down'; this.t = C.down; this.hits = 0; this.tint = (this.tint + 1) % 3;
      m.tip('car', this.px, this.py, 10, 'THE CRANE\'S CAR', 'Hit it 3 times and it\'s crushed into a cube, then it bursts and throws out bolts!', '#ffc534');
      Sound.count();
    } else if (this.state === 'down') { if (this.t <= 0) { this.state = 'drop'; this.t = C.drop; } }
    else if (this.state === 'drop') { if (this.t <= 0) this.land(); }
    else if (this.state === 'sit') { if (this.t <= 0) { this.state = 'stamp'; this.t = C.stamp; Sound.count(); } }
    else if (this.state === 'stamp') { if (this.t <= 0) { this.crush(); this.stamped = true; } }
    else if (this.state === 'cube') { if (this.t <= 0) this.burst(); }
  }
  crush() { const m = this.m; this.stamped = false; this.hits = CAR.hits; this.jolt = 1; this.state = 'cube'; this.t = CAR.rattle; Sound.smash(); m.burst(this.px, this.py, '#c8a890', 22, 260); }
  land() {
    const m = this.m; this.state = 'sit'; this.t = CAR.stay; this.jolt = 1;
    for (const b of m.balls) { // the thud rolls the bolts near it away
      if (!this.free(b)) continue; this.bump(b);
      const dx = b.x - this.px, dy = b.y - this.py, d = Math.hypot(dx, dy) || 1; if (d > CAR.shock) continue;
      const sp = Math.max(Math.hypot(b.vx, b.vy), CFG.minSpeed); b.vx = dx / d * sp; b.vy = dy / d * sp; b.curve = null;
    }
    m.burst(this.px, this.py, '#c8a890', 26, 260); m.rings.push({ x: this.px, y: this.py, r: 30, max: CAR.shock + 20, color: '#ffd8a0' }); Sound.fx('land');
  }
  // Push b out of the car (a box turned by a) and bounce it; true if it touched.
  bump(b) {
    return !!turnedBox(b, this.px, this.py, this.a, ...this.half());
  }
  collide(b) {
    if (!this.there() || !this.free(b) || !this.bump(b)) return;
    Sound.wall(Math.hypot(b.vx, b.vy));
    if (this.state !== 'sit' || this.cool > 0) return;
    const m = this.m; this.cool = 0.22; this.hits += b.heavy > 0 ? 2 : 1; this.jolt = 1; m.burst(b.x, b.y, '#ffd890', 14, 220); // (a wrecking ball counts double)
    if (this.hits >= CAR.hits) this.crush(); else Sound.fx('land', 0.7);
  }
  burst() {
    const m = this.m, n = CAR.bolts[m.difficulty], a0 = rand(0, Math.PI * 2);
    for (let k = 0; k < n; k++) { const a = a0 + k * Math.PI * 2 / n, b = skyBolt(m, this.px + Math.cos(a) * 26, this.py + Math.sin(a) * 26, a, 99, 0.75, true); if (b) b.pol = 0; }
    this.state = 'away'; this.t = rand(...CAR.every);
    for (const c of ['#e23c46', '#3a9a98', '#ffc534', '#9aa4b8']) m.burst(this.px, this.py, c, 14, 380);
    m.rings.push({ x: this.px, y: this.py, r: 16, max: 150, color: '#ffd8a0' }); Sound.smash(); Sound.launch();
  }
  draw(ctx, solid) {
    const { px: x, py: y } = this, t = this.m.time, C = CAR;
    if (this.state === 'down' || this.state === 'drop') { // its shadow, and a striped box where it lands
      const f = this.state === 'drop' ? 1 : 1 - this.t / C.down;
      ctx.save(); ctx.translate(x, y); ctx.rotate(this.a); ctx.fillStyle = `rgba(8,4,12,${0.16 + 0.4 * f})`; const k = 1.7 - 0.7 * f; ctx.beginPath(); ctx.ellipse(0, 0, C.hl * k * 1.1, C.hw * k * 1.25, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(255,200,60,${0.55 + 0.35 * Math.sin(t * 12)})`; ctx.lineWidth = 5; ctx.setLineDash([14, 10]); ctx.lineDashOffset = -t * 40; ctx.strokeRect(-C.hl - 9, -C.hw - 9, C.hl * 2 + 18, C.hw * 2 + 18); ctx.setLineDash([]); ctx.restore();
    } else if (this.state === 'cube') { ctx.strokeStyle = `rgba(255,120,60,${0.5 + 0.5 * Math.sin(t * 24)})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, 40, 0, Math.PI * 2); ctx.stroke(); }
    if (solid && this.there()) { const [hl, hw] = this.half(); ctx.save(); ctx.translate(x, y); ctx.rotate(this.a); ctx.fillStyle = '#3a9a98'; ctx.fillRect(-hl, -hw, hl * 2, hw * 2); ctx.restore(); }
  }
  build3d(R) {
    if (!R.models.magyard) return null;
    const own = (n, s) => { const o = R.modelPiece('magyard', n); o.scale.multiplyScalar(s); return R.rideSurface(o); }, root = new THREE.Group(), lift = new THREE.Group();
    const paint = [], cars = ['MgDrop0', 'MgDrop1', 'MgDrop2'].map(n => { const g = new THREE.Group(); g.add(own(n, 0.5)); g.traverse(q => { if (q.isMesh && q.material.name === 'MgPaint') paint.push(q.material); }); root.add(g); return g; }), cube = new THREE.Group(), cb = own('MgCube1', 0.86); cb.position.y = 0; cube.add(cb); root.add(cube);
    lift.add(own('MgLifter', 0.5)); const chain = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 700, 8), mat3('#6a7080', { metalness: 0.3, roughness: 0.5 })); chain.position.y = 348; lift.add(chain); root.add(lift); root.traverse(n => { if (n.isMesh) n.castShadow = true; }); R.root.add(root);
    const smoke = Array.from({ length: 7 }, (_, k) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.puffTexture(), color: '#d4ccd0', transparent: true, opacity: 0, depthWrite: false })); s.visible = false; root.add(s); return { s, k }; });
    return { root, cars, cube, lift, smoke, paint, was: -1 };
  }
  place3d(R, p) {
    if (!p) return; const t = this.m.time, C = CAR, s = this.state; p.root.visible = s !== 'away'; if (!p.root.visible) return;
    at3(p.root, this.px, this.py); p.root.rotation.y = Math.PI / 2 - this.a;
    let h = 0, lh = null;
    if (s === 'down') { const f = 1 - this.t / C.down, e = 1 - (1 - f) ** 2.2; h = C.hang + C.high * (1 - e); lh = h; }
    else if (s === 'drop') { const f = 1 - this.t / C.drop; h = C.hang * (1 - f * f); lh = C.hang + 260 * f * f; }
    else if (s === 'stamp') { const f = 1 - this.t / C.stamp; lh = 420 * (1 - f * f); }
    else if (s === 'cube' && C.rattle - this.t < 0.95 && this.stamped) lh = -6 + 1500 * Math.max(0, C.rattle - this.t - 0.12) ** 1.4; // (the magnet, up again off the cube)
    else if (s === 'sit' && C.stay - this.t < 0.7) lh = C.hang + 260 + 420 * (C.stay - this.t); // (the magnet going up again)
    p.lift.visible = lh !== null; if (lh !== null) { p.lift.position.y = lh + 124; p.lift.rotation.z = 0.05 * Math.sin(t * 2.4); }
    const n = Math.min(2, this.hits), j = this.jolt, car = s !== 'cube'; p.cube.visible = !car; // (n: how battered it is)
    if (p.was !== this.tint) { p.was = this.tint; for (const q of p.paint) q.color.set(['#2f9c98', '#d8343f', '#f0b020'][this.tint]); }
    for (const q of p.smoke) { const f = (t * 0.8 + q.k / 7) % 1; q.s.visible = (n > 1 && car && s !== 'down' && s !== 'drop') || !car; if (q.s.visible) { q.s.position.set(6 * Math.sin(q.k * 2.3), 26 + 62 * f, (car ? 32 : 0) + 6 * Math.cos(q.k * 3.1)); q.s.scale.setScalar(13 + 30 * f); q.s.material.opacity = 0.62 * Math.sin(Math.PI * Math.min(1, f * 1.1)); } }
    p.cars.forEach((g, k) => { g.visible = car && k === n; if (!g.visible) return; const q = 1 - 0.24 * j * Math.max(0, Math.cos(j * 6)); g.scale.set(1 + (1 - q) * 0.3, q, 1); g.position.y = h + 3 * j * Math.abs(Math.sin(j * 9)); g.rotation.set(0, 0, h > 0 ? 0.05 * Math.sin(t * 2.4) : 0); });
    if (!car) { const f = 1 - this.t / C.rattle, e = Math.min(1, f * 5), w = 0.1 + 0.25 * f; p.cube.scale.set(1.9 - 0.9 * e, 0.6 + 0.4 * e + 0.1 * f * Math.sin(t * 50), 1.2 - 0.2 * e); p.cube.position.y = 9 * f * Math.abs(Math.sin(t * 26)); p.cube.rotation.set(w * Math.sin(t * 41) * 0.5, w * Math.sin(t * 33), w * Math.sin(t * 37) * 0.5); }
  }
}

// ---------- the Hall of Mirrors: the waltz ----------
// Two mirrors, a gentleman and a lady, waltz round each other in the middle of the ballroom, wandering a little as they go. Bolts bounce off
// their glass, and each time the glass cracks and KEEPS A REFLECTION of that bolt (a light in it, in the colour of whoever hit it). At the
// third the mirror SHATTERS and the reflections fly out as real bolts, for a while; the empty frame dances on (bolts go through it) until the shards fly
// back and mend it. Now and then the music swells: they swing out wide and whirl round, much faster.
// hl / hw: half a mirror's width and thickness; near / far / wide: how far each is from the middle of the pair (breathing between near and far; wide in a
// whirl); turn / whirl: how fast they go round; roam: how far the pair wanders; crack: how many hits; out: seconds the reflections last; gone / mend:
// seconds the frame's empty, and the shards take to fly back; swell: seconds of a whirl.
const WALTZ = { hl: 30, hw: 5, near: 64, far: 92, wide: 104, turn: 0.72, whirl: 2.5, roam: 30, crack: 3, out: 7, n: [2, 2, 3], gone: 4.5, mend: 0.9, first: [10, 13], every: [10, 14], warn: 1.1, swell: 3.2 };
class SkyWaltz {
  constructor(m) {
    Object.assign(this, { m, px: ARENA.CX, py: ARENA.CY, a: rand(0, 6), r: WALTZ.near, w: WALTZ.turn, state: 'waltz', t: rand(...WALTZ.first), dir: 1,
      pair: [0, 1].map(() => ({ x: 0, y: 0, a: 0, hits: 0, seen: [], broken: 0, cool: 0, jolt: 0, spin: 0 })) });
    this.step(0);
  }
  intro() { this.m.tip('waltz', this.px, this.py, 10, 'THE WALTZ', 'Bolts bounce off the mirrors and leave their reflection in the glass. After 3 it SHATTERS and they fly out!', '#cfe0ff', this.m.countdown + 3.5); }
  blocks() { return [[ARENA.CX, ARENA.CY, 185]]; }
  free(b) { return !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0) && !(b.frozenT > 0); }
  step(dt) { // where the dance has got to
    const W = WALTZ, t = this.m.time, big = this.state === 'swell';
    this.w += ((big ? W.whirl : W.turn) - this.w) * Math.min(1, dt * 2.2); this.a += this.w * this.dir * dt;
    this.r += ((big ? W.wide : (W.near + W.far) / 2 + (W.far - W.near) / 2 * Math.sin(t * 0.9)) - this.r) * Math.min(1, dt * 2.5);
    this.px = ARENA.CX + W.roam * Math.sin(t * 0.23); this.py = ARENA.CY + W.roam * Math.sin(t * 0.31 + 1);
    this.pair.forEach((p, j) => {
      const a = this.a + j * Math.PI; p.spin += this.w * 0.55 * this.dir * dt * (j ? 1 : -1);
      p.x = this.px + Math.cos(a) * this.r; p.y = this.py + Math.sin(a) * this.r; p.a = a + Math.PI / 2 + p.spin; // (a: along the glass)
    });
  }
  update(dt) {
    const m = this.m, W = WALTZ;
    this.t -= dt;
    if (this.state === 'waltz' && this.t <= 0) { this.state = 'warn'; this.t = W.warn; m.notice('THE MUSIC SWELLS!', '#cfe0ff'); Sound.fx('charge', 0.7); }
    else if (this.state === 'warn' && this.t <= 0) { this.state = 'swell'; this.t = W.swell; Sound.fx('boost', 0.7); }
    else if (this.state === 'swell' && this.t <= 0) { this.state = 'waltz'; this.t = rand(...W.every); this.dir = -this.dir; }
    this.step(dt);
    for (const p of this.pair) {
      p.cool = Math.max(0, p.cool - dt); p.jolt = Math.max(0, p.jolt - dt * 3);
      if (p.broken > 0 && (p.broken = Math.max(0, p.broken - dt)) === 0) { p.hits = 0; p.seen = []; p.jolt = 0.6; m.burst(p.x, p.y, '#e8f2ff', 12, 160); Sound.fx('crack', 0.4); }
    }
  }
  collide(b) {
    if (!this.free(b)) return;
    const m = this.m, W = WALTZ;
    for (const p of this.pair) {
      if (p.broken > 0 || Math.hypot(b.x - p.x, b.y - p.y) > W.hl + b.r + 8 || !turnedBox(b, p.x, p.y, p.a, W.hl, W.hw)) continue;
      Sound.wall(Math.hypot(b.vx, b.vy));
      if (p.cool > 0) return;
      p.cool = 0.25; p.jolt = 1; p.hits += b.heavy > 0 ? W.crack : 1; p.seen.push(b.owner); // (a wrecking ball goes straight through the lot)
      m.burst(b.x, b.y, '#e8f2ff', 10, 200);
      if (p.hits >= W.crack) this.shatter(p); else Sound.fx('crack');
      return;
    }
  }
  shatter(p) {
    const m = this.m, W = WALTZ, n = W.n[m.difficulty], sp = m.speedCap() * 0.66;
    p.broken = W.gone + W.mend; p.jolt = 1;
    for (let k = 0; k < n && m.balls.length < SKY_BURST_MAX && !(m.endTimer > 0); k++) { // the reflections: out to both sides of the glass, each still its hitter's
      const a = p.a + (k % 2 ? 1 : -1) * Math.PI / 2 + rand(-0.55, 0.55), o = p.seen[k % p.seen.length], b = m.spawnBall(p.x + Math.cos(a) * 22, p.y + Math.sin(a) * 22, Math.cos(a) * sp, Math.sin(a) * sp, o >= 0 && m.players[o] && m.players[o].alive ? o : -1, true);
      b.temp = W.out; b.ignore = -1;
    }
    m.burst(p.x, p.y, '#ffffff', 30, 380); m.burst(p.x, p.y, '#a9c8ff', 20, 280); m.rings.push({ x: p.x, y: p.y, r: 14, max: 130, color: '#dfeaff' }); Sound.fx('shatter');
  }
  draw(ctx, solid) {
    const t = this.m.time, W = WALTZ, S = this.state, k = S === 'warn' ? 0.5 + 0.5 * Math.sin(t * 16) : S === 'swell' ? 0.7 : 0.22;
    ctx.strokeStyle = `rgba(214,228,255,${0.6 * k})`; ctx.lineWidth = S === 'waltz' ? 2.5 : 5; ctx.setLineDash([4, 16]); ctx.lineDashOffset = -this.a * 70; // the steps of the dance on the floor
    ctx.beginPath(); ctx.arc(this.px, this.py, S === 'warn' ? W.wide : this.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    if (!solid) return;
    for (const p of this.pair) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.globalAlpha = p.broken > 0 ? 0.3 : 1; ctx.fillStyle = '#dfeaff'; ctx.fillRect(-W.hl, -W.hw, W.hl * 2, W.hw * 2); ctx.restore(); }
  }
  build3d(R) {
    if (!R.models.mirrors) return null;
    const N = 16, crack = [1, 2].map(n => R.canvasTex('glasscrack' + n, 256, 384, (g, w, h) => { // cracks running out from where it was hit
      g.clearRect(0, 0, w, h); const rnd = R.seeded(40 + n * 7);
      for (let q = 0; q < n; q++) { const cx = w * (q ? 0.68 : 0.36), cy = h * (q ? 0.64 : 0.36); for (let k = 0; k < 11; k++) { let a = k / 11 * 6.283 + rnd() * 0.4, x = cx, y = cy; for (const [c, lw, off] of [['rgba(16,22,44,0.8)', 8, 3], ['rgba(255,255,255,1)', 4.5, 0]]) { const s = R.seeded(k * 13 + q * 97 + n); let ax = a, px = cx + off, py = cy + off; g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(px, py); for (let e = 0; e < 7; e++) { ax += (s() - 0.5) * 0.7; px += Math.cos(ax) * 22; py += Math.sin(ax) * 22; g.lineTo(px, py); } g.stroke(); } }
        g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3.5; for (const r of [16, 34]) { g.beginPath(); for (let k = 0; k <= 11; k++) g.lineTo(cx + Math.cos(k / 11 * 6.283) * r * (0.8 + 0.4 * rnd()), cy + Math.sin(k / 11 * 6.283) * r * (0.8 + 0.4 * rnd())); g.stroke(); } }
    }));
    const shine = (R.mirrorMat || new THREE.MeshBasicMaterial({ color: '#dfeaff', side: THREE.DoubleSide })).clone(); if (shine.envMap) shine.color.setRGB(2.1, 2.3, 2.75); shine.userData = {}; // (brighter than the ones on the walls: it's a dark floor)
    const glassOf = o => { const L = []; o.traverse(q => { if (q.isMesh && q.material.name === 'MhGlass') { q.material = shine; L.push(q); } }); return L; };
    R.dancers = [];
    return this.pair.map((_, j) => {
      const g = new THREE.Group(), body = new THREE.Group(), o = R.rideSurface(R.modelPiece('mirrors', j ? 'MhLady' : 'MhGent')); body.add(o); g.add(body); R.root.add(g); R.dancers.push(g);
      const H = 74, cracks = [-1, 1].map(s => { const q = new THREE.Mesh(new THREE.PlaneGeometry(50, 78), new THREE.MeshBasicMaterial({ map: crack[0], transparent: true, depthWrite: false })); q.position.set(0, H, s * 3.2); q.rotation.y = s < 0 ? Math.PI : 0; q.visible = false; body.add(q); return q; });
      const seen = [0, 1, 2].flatMap(k => [-1, 1].map(s => { const q = new THREE.Mesh(new THREE.CircleGeometry(6.5, 22), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false })); q.position.set(s * (k % 2 ? 11 : -10), H + [16, -2, -19][k], s * 2.9); q.rotation.y = s < 0 ? Math.PI : 0; q.visible = false; body.add(q); return { q, k }; }));
      const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-7, -8, 0, 8, -5, 0, 1, 10, 0], 3)); tri.computeVertexNormals();
      const shards = new THREE.InstancedMesh(tri, shine, N); shards.userData.ownGeo = true; shards.frustumCulled = false; shards.visible = false; body.add(shards);
      return { g, body, glass: glassOf(o), cracks, crack, seen, shards, N, H, o: new THREE.Object3D() };
    });
  }
  place3d(R, parts) {
    if (!parts) return; const t = this.m.time, W = WALTZ;
    parts.forEach((P, j) => {
      const p = this.pair[j], whole = p.broken <= 0, lean = 0.05 + 0.035 * this.w;
      at3(P.g, p.x, p.y, 2.5 * Math.abs(Math.sin(t * 4.7 + j * 1.57))); P.g.rotation.y = -p.a; // (one, two, three; one, two, three)
      P.body.rotation.set(lean * Math.sin(t * 2.35 + j) + 0.16 * p.jolt * Math.sin(p.jolt * 11), 0, lean * Math.cos(t * 2.35 + j * 2));
      for (const q of P.glass) q.visible = whole;
      for (const q of P.cracks) { q.visible = whole && p.hits > 0; if (q.visible) q.material.map = P.crack[Math.min(2, p.hits) - 1]; }
      for (const { q, k } of P.seen) { q.visible = whole && k < p.seen.length; if (!q.visible) continue; const c = this.m.players[p.seen[k]]; q.material.color.set(c ? c.char.color : '#ffffff'); q.scale.setScalar(1 + 0.12 * Math.sin(t * 6 + k * 2)); }
      const gone = W.gone + W.mend - p.broken, back = p.broken < W.mend ? 1 - p.broken / W.mend : 0; P.shards.visible = !whole && (gone < 1.3 || back > 0); if (!P.shards.visible) return;
      for (let k = 0; k < P.N; k++) { // the pieces: flung out and falling, or flying back into the frame
        const u = hash(k * 3 + j * 50), v = hash(k * 7 + 11 + j * 50), w = hash(k * 11 + 5 + j * 50), x0 = (u - 0.5) * 42, y0 = P.H + (v - 0.5) * 62, sd = w > 0.5 ? 1 : -1, O = P.o;
        const e = back > 0 ? (1 - back) ** 2 : gone, vx = x0 * 3 + (u - 0.5) * 60, vz = sd * (70 + 150 * w);
        if (back > 0) O.position.set(x0 + vx * 0.9 * e, y0 + 40 * Math.sin(Math.PI * back) - 40 * e, vz * 0.8 * e); else O.position.set(x0 + vx * e, Math.max(1.5, y0 + 90 * v * e - 330 * e * e), vz * e);
        O.rotation.set(e * (5 + 9 * u), e * (4 + 8 * v), e * 6 * w); O.scale.setScalar((0.75 + 0.6 * w) * (back > 0 ? Math.min(1, back * 4) : Math.min(1, (1.3 - gone) * 4))); O.updateMatrix(); P.shards.setMatrixAt(k, O.matrix);
      }
      P.shards.instanceMatrix.needsUpdate = true;
    });
  }
}

// ---------- the Clockwork Forest: the great clock ----------
// The brass clock in the floor works. Its hands lie flat on the face; then they shiver and glow (the warning), stand up and TICK round, a jump
// at a time, steady enough to time your shots by: a hand that catches a bolt mid-jump bats it away, one that's still is a wall to
// bounce off. After a while it STRIKES: the hands whip round and round while a cuckoo pops up out of the middle three times, and on its last
// cuckoo it spits out a new bolt. Then the hands lie down again.
// len: the hands' length (minute, hour); hw: half their width; hub: the boss in the middle; step: how far each jumps per tick (radians); beat: seconds
// between ticks; jump: how much of that the jump takes; strike: seconds it lasts; turns: how many times round the minute hand goes in it.
const CLOCK = { len: [134, 90], hw: [6, 7], hub: 18, step: [Math.PI / 6, Math.PI / 24], beat: 0.8, jump: 0.17, first: [3, 5], warn: 1.1, rise: 0.5, tick: [12, 15], chime: 1.2, strike: 2.7, turns: 3, down: 0.5, flat: [4, 6] };
class SkyClock {
  constructor(m) { Object.assign(this, { m, x: ARENA.CX, y: ARENA.CY, clear: 178, state: 'flat', t: rand(...CLOCK.first), k: 0, a: [-Math.PI / 2, Math.PI / 6], w: [0, 0], beat: 0, n: 0, base: [0, 0], hit: [0, 0], bird: 0, pops: 0 }); }
  intro() { this.m.tip('clock', this.x, this.y, 10, 'THE GREAT CLOCK', 'Its hands stand up and tick round, batting bolts away. When it strikes they whirl, and the cuckoo brings a new bolt!', '#ffc458', this.m.countdown + 3.5); }
  free(b) { return !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0) && !(b.frozenT > 0); }
  update(dt) {
    const m = this.m, C = CLOCK, S = this.state, was = [...this.a];
    for (const j of [0, 1]) this.hit[j] = Math.max(0, this.hit[j] - dt * 4);
    this.bird = Math.max(0, this.bird - dt); this.t -= dt;
    if (S === 'flat') { if (this.t <= 0) { this.state = 'warn'; this.t = C.warn; m.notice('THE CLOCK WAKES!', '#ffc458'); Sound.fx('charge', 0.6); } }
    else if (S === 'warn') { if (this.t <= 0) { this.state = 'rise'; this.t = C.rise; Sound.fx('boost', 0.5); } }
    else if (S === 'rise') { this.k = 1 - Math.max(0, this.t) / C.rise; if (this.t <= 0) { this.state = 'tick'; this.k = 1; this.t = rand(...C.tick); this.beat = C.beat; } }
    else if (S === 'tick' || S === 'chime') {
      if ((this.beat -= dt) <= 0) { this.beat += C.beat; this.base = [...this.a]; this.n++; Sound.tone(this.n % 2 ? 1250 : 940, 0.035, 'triangle', 0.035); }
      const f = Math.min(1, (C.beat - this.beat) / C.jump), e = f * f * (3 - 2 * f); // (a jump, then still till the next tick)
      if (this.n) for (const j of [0, 1]) this.a[j] = this.base[j] + C.step[j] * e;
      if (this.t <= 0 && S === 'tick') { this.state = 'chime'; this.t = C.chime; m.notice('IT STRIKES!', '#ffc458'); Sound.count(); }
      else if (this.t <= 0 && f >= 1) { this.state = 'strike'; this.t = C.strike; this.pops = 0; this.base = [...this.a]; }
    } else if (S === 'strike') {
      const f = 1 - Math.max(0, this.t) / C.strike, e = f * f * (3 - 2 * f); // (faster and faster, then slowing)
      this.a[0] = this.base[0] + e * C.turns * Math.PI * 2; this.a[1] = this.base[1] + e * Math.PI * 2;
      if (this.pops < 3 && f > 0.12 + this.pops * 0.3) { this.pops++; this.bird = 0.72; Sound.tone(784, 0.13, 'sine', 0.07); m.rings.push({ x: this.x, y: this.y, r: 14, max: 120, color: '#ffe0a0' }); if (this.pops === 3) this.spit(); }
      if (this.t <= 0) { this.state = 'down'; this.t = C.down; }
    } else if (S === 'down') { this.k = Math.max(0, this.t / C.down); if (this.t <= 0) { this.state = 'flat'; this.k = 0; this.n = 0; this.a = this.a.map(v => v % (Math.PI * 2)); this.t = rand(...C.flat); } }
    this.w = this.a.map((v, j) => dt > 0 && Math.abs(v - was[j]) < 1 ? (v - was[j]) / dt : 0);
    if (this.up()) for (const b of m.balls) if (this.free(b)) this.bat(b);
  }
  up() { return this.k > 0.5; }
  spit() { // the cuckoo's bolt: out between the hands
    const m = this.m, a = rand(0, Math.PI * 2), b = skyBolt(m, this.x + Math.cos(a) * 32, this.y + Math.sin(a) * 32, a, 99); if (!b) return;
    m.burst(b.x, b.y, '#ffc458', 14, 200); Sound.launch();
  }
  bat(b) {
    const C = CLOCK, m = this.m, dx = b.x - this.x, dy = b.y - this.y, d = Math.hypot(dx, dy); if (d > C.len[0] + b.r + 4) return;
    let n = 0;
    for (const j of [0, 1]) {
      const a = this.a[j], hl = C.len[j] / 2, sx = -this.w[j] * dy, sy = this.w[j] * dx; // (how fast the hand moves where the bolt is)
      b.vx -= sx; b.vy -= sy; const touched = turnedBox(b, this.x + Math.cos(a) * hl, this.y + Math.sin(a) * hl, a, hl, C.hw[j]); b.vx += sx; b.vy += sy;
      if (!touched) continue; n++;
      if (Math.abs(this.w[j]) > 0.5) this.hit[j] = 1;
    }
    if (n > 1) { const r = Math.max(d, 1), v = Math.max(Math.hypot(b.vx, b.vy), CFG.minSpeed); b.vx = dx / r * v; b.vy = dy / r * v; b.x += dx / r * 6; b.y += dy / r * 6; } // (caught between the two: squeezed out, away from the middle)
    if (n) { const v = Math.hypot(b.vx, b.vy), cap = m.speedCap(); if (v > cap) { b.vx *= cap / v; b.vy *= cap / v; } Sound.wall(v); }
  }
  collide(b) {
    if (!this.up() || !this.free(b)) return;
    if (this.m.bounceCircle(b, this.x, this.y, CLOCK.hub, 1) !== null) Sound.wall(Math.hypot(b.vx, b.vy));
    this.bat(b);
  }
  glow() { const t = this.m.time; return this.state === 'warn' ? 0.5 + 0.5 * Math.sin(t * 14) : this.state === 'chime' ? 0.5 + 0.5 * Math.sin(t * 20) : this.state === 'strike' ? 0.8 : 0; }
  draw(ctx, solid) {
    const { x, y } = this, C = CLOCK, g = this.glow();
    if (g > 0.02) { ctx.strokeStyle = `rgba(255,206,110,${0.8 * g})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, C.len[0] + 12, 0, Math.PI * 2); ctx.stroke(); }
    if (this.state === 'tick' && this.n) { // where the minute hand jumps next: that slice of the face lights up as the tick nears
      const f = clamp(1 - this.beat / (C.beat - C.jump), 0, 1), a = this.a[0]; ctx.fillStyle = `rgba(255,206,110,${0.2 * f})`; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, C.len[0], a, a + C.step[0]); ctx.closePath(); ctx.fill();
    }
    if (!solid) return;
    for (const j of [0, 1]) { ctx.strokeStyle = this.up() ? '#ffc458' : '#a87a3a'; ctx.lineWidth = C.hw[j] * 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(this.a[j]) * C.len[j], y + Math.sin(this.a[j]) * C.len[j]); ctx.stroke(); }
    ctx.fillStyle = '#ffc458'; ctx.beginPath(); ctx.arc(x, y, C.hub, 0, Math.PI * 2); ctx.fill();
  }
  build3d(R) {
    if (!R.models.clockwood) return null;
    const own = n => R.rideSurface(R.modelPiece('clockwood', n)), g = new THREE.Group(); at3(g, this.x, this.y); R.root.add(g);
    const hands = ['CkBigM', 'CkBigH'].map(n => { const h = new THREE.Group(), o = own(n), mats = []; o.traverse(q => { if (q.isMesh) { q.castShadow = true; if (q.material.name === 'CkBrass' || q.material.name === 'CkCoral') { q.material = q.material.clone(); q.material.emissive = new THREE.Color('#ff9a20'); q.material.emissiveIntensity = 0; mats.push(q.material); } } }); h.add(o); g.add(h); return { h, mats }; });
    const hub = own('CkHub'); g.add(hub); const pop = new THREE.Group(), bird = R.modelPiece('clockwood', 'CkCuckoo'), cap = own('CkHubCap'), spring = own('CkSpring'); pop.add(bird, cap); g.add(pop, spring);
    const halo = R.halo('#ffb84a', 260); halo.position.y = 40; g.add(halo);
    return { g, hands, hub, pop, bird, cap, spring, halo };
  }
  place3d(R, p) {
    if (!p) return; const t = this.m.time, k = this.k, e = k * k * (3 - 2 * k), gl = this.glow();
    p.hands.forEach((h, j) => {
      h.h.position.y = -15 + 17 * e + (j ? 0 : 1.5) + (this.state === 'warn' ? 1.6 * Math.abs(Math.sin(t * 24 + j)) : 0);
      const wob = this.state === 'tick' || this.state === 'chime' ? 0.035 * Math.exp(-7 * (CLOCK.beat - this.beat - CLOCK.jump)) * Math.sin(60 * (CLOCK.beat - this.beat)) * (CLOCK.beat - this.beat > CLOCK.jump ? 1 : 0) : 0; // (it quivers as it stops)
      h.h.rotation.y = Math.PI / 2 - (this.a[j] + wob); for (const m of h.mats) m.emissiveIntensity = 0.55 * gl + 0.5 * this.hit[j];
    });
    p.hub.position.y = -12 + 12 * e;
    const u = this.bird > 0 ? 1 - this.bird / 0.72 : 1, up = this.bird > 0 ? Math.min(1, u * 6) * (u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1) + 0.18 * Math.sin(u * 26) * Math.exp(-u * 5) : 0;
    p.pop.position.y = p.hub.position.y + 28 + 46 * up; p.bird.visible = up > 0.03; p.bird.position.y = -30; p.cap.position.set(0, -44 * up, -19 * Math.min(1, up * 2)); p.cap.rotation.x = -1.75 * Math.min(1, up * 2); // (the lid flips open behind it)
    p.pop.rotation.y = 0.25 * Math.sin(t * 3); p.bird.rotation.x = 0.3 * Math.sin(u * 20) * (up > 0.2 ? 1 : 0);
    p.spring.visible = up > 0.03; p.spring.position.y = p.hub.position.y + 16; p.spring.scale.y = 100 * Math.max(0.01, 0.5 * up);
    p.halo.material.opacity = 0.55 * gl; p.halo.scale.setScalar(240 + 90 * gl);
  }
}

// ---------- the home arenas' second pieces: each plays out away from the middle, between the goals and the centrepiece ----------
const skyFree = b => !b.held && !b.grab && b.scoring === -1 && !(b.inWell > 0) && !(b.frozenT > 0);

// ---------- Blossom Castle: the petal stream ----------
// Now and then a wind gets up out of one corner (a pink ribbon shows on the floor where it will blow: the warning) and a stream of petals
// flows past one goal and curls in toward the next. A bolt that gets into it is swept along with the petals and let go at the end of it.
// It only steers, it never speeds a bolt up. w: half its width; turn: how hard it steers (radians/s).
const STREAM = { first: [8, 11], every: [5, 8], warn: 1.5, blow: [7, 9], fade: 0.9, w: 46, turn: 8.5, n: 120, tall: 40 };
const streamPaths = [];
function streamPath(q) { // q: 0-7, the corner it starts from and which way round it goes: [x, y, direction] in 48 steps
  if (streamPaths[q]) return streamPaths[q];
  const P = [[-287, -287], [-150, -190], [110, -290], [235, -85]], a = (q >> 1) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), out = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, u = 1 - t, f = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; let x = 0, y = 0; P.forEach((p, k) => { x += f[k] * p[0]; y += f[k] * p[1]; });
    if (q & 1) [x, y] = [y, x]; // (the other way round)
    out.push([ARENA.CX + x * c - y * s, ARENA.CY + x * s + y * c, 0]);
  }
  out.forEach((p, i) => { const A = out[Math.max(0, i - 1)], B = out[Math.min(48, i + 1)]; p[2] = Math.atan2(B[1] - A[1], B[0] - A[0]); });
  return streamPaths[q] = out;
}
class SkyStream {
  constructor(m) { Object.assign(this, { m, state: 'calm', t: rand(...STREAM.first), q: Math.floor(rand(0, 8)), k: 0 }); }
  get path() { return streamPath(this.q); }
  update(dt) {
    const m = this.m, T = STREAM, S = this.state; this.t -= dt;
    if (S === 'calm') {
      if (this.t > 0 || m.endTimer > 0) return;
      this.q = (this.q + 1 + Math.floor(rand(0, 7))) % 8; this.state = 'warn'; this.t = T.warn; const p = this.path[24];
      m.tip('stream', p[0], p[1], 10, 'PETAL STREAM', 'Bolts that get into it are swept along with the petals, toward the next goal.', '#ff8fc0'); Sound.fx('boost', 0.5);
    } else if (S === 'warn') { this.k = 0.3 * (1 - this.t / T.warn); if (this.t <= 0) { this.state = 'blow'; this.t = rand(...T.blow); } }
    else if (S === 'blow') { this.k = Math.min(1, this.k + dt * 2); if (this.t <= 0) { this.state = 'fade'; this.t = T.fade; } }
    else { this.k = Math.max(0, this.t / T.fade); if (this.t <= 0) { this.state = 'calm'; this.k = 0; this.t = rand(...T.every); } }
  }
  floor(b, dt) {
    if (this.state !== 'blow' || !skyFree(b) || this.m.sky.some(h => h instanceof SkyLove && h.state === 'tied' && (h.a === b || h.b === b))) return false; // (two in love go their own way)
    const P = this.path; let best = 1e9, j = 0; for (let i = 0; i <= 48; i++) { const d = (P[i][0] - b.x) ** 2 + (P[i][1] - b.y) ** 2; if (d < best) { best = d; j = i; } }
    const d = Math.sqrt(best), T = STREAM; if (d > T.w || j < 2 || j > 45) return false;
    const [x, y, r] = P[j], off = (b.x - x) * -Math.sin(r) + (b.y - y) * Math.cos(r), to = r - clamp(off / T.w, -1, 1) * 0.7; // (along it, and in toward its middle)
    const a = Math.atan2(b.vy, b.vx), e = Math.atan2(Math.sin(to - a), Math.cos(to - a)), g = T.turn * this.k * Math.min(1, (T.w - d) / 14 + 0.25) * dt, na = a + clamp(e, -g, g), v = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(na) * v; b.vy = Math.sin(na) * v; b.curve = null; b.spin = 0;
    return true;
  }
  draw(ctx) {
    if (this.k <= 0.01) return; const P = this.path, t = this.m.time, k = this.k, warn = this.state === 'warn', w = STREAM.w;
    const line = off => { ctx.beginPath(); P.forEach(([x, y, r], i) => { const o = off * Math.min(1, 0.45 + i / 12), X = x - Math.sin(r) * o, Y = y + Math.cos(r) * o; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.stroke(); };
    ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(255,120,180,${warn ? 0.16 + 0.12 * Math.sin(t * 12) : 0.2 * k})`; ctx.lineWidth = w * 1.7; line(0);
    ctx.setLineDash([46, 60]); ctx.lineWidth = 4;
    for (let j = -2; j <= 2; j++) { ctx.lineDashOffset = -t * (230 + 30 * Math.abs(j)) + j * 37; ctx.strokeStyle = `rgba(255,${j % 2 ? 236 : 190},${j % 2 ? 246 : 222},${(warn ? 0.6 : 0.75) * Math.max(0.4, k)})`; line(j * w * 0.38); }
    ctx.setLineDash([]); ctx.lineCap = 'butt';
  }
  build3d(R) { // the petals: one draw for all of them
    const n = STREAM.n, V = [], I = []; for (let i = 0; i <= 4; i++) for (let j = -1; j <= 1; j++) { const f = i / 4, w = 3.6 * Math.sin(Math.PI * Math.min(0.97, 0.08 + f * 0.86)) ** 0.7; V.push(j * w, 1.6 * j * j + 2.2 * (f - 0.5) ** 2 * 4, (f - 0.5) * 10 - (i === 4 && !j ? 1.6 : 0)); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j; I.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I); g.computeVertexNormals();
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, side: THREE.DoubleSide, emissive: '#ff5f9c', emissiveIntensity: 0.22 }), n); im.userData.ownGeo = true; im.frustumCulled = false; im.castShadow = true;
    const C = ['#ff5c9e', '#ff8fbf', '#ffe2ee', '#f23f86'].map(c => new THREE.Color(c)); for (let k = 0; k < n; k++) im.setColorAt(k, C[k % 4]);
    im.visible = false; R.root.add(im); return { im, o: new THREE.Object3D() };
  }
  place3d(R, p) {
    const on = this.k > 0.01; p.im.visible = on; if (!on) return; const P = this.path, t = this.m.time, T = STREAM, O = p.o;
    for (let k = 0; k < T.n; k++) {
      const u = hash(k * 3 + 1), v = hash(k * 7 + 2), w = hash(k * 11 + 3), f = (u + t * (0.3 + 0.13 * v)) % 1, q = f * 48, i = Math.min(47, Math.floor(q)), e = q - i, A = P[i], B = P[i + 1], r = A[2];
      const tw = t * (2.2 + 2 * w) + u * 40, wide = T.w * (0.45 + 0.55 * Math.min(1, f * 4)) * (0.35 + 0.65 * v), off = Math.sin(tw) * wide, x = A[0] + (B[0] - A[0]) * e - Math.sin(r) * off, y = A[1] + (B[1] - A[1]) * e + Math.cos(r) * off;
      at3(O, x, y, 5 + T.tall * Math.sin(Math.PI * Math.min(1, 0.12 + f)) * (0.25 + 0.75 * w) * (0.6 + 0.4 * Math.cos(tw)));
      O.rotation.set(t * (3 + 3 * v) + u * 9, -r + Math.PI / 2 + Math.sin(tw), t * (2 + 3 * w) + v * 9);
      O.scale.setScalar(k / T.n < this.k ? (1.25 + 0.85 * w) * Math.min(1, f * 9, (1 - f) * 7) * Math.min(1, this.k * 2.5) : 0.0001); O.updateMatrix(); p.im.setMatrixAt(k, O.matrix);
    }
    p.im.instanceMatrix.needsUpdate = true;
  }
}

// ---------- the Giant Toy Box: the dominoes ----------
// A curved row of dominoes pops up, one after another, in front of one of the corner drums the train isn't using. They're light: a bolt goes right through,
// but the first one it touches topples, and the next, and the next... and the golden one at the end slaps the floor and kicks out a new bolt at somebody's goal,
// in the name of whoever started it (if there's room on the field). Left alone long enough they topple by themselves. Then they fold away and the row comes back in another corner.
// r: how far from the middle; gap: radians from one to the next; hl / hw: half a domino's width and thickness; next: how far over one is when it hits the next.
const DOMINO = { n: 11, r: 212, gap: 0.128, hl: 15, hw: 4.5, first: [6, 8], every: [4, 7], set: 1.5, stand: [13, 16], next: 0.5, lie: 1.3, fold: 0.5 };
class SkyDominoes {
  constructor(m) { Object.assign(this, { m, state: 'away', t: rand(...DOMINO.first), c: Math.floor(rand(0, 4)), by: -1, row: Array.from({ length: DOMINO.n }, () => ({ s: 0, a: 0, w: 0, d: 0 })) }); }
  at(k, c = this.c) { const a = Math.PI / 4 + c * Math.PI / 2 + (k - (DOMINO.n - 1) / 2) * DOMINO.gap; return [ARENA.CX + Math.cos(a) * DOMINO.r, ARENA.CY + Math.sin(a) * DOMINO.r, a]; }
  near(x, y, d) { return this.state !== 'away' && this.row.some((_, k) => { const p = this.at(k); return Math.hypot(p[0] - x, p[1] - y) < d; }); } // (see SkyTrain.clear: the line never runs through them)
  blocks() { return this.state === 'away' ? [] : [0, 2, 5, 8, 10].map(k => { const p = this.at(k); return [p[0], p[1], 72]; }); }
  spot() {
    const m = this.m, train = m.sky.find(h => h instanceof SkyTrain), P = train ? train.path : [];
    for (const c of shuffle([0, 1, 2, 3].filter(c => c !== this.c))) {
      const L = this.row.map((_, k) => this.at(k, c));
      if (L.some(p => m.powerups.some(o => Math.hypot(o.x - p[0], o.y - p[1]) < 56)) || P.some((q, i) => i % 4 === 0 && L.some(p => Math.hypot(q[0] - p[0], q[1] - p[1]) < 48))) continue;
      this.c = c; return true;
    }
    return false;
  }
  tip(k, d, by = -1) { // topple number k, toward d
    const o = this.row[k]; if (!o || o.d || o.s < 0.9) return false;
    o.d = d; o.w = 2.2; if (by >= 0) this.by = by; Sound.tone(620 + 60 * ((k * 3) % 11), 0.05, 'triangle', 0.045); return true;
  }
  slap(k, d) { // the last one is down
    const m = this.m, [x, y, a] = this.at(k), px = x - Math.sin(a) * d * 30, py = y + Math.cos(a) * d * 30, alive = m.alivePlayers(), rivals = alive.filter(p => p.k !== this.by), p = rivals.length ? pick(rivals) : null;
    const [gx, gy] = p ? toWorld(p.i, rand(CFG.corner + 60, ARENA.S - CFG.corner - 60), 0) : [ARENA.CX, ARENA.CY], b = skyBolt(m, px, py, Math.atan2(gy - py, gx - px), 99, 0.75);
    m.burst(px, py, '#ffd24a', 20, 260); m.rings.push({ x: px, y: py, r: 10, max: 90, color: '#ffe08a' }); Sound.fx('land', 0.7);
    if (b) { const q = m.players.find(o => o.k === this.by); if (q && q.alive) b.owner = q.k; Sound.launch(); }
  }
  update(dt) {
    const m = this.m, D = DOMINO, S = this.state; this.t -= dt;
    if (S === 'away') {
      if (this.t > 0 || m.endTimer > 0) return; if (!this.spot()) { this.t = 0.8; return; }
      this.state = 'set'; this.t = D.set; this.by = -1; this.row.forEach(o => Object.assign(o, { s: 0, a: 0, w: 0, d: 0 })); const p = this.at(5);
      m.tip('domino', p[0], p[1], 10, 'DOMINOES', 'Touch one and the whole row topples. The last one kicks out a new bolt!', '#ffc83c'); return;
    }
    if (S === 'set' || S === 'stand') this.row.forEach((o, k) => { const was = o.s; if (o.s < 1) { o.s = clamp((D.set - (S === 'set' ? this.t : 0) - k * 0.1) / 0.3, o.s, 1); if (o.s >= 1 && was < 1) Sound.tone(420 + k * 45, 0.03, 'triangle', 0.03); } });
    this.row.forEach((o, k) => { // falling
      if (!o.d) return; const n = this.row[k + o.d], end = !n, meet = n && n.d === -o.d, top = end ? Math.PI / 2 : meet ? 0.62 : 1.26; if (o.a >= top) return;
      const was = o.a; o.w += 34 * (0.25 + Math.sin(o.a)) * dt; o.a = Math.min(top, o.a + o.w * dt);
      if (was < D.next && o.a >= D.next && n) this.tip(k + o.d, o.d);
      if (end && o.a >= top) this.slap(k, o.d);
    });
    if (S === 'set') { if (this.t <= 0) { this.state = 'stand'; this.t = rand(...D.stand); } }
    else if (S === 'stand') {
      const moving = this.row.some((o, k) => o.d && o.a < 0.6);
      if (this.row.every(o => o.d) && !moving) { this.state = 'lie'; this.t = D.lie; }
      else if (this.t <= 0 && !moving) { const k = this.row.findIndex(o => !o.d); this.tip(k, 1); }
    } else if (S === 'lie') { if (this.t <= 0) { this.state = 'fold'; this.t = D.fold; } }
    else if (S === 'fold') { const s = Math.max(0, this.t / D.fold); for (const o of this.row) o.s = s; if (this.t <= 0) { this.state = 'away'; this.t = rand(...D.every); } }
  }
  collide(b) {
    if ((this.state !== 'stand' && this.state !== 'set') || !skyFree(b) || b.fake) return; const D = DOMINO, dx = b.x - ARENA.CX, dy = b.y - ARENA.CY; if (Math.abs(Math.hypot(dx, dy) - D.r) > D.hl + b.r) return;
    for (let k = 0; k < D.n; k++) {
      const o = this.row[k]; if (o.d || o.s < 0.9) continue; const [x, y, a] = this.at(k), ex = b.x - x, ey = b.y - y, u = ex * Math.cos(a) + ey * Math.sin(a), w = ey * Math.cos(a) - ex * Math.sin(a);
      if (Math.hypot(u - clamp(u, -D.hl, D.hl), w - clamp(w, -D.hw, D.hw)) >= b.r) continue;
      const vt = b.vy * Math.cos(a) - b.vx * Math.sin(a); this.tip(k, Math.abs(vt) > 60 ? Math.sign(vt) : w > 0 ? -1 : 1, b.owner); this.m.burst(x, y, '#ffffff', 6, 120); return;
    }
  }
  draw(ctx, solid) {
    if (this.state === 'away') return; const t = this.m.time, [x0, y0, a0] = this.at(0), a1 = this.at(DOMINO.n - 1)[2], warn = this.state === 'set' || (this.state === 'stand' && this.t < 1.5);
    ctx.strokeStyle = `rgba(255,200,60,${warn ? 0.4 + 0.25 * Math.sin(t * 14) : 0.2})`; ctx.lineWidth = 34; ctx.beginPath(); ctx.arc(ARENA.CX, ARENA.CY, DOMINO.r, a0 - 0.05, a1 + 0.05); ctx.stroke();
    if (solid) this.row.forEach((o, k) => { const [x, y, a] = this.at(k); ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.globalAlpha = o.s * (o.d ? 0.4 : 1); ctx.fillStyle = k % 10 ? '#d8303e' : '#ffc62e'; ctx.fillRect(-DOMINO.hl, -DOMINO.hw, DOMINO.hl * 2, DOMINO.hw * 2); ctx.restore(); });
  }
  build3d(R) {
    if (!R.models.toybox) return null;
    return this.row.map((_, k) => { const g = new THREE.Group(), lean = new THREE.Group(), o = R.rideSurface(R.modelPiece('toybox', k % 10 ? 'TbDomino' + (k * 2) % 5 : 'TbDominoG')); o.traverse(q => { if (q.isMesh) q.castShadow = true; }); lean.add(o); g.add(lean); g.visible = false; R.root.add(g); return { g, lean, o }; });
  }
  place3d(R, p) {
    if (!p) return; const t = this.m.time, D = DOMINO, near = this.state === 'stand' && this.t < 1.5;
    p.forEach((q, k) => {
      const o = this.row[k]; q.g.visible = this.state !== 'away' && o.s > 0.01; if (!q.g.visible) return; const [x, y, a] = this.at(k), up = this.state === 'fold' ? 0 : (1 - o.s) * 60;
      at3(q.g, x, y, up); q.g.rotation.y = -a; q.g.scale.setScalar(this.state === 'fold' ? o.s : Math.min(1, 0.4 + o.s * 0.6));
      q.lean.position.z = o.d * D.hw; q.o.position.z = -o.d * D.hw; q.lean.rotation.x = o.d * o.a + (near && !o.d ? 0.06 * Math.sin(t * 30 + k) : 0);
    });
  }
}

// ---------- the Magnet Yard: the corner magnets ----------
// The four corner drums are electromagnets. Now and then one is switched on: its copper glows, scrap from behind it flies up and sticks to it, and the bolts near it curve in
// and stick to its rim too. Then the current's cut: the scrap drops off and the bolts are flung back out across the yard, each still its hitter's.
// reach: how far from its rim it pulls; pull: how hard (it only steers a bolt); on: seconds it's on, at most; hold: how long after the first bolt sticks; fan: how wide they fly out; bits: scrap.
const DRUMS = { first: [5, 7], every: [5, 8], warn: 1.3, on: 5, hold: 1.5, reach: 150, pull: 2300, fan: 0.5, sling: 1.15, max: 3, bits: 12 };
class SkyDrums {
  constructor(m) { Object.assign(this, { m, state: 'off', t: rand(...DRUMS.first), q: Math.floor(rand(0, 4)), k: 0, gone: 9, held: 0, jolt: 0, rides: [] }); }
  get drum() { return this.m.pillars[this.q]; }
  update(dt) {
    const m = this.m, D = DRUMS, S = this.state; this.t -= dt; this.gone += dt; this.jolt = Math.max(0, this.jolt - dt * 4);
    this.k += ((S === 'on' ? 1 : S === 'warn' ? 0.45 : 0) - this.k) * Math.min(1, dt * (S === 'off' ? 9 : 4));
    if (S === 'off' && this.t <= 0 && !(m.endTimer > 0)) {
      this.q = (this.q + 1 + Math.floor(rand(0, 3))) % 4; this.state = 'warn'; this.t = D.warn; this.held = 0; const d = this.drum;
      m.tip('drums', d.x - d.sx * 120, d.y - d.sy * 120, 10, 'THE CORNER MAGNETS', 'One is switched on: bolts near it stick to it. Switched off, it flings them back out!', '#ffb060'); Sound.fx('charge', 0.6);
    } else if (S === 'warn' && this.t <= 0) { this.state = 'on'; this.t = D.on; Sound.fx('zap', 0.5); }
    else if (S === 'on' && (this.t <= 0 || m.endTimer > 0)) this.cut();
    const front = Math.atan2(-this.drum.sy, -this.drum.sx), slot = (2 * CFG.ballRadius + 4) / (CFG.pillar + CFG.ballRadius), line = [...this.rides].sort((p, q) => angDiff(p.a, front) - angDiff(q.a, front)); line.forEach((r, i) => { const e = angDiff(front + (i - (line.length - 1) / 2) * slot, r.a); r.a += clamp(e, -2.2 * dt, 2.2 * dt); }); // (they slide together at its front, clear of the sleds)
    for (let n = this.rides.length - 1; n >= 0; n--) { // the bolts on its rim
      const r = this.rides[n], b = r.b; if (!m.balls.includes(b) || !b.grab) { this.rides.splice(n, 1); continue; }
      const d = this.drum, R = CFG.pillar + b.r; r.t += dt; b.x = d.x + Math.cos(r.a) * R; b.y = d.y + Math.sin(r.a) * R; b.rot += dt * 1.5; b.trail.length = 0;
    }
  }
  cut() {
    const m = this.m, D = DRUMS, d = this.drum, mid = Math.atan2(-d.sy, -d.sx); this.state = 'off'; this.t = rand(...D.every); this.gone = 0; this.jolt = 1;
    for (const r of this.rides) {
      const b = r.b; if (!b.grab) continue; const a = mid + clamp(angDiff(r.a, mid) * 0.75, -D.fan, D.fan), v = clamp(r.v * D.sling, CFG.minSpeed, Math.max(r.v, m.speedCap()));
      b.grab = null; b.ignore = -1; b.curve = null; b.pol = 0; b.vx = Math.cos(a) * v; b.vy = Math.sin(a) * v; b.x += Math.cos(r.a) * 2; b.y += Math.sin(r.a) * 2; m.burst(b.x, b.y, '#ffc890', 12, 260);
    }
    if (this.rides.length) Sound.fx('cannon', 0.5); else Sound.fx('land', 0.4); this.rides = [];
  }
  can(b) { return this.state === 'on' && skyFree(b) && !b.fake && !(b.heavy > 0) && !b.carry; }
  floor(b, dt) { // it curves in toward the drum
    if (!this.can(b) || this.rides.length >= DRUMS.max) return false; const d = this.drum, ex = d.x - b.x, ey = d.y - b.y, l = Math.hypot(ex, ey), f = 1 - (l - CFG.pillar) / DRUMS.reach; if (f <= 0) return false;
    const g = DRUMS.pull * (0.25 + 0.75 * f) * dt / l; b.vx += ex * g; b.vy += ey * g; b.curve = null; return true;
  }
  collide(b) {
    if (!this.can(b) || this.rides.length >= DRUMS.max) return; const d = this.drum, dx = b.x - d.x, dy = b.y - d.y; if (Math.hypot(dx, dy) > CFG.pillar + b.r + 4) return;
    const gap = (2 * b.r + 3) / (CFG.pillar + b.r), a = Math.atan2(dy, dx), free = x => this.rides.every(r => Math.abs(angDiff(r.a, x)) >= gap); let at = a;
    for (let e = 0; e < 1.2; e += 0.04) { if (free(a + e)) { at = a + e; break; } if (free(a - e)) { at = a - e; break; } }
    this.rides.push({ b, a: at, t: 0, v: Math.max(CFG.minSpeed, Math.hypot(b.vx, b.vy)) }); Object.assign(b, { grab: { ride: 1, h: 0 }, curve: null, spin: 0 });
    if (!this.held++) this.t = Math.min(this.t, DRUMS.hold); this.jolt = Math.max(this.jolt, 0.5); Sound.fx('land', 0.4); this.m.burst(b.x, b.y, '#ffc890', 6, 130);
  }
  draw(ctx) { // field lines drawing in to it over the floor, in its half's colour
    if (this.k < 0.03) return; const d = this.drum, t = this.m.time, k = this.k, R = CFG.pillar, mid = Math.atan2(-d.sy, -d.sx), c = d.sx < 0 ? '255,120,96' : '110,184,255';
    for (let q = 0; q < 4; q++) { const f = 1 - (t * 0.8 + q / 4) % 1; ctx.strokeStyle = `rgba(${c},${0.9 * k * Math.sin(Math.PI * Math.min(1, f * 1.1 + 0.02)) ** 0.7})`; ctx.lineWidth = 4 + 4 * (1 - f); ctx.beginPath(); ctx.arc(d.x, d.y, R + 8 + DRUMS.reach * f * 0.85, mid - 0.95, mid + 0.95); ctx.stroke(); }
    const g = ctx.createRadialGradient(d.x, d.y, R, d.x, d.y, R + 70); g.addColorStop(0, `rgba(255,150,60,${0.5 * k})`); g.addColorStop(1, 'rgba(255,150,60,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(d.x, d.y, R + 70, 0, Math.PI * 2); ctx.fill();
  }
  build3d(R) {
    if (!R.models.magyard) return null; const g = new THREE.Group(), hot = new THREE.MeshBasicMaterial({ color: '#ff8a30', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const coil = new THREE.InstancedMesh(new THREE.TorusGeometry(107.5, 4.4, 8, 72).rotateX(Math.PI / 2), hot, 6), M = new THREE.Matrix4(); coil.userData.ownGeo = true; coil.frustumCulled = false; for (let k = 0; k < 6; k++) coil.setMatrixAt(k, M.makeTranslation(0, 39 + k * 6.8, 0)); // (over the drum's own windings)
    const top = new THREE.Mesh(new THREE.TorusGeometry(62, 3.4, 8, 56).rotateX(Math.PI / 2), hot); top.position.y = 102.5; g.add(coil, top); const halo = R.halo('#ff9a40', 420); halo.position.y = 80; g.add(halo); g.visible = false; R.root.add(g);
    const bits = Array.from({ length: DRUMS.bits }, (_, k) => { const o = R.rideSurface(R.modelPiece('magyard', 'MgBit' + k % 6)), s = new THREE.Group(); o.scale.multiplyScalar(k % 6 === 2 ? 0.34 : 0.72); o.traverse(q => { if (q.isMesh) q.castShadow = true; }); s.add(o); s.visible = false; R.root.add(s); return s; });
    return { g, hot, halo, bits };
  }
  place3d(R, p) {
    if (!p) return; const d = this.drum, t = this.m.time, k = this.k, X = d.x - ARENA.CX, Z = d.y - ARENA.CY, on = this.state === 'on', out = Math.atan2(d.sy, d.sx);
    p.g.visible = k > 0.02; if (p.g.visible) { p.g.position.set(X, 0, Z); p.hot.opacity = k * (0.72 + 0.16 * Math.sin(t * 24)); p.halo.material.opacity = 0.34 * k + 0.3 * this.jolt; }
    p.bits.forEach((s, j) => { // scrap from behind the drum: up onto it, then off again
      const up = on ? clamp((DRUMS.on - this.t - j * 0.07) / 0.45, 0, 1) : 0, off = this.state === 'off' ? this.gone - j * 0.015 : 9, seen = on ? up > 0 : off < 0.75; s.visible = seen; if (!seen) return;
      const u = hash(j * 7 + this.q * 3 + 1), v = hash(j * 5 + this.q * 11 + 2), a = out + (j / (DRUMS.bits - 1) - 0.5) * 4.4, flat = j % 2, e = on ? 1 - (1 - up) ** 2 : 1 - Math.min(1, off / 0.75), r = (flat ? 58 + 34 * u : 124) + (1 - e) * (130 + 70 * u), h = flat ? 114 : 42 + 44 * v; // (half of it on top)
      s.position.set(X + Math.cos(a) * r, on ? h * e - 40 * (1 - e) + 60 * Math.sin(Math.PI * e) : h + 90 * off * u - 330 * off * off, Z + Math.sin(a) * r);
      const w = on && up >= 1 ? 0.06 * Math.sin(t * 40 + j) : (1 - e) * 7; s.rotation.set(u * 6 + w, v * 6 + w, u * 3); s.scale.setScalar(on ? Math.min(1, up * 3) : Math.min(1, e * 3));
    });
  }
}

// ---------- the Hall of Mirrors: the piano keys ----------
// The grand piano plays the waltz, and a curved row of its keys opens up in the dance floor before one of the corners, well away from every goal. They lie flat: bolts roll
// over them, and every key one touches sinks, sounds its note and stays lit in the colour of whoever hit that bolt (gold: nobody's). Once the whole row is lit (or after a while)
// a run goes along it, each key kicking up in turn and flicking the bolt on it back toward the middle. If the row was full, that's the finale: its last key throws out
// a new bolt for whoever lit the most of it. Then the row folds away and opens before another corner.
// n: white keys; gap: radians from one to the next; in / out: where a key begins and ends, from the middle (it hinges at the outer end); play: seconds before the run comes
// anyway; run: how long it takes; lift: how high a key kicks (radians); wide: how many are up at once.
const PIANO = { n: 10, gap: 0.08, in: 200, out: 264, first: [3, 4], every: [8, 11], open: 1, play: 18, warn: 1, run: 0.9, wide: 3, lift: 0.5 };
const PIANO_BLACK = [0, 1, 3, 4, 5, 7, 8]; // (the white keys with a black one after them)
class SkyPiano {
  constructor(m) { Object.assign(this, { m, state: 'away', t: rand(...PIANO.first), q: Math.floor(rand(0, 4)), k: 0, full: false, best: -1, dir: 1, hit: [], keys: Array.from({ length: PIANO.n }, () => ({ down: 0, p: 0, lit: 0, on: 0, own: -1 })) }); }
  mid(q = this.q) { return (q + 0.5) * Math.PI / 2; }
  at(j, r = 232, q = this.q) { const a = this.mid(q) + (j - (PIANO.n - 1) / 2) * PIANO.gap; return [ARENA.CX + Math.cos(a) * r, ARENA.CY + Math.sin(a) * r, a]; }
  blocks() { return this.state === 'away' ? [] : [0, 3, 6, 9].map(j => [...this.at(j).slice(0, 2), 82]); }
  over(b) { const dx = b.x - ARENA.CX, dy = b.y - ARENA.CY, r = Math.hypot(dx, dy); if (r < PIANO.in - 4 || r > PIANO.out + 4) return -1; const j = Math.round(angDiff(Math.atan2(dy, dx), this.mid()) / PIANO.gap + (PIANO.n - 1) / 2); return j >= 0 && j < PIANO.n ? j : -1; }
  order(j) { return this.dir > 0 ? j : PIANO.n - 1 - j; }
  kick(j) { return this.state === 'run' ? Math.sin(Math.PI * clamp(((1 - this.t / PIANO.run) * (PIANO.n + PIANO.wide) - this.order(j)) / PIANO.wide, 0, 1)) : 0; } // (how far up a key is in the run: 0-1)
  note(j, v) { const s = [0, 2, 4, 5, 7, 9, 11]; Sound.tone(261.6 * 2 ** ((s[j % 7] + 12 * Math.floor(j / 7)) / 12), 0.32, 'triangle', v); }
  update(dt) {
    const m = this.m, P = PIANO, S = this.state; this.t -= dt;
    if (S === 'away') {
      if (this.t > 0 || m.endTimer > 0) return; const q = shuffle([0, 1, 2, 3].filter(q => q !== this.q)).find(q => [0, 2, 4, 5, 7, 9].every(j => { const [x, y] = this.at(j, 232, q); return m.powerups.every(o => Math.hypot(o.x - x, o.y - y) > 66); })); if (q === undefined) { this.t = 0.8; return; }
      this.q = q; this.state = 'open'; this.t = P.open; this.full = false; this.best = -1; for (const o of this.keys) Object.assign(o, { down: 0, p: 0, lit: 0, on: 0, own: -1 }); const [x, y] = this.at(4.5);
      m.tip('piano', x, y, 10, 'THE PIANO', 'Your bolts light its keys in your colour. Light them all: whoever lit the most gets a new bolt!', '#e8eeff'); return;
    }
    if (S === 'open') { this.k = 1 - Math.max(0, this.t) / P.open; if (this.t <= 0) { this.k = 1; this.state = 'play'; this.t = P.play; } }
    else if (S === 'play') {
      this.full = this.keys.every(o => o.on);
      if (this.t <= 0 || this.full) {
        this.state = 'warn'; this.t = P.warn; this.dir = Math.random() < 0.5 ? 1 : -1; const n = m.players.map((p, i) => p.alive ? this.keys.filter(o => o.own === i).length : 0), top = Math.max(...n); this.best = top > 0 ? n.indexOf(top) : -1;
        if (this.full) { for (const j of [0, 2, 4, 7]) this.note(j, 0.05); Sound.fx('charge', 0.5); }
      }
    } else if (S === 'warn') { if (this.t <= 0) { this.state = 'run'; this.t = P.run; this.hit = []; } }
    else if (S === 'run') { if (this.t <= 0) { this.hit = []; if (this.full) this.finale(); this.state = 'shut'; this.t = P.open; } }
    else { this.k = Math.max(0, this.t / P.open); if (this.t <= 0) { this.state = 'away'; this.k = 0; this.t = rand(...P.every); return; } }
    const down = new Map(); if (this.k >= 1) for (const b of m.balls) { if (!skyFree(b)) continue; const j = this.over(b); if (j < 0) continue; down.set(j, b.owner); if (this.kick(j) > 0.4 && !this.hit.includes(b)) this.flick(b, j); }
    this.keys.forEach((o, j) => {
      const d = down.has(j) ? 1 : 0, up = this.kick(j); if (d && !o.down && S !== 'run') { o.lit = 1; this.note(j, 0.06); if (S === 'play') { const w = down.get(j); o.on = 1; if (w >= 0 || o.own < 0) o.own = w; } } if (S === 'run' && up > 0 && !o.up) this.note(j, 0.045); o.up = up > 0 ? 1 : 0; // (the last one to play a key has it)
      o.down = d; o.p += (d - o.p) * Math.min(1, dt * (d ? 40 : 12)); o.lit = Math.max(0, o.lit - dt * 2.2);
    });
  }
  flick(b, j) { // back toward the middle, a little the way the run goes, no faster than it came
    const m = this.m, a = this.at(j)[2] + Math.PI - this.dir * 0.35, v = Math.max(CFG.minSpeed, Math.hypot(b.vx, b.vy)); this.hit.push(b);
    b.vx = Math.cos(a) * v; b.vy = Math.sin(a) * v; b.curve = null; b.spin = 0; b.ignore = -1; m.burst(b.x, b.y, '#ffe9b0', 14, 260); Sound.fx('launch', 0.4);
  }
  finale() { // the last key of the run throws out a new bolt, for whoever lit the most
    const m = this.m, j = this.dir > 0 ? PIANO.n - 1 : 0, [x, y, a] = this.at(j, PIANO.in - 6), c = this.colour({ own: this.best }), b = skyBolt(m, x, y, a + Math.PI + this.dir * 0.3, 99, 0.7, true);
    if (b && this.best >= 0 && m.players[this.best].alive) b.owner = this.best; m.burst(x, y, c, 26, 320); m.rings.push({ x, y, r: 12, max: 110, color: c }); Sound.launch();
  }
  colour(o) { // (their colour, but always a strong one, however pale or grey: a lit key never looks like an unlit one)
    const c = o.own >= 0 && this.m.players[o.own] && this.m.players[o.own].char; if (!c) return '#ffb52e';
    const [r, g, b] = [1, 3, 5].map(i => parseInt(c.color.slice(i, i + 2), 16)), hi = Math.max(r, g, b), lo = Math.min(r, g, b); if (hi - lo >= 46) { const s = Math.min(1, 1.9 * (hi - lo) / hi) / (hi - lo); return `rgb(${[r, g, b].map(v => Math.round(255 - 255 * (hi - v) * s)).join(',')})`; }
    return c.id === 'chrome' ? '#8a5cff' : '#c4ff2e'; // (the grey ones: Chrome's violet, Rivet's lime)
  }
  draw(ctx, solid) { // the black, silver-edged bed they lie in
    if (this.k <= 0) return; const P = PIANO, mid = this.mid(), half = (P.n / 2 * P.gap + 0.022) * this.k, bed = e => { ctx.beginPath(); ctx.arc(ARENA.CX, ARENA.CY, P.out + e, mid - half - e / 215, mid + half + e / 215); ctx.arc(ARENA.CX, ARENA.CY, P.in - e, mid + half + e / 215, mid - half - e / 215, true); ctx.closePath(); };
    bed(7); ctx.fillStyle = '#0b0c12'; ctx.fill(); const show = this.full && (this.state === 'warn' || this.state === 'run'); ctx.strokeStyle = show ? this.colour({ own: this.best }) : this.state === 'warn' || this.state === 'run' ? '#ffd98a' : '#aab4d0'; ctx.lineWidth = show ? 5 + 3 * Math.sin(this.m.time * 20) : 3; ctx.stroke();
    if (solid && this.k >= 1) for (let j = 0; j < P.n; j++) { const a = this.at(j)[2], h = P.gap / 2 - 0.004; ctx.fillStyle = this.keys[j].on ? this.colour(this.keys[j]) : '#eef1ff'; ctx.beginPath(); ctx.arc(ARENA.CX, ARENA.CY, P.out, a - h, a + h); ctx.arc(ARENA.CX, ARENA.CY, P.in, a + h, a - h, true); ctx.fill(); }
  }
  build3d(R) {
    const P = PIANO, wedge = (r0, r1, h0, h1, d) => { // one key, lying along x from r0 to r1 (h0, h1: half as wide at each end), d deep, its top at 0
      const s = new THREE.Shape(); s.moveTo(r0, -h0); s.lineTo(r1, -h1); s.lineTo(r1, h1); s.lineTo(r0, h0); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: d - 2.4, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 1.1, bevelOffset: -1.1, bevelSegments: 3 }); g.rotateX(-Math.PI / 2); g.translate(0, -(d - 1.2), 0); return g;
    };
    const t = P.gap / 2, make = (g, mat, n) => { const im = new THREE.InstancedMesh(g, mat, n); im.userData.ownGeo = true; im.frustumCulled = false; im.castShadow = im.receiveShadow = true; for (let k = 0; k < n; k++) im.setColorAt(k, new THREE.Color('#ffffff')); im.visible = false; R.root.add(im); (R.dancers = R.dancers || []).push(im); return im; };
    const white = make(wedge(P.in, P.out, P.in * t - 0.7, P.out * t - 0.7, 9), mat3('#f4f2ea', { roughness: 0.22, metalness: 0, envMap: R.metalEnv(), envMapIntensity: 0.35 }), P.n), black = make(wedge(P.in + 24, P.out, 4.6, 5.4, 9), mat3('#15161d', { roughness: 0.2, metalness: 0.1, envMap: R.metalEnv(), envMapIntensity: 0.9 }), PIANO_BLACK.length);
    return { white, black, o: new THREE.Object3D(), h: new THREE.Object3D(), w: new THREE.Color('#ffffff'), gold: new THREE.Color('#ffc24a'), c: new THREE.Color() };
  }
  place3d(R, p) {
    const on = this.k > 0; p.white.visible = p.black.visible = on; if (!on) return; const P = PIANO, O = p.o, M = new THREE.Matrix4(), T = new THREE.Matrix4();
    const put = (im, i, a, tilt, y) => { O.position.set(0, 0, 0); O.rotation.set(0, -a, 0); O.updateMatrix(); M.copy(O.matrix).multiply(T.makeTranslation(P.out, y, 0)).multiply(T.makeRotationZ(-tilt)).multiply(T.makeTranslation(-P.out, 0, 0)); im.setMatrixAt(i, M); };
    const rise = j => { const f = clamp(this.k * 2 - Math.abs(j - (P.n - 1) / 2) / ((P.n - 1) / 2), 0, 1); return f * f * (3 - 2 * f); }, tilt = j => this.kick(j) * P.lift - this.keys[j].p * 0.045 * (1 - this.kick(j)); // (from the middle out)
    for (let j = 0; j < P.n; j++) { put(p.white, j, this.at(j)[2], tilt(j), 3.6 - 14 * (1 - rise(j))); const o = this.keys[j], glow = this.full && this.state === 'warn' ? 0.25 * Math.sin(this.m.time * 20 + j) : 0; p.c.copy(p.w); if (o.on) p.c.lerp(p.gold.set(this.colour(o)), 0.9 + glow - 0.25 * o.lit); else p.c.lerp(p.gold.set('#ffc24a'), Math.max(o.lit, this.kick(j)) * 0.8); p.white.setColorAt(j, p.c); }
    PIANO_BLACK.forEach((j, i) => put(p.black, i, this.at(j + 0.5)[2], Math.max(0, (tilt(j) + tilt(j + 1)) / 2), 8.2 - 18 * (1 - rise(j + 0.5))));
    for (const im of [p.white, p.black]) im.instanceMatrix.needsUpdate = true; p.white.instanceColor.needsUpdate = true;
  }
}

// ---------- the Clockwork Forest: the time bubbles ----------
// Two bubbles of slow time swell up on opposite sides and drift round the edge of the clock. A bolt inside one creeps along in slow motion (line your sled up in peace); then
// the bubbles POP, at the latest as the clock strikes, and whatever's still inside shoots off faster than it came.
// R: a bubble's size; r: how far from the middle; drift: how fast they go round; lag: how fast time runs inside; snap: how much faster a bolt leaves as it pops.
const TIME = { R: 60, r: 212, drift: 0.15, first: [6, 9], every: [6, 9], grow: 1.2, life: [10, 14], lag: 0.2, edge: 16, warn: 1.1, snap: 1.35 };
class SkyTime {
  constructor(m) { Object.assign(this, { m, state: 'away', t: rand(...TIME.first), a: rand(0, Math.PI * 2), dir: 1, k: 0, gone: 9 }); }
  at(j) { const a = this.a + j * Math.PI; return [ARENA.CX + Math.cos(a) * TIME.r, ARENA.CY + Math.sin(a) * TIME.r]; }
  in(b) { for (const j of [0, 1]) { const [x, y] = this.at(j), d = Math.hypot(b.x - x, b.y - y); if (d < TIME.R * this.k) return TIME.R * this.k - d; } return 0; } // (how deep inside one)
  update(dt) {
    const m = this.m, T = TIME, S = this.state; this.t -= dt; this.gone += dt;
    if (S === 'away') {
      if (this.t > 0 || m.endTimer > 0) return; const clock = m.sky.find(h => h instanceof SkyClock); if (clock && (clock.state === 'chime' || clock.state === 'strike')) return;
      this.state = 'grow'; this.t = T.grow; this.a = rand(0, Math.PI * 2); this.dir = pick([-1, 1]); const [x, y] = this.at(0);
      m.tip('time', x, y, 10, 'TIME BUBBLES', 'Inside, bolts move in slow motion. When the bubble pops they shoot off!', '#9fe8ff'); Sound.fx('charge', 0.4); return;
    }
    this.a += this.dir * T.drift * dt;
    if (S === 'grow') { const f = 1 - Math.max(0, this.t) / T.grow; this.k = f * f * (3 - 2 * f); if (this.t <= 0) { this.state = 'on'; this.k = 1; this.t = rand(...T.life); } }
    else { const clock = m.sky.find(h => h instanceof SkyClock); if (clock && clock.state === 'chime') this.t = Math.min(this.t, clock.t); if (this.t <= 0) { this.pop(); return; } }
    for (const b of m.balls) { const d = skyFree(b) ? this.in(b) : 0; if (d > 0) b.lag = 1 - (1 - T.lag) * Math.min(1, d / T.edge); else if (b.lag) b.lag = 0; } // (see Match.updateBall)
  }
  pop() {
    const m = this.m, cap = m.speedCap();
    for (const b of m.balls) { if (skyFree(b) && this.in(b) > 0) { const v = Math.hypot(b.vx, b.vy) || 1, n = Math.max(v, Math.min(cap, v * TIME.snap)); b.vx *= n / v; b.vy *= n / v; m.burst(b.x, b.y, '#ffffff', 10, 220); } b.lag = 0; }
    for (const j of [0, 1]) { const [x, y] = this.at(j); m.burst(x, y, '#9fe8ff', 22, 300); m.rings.push({ x, y, r: TIME.R, max: TIME.R + 60, color: '#c8f4ff' }); } Sound.fx('swallow', 0.6);
    this.state = 'away'; this.k = 0; this.gone = 0; this.t = rand(...TIME.every);
  }
  draw(ctx) { // a clock face under each, its hand crawling
    if (this.k <= 0.01) return; const t = this.m.time, T = TIME, R = T.R * this.k, warn = this.state === 'on' && this.t < T.warn ? 0.5 + 0.5 * Math.sin(t * 22) : 0;
    for (const j of [0, 1]) {
      const [x, y] = this.at(j); ctx.save(); ctx.translate(x, y); ctx.fillStyle = `rgba(110,210,255,${0.2 + 0.2 * warn})`; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = `rgba(214,246,255,${0.75 + 0.25 * warn})`; ctx.lineWidth = 3; ctx.stroke();
      ctx.lineWidth = 3; for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, q = R * (k % 3 ? 0.86 : 0.78); ctx.beginPath(); ctx.moveTo(Math.cos(a) * q, Math.sin(a) * q); ctx.lineTo(Math.cos(a) * R * 0.94, Math.sin(a) * R * 0.94); ctx.stroke(); }
      const left = this.state === 'on' ? this.t / T.life[1] : 1, a = -Math.PI / 2; ctx.fillStyle = 'rgba(200,242,255,0.22)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 0.7, a, a + Math.PI * 2 * left); ctx.closePath(); ctx.fill(); ctx.restore(); // (how long it has left)
    }
  }
  build3d(R) {
    const geo = new THREE.SphereGeometry(TIME.R, 40, 24), mk = side => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, k: { value: 1 }, w: { value: 0 } },
      vertexShader: 'varying vec3 N; varying vec3 V; varying vec3 P; uniform float t; void main(){ vec3 p = position * (1.0 + 0.018 * sin(position.x * 0.07 + t * 2.3) + 0.018 * sin(position.y * 0.09 - t * 1.9)); vec4 mv = modelViewMatrix * vec4(p, 1.0); N = normalize(normalMatrix * normal); V = normalize(-mv.xyz); P = position; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 N; varying vec3 V; varying vec3 P; uniform float t; uniform float k; uniform float w; void main(){ float f = pow(1.0 - abs(dot(normalize(N), normalize(V))), 2.2); float s = 0.5 + 0.5 * sin(P.y * 0.11 + P.x * 0.05 + t * 0.8 + 5.0 * f); vec3 c = mix(vec3(0.30, 0.78, 1.0), vec3(0.95, 0.72, 1.0), s * f); float h = pow(max(0.0, dot(normalize(N), normalize(vec3(-0.45, 0.75, 0.5)))), 42.0); gl_FragColor = vec4(c * (0.07 + 0.85 * f + 0.25 * w) + vec3(h), k); }' });
    const gear = R.models.clockwood && ['CkGear', 'CkGear', 'CkGear'].map(() => R.rideSurface(R.modelPiece('clockwood', 'CkGear')));
    return [0, 1].map(j => { const g = new THREE.Group(), s = new THREE.Mesh(geo, mk(THREE.FrontSide)); s.renderOrder = 3; s.scale.y = 0.72; g.add(s); const cogs = gear ? [0, 1, 2].map(k => { const c = new THREE.Group(), o = j ? gear[k].clone() : gear[k]; c.add(o); g.add(c); return { c, o }; }) : []; g.visible = false; R.root.add(g); return { g, s, cogs, size: 0 }; });
  }
  place3d(R, p) {
    const t = this.m.time, T = TIME, warn = this.state === 'on' && this.t < T.warn ? 1 - this.t / T.warn : 0, pop = this.gone < 0.16 ? this.gone / 0.16 : 1, on = this.k > 0.01 || pop < 1;
    p.forEach((q, j) => {
      q.g.visible = on; if (!on) return; const [x, y] = this.at(j), k = this.k > 0.01 ? this.k : 1 + 0.35 * pop, u = q.s.material.uniforms; at3(q.g, x, y, 4); q.s.scale.set(k, 0.72 * k, k); const wob = 1 + 0.03 * warn * Math.sin(t * 34); q.g.scale.setScalar(wob); u.t.value = t; u.w.value = warn * (0.5 + 0.5 * Math.sin(t * 22)); u.k.value = this.k > 0.01 ? 1 : 1 - pop;
      q.cogs.forEach((c, n) => { c.c.visible = this.k > 0.3; const a = t * 0.18 + n * 2.1 + j, r = 27 * this.k; c.c.position.set(Math.cos(a) * r, 18 + 7 * n + 2 * Math.sin(t * 0.7 + n), Math.sin(a) * r); c.c.rotation.set(0.9 + 0.3 * n, t * 0.12 + n, 0.3); c.o.rotation.y = t * 0.3 * (n % 2 ? -1 : 1); c.o.scale.setScalar([11, 8, 9.5][n] * this.k); });
    });
  }
}

const SKY = { stream: SkyStream, dominoes: SkyDominoes, drums: SkyDrums, piano: SkyPiano, time: SkyTime, clock: SkyClock, waltz: SkyWaltz, poles: SkyPoles, car: SkyCar, train: SkyTrain, bloom: SkyBloom, love: SkyLove, neon: SkyNeon, pyramid: SkyPyramid, sands: SkySands, frost: SkyFrost, eruption: SkyEruption, well: SkyWell, gates: SkyGates };
