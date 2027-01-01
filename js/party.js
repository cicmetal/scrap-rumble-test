// Party mode (being tried out, and kept apart from the rest of the game: only the title's PARTY button starts it, which only shows on this computer: PARTY_MODE.here; see
// game.startParty). An ordinary match, except that every few goals a wheel spins and
// a silly rule takes over for a while. It plugs in like an arena's hazard (js/sky.js: update, collide, floor, draw, build3d, place3d), plus two more hooks from the
// match: goal (a bolt's in) and hit (a sled blocked one). No rule does anything to a sled; they change the bolts, or only how things look.
// bolts: at least this many flying, by difficulty; lives: each starts with (before the difficulty's edge). goals: to the next spin; wait: seconds until it spins anyway; spin: how long it turns; time: seconds a rule lasts.
const PARTY_RULES = {
  giant: { name: 'GIANT BOLTS', info: 'Every bolt is enormous. Good luck!', color: '#ffb02e', time: 18, size: 2.8 },
  ducks: { name: 'RUBBER DUCKS', info: 'The bolts are ducks now. They can\'t swim straight.', color: '#ffe14a', time: 20, sway: 0.75, beat: 5.5 },
  bomb: { name: 'HOT POTATO', info: 'The bomb takes a life from the goal it\'s closest to when it blows. Get it away!', color: '#ff5a3c', time: 26, fuse: 7, gap: 1.2, blast: 190 },
  heads: { name: 'BIG HEADS', info: 'Every block makes your head grow. The biggest head at the end wins a life!', color: '#ff7ec8', time: 22, grow: 0.42, max: 3.4 },
  lights: { name: 'RED LIGHT, GREEN LIGHT', info: 'Red: the bolts nearly stop. Green: they rush!', color: '#5be37a', time: 22, red: [1.1, 2], green: [1.8, 3], slow: 0.06, fast: 1.3 },
  popcorn: { name: 'POPCORN', info: 'Every block pops two extra bolts off the sled!', color: '#ffe9b0', time: 20, max: 4, life: 1.9, size: 0.85, spread: 0.55, speed: 0.42 },
  beach: { name: 'BEACH BALLS', info: 'Three big beach balls are in the way. Bolts bounce off and knock them about!', color: '#4cc3ff', time: 22, n: 3, r: 54, edge: 120, kick: 0.42, drag: 0.55, top: 300 },
  uturn: { name: 'U-TURN', info: 'When the arrows are full, every bolt turns round and goes back!', color: '#b18cff', time: 22, gap: [2.2, 3.6], warn: 1.2, near: 120 },
};
const PARTY_MODE = { goals: 2, first: 1, wait: 13, spin: 2.4, bolts: [2, 3, 4], lives: 9, here: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) };

class SkyParty {
  constructor(m) { Object.assign(this, { m, state: 'calm', t: 9, left: PARTY_MODE.first, rule: null, next: null, last: null, bag: [], bomb: null, head: [1, 1, 1, 1], red: false, lightT: 0, turn: 0, boom: null, more: 4, pop: [], beach: [], turnT: 0 }); }
  get def() { return PARTY_RULES[this.rule]; }
  on(k) { return this.state === 'on' && this.rule === k; }
  deal() { if (!this.bag.length) { this.bag = shuffle(Object.keys(PARTY_RULES)); if (this.bag[this.bag.length - 1] === this.last) this.bag.reverse(); } return this.bag.pop(); }
  spin(rule = null) { // (rule: the test buttons ask for one)
    if (this.state === 'on') this.end(); this.next = rule || this.deal(); this.state = 'spin'; this.t = PARTY_MODE.spin; this.turn = 0; Sound.fx('charge', 0.6);
  }
  start() {
    const m = this.m; this.rule = this.last = this.next; this.state = 'on'; this.t = this.def.time; this.head = [1, 1, 1, 1]; this.red = false; this.lightT = rand(...PARTY_RULES.lights.green); this.bomb = null; this.gap = 0.6; this.pop = []; this.turnT = rand(...PARTY_RULES.uturn.gap);
    if (this.rule === 'beach') this.inflate();
    for (const pl of m.pillars) { const [x, y] = m.mouth(pl, CFG.pillar + 10); for (const c of ['#ff5a8a', '#ffd23f', '#4cd3ff', '#7be37a']) m.burst(x, y, c, 9, 330); m.rings.push({ x, y, r: 12, max: 120, color: this.def.color }); }
    Sound.synthWin(); for (const b of m.balls) b.wob = rand(0, 6);
  }
  end() {
    const m = this.m; if (this.rule === 'heads') this.crown(); if (this.bomb) this.bomb = null; for (const b of m.balls) b.lag = 0; for (const o of this.beach) { m.burst(o.x, o.y, pick(['#ff3b4e', '#1f8fff', '#ffc81f']), 16, 260); Sound.tone(240, 0.16, 'sawtooth', 0.05, -150); } this.beach = []; this.pop = [];
    this.state = 'calm'; this.rule = null; this.left = PARTY_MODE.goals; this.t = PARTY_MODE.wait; Sound.tone(520, 0.5, 'sawtooth', 0.05, -400);
  }
  crown() { // the biggest head wins a life
    const m = this.m, top = Math.max(...m.players.map(p => p.alive ? this.head[p.i] : 0)), who = m.players.filter(p => p.alive && this.head[p.i] === top); if (top <= 1 || who.length !== 1) { m.notice('NOBODY HAS THE BIGGEST HEAD!', '#ff7ec8'); return; }
    const p = who[0], more = p.lives < p.maxLives; if (more) p.lives++; p.joy = 2; m.notice(`${m.tag(p)} ${p.human ? 'HAVE' : 'HAS'} THE BIGGEST HEAD!${more ? ' +1 LIFE' : ''}`.toUpperCase(), '#ff7ec8', 3.4);
    const [x, y] = toWorld(p.i, p.u, 60); m.burst(x, y, '#ffd23f', 34, 340); m.rings.push({ x, y, r: 16, max: 150, color: '#ffd23f' }); Sound.power(1);
  }
  goal(i, b) { // (from Match.goal, before the lives come off)
    if (this.bomb && this.bomb.b === b) { b.wreck = true; this.blast(b.x, b.y); this.bomb = null; this.gap = PARTY_RULES.bomb.gap; }
    if (this.state === 'calm') this.left--;
  }
  hit(p, b) { // (from Match.paddleHit)
    if (this.on('heads')) { this.head[p.i] += PARTY_RULES.heads.grow; Sound.tone(Math.min(900, 180 + 120 * this.head[p.i]), 0.16, 'sine', 0.06, 160); }
    if (this.on('ducks')) this.squeak();
    if (this.on('popcorn') && !(b.temp > 0) && !b.fake) this.pop.push([p, b]); // (popped in update, once the bolt has its new course)
  }
  squeak() { Sound.tone(rand(820, 1050), 0.07, 'triangle', 0.07, 700); setTimeout(() => Sound.tone(1300, 0.08, 'triangle', 0.05, -500), 75); }
  blast(x, y) {
    const m = this.m; this.boom = { x, y, t: m.time }; for (const c of ['#ffcf5a', '#ff7a2a', '#5a5f6e']) m.burst(x, y, c, 22, 460); m.rings.push({ x, y, r: 20, max: 240, color: '#ffb04a' }); m.shake = Math.max(m.shake, 12); Sound.fx('cannon'); Sound.smash();
    for (const o of m.balls) { if (!skyFree(o)) continue; const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy); if (d > PARTY_RULES.bomb.blast) continue; const a = d > 1 ? Math.atan2(dy, dx) : rand(0, 6.28), v = Math.max(CFG.minSpeed, Math.hypot(o.vx, o.vy)); o.vx = Math.cos(a) * v; o.vy = Math.sin(a) * v; o.curve = null; }
  }
  popUp() { // popcorn: two small ones fly off either side of a bolt just blocked
    const m = this.m, R = PARTY_RULES.popcorn;
    for (const [p, b] of this.pop.splice(0)) {
      if (!m.balls.includes(b) || !skyFree(b)) continue; const a = Math.atan2(b.vy, b.vx), v = Math.max(CFG.minSpeed, m.speedCap() * R.speed);
      for (const s of [-1, 1]) { if (m.balls.filter(o => o.corn).length >= R.max) break; const c = m.spawnBall(b.x, b.y, Math.cos(a + s * R.spread) * v, Math.sin(a + s * R.spread) * v, p.k, true); Object.assign(c, { corn: true, temp: R.life, ignore: p.i, r: CFG.ballRadius * R.size }); }
      m.burst(b.x, b.y, '#fff3d2', 9, 260); Sound.tone(rand(380, 560), 0.05, 'square', 0.05, 500);
    }
  }
  // Beach balls: dropped in from above, they roll about in the middle (never up to a goal or a sled), and bolts bounce off them and knock them about.
  inflate() { const R = PARTY_RULES.beach, a = rand(0, 6.28); this.beach = Array.from({ length: R.n }, (_, k) => ({ x: ARENA.CX + 120 * Math.cos(a + k * 2.094), y: ARENA.CY + 120 * Math.sin(a + k * 2.094), vx: rand(-60, 60), vy: rand(-60, 60), h: 420 + 130 * k, vh: 0, hit: 0 })); }
  roll(dt) {
    const m = this.m, R = PARTY_RULES.beach, L = this.beach, lim = ARENA.S / 2 - R.edge - R.r, no = m.sky.flatMap(h => h !== this && h.blocks ? h.blocks() : []), d = Math.exp(-R.drag * dt);
    for (const o of L) {
      if (o.h > 0) { o.vh -= 1500 * dt; o.h += o.vh * dt; if (o.h <= 0) { o.h = 0; const v = -o.vh; o.vh = v > 120 ? v * 0.5 : 0; if (o.vh) o.h = 0.1; if (v > 120) Sound.tone(150, 0.1, 'sine', 0.07, -40); } }
      o.vx *= d; o.vy *= d; o.hit = Math.max(0, o.hit - dt * 3); const v = Math.hypot(o.vx, o.vy); if (v > R.top) { o.vx *= R.top / v; o.vy *= R.top / v; } o.x += o.vx * dt; o.y += o.vy * dt;
      for (const [x, y, r] of no) { const dx = o.x - x, dy = o.y - y, q = Math.hypot(dx, dy) || 1, over = R.r + r * 0.72 - q; if (over > 0) { const s = Math.min(over, 900 * dt) / q, v = (o.vx * dx + o.vy * dy) / q; o.x += dx * s; o.y += dy * s; if (v < 0) { o.vx -= 1.6 * v * dx / q; o.vy -= 1.6 * v * dy / q; } } } // (out of the way of the arena's own hazard)
      for (const [c, v2] of [['x', 'vx'], ['y', 'vy']]) { const mid = c === 'x' ? ARENA.CX : ARENA.CY, q = o[c] - mid; if (Math.abs(q) > lim) { o[c] = mid + Math.sign(q) * lim; if (o[v2] * q > 0) o[v2] *= -0.7; } }
    }
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j], dx = b.x - a.x, dy = b.y - a.y, q = Math.hypot(dx, dy) || 1, over = 2 * R.r - q; if (over <= 0) continue; const nx = dx / q, ny = dy / q, v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; a.x -= nx * over / 2; a.y -= ny * over / 2; b.x += nx * over / 2; b.y += ny * over / 2; if (v < 0) { a.vx += v * nx; a.vy += v * ny; b.vx -= v * nx; b.vy -= v * ny; } }
  }
  collide(b) {
    if (!this.beach.length || !skyFree(b)) return; const R = PARTY_RULES.beach;
    for (const o of this.beach) {
      if (o.h > 30) continue; const dx = b.x - o.x, dy = b.y - o.y, q = Math.hypot(dx, dy) || 1; if (q >= R.r + b.r) continue; const nx = dx / q, ny = dy / q, v = b.vx * nx + b.vy * ny;
      b.x = o.x + nx * (R.r + b.r + 0.5); b.y = o.y + ny * (R.r + b.r + 0.5); if (v >= 0) continue; b.vx -= 2 * v * nx; b.vy -= 2 * v * ny; b.curve = null; if (b.ignore >= 0) b.ignore = -1;
      o.vx += v * nx * R.kick; o.vy += v * ny * R.kick; o.hit = 1; o.dx = nx; o.dy = ny; Sound.tone(rand(190, 240), 0.1, 'sine', 0.09, 90);
    }
  }
  turnBack() { // U-turn: every bolt goes back the way it came (not one that's just about to go in)
    const m = this.m, R = PARTY_RULES.uturn; m.shake = Math.max(m.shake, 4); Sound.tone(330, 0.3, 'triangle', 0.08, 500);
    for (const b of m.balls) { if (!this.turns(b)) continue; b.vx *= -1; b.vy *= -1; b.curve = null; b.ignore = -1; m.rings.push({ x: b.x, y: b.y, r: 10, max: 60, color: R.color }); }
  }
  turns(b) { return skyFree(b) && Math.min(...SIDES.map((_, i) => toLocal(i, b.x, b.y)[1])) > PARTY_RULES.uturn.near; }
  // Whose goal a spot is closest to (of those still in).
  nearest(b) { let best = null, d = 1e9; for (const p of this.m.alivePlayers()) { const q = toLocal(p.i, b.x, b.y)[1]; if (q < d) { d = q; best = p; } } return best; }
  update(dt) {
    const m = this.m; this.t -= dt;
    if (m.endTimer > 0 || m.winner) { for (const b of m.balls) b.lag = 0; return; }
    if ((this.more -= dt) <= 0) { this.more = 1.6; if (m.fieldCount() + m.pending.length < PARTY_MODE.bolts[m.difficulty]) m.queueBolt(); } // (always something flying)
    if (this.state === 'calm') { if (this.left <= 0 || this.t <= 0) this.spin(); }
    else if (this.state === 'spin') { // the wheel: fast, then slower and slower (see UI.drawPartyCard)
      const f = 1 - Math.max(0, this.t) / PARTY_MODE.spin, was = Math.floor(this.turn); this.turn = 17 * (1 - (1 - f) ** 2.4); if (Math.floor(this.turn) !== was) Sound.tone(700, 0.03, 'square', 0.03); if (this.t <= 0) this.start();
    } else if (this.t <= 0) { this.end(); return; }
    const big = this.on('giant') ? PARTY_RULES.giant.size : 1;
    for (const b of m.balls) if (!(b.heavy > 0) && !b.corn) { const r = CFG.ballRadius * big; if (b.r !== r) b.r = Math.abs(r - b.r) < 0.3 ? r : b.r + (r - b.r) * Math.min(1, dt * 7); }
    if (this.on('bomb')) this.tick(dt);
    if (this.pop.length) this.popUp();
    if (this.on('beach')) this.roll(dt);
    if (this.on('uturn')) { const R = PARTY_RULES.uturn, was = this.turnT; if ((this.turnT -= dt) <= 0) { this.turnBack(); this.turnT = R.warn + rand(...R.gap); } else if (this.turnT < R.warn && Math.ceil(was / 0.4) !== Math.ceil(this.turnT / 0.4)) Sound.tone(560 + 260 * (1 - this.turnT / R.warn), 0.06, 'triangle', 0.06); }
    if (this.on('lights')) {
      if ((this.lightT -= dt) <= 0) { const L = PARTY_RULES.lights; this.red = !this.red; this.lightT = rand(...(this.red ? L.red : L.green)); Sound.tone(this.red ? 300 : 780, 0.16, 'square', 0.05); }
      for (const b of m.balls) { const to = this.red ? PARTY_RULES.lights.slow : PARTY_RULES.lights.fast, now = b.lag || 1; b.lag = now + (to - now) * Math.min(1, dt * 14); }
    }
  }
  tick(dt) {
    const m = this.m, R = PARTY_RULES.bomb, B = this.bomb;
    if (!B) { // the next one: lit as far from every goal as there is
      if ((this.gap -= dt) > 0 || this.t < 3) return; const free = m.balls.filter(b => skyFree(b) && !b.fake && !(b.temp > 0) && !(b.heavy > 0)); if (!free.length) return;
      const far = b => Math.min(...m.alivePlayers().map(p => toLocal(p.i, b.x, b.y)[1])), b = free.sort((p, q) => far(q) - far(p))[0]; this.bomb = { b, t: Math.min(R.fuse, this.t - 0.2), max: R.fuse, beep: 0 }; m.burst(b.x, b.y, '#ff7a2a', 16, 220); return;
    }
    if (!m.balls.includes(B.b)) { this.bomb = null; this.gap = R.gap; return; }
    B.t -= dt; if ((B.beep -= dt) <= 0) { B.beep = clamp(B.t / 9, 0.08, 0.7); Sound.tone(B.t < 2 ? 1250 : 900, 0.05, 'square', 0.045); }
    if (B.t > 0) return;
    const b = B.b, p = this.nearest(b), x = b.x, y = b.y; this.bomb = null; this.gap = R.gap; this.blast(x, y);
    if (p) m.goal(p.i, { x, y, vx: 0, vy: 0, owner: b.owner >= 0 && !m.sameTeam(b.owner, p.i) ? b.owner : -1 });
  }
  floor(b, dt) { // ducks weave as they go
    if (!this.on('ducks') || !skyFree(b)) return false; if (b.wob === undefined) b.wob = rand(0, 6);
    const R = PARTY_RULES.ducks, g = R.sway * R.beat * Math.cos(this.m.time * R.beat + b.wob) * dt, c = Math.cos(g), s = Math.sin(g), vx = b.vx; b.vx = vx * c - b.vy * s; b.vy = vx * s + b.vy * c; return true;
  }
  draw(ctx, solid) {
    const m = this.m, t = m.time, A = ARENA, L = A.CX - A.S / 2, T = A.CY - A.S / 2;
    if (this.on('lights')) { ctx.fillStyle = this.red ? 'rgba(255,50,50,0.16)' : 'rgba(60,230,110,0.1)'; ctx.fillRect(L, T, A.S, A.S); ctx.strokeStyle = this.red ? 'rgba(255,70,60,0.9)' : 'rgba(80,240,120,0.8)'; ctx.lineWidth = 10; ctx.strokeRect(L + 14, T + 14, A.S - 28, A.S - 28); for (const b of m.balls) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 9, 0, Math.PI * 2); ctx.lineWidth = 5; ctx.stroke(); } }
    if (this.on('uturn') && this.turnT < PARTY_RULES.uturn.warn) { // a ring round each bolt that fills up into an arrow turning back
      const k = 1 - this.turnT / PARTY_RULES.uturn.warn, R = 32; ctx.lineCap = 'round';
      for (const b of m.balls) {
        if (!this.turns(b)) continue; const a = Math.atan2(b.vy, b.vx) - Math.PI / 2, e = a + Math.PI * 2 * 0.86 * k, hx = b.x + Math.cos(e) * R, hy = b.y + Math.sin(e) * R, q = e + Math.PI / 2;
        for (const [c, w] of [['rgba(20,8,44,0.55)', 13], ['#cdb4ff', 7]]) { ctx.strokeStyle = ctx.fillStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(b.x, b.y, R, a, e); ctx.stroke(); const z = w * 1.35 + 5; ctx.beginPath(); ctx.moveTo(hx + Math.cos(q) * z, hy + Math.sin(q) * z); ctx.lineTo(hx + Math.cos(q + 2.3) * z, hy + Math.sin(q + 2.3) * z); ctx.lineTo(hx + Math.cos(q - 2.3) * z, hy + Math.sin(q - 2.3) * z); ctx.closePath(); ctx.fill(); }
      }
      ctx.lineCap = 'butt';
    }
    for (const o of this.beach) { const s = 1 - Math.min(0.6, o.h / 700); ctx.fillStyle = `rgba(10,12,30,${0.3 * s})`; ctx.beginPath(); ctx.arc(o.x, o.y, PARTY_RULES.beach.r * s, 0, Math.PI * 2); ctx.fill(); if (!solid) continue; ['#ff3b4e', '#ffffff', '#1f8fff', '#ffffff', '#ffc81f', '#ffffff'].forEach((c, k) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.arc(o.x, o.y, PARTY_RULES.beach.r, k * 1.047 + t * 0.4, (k + 1) * 1.047 + t * 0.4); ctx.fill(); }); }
    if (!this.bomb || !this.on('bomb')) return;
    const { b, t: left, max } = this.bomb, p = this.nearest(b), hot = clamp(1 - left / max, 0, 1), blink = 0.5 + 0.5 * Math.sin(t * (8 + 22 * hot));
    if (p) { // the goal it would hit: its end of the floor glows
      const S = SIDES[p.i], [x0, y0] = toWorld(p.i, A.S / 2, 0), [x1, y1] = toWorld(p.i, A.S / 2, 190), g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(255,60,40,${0.35 + 0.4 * blink * hot})`); g.addColorStop(1, 'rgba(255,60,40,0)'); ctx.fillStyle = g;
      ctx.beginPath(); for (const [u, d] of [[0, 0], [A.S, 0], [A.S - 190, 190], [190, 190]]) { const [x, y] = toWorld(p.i, u, d); ctx.lineTo(x, y); } ctx.closePath(); ctx.fill();
      const [lx, ly] = toWorld(p.i, toLocal(p.i, b.x, b.y)[0], 0); ctx.strokeStyle = `rgba(255,120,80,${0.5 + 0.4 * blink})`; ctx.lineWidth = 4; ctx.setLineDash([12, 12]); ctx.lineDashOffset = -t * 60; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(lx, ly); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(20,8,8,0.6)'; ctx.beginPath(); ctx.arc(b.x, b.y, 34, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = blink > 0.5 ? '#ffe08a' : '#ff5030'; ctx.beginPath(); ctx.arc(b.x, b.y, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(left / max, 0, 1)); ctx.stroke(); // (what's left of the fuse)
  }
  build3d(R) {
    const halo = R.halo('#ff6a30', 130), spark = R.halo('#fff0b0', 40); halo.visible = spark.visible = false; R.root.add(halo, spark); const mats = {};
    const own = n => mats[n] || (mats[n] = mat3({ PaYellow: '#ffcc12', PaBeak: '#ff7414', PaEye: '#14141a', PaWhite: '#ffffff', PaRed: '#ff2f44', PaBlue: '#1684ff', PaSun: '#ffc010', PaPop: '#fff0c8', PaHusk: '#e0921a' }[n] || '#ffcc12', { roughness: n === 'PaYellow' ? 0.34 : 0.3, metalness: 0, envMap: R.metalEnv(), envMapIntensity: 0.35, emissive: n === 'PaYellow' ? '#6a4a00' : '#000000', emissiveIntensity: 0.35 }));
    const piece = name => { const g = new THREE.Group(), o = R.modelPiece('party', name); if (o) { o.traverse(q => { if (q.isMesh) { q.material = own(q.material.name.replace(/[._]\d+$/, '')); q.castShadow = true; } }); g.add(o); } g.visible = false; R.root.add(g); return g; };
    const corn = Array.from({ length: PARTY_RULES.popcorn.max }, () => piece('PaCorn')), beach = Array.from({ length: PARTY_RULES.beach.n }, () => { const g = piece('PaBeach'); g.rotation.set(rand(0, 6), rand(0, 6), 0); return g; });
    const ducks = Array.from({ length: SKY_BURST_MAX + 4 }, () => piece('PaDuck'));
    const bomb = new THREE.Group(), q = R.ballModel('boomer') || R.ballModel('nut'); if (q) { q.traverse(o => { if (o.isMesh) o.castShadow = true; }); bomb.add(q); } bomb.visible = false; R.root.add(bomb);
    return { bomb, ducks, corn, beach, axis: new THREE.Vector3(), halo, spark, head: [1, 1, 1, 1], t: 0, puff: 0 };
  }
  place3d(R, p) {
    if (!p) return; const m = this.m, t = m.time, dt = clamp(t - p.t, 0, 0.1); p.t = t; const duck = this.on('ducks') && p.ducks[0].children.length > 0, B = this.on('bomb') && this.bomb && this.bomb.b;
    p.ducks.forEach((g, k) => {
      const b = m.balls[k], o = R.bolts[k]; g.visible = duck && !!b && !(b.heavy > 0) && !(b.inWell > 0); if (o) o.ball.visible = !g.visible && b !== B && !(b && b.corn && p.corn[0].children.length); if (!g.visible) return;
      at3(g, b.x, b.y, 24 + 3 * Math.abs(Math.sin(t * 9 + k)) + (b.grab && b.grab.h || 0)); const v = Math.hypot(b.vx, b.vy); if (v > 5) g.rotation.set(0, Math.atan2(b.vx, b.vy), 0.22 * Math.sin(t * 9 + k)); g.scale.setScalar(1.4 * b.r / CFG.ballRadius);
    });
    let n = 0; for (const b of m.balls) { if (!b.corn || n >= p.corn.length) continue; const g = p.corn[n++]; g.visible = true; at3(g, b.x, b.y, 15 + 22 * Math.abs(Math.sin(t * 7 + n * 1.7))); g.rotation.set(t * 6 + n, t * 4 + n * 2, n); g.scale.setScalar(0.95 * Math.min(1, b.temp * 3)); } for (; n < p.corn.length; n++) p.corn[n].visible = false; // (popcorn hops as it goes)
    p.beach.forEach((g, k) => {
      const o = this.beach[k]; g.visible = !!o; if (!o) return; const r = PARTY_RULES.beach.r, v = Math.hypot(o.vx, o.vy), q = 0.12 * o.hit * Math.sin(o.hit * 9); at3(g, o.x, o.y, r + o.h); g.scale.set(1 + q, 1 - q, 1 + q).multiplyScalar(r / 50);
      if (v > 2) { p.axis.set(o.vy / v, 0, -o.vx / v); g.rotateOnWorldAxis(p.axis, v * dt / r); } // (rolling the way it goes)
    });
    p.bomb.visible = !!B; if (B) { const hot = 1 - this.bomb.t / this.bomb.max, k = 1.75 + 0.3 * hot * Math.sin(t * (8 + 22 * hot)); at3(p.bomb, B.x, B.y, 22); p.bomb.scale.setScalar(k); p.bomb.rotation.set(0.5 * Math.sin(t * 3), t * 1.5, 0.3 * Math.sin(t * 2.3)); } // (swelling up as the fuse runs out)
    p.halo.visible = p.spark.visible = !!B; if (B) { const hot = 1 - this.bomb.t / this.bomb.max, k = 0.5 + 0.5 * Math.sin(t * (8 + 22 * hot)); at3(p.halo, B.x, B.y, 20); p.halo.material.opacity = 0.35 + 0.5 * k; p.halo.scale.setScalar(110 + 70 * hot + 30 * k); at3(p.spark, B.x + 2, B.y, 48); p.spark.scale.setScalar(26 + 18 * Math.random()); }
    m.players.forEach((q, i) => { // heads swell, and go down with a wobble
      const s = R.sleds && R.sleds[i], h = s && s.bot && s.bot.userData.head; if (!h) return; const to = this.on('heads') ? Math.min(PARTY_RULES.heads.max, this.head[q.i]) : 1; // (it stops growing at some point, the count goes on)
      if (p.head[i] === 1 && to === 1) return;
      p.head[i] += (to - p.head[i]) * Math.min(1, dt * 8); if (Math.abs(p.head[i] - to) < 0.004) p.head[i] = to; const w = p.head[i], j = 0.05 * (w - 1) * Math.sin(t * 13 + i); h.scale.set(w * (1 + j), w * (1 - j), w * (1 + j));
    });
  }
}
SKY.party = SkyParty;
