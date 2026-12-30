// A boss: a big walking robot with its back to the top wall, in place of the top bot. Its goal is the glowing
// furnace mouth along the front of its body, guarded by a row of heavy legs. The legs lift one or two at a time
// (after a warning shake): a bolt through the open gap is a goal and hurts it. It plays through a fixed attack
// sequence for its current phase (BOSSES[id].seq), and every attack is announced first: its name pops up and
// aim lines or target marks show where it will hit.

class Boss {
  constructor(m, def) {
    this.m = m;
    this.def = def;
    // one on one (stage oneOnOne, not in co-op): just you against it, the side walls sealed; its own health for that
    this.solo = !!(m.stage && m.stage.oneOnOne) && !m.teams;
    this.hp = this.maxHp = Math.round((this.solo && def.soloHp || def.hp) * (def.hpScale || BOSS_HP_SCALE)[m.difficulty]);
    this.x = ARENA.CX;
    this.y = ARENA.T + def.h; // the body's top edge sits flush with the wall, so nothing gets behind it
    this.vx = 0;
    this.phase = 1;
    this.step = 0;     // position in the phase's sequence
    this.rest = 2.5;   // seconds until the next move
    this.move = null;  // the attack in progress: { key, def, t, ... }
    this.daze = 0;     // seconds left stunned (core wide open)
    this.sway = 0;
    this.flash = 0;
    this.lastBy = -1;
    this.drones = [];
    this.look = [ARENA.CX, ARENA.B];
    // its guards in front of the mouth: legs side by side (off: foot middle from the body's middle, hw: half-width,
    // lift: 0 planted .. 1 fully up, state: down | warn (shaking, about to lift) | up | drop (stomping back down)),
    // or (guard: 'hands') two huge hands that sweep back and forth across it (v: how fast a hand is moving)
    const span = this.span;
    if (def.guard === 'hands') {
      // (v4: reach: the hand's attack while it's out (smash / hurl, see reachHand); out: 0 at its post .. 1 at its
      // target; h: how high it is (0 on the floor .. 1 reared up); rx, ry: where it's going on the field)
      this.legs = [0, 1].map(k => ({ k, off: (k ? 1 : -1) * span * 0.5, hw: def.handW, lift: 0, state: 'down', t: 0, v: 0,
        reach: null, out: 0, h: 0, rx: 0, ry: 0 }));
      this.handT = 0;
    } else {
      const n = def.legs, step = 2 * span / n;
      this.legs = Array.from({ length: n }, (_, k) => ({ k, off: -span + step * (k + 0.5), hw: step / 2, lift: 0, state: 'down', t: 0, v: 0 }));
    }
    this.legT = 2;
    this.lastLeg = -1;
    this.introT = 0; // its entrance, during the countdown (see introTick)
    this.dieT = 0;   // its destruction, once beaten (the 3D view plays it)
  }

  // The match countdown is its entrance: its name and title fill the screen while it powers up (the 3D view
  // raises it and lights its eyes), then it roars.
  introTick(dt) {
    const m = this.m, d = this.def, was = this.introT;
    if (!was && !m.cineT) { // (an epic entrance letterboxes his name itself: UI.drawCine)
      m.title(d.name, d.color, 2.6, 46, -120); // (above the countdown numbers)
      if (d.title) m.title(d.title.toUpperCase(), '#ffffff', 2.6, 20, -78);
    }
    this.introT += dt;
    if (was < 1.4 && this.introT >= 1.4) {
      m.shake = Math.max(m.shake, 14);
      m.rings.push({ x: this.x, y: this.front, r: 20, max: 420, color: d.color });
      m.burst(this.x, this.front, d.color, 40, 360);
      Sound.ko();
    }
  }

  get bottom() { return this.y + this.def.h; }     // the body's front face: the furnace mouth
  get front() { return this.bottom + this.def.footH; } // the front of its feet: everything it guards is behind this
  get span() { return this.def.w - 40; }            // half-width of the mouth (the legs cover it; cannons sit outside)
  get pulling() { const mv = this.move; return !!mv && mv.key === 'magnet' && mv.t >= mv.def.warn; }
  // where its two shoulder cannons fire from (side -1 left, 1 right), just outside the legs
  muzzle(side) { return [this.x + side * (this.def.w - 16), this.bottom + 16]; }
  ventsOpen() { return (this.m.time % VENTS.every) < VENTS.open; }
  legOpen(l) { return l.lift > 0.55 || l.out > 0.3; } // (a King's hand out on an attack has left its post)
  // phase-dependent leg setting
  legVal(key) { const v = this.def[key]; return Array.isArray(v) ? v[Math.min(v.length, this.phase) - 1] : v; }
  // The open stretches of the mouth a bolt fits through, as [from, to] offsets from the body's middle.
  gaps() {
    const span = this.span, r = CFG.ballRadius, out = [];
    const closed = this.legs.filter(l => !this.legOpen(l)).map(l => [l.off - l.hw, l.off + l.hw]).sort((a, b) => a[0] - b[0]);
    let at = -span;
    for (const [a, b] of [...closed, [span, span]]) {
      if (Math.min(a, span) - at >= 2 * r + 4) out.push([at, Math.min(a, span)]);
      at = Math.max(at, b);
    }
    return out;
  }
  // Where a bot should aim: the middle of the widest gap (or the middle of the mouth).
  aimSpot() {
    const best = this.gaps().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    return [this.x + (best ? (best[0] + best[1]) / 2 : 0), this.bottom];
  }

  // The king's hands sweep back and forth across its hoard, out of step (faster in later phases), so the gaps
  // between and beside them wander. Dazed, they lift right off; before a ground pound they rise, then slam.
  updateHands(dt) {
    const mv = this.move, span = this.span, clap = mv && mv.key === 'clap' ? mv : null;
    const toward = (l, to, speed) => { l.lift += clamp(to - l.lift, -speed * dt, speed * dt); };
    if (this.daze <= 0 && !clap) this.handT += dt * this.legVal('handSpeed');
    for (const l of this.legs) {
      if (l.reach) { this.reachHand(l, dt); continue; } // (out on an attack)
      l.out = Math.max(0, l.out - dt * 4); l.h = Math.max(0, l.h - dt * 3);
      // a steady, readable rhythm (mirrored): out at the ends with the middle open (a long pause: shoot between
      // them!), then together in the middle for a moment (his sides open), and back out. Faster every phase
      // (handSpeed), never random.
      const p = (this.handT / Math.PI) % 2, tri = p < 1 ? p : 2 - p, f = clamp((tri - 0.1) / 0.5, 0, 1);
      // meet: how close to the middle a hand comes, where the two meet fingertip to fingertip (the 3D hands are a
      // little wider than their hitbox: closer in, they'd pass through each other)
      const e = f * f * (3 - 2 * f), s = l.k ? 1 : -1, meet = l.hw + 8;
      let want = s * (meet + (span - l.hw - meet) * e), speed = 700;
      if (clap) { // spread wide to the ends, then slam together in the middle
        if (clap.t < clap.def.warn) want = s * (span - l.hw);
        else { want = s * meet; speed = 2400; }
      }
      const o = l.off;
      l.off += clamp(want - l.off, -speed * dt, speed * dt);
      l.v = (l.off - o) / dt;
      l.state = this.daze > 0 ? 'up' : 'down';
      if (this.daze > 0) toward(l, 1, 4);
      else if (mv && mv.key === 'slam' && mv.t < mv.def.warn) toward(l, 0.45, 2);
      else toward(l, 0, 8);
    }
  }

  // Where a hand is on the field: its post in front of the hoard, out toward its target (l.out).
  handPos(l) {
    const gx = this.x + l.off, gy = this.bottom + this.def.footH / 2, e = l.out * l.out * (3 - 2 * l.out);
    return [gx + (l.rx - gx) * e, gy + (l.ry - gy) * e];
  }

  // Send a hand out on an attack: 'smash' at the spot (x, y), or 'hurl' for the bolt b.
  sendHand(l, kind, md, x, y, b = null) {
    l.reach = { kind, md, st: 'rise', t: 0, b };
    l.rx = x; l.ry = y;
  }

  // A hand out on an attack: rear up (warn), fly out (fly), then for a smash slam down (shockwave), lie there (down);
  // for a hurl snatch its bolt and wind up (hold), then throw it at a goal; then fly back to its post (back).
  reachHand(l, dt) {
    const R = l.reach, md = R.md, m = this.m;
    R.t += dt;
    l.v = 0;
    if (R.b && R.st !== 'hold' && R.st !== 'back') { // (a hurl follows its bolt until it's caught)
      if (!m.balls.includes(R.b) || R.b.scoring !== -1 || R.b.held || (R.b.grab && R.b.grab.hand !== l)) R.b = null;
      else if (R.st === 'rise' || R.st === 'fly') { l.rx = R.b.x; l.ry = R.b.y; }
    }
    if (R.st === 'rise') {
      l.h = Math.min(1, R.t / (md.warn * 0.6));
      if (R.t >= md.warn) { R.st = 'fly'; R.t = 0; Sound.fx('warp'); }
    } else if (R.st === 'fly') {
      l.out = Math.min(1, R.t / md.fly);
      l.h = 1 - 0.6 * l.out + Math.sin(l.out * Math.PI) * 0.4;
      if (l.out >= 1) {
        R.t = 0;
        if (R.kind === 'smash') { R.st = 'down'; l.h = 0; this.slamHand(l, md); }
        else if (R.b) { R.st = 'hold'; R.b.grab = { hand: l }; Object.assign(R.b, { vx: 0, vy: 0, owner: -1, fire: false, curve: null, trail: [] }); m.burst(l.rx, l.ry, '#ffd700', 12, 180); Sound.paddle(300); }
        else R.st = 'back'; // (its bolt got away)
      }
    } else if (R.st === 'down') {
      l.h = 0;
      if (R.t >= md.down) { R.st = 'back'; R.t = 0; }
    } else if (R.st === 'hold') { // wind up: lifted, pulled back a little toward him
      l.h = Math.min(0.7, R.t / md.hold);
      if (R.t >= md.hold) { this.throwFromHand(l, md); R.st = 'back'; R.t = 0; }
    } else if (R.st === 'back') {
      l.out = Math.max(0, 1 - R.t / md.back);
      l.h = Math.sin(l.out * Math.PI) * 0.5;
      if (l.out <= 0) { l.reach = null; l.h = 0; }
    }
    l.lift = 0;
  }

  // A hand slams down at its target: a shockwave flings the bolts round it out (it never touches your sled).
  slamHand(l, md) {
    const m = this.m, cx = l.rx, cy = l.ry;
    m.rings.push({ x: cx, y: cy, r: 20, max: md.r * 1.3, color: '#ffd700' });
    m.burst(cx, cy, '#c9d4e3', 26, 300);
    m.shake = Math.max(m.shake, 12);
    Sound.smash();
    for (const b of m.balls) {
      if (b.held || b.grab || b.scoring !== -1) continue;
      const dx = b.x - cx, dy = b.y - cy, dist = Math.hypot(dx, dy);
      if (dist > md.r || dist < 1) continue;
      const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), md.kick));
      b.curve = null; b.vx = dx / dist * sp; b.vy = dy / dist * sp;
    }
  }

  // Throw a hand's caught bolt at a goal, hard.
  throwFromHand(l, md) {
    const m = this.m, b = l.reach.b, alive = this.targets();
    if (!b || !m.balls.includes(b) || !alive.length) return;
    b.grab = null;
    const s = this.goalSpot(pick(alive).i), [tx, ty] = toWorld(s.i, s.u, 0), dist = Math.hypot(tx - b.x, ty - b.y) || 1;
    const sp = Math.min(m.speedCap(), (300 + m.time * 1.1) * md.speed * BOSS_PACE.shot[m.difficulty]);
    b.vx = (tx - b.x) / dist * sp; b.vy = (ty - b.y) / dist * sp;
    b.owner = -1;
    m.rings.push({ x: b.x, y: b.y, r: 10, max: 120, color: '#ffd700' });
    m.shake = Math.max(m.shake, 6);
    Sound.smash();
  }

  // The legs: lift one (or more, later on) at a time after a warning shake, and stomp back down.
  // Dazed, they all buckle up (the whole mouth is open); a ram walks on them; a ground pound rears them all up first.
  updateLegs(dt) {
    if (this.def.guard === 'hands') { this.updateHands(dt); return; }
    const m = this.m, mv = this.move;
    const toward = (l, to, speed) => { l.lift += clamp(to - l.lift, -speed * dt, speed * dt); };
    if (this.daze > 0) { for (const l of this.legs) { l.state = 'up'; l.t = this.daze; toward(l, 1, 4); } return; }
    if (mv && mv.key === 'slam' && mv.t < mv.def.warn) { for (const l of this.legs) { l.state = 'drop'; toward(l, 0.45, 2); } return; }
    if (mv && mv.key === 'inferno') { // shaking, then every leg rears up: the whole mouth is open while it sprays fire
      const go = mv.t >= mv.def.warn;
      for (const l of this.legs) { l.state = go ? 'up' : 'warn'; l.t = 0.3; toward(l, go ? 1 : 0, 5); }
      return;
    }
    if (mv && mv.key === 'charge' && mv.t >= mv.def.warn) { // walking: feet barely leave the ground, never open
      this.legs.forEach((l, k) => { l.state = 'down'; l.lift = Math.max(0, Math.sin(m.time * 14 + k * Math.PI)) * 0.3; });
      return;
    }
    const up = this.legs.filter(l => l.state === 'warn' || l.state === 'up').length;
    if ((this.legT -= dt) <= 0 && up < this.legVal('legMax')) {
      const pickFrom = this.legs.filter(l => l.state === 'down' && l.k !== this.lastLeg);
      if (pickFrom.length) {
        const l = pick(pickFrom);
        l.state = 'warn';
        l.t = this.def.legWarn;
        this.lastLeg = l.k;
      }
      this.legT = this.legVal('legEvery') * rand(0.8, 1.2);
    }
    for (const l of this.legs) {
      if (l.state === 'warn' && (l.t -= dt) <= 0) { l.state = 'up'; l.t = this.legVal('legUp'); }
      else if (l.state === 'up') { toward(l, 1, 5); if ((l.t -= dt) <= 0) l.state = 'drop'; }
      else if (l.state === 'drop') {
        toward(l, 0, 7);
        if (l.lift <= 0) { // stomp
          l.state = 'down';
          const fx = this.x + l.off;
          m.burst(fx, this.front, '#c9d4e3', 10, 160);
          m.shake = Math.max(m.shake, 3);
          Sound.wall();
          for (const b of m.balls) { // a bolt caught under a stomping foot is kicked out in front of it
            if (b.held || b.grab || b.scoring !== -1 || Math.abs(b.x - fx) > l.hw + b.r || b.y > this.front + b.r || b.y < this.bottom) continue;
            b.y = this.front + b.r + 1;
            b.vy = Math.abs(b.vy) + 120;
          }
        }
      } else if (l.state === 'down') toward(l, 0, 7);
    }
  }

  // the rival bots it can shoot at
  targets() { return this.m.alivePlayers(); }
  goalSpot(i) { return { i, u: rand(CFG.corner + 45, ARENA.S - CFG.corner - 45) }; }

  update(dt) {
    const m = this.m, d = this.def;
    this.flash = Math.max(0, this.flash - dt);
    this.daze = Math.max(0, this.daze - dt);

    const mv = this.move, x0 = this.x;
    if (mv && mv.key === 'charge' && mv.t >= mv.def.warn) {
      // ram: along the wall to one end, to the other, and back to the middle
      const k = clamp((mv.t - mv.def.warn) / mv.def.dur, 0, 1), lo = ARENA.L + d.w + 6, hi = ARENA.R - d.w - 6;
      const path = [mv.from, mv.dir < 0 ? lo : hi, mv.dir < 0 ? hi : lo, ARENA.CX];
      const seg = Math.min(2, Math.floor(k * 3)), f = k * 3 - seg, e = f * f * (3 - 2 * f);
      this.x = path[seg] + (path[seg + 1] - path[seg]) * e;
    } else if (this.daze <= 0) {
      this.sway += dt;
      const want = ARENA.CX + Math.sin(this.sway * d.sway[0]) * d.sway[1];
      this.x += clamp(want - this.x, -110 * dt, 110 * dt);
    }
    this.vx = (this.x - x0) / dt;
    this.updateLegs(dt);

    for (const [k, dr] of this.drones.entries()) { // guard drones patrol in front of its legs
      dr.flash = Math.max(0, dr.flash - dt);
      if (dr.hp <= 0 && (dr.back -= dt) <= 0) { dr.hp = d.droneHp; m.burst(dr.x, dr.y, d.color, 12, 160); }
      dr.x = this.x + Math.sin(m.time * 1.5 + k * Math.PI) * d.w * 0.75;
      dr.y = this.front + 44 + Math.cos(m.time * 3 + k) * 8;
    }

    let near = null, nd = Infinity; // the visor follows the closest bolt
    for (const b of m.balls) { const dd = (b.x - this.x) ** 2 + (b.y - this.y) ** 2; if (dd < nd) { nd = dd; near = b; } }
    if (near) this.look = [near.x, near.y];

    if (!mv) {
      if (this.daze > 0 || (this.rest -= dt) > 0) return;
      this.start();
      return;
    }
    mv.t += dt;
    this.tick(mv);
  }

  // Begin the next attack in the phase's sequence.
  start() {
    const m = this.m, d = this.def, seq = d.seq[this.phase - 1];
    let key = seq[this.step % seq.length];
    if (key === 'drones' && this.drones.length) { this.step++; key = seq[this.step % seq.length]; }
    const md = BOSS_MOVES[key], mv = { key, def: md, t: 0, shots: 0 };
    const alive = this.targets();
    if (!alive.length) return;
    if (key.startsWith('volley')) {
      const n = md.n, spread = n > 3 ? 1.5 : 1.1;
      mv.angles = Array.from({ length: n }, (_, k) => Math.PI / 2 + (k / (n - 1) - 0.5) * spread + rand(-0.06, 0.06));
    } else if (key === 'aimed') mv.spots = [this.goalSpot(pick(alive).i)];
    else if (key === 'rapid') mv.spots = Array.from({ length: md.n }, (_, k) => this.goalSpot(alive[k % alive.length].i));
    else if (key === 'charge') { mv.from = this.x; mv.dir = this.x > ARENA.CX ? -1 : 1; }
    else if (key === 'beam') { // from one side of the field to the other (either way round)
      const s = Math.random() < 0.5 ? -1 : 1;
      Object.assign(mv, { a0: Math.PI / 2 - s * md.sweep / 2, a1: Math.PI / 2 + s * md.sweep / 2, a: null, scorch: [] });
    } else if (key === 'smash' || key === 'double' || key === 'hurl') { // (the King's hands: see sendHand)
      const free = this.legs.filter(l => !l.reach);
      const loose = m.balls.filter(b => b.scoring === -1 && !b.held && !b.grab && b.y > this.front + 70 && b.y < ARENA.B - 60);
      if (key === 'hurl' && loose.length && free.length) {
        const b = loose.sort((a, c) => a.y - c.y)[0]; // (the nearest to him)
        const l = free.sort((a, c) => Math.abs(this.x + a.off - b.x) - Math.abs(this.x + c.off - b.x))[0];
        this.sendHand(l, 'hurl', md, b.x, b.y, b);
        m.tip('hurl', b.x, b.y, 30, 'GRAB & HURL', 'His hand snatches a bolt and throws it at your core. While it\'s out, its side of his hoard is open!', '#ffd700');
      } else {
        const smd = key === 'hurl' ? BOSS_MOVES.smash : md; // (nothing to grab: a smash instead)
        const spots = key === 'double' ? [-1, 1].map(s => this.smashSpot(s)) : [this.smashSpot(0)];
        free.slice(0, spots.length).forEach((l, k) => this.sendHand(l, 'smash', smd, ...spots[key === 'double' ? (l.k ? 1 : 0) : k]));
        m.tip('smash', spots[0][0], spots[0][1], 30, 'GAUNTLET SMASH', 'A hand slams down where its shadow is: bolts fly. While it\'s out, his hoard is open!', '#ffd700');
      }
    }
    this.move = mv;
    m.notice(md.name, '#ffffff');
    Sound.power();
  }

  finish() {
    this.move = null;
    this.step++;
    this.rest = this.def.rest[this.phase - 1] * BOSS_PACE.rest[this.m.difficulty];
  }

  tick(mv) {
    const m = this.m, md = mv.def, d = this.def;
    const go = mv.t >= md.warn;
    switch (mv.key) {
      case 'volley3': case 'volley5':
        if (!go) return;
        mv.angles.forEach((a, k) => {
          const [x, y] = this.muzzle(k < mv.angles.length / 2 ? -1 : 1);
          this.fire(x, y, Math.cos(a), Math.sin(a), 1);
        });
        Sound.smash();
        this.finish();
        break;
      case 'aimed': case 'rapid': {
        const gap = md.gap || 0;
        while (mv.shots < mv.spots.length && mv.t >= md.warn + mv.shots * gap) {
          const s = mv.spots[mv.shots++];
          if (!m.players[s.i].alive) continue;
          const [tx, ty] = toWorld(s.i, s.u, 0), side = tx < this.x ? -1 : 1, [x, y] = this.muzzle(side);
          const dist = Math.hypot(tx - x, ty - y);
          this.fire(x, y, (tx - x) / dist, (ty - y) / dist, 1.3);
          Sound.smash();
        }
        if (mv.shots >= mv.spots.length) this.finish();
        break;
      }
      case 'slam': {
        if (!go) return;
        const cx = this.x, cy = this.front, R = 300;
        m.rings.push({ x: cx, y: cy, r: 20, max: R, color: d.color });
        m.shake = Math.max(m.shake, 14);
        Sound.smash();
        for (const b of m.balls) {
          if (b.held || b.grab || b.scoring !== -1) continue;
          const dx = b.x - cx, dy = b.y - cy, dist = Math.hypot(dx, dy);
          if (dist > R || dist < 1) continue;
          b.curve = null;
          const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 340) * 1.15);
          b.vx = dx / dist * sp;
          b.vy = Math.abs(dy / dist) * sp;
        }
        this.stun(md.daze);
        this.finish();
        break;
      }
      case 'charge':
        if (mv.t >= md.warn + md.dur) { this.stun(md.daze); this.finish(); }
        break;
      case 'junk':
        if (!go) return;
        for (let k = 0; k < md.n; k++) m.dropJunk();
        this.finish();
        break;
      case 'magnet':
        if (mv.t >= md.warn + md.dur) { this.fireGrabbed(); this.finish(); }
        break;
      case 'inferno': { // cannons spray bolts, left and right in turn, in a wide fan
        if (!go) return;
        const t = mv.t - md.warn;
        while (mv.shots < Math.floor(t / md.gap)) {
          const side = mv.shots++ % 2 ? 1 : -1, a = Math.PI / 2 + rand(-0.75, 0.75), [x, y] = this.muzzle(side);
          this.fire(x, y, Math.cos(a), Math.sin(a), 1.1);
          m.burst(x, y, '#ff7a1a', 14, 220);
        }
        if (Math.random() < 0.3) m.burst(this.x + rand(-d.w, d.w), this.y - rand(0, 30), '#ff9a3a', 2, 140);
        if (t >= md.dur) { Sound.smash(); this.finish(); }
        break;
      }
      case 'clap': {
        if (!go) return;
        const t = mv.t - md.warn;
        if (!mv.clapped && t >= 0.22) { // the hands meet: a shockwave blasts nearby bolts out into the field
          mv.clapped = true;
          m.rings.push({ x: this.x, y: this.front, r: 20, max: 260, color: '#ffd700' });
          m.burst(this.x, this.front, '#ffd700', 36, 320);
          m.shake = Math.max(m.shake, 12);
          Sound.smash();
          for (const b of m.balls) {
            if (b.held || b.grab || b.scoring !== -1 || Math.abs(b.x - this.x) > 200 || b.y > this.front + 200) continue;
            const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 380) * 1.2), dx = (b.x - this.x) / 200;
            b.curve = null;
            b.vx = dx * sp * 0.7;
            b.vy = sp * Math.sqrt(Math.max(0.3, 1 - dx * dx * 0.49));
          }
        }
        if (t >= 0.22 + md.hold) this.finish();
        break;
      }
      case 'beam': {
        if (!go) { if (!mv.hum && mv.t > md.warn - 0.6) { mv.hum = true; Sound.fx('charge'); } return; }
        const f = clamp((mv.t - md.warn) / md.dur, 0, 1), e = f * f * (3 - 2 * f);
        mv.a = mv.a0 + (mv.a1 - mv.a0) * e;
        if (!mv.fired) { mv.fired = true; Sound.fx('zap'); m.shake = Math.max(m.shake, 8); }
        const [ox, oy] = this.beamOrigin(), c = Math.cos(mv.a), s = Math.sin(mv.a), L = this.beamLen(mv.a);
        const dir = Math.sign(mv.a1 - mv.a0), nx = -s * dir, ny = c * dir; // (the way it's sweeping)
        for (const b of m.balls) { // a bolt it touches is knocked on ahead of it, and is his now
          if (b.held || b.grab || b.scoring !== -1 || (b.beamT || 0) > m.time) continue;
          const px = b.x - ox, py = b.y - oy, along = px * c + py * s, off = px * -s + py * c;
          if (along < 0 || along > L || Math.abs(off) > b.r + md.w) continue;
          b.x = ox + c * along + nx * (b.r + md.w + 2);
          b.y = oy + s * along + ny * (b.r + md.w + 2);
          const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), md.kick) * 1.1);
          let vx = nx + c * 0.45, vy = ny + s * 0.45;
          const vl = Math.hypot(vx, vy); vx /= vl; vy /= vl;
          b.vx = vx * sp; b.vy = vy * sp;
          Object.assign(b, { owner: -1, fire: false, curve: null, beamT: m.time + 0.35 });
          m.burst(b.x, b.y, '#ff2d55', 12, 220);
          Sound.wall(sp);
        }
        const ex = ox + c * L, ey = oy + s * L, last = mv.scorch[mv.scorch.length - 1];
        if (!last || Math.hypot(ex - last[0], ey - last[1]) > 26) mv.scorch.push([ex, ey]);
        if (Math.random() < 0.6) m.burst(ex, ey, pick(['#ff2d55', '#ffb0c8', '#ffffff']), 3, 200);
        if (f >= 1) this.finish();
        break;
      }
      case 'smash': case 'double': case 'hurl': // (the hands do the work: done once they're all home)
        if (mv.t > 0.1 && this.legs.every(l => !l.reach)) this.finish();
        break;
      case 'drones':
        if (!go) return;
        this.drones =Array.from({ length: d.drones }, (_, k) => ({ k, x: this.x, y: this.front + 44, r: 16, hp: d.droneHp, back: 0, flash: 0 }));
        m.burst(this.x, this.front + 30, d.color, 30, 300);
        this.finish();
        break;
    }
  }

  // Where a hand smashes (side: -1 the left half, 1 the right, 0 anywhere): on a loose bolt in the players' half if
  // there is one there, or else out in front of a player's goal; kept clear of the walls and corner pillars.
  smashSpot(side) {
    const m = this.m, { L, R, B } = ARENA, mid = ARENA.CX;
    const ok = (x, y) => (side < 0 ? x < mid : side > 0 ? x > mid : true) && y > this.front + 150;
    const loose = m.balls.filter(b => b.scoring === -1 && !b.held && !b.grab && ok(b.x, b.y));
    let x, y;
    if (loose.length && Math.random() < 0.6) ({ x, y } = pick(loose));
    else {
      const p = pick(this.targets()), [gx, gy] = toWorld(p.i, rand(CFG.corner + 90, ARENA.S - CFG.corner - 90), 190);
      [x, y] = [gx, gy];
      if (side) x = mid + side * rand(90, ARENA.S * 0.3);
    }
    return [clamp(x, L + 110, R - 110), clamp(y, this.front + 150, B - 140)];
  }

  stun(t) {
    this.daze = t;
    this.m.notice(this.def.guard === 'hands' ? 'DAZED! HIS HANDS ARE UP: HIT HIM!' : 'DAZED! ITS LEGS ARE UP: HIT IT!', '#ffe066');
  }

  // Fire one of the boss's own bolts. Skipped when the field is already full.
  fire(x, y, dx, dy, mult) {
    const m = this.m;
    if (m.fieldCount() >= m.boltCap(this.def.maxBalls)) return; // (5-6 at most, see BOLTS)
    const sp = Math.min(m.speedCap() * 0.85, (300 + m.time * 1.1) * mult * BOSS_PACE.shot[m.difficulty]);
    m.spawnBall(x, y, dx * sp, dy * sp, -1, true);
    m.burst(x, y, this.def.color, 10, 160);
  }

  // The Crown Beam's origin on the field (the 3D view fires it down from his crown) and its length at angle a: out
  // to the arena's edge.
  beamOrigin() { return [this.x, this.front]; }
  beamLen(a) {
    const [ox, oy] = this.beamOrigin(), c = Math.cos(a), s = Math.sin(a);
    let L = 3000;
    if (s > 1e-3) L = Math.min(L, (ARENA.B - oy) / s);
    if (c > 1e-3) L = Math.min(L, (ARENA.R - ox) / c); else if (c < -1e-3) L = Math.min(L, (ARENA.L - ox) / c);
    return L;
  }

  // Magnet pull: where bolts are bent toward ([x, y, strength, reach]), or null.
  pull() { return this.pulling ? [this.x, this.front, 950, 400] : null; }

  // A caught bolt rides along in front of its feet until the pull ends.
  ride(b) {
    if (b.grab.hand) { [b.x, b.y] = this.handPos(b.grab.hand); b.rot += 0.2; return; } // (in his fist, for a hurl)
    b.x = this.x + b.grab.off;
    b.y = this.front + b.r + 1;
    b.rot += 0.15;
  }

  fireGrabbed() {
    const m = this.m, alive = this.targets();
    let n = 0;
    for (const b of m.balls) {
      if (!b.grab) continue;
      b.grab = null;
      const s = this.goalSpot(pick(alive).i), [tx, ty] = toWorld(s.i, s.u, 0), dist = Math.hypot(tx - b.x, ty - b.y);
      const sp = Math.min(m.speedCap(), 420 + m.time * 0.8);
      b.vx = (tx - b.x) / dist * sp;
      b.vy = (ty - b.y) / dist * sp;
      n++;
    }
    if (n) {
      m.rings.push({ x: this.x, y: this.front, r: 20, max: 220, color: '#ff5d8f' });
      Sound.smash();
      m.shake = Math.max(m.shake, 6);
    }
  }

  // ---------- bolts hitting the boss ----------

  collide(b) {
    const m = this.m, d = this.def;
    for (const l of this.legs) { // a King's hand lying on the field after a smash is a solid block
      const R = l.reach;
      if (!R || R.st !== 'down') continue;
      if (m.bounceCircle(b, l.rx, l.ry, R.md.hand) !== null) { Sound.wall(Math.hypot(b.vx, b.vy)); return; }
    }
    for (const dr of this.drones) {
      if (dr.hp <= 0 || m.bounceCircle(b, dr.x, dr.y, dr.r) === null) continue;
      dr.flash = 0.15;
      Sound.wall(Math.hypot(b.vx, b.vy));
      if (b.owner >= 0 && --dr.hp <= 0) { // knocked out for a while
        dr.back = d.droneBack;
        m.burst(dr.x, dr.y, '#ffffff', 18, 240);
      }
    }
    // planted feet (or the king's hands) are solid blocks in front of the mouth (the outer two have the gold toes,
    // the hands gold rings). A sweeping hand bats bolts along with it.
    for (const l of this.legs) {
      if (this.legOpen(l)) continue;
      const hit = this.bounceRect(b, this.x + l.off, this.bottom + d.footH / 2, l.hw - 2, d.footH / 2);
      if (!hit) continue;
      if (d.guard !== 'hands' && Math.abs(hit.nx) > 0.5 && Math.sign(l.v) === Math.sign(hit.nx)) b.vx += l.v * 0.9; // (the King's hands don't bat bolts off at odd angles: a clean bounce)
      if (this.pulling) { this.grab(b); return; }
      if ((l.k === 0 || l.k === this.legs.length - 1) && hit.ny > 0.6 && b.owner >= 0 && this.ventsOpen()) {
        if (b.owner === 0) m.ventHits++;
        m.burst(b.x, b.y, '#ffd700', 12, 200);
        Sound.power();
        return;
      }
      Sound.wall(Math.hypot(b.vx, b.vy));
      return;
    }
    const hit = this.bounceBody(b);
    if (!hit) return;
    if (hit.ny > 0.6) { // into the mouth through a gap between its guards: a goal
      const dx = b.x - this.x;
      if (Math.abs(dx) < this.span && !this.legs.some(l => !this.legOpen(l) && Math.abs(dx - l.off) < l.hw)) { this.goalHit(b); return; }
    }
    if (this.pulling) { this.grab(b); return; }
    Sound.wall(Math.hypot(b.vx, b.vy));
  }

  // Bounce a bolt off a box (center x, y; half sizes hx, hy). Returns the contact normal, or null.
  bounceRect(b, x, y, hx, hy) {
    const cx = clamp(b.x, x - hx, x + hx), cy = clamp(b.y, y - hy, y + hy);
    let nx = b.x - cx, ny = b.y - cy, dist = Math.hypot(nx, ny);
    if (dist >= b.r) return null;
    if (dist < 0.01) { // inside: out the front or the nearer side
      const ex = hx - Math.abs(b.x - x), ey = y + hy - b.y;
      if (ex < ey) { nx = Math.sign(b.x - x) || 1; ny = 0; } else { nx = 0; ny = 1; }
      dist = 1;
    }
    nx /= dist; ny /= dist;
    if (Math.abs(nx) > Math.abs(ny)) b.x = x + Math.sign(nx) * (hx + b.r + 0.5);
    else b.y = y + Math.sign(ny) * (hy + b.r + 0.5);
    const vn = b.vx * nx + b.vy * ny;
    if (vn >= 0) return { nx, ny };
    b.vx = (b.vx - 2 * vn * nx) * CFG.wallBounce;
    b.vy = (b.vy - 2 * vn * ny) * CFG.wallBounce;
    return { nx, ny };
  }

  // Bounce a bolt off the body (a box flush with the top wall). Returns the contact normal, or null.
  bounceBody(b) {
    const d = this.def, cx = clamp(b.x, this.x - d.w, this.x + d.w), cy = clamp(b.y, this.y - d.h, this.bottom);
    let nx = b.x - cx, ny = b.y - cy, dist = Math.hypot(nx, ny);
    if (dist >= b.r) return null;
    if (dist < 0.01) { // inside (it moved onto the bolt): push it out underneath or to the nearer end
      const ex = d.w - Math.abs(b.x - this.x), ey = this.bottom - b.y;
      if (ex < ey) { nx = Math.sign(b.x - this.x) || 1; ny = 0; } else { nx = 0; ny = 1; }
      dist = 1;
    }
    nx /= dist; ny /= dist;
    const sx = this.x + Math.sign(nx) * (d.w + b.r + 0.5);
    // pushed out the side into a corner pillar (the body squeezed it there): push it out underneath instead
    if (Math.abs(nx) > Math.abs(ny) && this.m.pillars.some(pl => Math.hypot(sx - pl.x, b.y - pl.y) < CFG.pillar + b.r)) { nx = 0; ny = 1; }
    if (Math.abs(nx) > Math.abs(ny)) b.x = sx;
    else b.y = this.bottom + b.r + 0.5;
    let vn = b.vx * nx + b.vy * ny;
    if (Math.abs(nx) > 0.5 && Math.sign(this.vx) === Math.sign(nx)) { // a ramming boss bats bolts away
      b.vx += this.vx * 0.8;
      vn = Math.min(vn, -1);
    }
    if (vn >= 0) return null;
    b.vx -= 2 * vn * nx;
    b.vy -= 2 * vn * ny;
    const sp = Math.hypot(b.vx, b.vy), k = clamp(sp, 200, this.m.speedCap()) / sp;
    b.vx *= k; b.vy *= k;
    return { nx, ny };
  }

  // A bolt went into the furnace mouth: it's swallowed, and if a bot hit it, that's damage.
  goalHit(b) {
    const m = this.m, d = this.def;
    b.eaten = true;
    if (b.fake) { m.shatter(b); return; } // (a Mirror Shot's copy)
    m.burst(b.x, this.bottom, '#ff9f43', 18, 220);
    if (b.owner < 0) { Sound.wall(); return; } // its own bolt: just swallowed
    const dmg = b.fire ? 2 : 1, p = m.players[b.owner];
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.18;
    this.lastBy = b.owner;
    p.dmg += dmg;
    m.kitHeal(b.owner);
    m.burst(b.x, b.y, d.color, 16, 240);
    m.shake = Math.max(m.shake, 5);
    Sound.goal(0.45); // a big robot: a deeper voice
    if (this.hp <= 0) {
      if (m.stage && m.stage.epic) { m.slowT = EPIC.ko; m.title('THE KING HAS FALLEN!', '#ffd700', 3.2, 44, -60); }
      m.bossDown();
      return;
    }
    const ph = 1 + d.phaseAt.filter(f => this.hp <= this.maxHp * f).length;
    if (ph > this.phase) this.nextPhase(ph);
  }

  grab(b) {
    const m = this.m;
    b.grab = { off: clamp(b.x - this.x, -this.def.w + b.r, this.def.w - b.r) };
    b.vx = b.vy = 0;
    b.owner = -1;
    b.fire = false;
    b.curve = null;
    b.trail = [];
    m.burst(b.x, b.y, '#ff5d8f', 8, 120);
    Sound.paddle(Math.hypot(b.vx, b.vy));
  }

  // A new phase interrupts whatever it was doing, roars, and starts the new sequence.
  nextPhase(ph) {
    const m = this.m, d = this.def;
    if (this.move && this.move.key === 'magnet') this.fireGrabbed();
    for (const l of this.legs) { // (a hand out on an attack drops what it holds and heads home)
      const R = l.reach;
      if (!R) continue;
      if (R.b && R.b.grab && R.b.grab.hand === l) { R.b.grab = null; R.b.vy = 260; R.b.vx = rand(-120, 120); }
      R.b = null;
      if (R.st !== 'back') { R.st = 'back'; R.t = (1 - l.out) * R.md.back; }
    }
    this.phase = ph;
    this.step = 0;
    this.move = null;
    this.daze = 0;
    this.rest = 1.6;
    m.rings.push({ x: this.x, y: this.front, r: 20, max: 360, color: d.color });
    m.shake = Math.max(m.shake, 16);
    m.notice(d.phaseNames[ph - 1], d.color);
    m.burst(this.x, this.front, d.color, 40, 360);
    Sound.ko();
    if (m.stage && m.stage.epic) { // the final boss: everything slows as he rages, and his castle darkens (Render3D)
      m.slowT = EPIC.phase;
      m.phaseFx = { ph, real: 0 };
      for (const b of m.balls) { // his roar blasts the bolts near him away
        const dx = b.x - this.x, dy = b.y - this.front, dist = Math.hypot(dx, dy);
        if (b.held || b.grab || b.scoring !== -1 || dist > 320 || dist < 1) continue;
        const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 360));
        b.vx = dx / dist * sp; b.vy = Math.abs(dy / dist) * sp;
      }
    }
  }

  // ---------- drawing ----------

  // body: also the robot and its drones (the 3D view builds those itself and only takes the warnings on the floor).
  // Seen from above: the glowing furnace mouth along its front, the feet planted in front of it (a lifted foot
  // pulls up under the hull, baring the mouth behind it), the hull, shoulder cannons and the head.
  draw(ctx, body = true) {
    if (this.hp <= 0) return;
    const m = this.m, d = this.def, t = m.time, mv = this.move, warn = mv && mv.t < mv.def.warn;
    this.drawWarnings(ctx, mv, t);
    if (!body) return;

    if (d.guard === 'hands') { this.drawKing(ctx, t, warn); this.drawDrones(ctx, t); return; }
    const W2 = d.w, H2 = d.h, span = this.span, n = this.legs.length;
    let x = this.x;
    if (warn && (mv.key === 'slam' || mv.key === 'charge')) x += rand(-2.5, 2.5);
    const top = ARENA.T - 22, bot = this.bottom, angry = warn || this.phase > 1;

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, x - W2 + 6, top + 10, W2 * 2, this.front - top + 4, 18); ctx.fill();

    // the furnace mouth: its goal
    const pulse = 0.5 + Math.sin(t * 7) * 0.5;
    ctx.save();
    ctx.shadowColor = '#ff7a1a';
    ctx.shadowBlur = 20;
    ctx.fillStyle = this.daze > 0 ? '#ffe066' : `rgb(255,${110 + pulse * 70 | 0},40)`;
    ctx.fillRect(x - span, bot - 8, span * 2, d.footH + 8);
    ctx.restore();
    ctx.fillStyle = 'rgba(90,25,0,0.45)';
    for (let gx = -span + 8; gx < span - 4; gx += 14) ctx.fillRect(x + gx, bot - 8, 4, d.footH + 8);

    // feet: planted ones are solid blocks; a lifting one shakes first, then pulls up under the hull
    for (const l of this.legs) {
      const fx = x + l.off + (l.state === 'warn' ? rand(-2.5, 2.5) : 0), fw = l.hw - 3, fy = bot - l.lift * (d.footH + 10);
      ctx.fillStyle = l.state === 'warn' && t % 0.2 < 0.1 ? '#ffffff' : '#3b4055';
      roundRect(ctx, fx - fw, fy, fw * 2, d.footH, 6); ctx.fill();
      ctx.fillStyle = '#2b2f40';
      ctx.fillRect(fx - fw + 4, fy + 4, fw * 2 - 8, 5);
      const gold = (l.k === 0 || l.k === n - 1) && this.ventsOpen();
      ctx.save(); // the toe: hazard stripes, or gold now and then on the outer feet
      if (gold) { ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 12; ctx.fillStyle = '#ffd700'; roundRect(ctx, fx - fw, fy + d.footH - 9, fw * 2, 9, 4); ctx.fill(); }
      else { ctx.beginPath(); ctx.rect(fx - fw, fy + d.footH - 9, fw * 2, 9); ctx.clip(); hazard(ctx, fx - fw, fy + d.footH - 9, fw * 2, 9); }
      ctx.restore();
    }

    // the hull
    ctx.fillStyle = this.flash > 0 ? '#ffffff' : this.daze > 0 ? '#6b6f88' : angry ? '#74384a' : '#566078';
    roundRect(ctx, x - W2, top, W2 * 2, bot - top, 18); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    for (const s of [-1, 1]) { roundRect(ctx, x + s * W2 * 0.56 - W2 * 0.36, top + 14, W2 * 0.72, bot - top - 34, 10); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + s * (W2 - 14), top + 22 + k * 20, 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.save(); // a hazard-striped lip over the mouth
    ctx.beginPath(); ctx.rect(x - W2 + 8, bot - 14, W2 * 2 - 16, 12); ctx.clip();
    hazard(ctx, x - W2 + 8, bot - 14, W2 * 2 - 16, 12);
    ctx.restore();
    // knees: a lifted leg's knee rises up out of the hull
    for (const l of this.legs) {
      const r = 9 + l.lift * 6;
      ctx.fillStyle = '#2b2f40';
      ctx.beginPath(); ctx.arc(x + l.off, bot - 24, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a93a8';
      ctx.beginPath(); ctx.arc(x + l.off, bot - 24, r * 0.4, 0, Math.PI * 2); ctx.fill();
    }

    // shoulder cannons, outside the legs (glow while charging a shot)
    const charging = warn && /volley|aimed|rapid/.test(mv.key);
    for (const s of [-1, 1]) {
      const [cx, cy] = this.muzzle(s);
      ctx.fillStyle = '#2b2f40';
      ctx.beginPath(); ctx.arc(cx, top + 30, 24, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      if (charging) { ctx.shadowColor = d.color; ctx.shadowBlur = 20; }
      ctx.fillStyle = '#23252e';
      roundRect(ctx, cx - 13, top + 30, 26, cy - top - 22, 6); ctx.fill();
      ctx.fillStyle = charging ? `rgba(255,${120 + Math.sin(t * 30) * 80},80,1)` : '#11131a';
      ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // head with an angry visor
    const hy = this.y - H2 * 0.35, hw = W2 * 0.42;
    ctx.fillStyle = '#4a5068';
    roundRect(ctx, x - hw - 10, top + 4, hw * 2 + 20, hy - top + H2 * 0.5, 14); ctx.fill();
    ctx.fillStyle = '#10142e';
    roundRect(ctx, x - hw, hy - H2 * 0.18, hw * 2, H2 * 0.5, 10); ctx.fill();
    const la = Math.atan2(this.look[1] - hy, this.look[0] - x), ex = Math.cos(la) * 6, ey = Math.sin(la) * 3;
    ctx.fillStyle = this.daze > 0 ? '#ffe066' : d.color;
    for (const s of [-1, 1]) {
      const exx = x + s * hw * 0.5 + ex, eyy = hy + H2 * 0.07 + ey;
      if (this.daze > 0) { // dizzy spiral eyes
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let a = 0; a < 10; a += 0.4) ctx.lineTo(exx + Math.cos(a + t * 8) * a * 0.9, eyy + Math.sin(a + t * 8) * a * 0.9);
        ctx.stroke();
        continue;
      }
      ctx.beginPath(); // slanted, angry eyes
      ctx.moveTo(exx - s * hw * 0.35, eyy - H2 * 0.04);
      ctx.lineTo(exx + s * hw * 0.3, eyy - H2 * 0.14);
      ctx.lineTo(exx + s * hw * 0.3, eyy + H2 * 0.08);
      ctx.lineTo(exx - s * hw * 0.33, eyy + H2 * 0.08);
      ctx.fill();
    }
    if (d.drones) this.drawCrown(ctx, x, top + 6);
    if (this.daze > 0) { // stars circling its head
      ctx.fillStyle = '#ffe066';
      for (let k = 0; k < 4; k++) {
        const a = t * 4 + k * Math.PI / 2;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * (hw + 24), hy - 6 + Math.sin(a) * 10, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (this.hp / this.maxHp < 0.35) { // nearly broken: cracks and sparks
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - W2 + 40, this.y - 10); ctx.lineTo(x - W2 + 62, this.y + 6); ctx.lineTo(x - W2 + 54, this.y + 22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + W2 - 50, this.y - 18); ctx.lineTo(x + W2 - 70, this.y + 4); ctx.stroke();
      if (Math.random() < 0.15) m.burst(x + rand(-W2, W2), this.y + rand(-H2, H2), '#ffcc33', 3, 120);
    }

    this.drawDrones(ctx, t);
  }

  drawDrones(ctx, t) {
    const d = this.def;
    for (const dr of this.drones) { // guard drones: little bots on spinning rotors
      if (dr.hp <= 0) continue;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      const ra = t * 25;
      ctx.beginPath(); ctx.moveTo(dr.x + Math.cos(ra) * 20, dr.y + Math.sin(ra) * 6 - 14); ctx.lineTo(dr.x - Math.cos(ra) * 20, dr.y - Math.sin(ra) * 6 - 14); ctx.stroke();
      drawBot(ctx, dr.x, dr.y, dr.r, dr.flash > 0 ? '#ffffff' : dr.hp < d.droneHp ? '#8a5ab8' : d.color, dr.x, dr.y + 50);
    }
  }

  // The Junk King seen from above: a scrap-heap throne, the king with its crown, the gold hoard at its feet and
  // the two big gloved hands sweeping in front of it.
  drawKing(ctx, t, warn) {
    const m = this.m, d = this.def, W2 = d.w, span = this.span, bot = this.bottom, top = ARENA.T - 22;
    let x = this.x;
    if (warn && this.move.key === 'slam') x += rand(-2.5, 2.5);
    const angry = warn || this.phase > 1, pulse = 0.5 + Math.sin(t * 7) * 0.5;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, x - W2 + 6, top + 10, W2 * 2, this.front - top + 4, 18); ctx.fill();
    // the hoard (its goal)
    ctx.save();
    ctx.shadowColor = '#ffcc33';
    ctx.shadowBlur = 22;
    ctx.fillStyle = this.daze > 0 ? '#fff3a0' : `rgb(255,${200 + pulse * 40 | 0},70)`;
    ctx.fillRect(x - span, bot - 8, span * 2, d.footH + 8);
    ctx.restore();
    for (let k = 0; k < 14; k++) coinIcon(ctx, x - span + 10 + hash(k + 40) * (span * 2 - 20), bot - 2 + hash(k + 42) * (d.footH - 4), 5);
    // the throne heap
    const junk = ['#8a5a3a', '#5b6378', '#6b4f7a', '#7a6a4a', '#3b4055'];
    for (let k = 0; k < 16; k++) {
      ctx.fillStyle = junk[k % junk.length];
      const jx = x + (hash(k + 3) * 2 - 1) * (W2 + 6), jy = top + 4 + hash(k + 77) * 40, s = 14 + hash(k) * 16;
      ctx.save(); ctx.translate(jx, jy); ctx.rotate(hash(k + 5) * 3); ctx.fillRect(-s / 2, -s / 2, s, s * 0.7); ctx.restore();
    }
    // plinths, the king's lap and robe
    ctx.fillStyle = this.flash > 0 ? '#ffffff' : this.daze > 0 ? '#6b6f88' : angry ? '#7a2f5c' : '#4a2f6e';
    for (const s of [-1, 1]) { roundRect(ctx, s > 0 ? x + span : x - W2, top + 30, W2 - span, bot - top - 30, 10); ctx.fill(); }
    roundRect(ctx, x - W2 * 0.75, top + 6, W2 * 1.5, bot - top - 6, 30); ctx.fill();
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(x - W2 * 0.75, bot - 30, W2 * 1.5, 6); // gold belt
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + s * 82, top + 40, 22, 0, Math.PI * 2); ctx.fill(); } // shoulders
    // mortars
    const charging = warn && /volley|aimed|rapid/.test(this.move.key);
    for (const s of [-1, 1]) {
      const [cx, cy] = this.muzzle(s);
      ctx.fillStyle = '#b08d2a';
      roundRect(ctx, cx - 16, top + 40, 32, cy - top - 34, 6); ctx.fill();
      ctx.save();
      if (charging) { ctx.shadowColor = d.color; ctx.shadowBlur = 20; }
      ctx.fillStyle = charging ? `rgba(255,${120 + Math.sin(t * 30) * 80},80,1)` : '#11131a';
      ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // the hands, with gold rings on the fingers now and then
    const gold = this.ventsOpen();
    for (const l of this.legs) {
      const hx = x + l.off, fw = l.hw - 3, hy = bot - l.lift * (d.footH + 10), side = l.k ? 1 : -1;
      ctx.strokeStyle = '#3a2a55'; // the arm, from the shoulder
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + side * 82, top + 40); ctx.quadraticCurveTo(x + side * (W2 + 10), bot - 10, hx, hy + 4); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = this.flash > 0 ? '#ffffff' : '#5a3d85';
      roundRect(ctx, hx - fw, hy, fw * 2, d.footH - 6, 10); ctx.fill();
      for (let f = 0; f < 4; f++) { // fingers
        const fx = hx + (f - 1.5) * fw / 2.1;
        roundRect(ctx, fx - fw / 5.5, hy + d.footH - 12, fw / 2.75, 16, 5); ctx.fill();
        ctx.fillStyle = gold ? '#ffd700' : '#b08d2a';
        ctx.fillRect(fx - fw / 5.5, hy + d.footH - 8, fw / 2.75, 4);
        ctx.fillStyle = this.flash > 0 ? '#ffffff' : '#5a3d85';
      }
      ctx.fillStyle = '#ffd700'; // cuff
      ctx.fillRect(hx - fw * 0.7, hy - 2, fw * 1.4, 7);
    }
    // the head and crown
    const hy = this.y - d.h * 0.25;
    ctx.fillStyle = '#3a2a55';
    roundRect(ctx, x - 40, hy - 30, 80, 60, 14); ctx.fill();
    ctx.fillStyle = '#10142e';
    roundRect(ctx, x - 32, hy - 8, 64, 20, 8); ctx.fill();
    ctx.fillStyle = this.daze > 0 ? '#ffe066' : d.color;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + s * 26, hy - 4); ctx.lineTo(x + s * 6, hy + 2); ctx.lineTo(x + s * 6, hy + 8); ctx.lineTo(x + s * 26, hy + 8); ctx.fill(); }
    this.drawCrown(ctx, x, hy - 30);
    if (this.daze > 0) {
      ctx.fillStyle = '#ffe066';
      for (let k = 0; k < 4; k++) { const a = t * 4 + k * Math.PI / 2; ctx.beginPath(); ctx.arc(x + Math.cos(a) * 64, hy - 20 + Math.sin(a) * 10, 5, 0, Math.PI * 2); ctx.fill(); }
    }
    if (this.hp / this.maxHp < 0.35 && Math.random() < 0.15) m.burst(x + rand(-W2, W2), this.y + rand(-d.h, d.h), '#ffcc33', 3, 120);
  }

  drawCrown(ctx, x, y) {
    ctx.save();
    ctx.shadowColor = '#ffd700';
    ctx.shadowBlur = 6 + this.phase * 6;
    ctx.fillStyle = '#ffd700';
    const cw = 34, ch = 24;
    ctx.beginPath();
    ctx.moveTo(-cw + x, y + 8);
    ctx.lineTo(-cw + x, y - ch); ctx.lineTo(-cw * 0.5 + x, y - ch * 0.4); ctx.lineTo(x, y - ch * 1.3);
    ctx.lineTo(cw * 0.5 + x, y - ch * 0.4); ctx.lineTo(cw + x, y - ch); ctx.lineTo(cw + x, y + 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = this.def.color;
    ctx.beginPath(); ctx.arc(x, y - 6, 4, 0, Math.PI * 2); ctx.fill();
  }

  // On the floor in front of its feet: a glowing patch and arrows at every open gap (shoot here!), and a dashed
  // outline where a leg is about to lift.
  drawGaps(ctx, t) {
    const pulse = 0.5 + Math.sin(t * 10) * 0.5;
    ctx.save();
    const y = this.front, glow = this.def.guard === 'hands' ? '255,214,90' : '255,170,60';
    for (const [a, b] of this.gaps()) {
      const x = this.x + (a + b) / 2, hw = (b - a) / 2;
      const g = ctx.createLinearGradient(0, y - 30, 0, y + 70);
      g.addColorStop(0, `rgba(${glow},${0.55 + pulse * 0.3})`);
      g.addColorStop(1, `rgba(${glow},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - hw, y - 30, hw * 2, 100);
      ctx.fillStyle = `rgba(255,255,255,${0.65 + pulse * 0.35})`;
      for (let k = 0; k < 2; k++) {
        const ay = y + 26 + k * 22 - pulse * 6;
        ctx.beginPath(); ctx.moveTo(x, ay - 12); ctx.lineTo(x - 12, ay + 4); ctx.lineTo(x + 12, ay + 4); ctx.fill();
      }
    }
    for (const l of this.legs) {
      const x = this.x + l.off;
      if (l.state === 'warn') {
        ctx.strokeStyle = `rgba(255,255,255,${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(x - l.hw + 3, y + 4, l.hw * 2 - 6, 40);
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  // What the coming attack will do: aim lines, target marks, blast reach, the magnet field.
  drawWarnings(ctx, mv, t) {
    this.drawGaps(ctx, t);
    // the King's hands out on an attack: a smash's shadow (darker and smaller as it closes in, the shockwave's reach
    // ringed round it), a crushed patch where it lies; a hurl's target bolt circled with a grasping marker
    for (const l of this.legs) {
      const R = l.reach;
      if (!R) continue;
      ctx.save();
      if (R.kind === 'smash' && (R.st === 'rise' || R.st === 'fly')) {
        const f = R.st === 'rise' ? Math.min(1, R.t / R.md.warn) : 1, pulse = 0.5 + Math.sin(t * 20) * 0.3;
        ctx.fillStyle = `rgba(10,8,20,${0.2 + 0.4 * f})`;
        ctx.beginPath(); ctx.ellipse(l.rx, l.ry, R.md.hand * (1.8 - 0.8 * f), R.md.hand * (1.5 - 0.6 * f), 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,215,0,${pulse})`; ctx.lineWidth = 4; ctx.setLineDash([12, 10]);
        ctx.beginPath(); ctx.arc(l.rx, l.ry, R.md.r, 0, Math.PI * 2); ctx.stroke();
      } else if (R.kind === 'smash' && R.st === 'down') {
        ctx.fillStyle = 'rgba(10,8,20,0.45)';
        ctx.beginPath(); ctx.arc(l.rx, l.ry, R.md.hand + 6, 0, Math.PI * 2); ctx.fill();
      } else if (R.kind === 'hurl' && R.b && (R.st === 'rise' || R.st === 'fly')) {
        ctx.strokeStyle = `rgba(255,215,0,${0.6 + Math.sin(t * 20) * 0.3})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(R.b.x, R.b.y, 26 + Math.sin(t * 12) * 3, 0, Math.PI * 2); ctx.stroke();
        for (let k = 0; k < 4; k++) { // four claw ticks closing in on it
          const a = k * Math.PI / 2 + Math.PI / 4, r0 = 40 - Math.min(1, R.t / R.md.warn) * 10;
          ctx.beginPath(); ctx.moveTo(R.b.x + Math.cos(a) * r0, R.b.y + Math.sin(a) * r0); ctx.lineTo(R.b.x + Math.cos(a) * (r0 - 10), R.b.y + Math.sin(a) * (r0 - 10)); ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (!mv) return;
    const d = this.def, blink = 0.45 + Math.sin(t * 22) * 0.3, k = Math.min(1, mv.t / mv.def.warn);
    ctx.save();
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.strokeStyle = d.color;
    if (mv.t < mv.def.warn && mv.angles) { // volley: one aim line per bolt
      ctx.globalAlpha = blink;
      mv.angles.forEach((a, n) => {
        const [x, y] = this.muzzle(n < mv.angles.length / 2 ? -1 : 1), len = 90 + k * 140;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
      });
    }
    if (mv.key === 'beam') { // Crown Beam: the fan it will sweep (with an arrow its way), then the beam burning across
      const [ox, oy] = this.beamOrigin();
      if (mv.t < mv.def.warn) {
        const a0 = mv.a0, a1 = mv.a0 + (mv.a1 - mv.a0) * k;
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.16 + blink * 0.12;
        ctx.fillStyle = '#ff2d55';
        ctx.beginPath(); ctx.moveTo(ox, oy);
        for (let q = 0; q <= 16; q++) { const a = a0 + (a1 - a0) * q / 16, L = this.beamLen(a); ctx.lineTo(ox + Math.cos(a) * L, oy + Math.sin(a) * L); }
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = blink;
        ctx.strokeStyle = '#ff2d55';
        ctx.lineWidth = 5;
        const L0 = this.beamLen(mv.a0);
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(mv.a0) * L0, oy + Math.sin(mv.a0) * L0); ctx.stroke();
      } else if (mv.a != null) {
        const L = this.beamLen(mv.a), ex = ox + Math.cos(mv.a) * L, ey = oy + Math.sin(mv.a) * L;
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = '#ff2d55'; ctx.lineWidth = mv.def.w * 3.2;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#ffe0ea'; ctx.lineWidth = mv.def.w;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.globalAlpha = 0.35; // a scorched trail behind it
        ctx.strokeStyle = '#ff6a3a'; ctx.lineWidth = 3;
        for (const s of mv.scorch || []) { ctx.beginPath(); ctx.arc(s[0], s[1], 6, 0, Math.PI * 2); ctx.stroke(); }
      }
      ctx.setLineDash([12, 10]);
      ctx.lineWidth = 4;
    }
    if (mv.key === 'inferno' && mv.t < mv.def.warn) { // its spray: the fan each cannon will cover
      ctx.globalAlpha = blink * 0.8;
      ctx.strokeStyle = '#ff7a1a';
      for (const side of [-1, 1]) {
        const [x, y] = this.muzzle(side), len = 80 + k * 160;
        for (const a of [Math.PI / 2 - 0.75, Math.PI / 2, Math.PI / 2 + 0.75]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke(); }
      }
    }
    if (mv.spots) { // aimed shots: a line to each target mark that hasn't been fired yet
      mv.spots.forEach((s, n) => {
        if (n < mv.shots) return;
        const [tx, ty] = toWorld(s.i, s.u, 6), [x, y] = this.muzzle(tx < this.x ? -1 : 1);
        ctx.globalAlpha = blink * 0.7;
        ctx.strokeStyle = '#ff3355';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 3;
        const r = 26 - k * 8;
        ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.stroke();
        for (let q = 0; q < 4; q++) {
          const a = q * Math.PI / 2;
          ctx.beginPath(); ctx.moveTo(tx + Math.cos(a) * (r - 8), ty + Math.sin(a) * (r - 8)); ctx.lineTo(tx + Math.cos(a) * (r + 10), ty + Math.sin(a) * (r + 10)); ctx.stroke();
        }
        ctx.setLineDash([12, 10]);
        ctx.lineWidth = 4;
      });
    }
    if (mv.key === 'slam' && mv.t < mv.def.warn) { // reach of the pound
      ctx.globalAlpha = blink;
      ctx.beginPath(); ctx.arc(this.x, this.front, 300, 0, Math.PI); ctx.stroke();
    }
    if (mv.key === 'charge' && mv.t < mv.def.warn) { // arrows showing which way it will ram
      ctx.setLineDash([]);
      ctx.globalAlpha = blink;
      ctx.fillStyle = d.color;
      for (let q = 0; q < 3; q++) {
        const ax = this.x + mv.dir * (d.w + 24 + q * 30), ay = this.y;
        ctx.beginPath(); ctx.moveTo(ax + mv.dir * 16, ay); ctx.lineTo(ax - mv.dir * 6, ay - 16); ctx.lineTo(ax - mv.dir * 6, ay + 16); ctx.fill();
      }
    }
    if (mv.key === 'magnet') { // field lines rushing in (dashed ring first while it powers up)
      ctx.strokeStyle = '#ff5d8f';
      if (mv.t < mv.def.warn) {
        ctx.globalAlpha = blink;
        ctx.beginPath(); ctx.arc(this.x, this.front, 60, 0, Math.PI); ctx.stroke();
      } else {
        ctx.setLineDash([]);
        for (let q = 0; q < 3; q++) {
          const f = 1 - ((t * 1.2 + q / 3) % 1);
          ctx.globalAlpha = 0.5 * (1 - f);
          ctx.beginPath(); ctx.arc(this.x, this.front, 40 + f * 360, 0, Math.PI); ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}

// Captain Rustbeard: a boss that rides a sled like the bots do, only bigger and meaner, guarding the top goal
// himself (every bolt in it is damage). His sled is a player-like record (this.p, side 2) that isn't in
// match.players: the bots' own movement code steers it (Match.updatePaddle, at the match's difficulty, so he
// misjudges a bolt now and then too) and it's drawn with the bots' sled (drawPaddle, Render3D.makeSled / placeSled).
// A bolt that hits his sled is swallowed into his hold (riding on his deck) until the hold is full, the field is
// empty or it's been a while: then a BROADSIDE fires them all back at the rivals' goals, one after another. His bow
// cannon fires at a marked spot on a rival's goal every few seconds. Now and then his bumper turns gold (bolts that
// hit it then count for the Gold Vault, like the other bosses' gold toes).
class CaptainBoss {
  constructor(m, def) {
    this.m = m;
    this.def = def;
    this.sled = true;
    this.hp = this.maxHp = Math.round(def.hp * (def.hpScale || BOSS_HP_SCALE)[m.difficulty] * (m.teams ? def.coopHp || 1 : 1)); // (more for two players)
    this.p = {
      i: 2, boss: true, char: { ...def.pilot, ability: null }, human: false, ctrl: null, team: 1, alive: true, lives: 1, maxLives: 1,
      place: 0, kos: 0, dmg: 0, score: 0, vel: 0, u: ARENA.S / 2, target: ARENA.S / 2, think: 0,
      grow: 0, growN: 0, stun: 0, shield: 0, turbo: 0, magnet: 0, hitFlash: 0, lifeFlash: 0,
      boostT: 0, boostCd: 0, pushT: 0, pushCd: Infinity, pushId: 0, urgency: 9, goldT: 0,
      lookAt: null, lookX: ARENA.CX, lookY: ARENA.CY,
      ability: { name: '', color: def.color, cd: 1 }, abilityCd: Infinity, armed: false, // (no ability: never used)
      stats: { hits: 0, smashes: 0, goals: 0, abilities: 0, powerups: 0, alive: 0 },
    };
    // (The old fight, stage.track, not used by the cup any more: a 1v1 (2v1 in co-op) arena where his ship sails a U-shaped track along the left, top and right
    // walls, rounding the corner barrels to switch walls (see steer, tickCourse). Only the wall he's docked at is an
    // open goal; the other two are sealed. p.i: the wall he's on.)
    this.track = m.stage && m.stage.track ? [1, 2, 3] : null;
    // Rustbeard's Cove (stage.docked): he stays on the top wall, the side walls are plain wall, and a cannon on each of
    // his two corner pillars fires new bolts at your goal (see tickGuns); they take over from his bow cannon.
    this.docked = !!(m.stage && m.stage.docked);
    this.solo = !!this.track || this.docked; // (one on one: or two on one in co-op)
    const gd = def.guns;
    this.guns = this.docked && gd ? [-1, 1].map((side, k) => { // (on the top corner pillars: m.pillars isn't built yet)
      const x = ARENA.CX + side * ARENA.S / 2, y = ARENA.CY - ARENA.S / 2;
      return { x, y, side, t: gd.first + k * gd.every[m.difficulty] / 2, aim: null, out: 0, yaw: Math.atan2(ARENA.CY - y, ARENA.CX - x), kick: 0 }; // out: seconds it's still knocked out
    }) : [];
    this.shots = []; // the pillar cannons' shots in flight: { x, y, vx, vy, t }
    this.transit = null; // rounding a corner: { from, to, t, dur }
    this.dest = null;    // the wall he's sailing for (changing course), or null while docked
    this.dock = 2;       // the wall whose goal is open (null while he's under way)
    this.volley = null;  // his docking volley: { t, shots, spots }
    this.course = { t: def.course ? def.course.every[m.difficulty] : 0, hits: 0 }; // until he next changes course
    this.kegs = [];      // powder kegs in the air or on the deck: { x, y, x0, y0, tx, ty, t, landed }
    this.kegT = 3;       // until he next lobs some (phase 2)
    this.wave = null;    // a wave washing over the deck (phase 2): { dir: 1 left to right or -1, t: seconds (warning first), x: its crest }
    this.waveT = def.waves ? def.waves.first : 0;
    this.chest = null;   // his treasure chest on the field (phase 2, once): { x, y, x0, y0, tx, ty, t, landed, hits, life, sink }
    this.kick = 0;       // his ship's recoil from a shot (1 just fired, easing to 0)
    this.sayT = 0;       // no taunt before this time
    this.lastJoy = 0;
    if (this.track) this.p.brain = dt => this.steer(dt);
    if (def.snap) this.p.snap = def.snap;
    this.chestDue = 0;  // seconds until his chest tumbles off (nextPhase)
    this.hold = [];     // bolts in his hold: { b, t: when it went in }
    this.broad = null;  // a broadside in progress: { t, shots, spots }
    this.cannon = { t: def.cannon.first, aim: null }; // aim: { t, i, u } while the cannon is aiming (warning)
    this.phase = 1;
    this.daze = 0;
    this.flash = 0;
    this.lastBy = -1;
    this.drones = [];
    this.move = null;   // what he's doing, for the boss card ({ def: { name } })
    this.introT = 0;
    this.dieT = 0;
  }

  get x() { return this.spot(0)[0]; }
  get y() { return this.spot(CFG.paddleInset)[1]; }
  // the front of his bumper's curve (everything he guards is behind this). On the U-track (where he may be on a
  // side wall) a fixed line near the top, for what's placed "below the boss" (power-ups).
  get front() { if (this.track) return ARENA.T + 90; const A = this.m.sledArc(this.p); return ARENA.T + A.front + A.h; }
  get bottom() { return this.front; }
  get pulling() { return false; }
  pull() { return null; }
  ventsOpen() { return (this.m.time % VENTS.every) < VENTS.open; }
  // A point d in front of his wall, level with the middle of his sled (where his texts and warnings show).
  // Rounding a corner, where his ship is (transitPos).
  spot(d) {
    if (this.transit) { const t = this.transitPos(); return [t.x + t.nx * (d - CFG.paddleInset), t.y + t.ny * (d - CFG.paddleInset)]; }
    return toWorld(this.p.i, this.p.u, d);
  }
  // A spot just in front of his bumper, off along the sled from its middle (where his shots leave from).
  nose(off = 0) {
    const m = this.m, p = this.p;
    if (this.transit) { const t = this.transitPos(), f = CFG.paddleThick + 30; return [t.x + t.nx * f + t.tx * off * 0.5, t.y + t.ny * f + t.ty * off * 0.5]; }
    return toWorld(p.i, p.u + off, m.sledFront(p, off) + CFG.ballRadius + 3);
  }
  muzzle(side) { return this.nose(side * 40); }
  // Where bots should aim: the middle of the wider stretch of his goal his sled leaves open (on the U-track: the
  // middle of the wall furthest from him).
  aimSpot() {
    if (this.track && this.dock == null) return toWorld(this.dest != null ? this.dest : 2, ARENA.S / 2, 0); // (under way: where he'll dock)
    const A = this.m.sledArc(this.p), lo = CFG.corner, hi = ARENA.S - CFG.corner, w = this.track ? this.dock : 2;
    const left = this.p.u - A.len / 2 - lo, right = hi - (this.p.u + A.len / 2);
    return toWorld(w, left > right ? lo + left / 2 : hi - right / 2, 0);
  }

  // An explainer tag about one of his tricks, one at a time: while another's up it waits for the trick's next turn.
  tip(...a) { if (!this.m.tips.length) this.m.tip(...a); }

  // Where a text about him goes: d past his bumper (x: a bolt's x to line it up with, on the top wall).
  textAt(x, y, d) {
    if (!this.track) return [x == null ? this.x : x, this.front + d];
    return this.spot(CFG.paddleInset + 40 + d);
  }

  // ---------- the U-track ----------

  // How far along wall w his sled can go toward the corner it shares with wall nb (the sled's end at the pillar).
  static endU(w, nb, len) {
    const lo = CFG.corner + len / 2, hi = ARENA.S - CFG.corner - len / 2;
    if (w === 2) return nb === 1 ? lo : hi;
    return lo; // (walls 1 and 3 run from the top down: their top end is u = 0)
  }
  // The next wall on the way from wall a to wall b (1 and 3 meet only through the top).
  static nextWall(a, b) { return a === 2 ? b : 2; }

  // Steering (his brain, called from Match.updatePaddle instead of the bots' think). Docked at a wall, he guards
  // its goal like any sled (the bots' own think). Changing course (dest: the wall he's sailing for), he heads for
  // the corner on the way and rounds it, wall by wall.
  steer(dt) {
    const m = this.m, p = this.p;
    if (this.transit) { p.target = p.u; return; }
    if (this.dest == null) { m.think(p, dt); return; }
    const nx = CaptainBoss.nextWall(p.i, this.dest), end = CaptainBoss.endU(p.i, nx, m.paddleLen(p));
    p.idle = false;
    p.target = end;
    if (Math.abs(p.u - end) < 8 && p.stun <= 0) this.startTransit(nx);
  }

  // His course: docked at one wall (only its goal is open), until his timer runs out or he's been scored on there
  // a few times; then he CHANGES COURSE for another wall (his goal seals as he leaves). Docking at the new one, its
  // goal opens and he greets it with a VOLLEY: a fan of bolts at your goal.
  tickCourse(dt) {
    const m = this.m, d = this.def, c = this.course, p = this.p;
    if (this.dest != null || this.transit || this.volley) return;
    c.t -= dt;
    const due = c.t <= 0 || c.hits >= d.course.hits;
    if (!due || this.broad || this.cannon.aim || p.stun > 0) return;
    this.dest = pick(this.track.filter(w => w !== p.i));
    c.hits = 0;
    this.say('course');
    m.notice('CHANGING COURSE!', '#ffffff');
    Sound.power(0.6);
    m.tip('course', ...this.textAt(null, null, 30), 30, 'CHANGING COURSE', 'Only the wall he docks at is an open goal. He opens fire as he arrives!', d.color);
  }
  courseTime() { const c = this.def.course; return c.every[this.m.difficulty] * (this.phase > 1 ? c.fast : 1); }

  // Docked at wall w: its goal opens, and he fires his volley.
  dockAt(w) {
    const m = this.m, d = this.def, alive = m.alivePlayers();
    this.dock = w;
    this.dest = null;
    this.course.t = this.courseTime();
    const [gx, gy] = toWorld(w, ARENA.S / 2, 30);
    m.rings.push({ x: gx, y: gy, r: 20, max: 300, color: d.color });
    m.notice('GOAL OPEN!', '#ffe066');
    if (!alive.length) return;
    const n = d.volley.n[m.difficulty], g0 = CFG.corner + 50, g1 = ARENA.S - CFG.corner - 50;
    this.volley = { t: 0, shots: 0, spots: Array.from({ length: n }, (_, k) => ({ i: pick(alive).i, u: g0 + (g1 - g0) * (k + 0.5) / n + rand(-20, 20) })) };
    m.notice('VOLLEY!', '#ffffff');
    m.tip('volley', ...this.textAt(null, null, 40), 30, 'VOLLEY', 'Every time he docks he fires a fan of bolts at your core!', '#ffcf4a');
    Sound.power();
  }
  tickVolley(dt) {
    const m = this.m, v = this.volley, vd = this.def.volley;
    v.t += dt;
    if (v.t < vd.warn) return;
    while (v.shots < v.spots.length && v.t >= vd.warn + v.shots * vd.gap) {
      const s = v.spots[v.shots], off = (v.shots / Math.max(1, v.spots.length - 1) - 0.5) * 80;
      v.shots++;
      if (m.fieldCount() >= m.boltCap(this.def.maxBalls) + BOLTS.burst[m.difficulty]) continue; // (field full: this shot's skipped)
      const [x, y] = this.nose(off), [tx, ty] = toWorld(s.i, s.u, 0), dist = Math.hypot(tx - x, ty - y), sp = this.shotSpeed(vd.speed);
      const b = m.spawnBall(x, y, (tx - x) / dist * sp, (ty - y) / dist * sp, -1, true);
      b.ignore = 2;
      b.cannon = true;
      this.kick = Math.min(1, this.kick + 0.5);
      m.burst(x, y, '#ffcf4a', 14, 240);
      m.burst(x, y, '#9aa3b8', 8, 140); // (smoke)
      m.shake = Math.max(m.shake, 5);
      Sound.smash();
    }
    if (v.shots >= v.spots.length) this.volley = null;
  }

  cornerTime() { return this.def.corner * (this.phase > 1 ? this.def.sail.corner : 1); }

  startTransit(to) {
    const m = this.m;
    if (this.dock != null) { // leaving his wall: its goal seals behind him
      const [x, y] = toWorld(this.dock, ARENA.S / 2, 20);
      m.burst(x, y, '#9aa3b8', 20, 200);
      this.dock = null;
      Sound.wall();
    }
    this.transit = { from: this.p.i, to, t: 0, dur: this.cornerTime(), u0: this.p.u };
    this.p.vel = 0;
  }
  tickTransit(dt) {
    const tr = this.transit, p = this.p;
    if ((tr.t += dt) < tr.dur) return;
    p.i = tr.to;
    p.u = p.target = CaptainBoss.endU(tr.to, tr.from, this.m.paddleLen(p));
    p.vel = 0;
    this.transit = null;
    if (tr.to === this.dest) this.dockAt(tr.to);
  }
  // Where his ship is while it rounds a corner: swinging round the pillar on an arc about the corner, from the end of
  // one wall to the start of the next, turning as it goes. x, y: its middle at riding depth; nx, ny: the way it
  // faces (into the arena); tx, ty: along it; yaw: the 3D turn.
  transitPos() {
    const tr = this.transit, k0 = clamp(tr.t / tr.dur, 0, 1), k = k0 * k0 * (3 - 2 * k0), len = this.m.paddleLen(this.p);
    const [ax, ay] = toWorld(tr.from, tr.u0, CFG.paddleInset), [bx, by] = toWorld(tr.to, CaptainBoss.endU(tr.to, tr.from, len), CFG.paddleInset);
    const cx = tr.from === 3 || tr.to === 3 ? ARENA.R : ARENA.L, cy = ARENA.T; // the corner they share
    const a0 = Math.atan2(ay - cy, ax - cx), a1 = a0 + angDiff(Math.atan2(by - cy, bx - cx), a0), r0 = Math.hypot(ax - cx, ay - cy), r1 = Math.hypot(bx - cx, by - cy);
    const a = a0 + (a1 - a0) * k, r = (r0 + (r1 - r0) * k) + Math.sin(k0 * Math.PI) * 30; // (swings out a little round the barrel)
    const s0 = SIDES[tr.from], s1 = SIDES[tr.to], f0 = Math.atan2(s0.nx, s0.ny), yaw = f0 + angDiff(Math.atan2(s1.nx, s1.ny), f0) * k;
    const nx = Math.sin(yaw), ny = Math.cos(yaw);
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, nx, ny, tx: ny, ty: -nx, yaw };
  }
  goalSpot(i) { return { i, u: rand(CFG.corner + 45, ARENA.S - CFG.corner - 45) }; }

  introTick(dt) {
    const m = this.m, d = this.def, was = this.introT;
    if (!was && !m.cineT) { // (his entrance letterboxes his name itself: UI.drawCine)
      m.title(d.name, d.color, 2.6, 46, -120);
      if (d.title) m.title(d.title.toUpperCase(), '#ffffff', 2.6, 20, -78);
    }
    this.introT += dt;
    if (was < 1.4 && this.introT >= 1.4) { // a cannon salute
      m.shake = Math.max(m.shake, 12);
      const [x, y] = this.nose();
      m.rings.push({ x, y, r: 20, max: 380, color: d.color });
      m.burst(x, y, '#ffcf4a', 36, 340);
      Sound.ko();
    }
  }

  // ---------- taunts ----------

  // He talks: a short line pops up by his ship at the big moments (not more than one every few seconds).
  static LINES = {
    score: ['Har har har!', 'Too slow, ye barnacle!', 'Walk the plank!', 'That one be mine!'],
    hit: ['Ye scurvy dog!', 'Blast ye!', 'Me ship!', 'Ye\'ll pay for that!'],
    course: ['Hard to port!', 'Come about, lads!', 'Catch me if ye can!'],
    kegs: ['Powder kegs away!', 'Mind the fuse! Har har!'],
    phase: ['ALL HANDS ON DECK!'],
    gun: ['Me cannon!', 'Fix that gun, lads!', 'Ye\'ll pay for that!'],
    low: ['She\'s takin\' on water!', 'I\'ll not go down alone!'],
    chest: ['ME TREASURE!', 'Hands off me map!'],
  };
  say(kind, force = false) {
    const m = this.m;
    if (!force && m.time < this.sayT) return;
    this.sayT = m.time + 3.5;
    const [x, y] = this.spot(CFG.paddleInset + (this.p.i === 2 ? 150 : 170));
    m.notice(`"${pick(CaptainBoss.LINES[kind])}"`, '#ffe9b8');
  }

  // ---------- powder kegs (phase 2) ----------

  // Under FULL SAIL he lobs powder kegs onto the deck now and then. Each lands where its shadow shows, its fuse burns
  // down and it blows: every bolt in the blast is flung away. A bolt
  // that hits a keg sets it off early, so you can clear one before it matters (or blast bolts his way).
  tickKegs(dt) {
    const m = this.m, kd = this.def.kegs, p = this.p;
    for (let k = this.kegs.length - 1; k >= 0; k--) {
      const g = this.kegs[k];
      g.t += dt;
      const f = Math.min(1, g.t / kd.fly);
      g.x = g.x0 + (g.tx - g.x0) * f; g.y = g.y0 + (g.ty - g.y0) * f;
      if (g.t >= kd.fly && !g.landed) { g.landed = true; m.burst(g.x, g.y, '#c9a070', 8, 120); Sound.wall(); }
      if (g.t >= kd.fly + kd.fuse) { this.kegs.splice(k, 1); this.blowKeg(g); }
    }
    if (this.phase < 2 || !(this.track || this.docked)) return;
    if ((this.kegT -= dt) > 0 || this.dest != null || this.transit || this.volley || this.broad || p.stun > 0) return;
    this.kegT = kd.every[m.difficulty];
    const [x0, y0] = this.nose(), n = kd.n[m.difficulty];
    for (let k = 0; k < n; k++) {
      let tx = 0, ty = 0;
      for (let tries = 0; tries < 12; tries++) { // somewhere on the players' half, clear of the other kegs
        tx = rand(ARENA.L + 170, ARENA.R - 170); ty = rand(ARENA.CY - 20, ARENA.B - 125); // (the nearest can catch a sled that stays put)
        if (this.kegs.every(o => Math.hypot(o.tx - tx, o.ty - ty) > kd.r * 1.1)) break;
      }
      this.kegs.push({ x: x0, y: y0, x0, y0, tx, ty, t: -k * 0.25, landed: false });
    }
    this.kick = 0.6;
    m.notice('POWDER KEGS!', '#ffffff');
    this.say('kegs', true);
    Sound.power(0.6);
    this.tip('kegs', ARENA.CX, ARENA.CY + 60, 30, 'POWDER KEGS', 'They blow when the fuse runs out: every bolt near them flies. Hit one with a bolt to set it off early!', '#ff9f43');
  }

  blowKeg(g) {
    const m = this.m, kd = this.def.kegs;
    m.rings.push({ x: g.x, y: g.y, r: 16, max: kd.r, color: '#ff9f43' }, { x: g.x, y: g.y, r: 10, max: kd.r * 0.7, color: '#ffffff' });
    m.burst(g.x, g.y, '#ff9f43', 34, 420);
    m.burst(g.x, g.y, '#ffe066', 18, 300);
    m.burst(g.x, g.y, '#5a5a66', 16, 180); // (smoke)
    m.shake = Math.max(m.shake, 12);
    Sound.ko();
    for (const b of m.balls) { // bolts in the blast fly straight out of it
      if (b.held || b.grab || b.scoring !== -1) continue;
      const dx = b.x - g.x, dy = b.y - g.y, dist = Math.hypot(dx, dy);
      if (dist > kd.r || dist < 0.01) continue;
      const sp = Math.min(m.speedCap(), Math.max(Math.hypot(b.vx, b.vy), kd.kick));
      b.vx = dx / dist * sp; b.vy = dy / dist * sp;
      b.curve = null; b.spin = 0;
    }
    for (const o of this.kegs) if (o.landed && Math.hypot(o.x - g.x, o.y - g.y) < kd.r) o.t = Math.max(o.t, kd.fly + kd.fuse - 0.12); // (it sets off its neighbours)
  }

  update(dt) {
    const m = this.m, d = this.def, p = this.p;
    this.flash = Math.max(0, this.flash - dt);
    this.kick = Math.max(0, this.kick - dt * 2.2); // (his ship's recoil, for the 3D view)
    if (p.joy > 1.45 && this.lastJoy <= 1.45) this.say('score'); // (he just scored: Match.goal)
    this.lastJoy = p.joy;
    p.stun = Math.max(0, p.stun - dt);
    m.updatePaddle(p, dt); // (steered like a bot)
    if (this.transit) this.tickTransit(dt);
    if (this.track) {
      this.tickCourse(dt);
      if (this.volley) this.tickVolley(dt);
      if (d.kegs) this.tickKegs(dt);
    }
    if (this.docked) {
      if (d.kegs) this.tickKegs(dt);
      if (d.waves) this.tickWaves(dt);
      this.tickGuns(dt);
    }
    if (this.chestDue > 0 && (this.chestDue -= dt) <= 0 && this.hp > 0) this.dropChest();
    if (this.chest) this.tickChest(dt);
    const free = m.balls.some(b => !b.grab && !b.held && b.scoring === -1);
    if (!this.broad && !this.transit && this.dest == null && !this.volley && this.hold.length && (this.hold.length >= d.hold || !free || m.time - this.hold[0].t > d.holdWait)) this.startBroadside();
    if (this.broad) this.tickBroadside(dt);
    if (!this.guns.length) this.tickCannon(dt); // (docked, the pillar cannons do its job)
    this.move = this.broad ? { def: { name: 'BROADSIDE' } } : this.guns.some(g => g.aim) ? { def: { name: 'PILLAR CANNON' } } : this.cannon.aim ? { def: { name: 'CANNON' } } : this.volley ? { def: { name: 'VOLLEY' } }
      : this.dest != null ? { def: { name: 'CHANGING COURSE' } } : null;
  }

  // What he's up to, for the boss card.
  status() {
    if (this.broad) return 'BROADSIDE! Bolts incoming';
    if (this.cannon.aim) return 'His cannon is aiming!';
    const aiming = this.guns.filter(g => g.aim).length;
    if (aiming) return aiming > 1 ? 'CROSSFIRE! Two bolts coming' : 'A cannon is aiming at your core!';
    if (this.wave) return 'A squall is sweeping the deck!';
    if (this.guns.length && this.guns.every(g => g.out > 0)) return 'Both cannons are out!';
    if (this.volley) return 'VOLLEY! Bolts incoming';
    if (this.dest != null) return `Changing course: ${['', 'left', 'top', 'right'][this.dest]} wall`;
    return `Hold: ${this.hold.length} / ${this.def.hold} bolts`;
  }

  // ---------- waves over the deck (phase 2, the storm) ----------

  // Foam wells up at one side as a warning, then a wave rolls across to the other. Bolts in it are carried sideways at the
  // speed they had, always still going up or down the field; kegs on the deck float along. Sleds ride it out.
  tickWaves(dt) {
    const m = this.m, wd = this.def.waves, { L, R } = ARENA;
    if (this.phase < 2) return;
    const w = this.wave;
    if (!w) {
      if ((this.waveT -= dt) > 0) return;
      const dir = Math.random() < 0.5 ? 1 : -1;
      this.wave = { dir, t: 0, x: dir > 0 ? L - wd.w : R + wd.w };
      m.notice(dir > 0 ? 'SQUALL FROM THE LEFT!' : 'SQUALL FROM THE RIGHT!', '#7fd8ff');
      this.tip('waves', dir > 0 ? L + 90 : R - 90, ARENA.CY, 30, 'SQUALLS', 'A bank of storm cloud sweeps the deck and carries the bolts sideways. Your sled holds firm!', '#7fd8ff');
      Sound.power(0.35);
      return;
    }
    const was = w.t;
    w.t += dt;
    if (w.t < wd.warn) return;
    if (was < wd.warn) { for (let k = 0; k < 5; k++) m.burst(w.dir > 0 ? L + 12 : R - 12, ARENA.T + 120 + k * (ARENA.S - 240) / 4, '#eaf8ff', 8, 220); Sound.wall(260); }
    const f = (w.t - wd.warn) / wd.cross, from = w.dir > 0 ? L - wd.w / 2 : R + wd.w / 2;
    w.x = from + w.dir * (ARENA.S + wd.w) * f;
    if (f >= 1) { this.wave = null; this.waveT = wd.every[m.difficulty]; return; }
    for (const b of m.balls) {
      if (b.held || b.grab || b.scoring !== -1 || Math.abs(b.x - w.x) > wd.w / 2) continue;
      const sp = Math.max(260, Math.hypot(b.vx, b.vy)), min = sp * 0.4, up = b.vy < 0 ? -1 : 1;
      b.vx = clamp(b.vx + w.dir * wd.push * dt, -sp, sp);
      let vy = up * Math.sqrt(Math.max(0, sp * sp - b.vx * b.vx));
      if (Math.abs(vy) < min) { vy = up * min; b.vx = Math.sign(b.vx || w.dir) * Math.sqrt(sp * sp - min * min); }
      b.vy = vy;
      b.curve = null;
    }
    for (const g of this.kegs) if (g.landed && Math.abs(g.x - w.x) < wd.w / 2) g.tx = g.x = clamp(g.x + w.dir * 170 * dt, L + 120, R - 120);
  }
  // On the floor: foam welling up along the side it's coming from, with arrows the way it'll go; then the deck shining wet behind it.
  drawWaves(ctx) {
    const w = this.wave, wd = this.def.waves;
    if (!w) return;
    const { L, T, S } = ARENA, t = this.m.time, d = w.dir, edge = d > 0 ? L : L + S;
    ctx.save();
    if (w.t < wd.warn) {
      const k = w.t / wd.warn, g = ctx.createLinearGradient(edge, 0, edge + d * (50 + 70 * k), 0);
      g.addColorStop(0, `rgba(190,238,255,${0.35 + 0.4 * k})`); g.addColorStop(1, 'rgba(120,205,240,0)');
      ctx.fillStyle = g; ctx.fillRect(d > 0 ? L : L + S - 130, T + 60, 130, S - 150);
      ctx.strokeStyle = '#eaf9ff'; ctx.lineWidth = 8; ctx.lineCap = ctx.lineJoin = 'round';
      for (let r = 0; r < 3; r++) for (let n = 0; n < 3; n++) { // chevrons running the way it'll go
        const a = (t * 1.6 + n / 3) % 1, x = edge + d * (40 + a * 130), y = T + S * (0.28 + r * 0.22);
        ctx.globalAlpha = Math.sin(a * Math.PI) * (0.45 + 0.4 * k);
        ctx.beginPath(); ctx.moveTo(x - d * 12, y - 20); ctx.lineTo(x + d * 8, y); ctx.lineTo(x - d * 12, y + 20); ctx.stroke();
      }
    } else {
      const x0 = clamp(w.x, L, L + S), g = ctx.createLinearGradient(x0, 0, x0 - d * 260, 0);
      g.addColorStop(0, 'rgba(20,70,100,0.42)'); g.addColorStop(1, 'rgba(20,70,100,0)');
      ctx.fillStyle = g; const a = clamp(x0 - d * 260, L, L + S); ctx.fillRect(Math.min(a, x0), T, Math.abs(x0 - a), S);
    }
    ctx.restore();
  }

  // ---------- the hold and the broadside ----------

  // the deck slots swallowed bolts ride in (offsets along the sled), out of his way in the middle
  static SLOTS = [-92, 92, -68, 68, -44];
  slot() { return CaptainBoss.SLOTS.find(o => !this.hold.some(h => h.b.grab && h.b.grab.off === o)) || 0; }
  ride(b) {
    if (this.transit) { const t = this.transitPos(), o = b.grab.off * 0.9; [b.x, b.y] = [t.x + t.tx * o - t.nx * 6, t.y + t.ty * o - t.ny * 6]; }
    else [b.x, b.y] = toWorld(this.p.i, this.p.u + b.grab.off, CFG.paddleInset - 6);
    b.rot += 0.05;
  }

  absorb(b) {
    const m = this.m, d = this.def;
    if (b.owner === 0 && !m.teams) m.stored++; // (one of yours, stored in his ship: for the match report)
    if (b.heavy > 0) m.unheavy(b);
    Object.assign(b, { grab: { off: this.slot() }, vx: 0, vy: 0, owner: -1, fire: false, curve: null, spin: 0, charged: false, glitch: 0, trail: [] });
    this.hold.push({ b, t: m.time });
    this.p.hitFlash = 0.15;
    m.burst(b.x, b.y, d.color, 12, 160);
    m.notice(`GULP! ${this.hold.length}/${d.hold}`, d.color);
    this.p.joy = Math.max(this.p.joy || 0, 0.9); // (a gloating cackle: his face, Render3D.captainFace)
    Sound.power(0.5);
    this.tip('hold', ...this.textAt(null, null, 40), 30, 'HIS HOLD', `Bolts that hit his sled are swallowed. ${d.hold} and he fires them all back!`, d.color);
  }

  startBroadside() {
    const m = this.m, alive = m.alivePlayers();
    this.broad = { t: 0, shots: 0, spots: this.hold.map(() => alive.length ? this.goalSpot(pick(alive).i) : this.goalSpot(0)) };
    m.notice('BROADSIDE!', '#ffffff');
    Sound.power();
  }

  tickBroadside(dt) {
    const m = this.m, bs = this.def.broadside, br = this.broad;
    br.t += dt;
    if (br.t < bs.warn) return;
    while (this.hold.length && br.t >= bs.warn + br.shots * bs.gap) {
      const { b } = this.hold.shift(), s = br.spots[br.shots++] || this.goalSpot(0);
      if (!m.balls.includes(b) || !b.grab) continue;
      const [x, y] = this.nose(b.grab.off * 0.7), [tx, ty] = toWorld(s.i, s.u, 0), dist = Math.hypot(tx - x, ty - y);
      const sp = this.shotSpeed(1.15);
      Object.assign(b, { grab: null, x, y, vx: (tx - x) / dist * sp, vy: (ty - y) / dist * sp, owner: -1, ignore: 2, trail: [] });
      m.burst(x, y, '#ffcf4a', 14, 220);
      this.kick = Math.min(1, this.kick + 0.5);
      m.shake = Math.max(m.shake, 4);
      Sound.smash();
    }
    if (!this.hold.length) { // the recoil rocks his sled: stuck for a moment
      this.broad = null;
      this.p.stun = Math.max(this.p.stun, bs.recoil);
      m.notice('RECOIL! HIT HIM NOW!', '#ffe066');
    }
  }

  // Let go of whatever's in the hold (he's beaten): the bolts just drop where they are.
  releaseHold() {
    for (const { b } of this.hold) if (b.grab) b.grab = null;
    this.hold.length = 0;
    this.broad = null;
    this.kegs.length = 0;
    this.volley = null;
    this.wave = null;
  }

  shotSpeed(mult) {
    const m = this.m;
    return Math.min(m.speedCap(), Math.max(400, m.speedCap() * 0.72) * mult * BOSS_PACE.shot[m.difficulty]);
  }

  // ---------- the bow cannon ----------

  tickCannon(dt) {
    const m = this.m, c = this.cannon, cd = this.def.cannon;
    if (c.aim) {
      if (!m.players[c.aim.i].alive) { c.aim = null; c.t = 0.5; return; }
      if ((c.aim.t += dt) >= cd.warn) { this.fireCannon(c.aim); c.aim = null; c.t = cd.every[m.difficulty] * (this.phase > 1 ? cd.fast : 1) - cd.warn; }
      return;
    }
    if ((c.t -= dt) > 0 || this.broad || this.transit || this.dest != null || this.volley) return;
    const alive = m.alivePlayers();
    if (!alive.length) return;
    if (m.fieldCount() >= m.boltCap(this.def.maxBalls)) { c.t = 0.6; return; } // (field full: try again shortly)
    c.aim = { t: 0, ...this.goalSpot(pick(alive).i) };
    m.notice('CANNON!', '#ffffff');
    Sound.power(0.7);
    m.tip('cannon', ...this.textAt(null, null, 40), 30, 'BOW CANNON', 'Every few seconds he fires at a marked core. Block it!', '#ff3355');
  }

  fireCannon(aim) {
    const m = this.m, [x, y] = this.nose(), [tx, ty] = toWorld(aim.i, aim.u, 0), dist = Math.hypot(tx - x, ty - y);
    const sp = this.shotSpeed(this.def.cannon.speed);
    const b = m.spawnBall(x, y, (tx - x) / dist * sp, (ty - y) / dist * sp, -1, true);
    b.ignore = 2;
    b.cannon = true;
    m.burst(x, y, '#ffcf4a', 22, 300);
    m.burst(x, y, '#9aa3b8', 14, 160); // (smoke)
    m.rings.push({ x, y, r: 10, max: 90, color: '#ffcf4a' });
    m.shake = Math.max(m.shake, 7);
    this.p.hitFlash = 0.12;
    this.kick = 1;
    Sound.smash();
  }

  // ---------- the pillar cannons ----------

  // Each cannon in turn: picks a spot on a goal of yours, aims at it (a red warning line from the pillar to a marker
  // on your goal), then fires a new bolt of his at it. The two take turns, one aiming at a time, and wait while the
  // field is full. Under FULL SAIL they aim together (crossfire): one spot on each half of your goal, one shot just
  // after the other, so you can reach both. A knocked-out cannon (gunHit) smokes and sits it out.
  tickGuns(dt) {
    const m = this.m, gd = this.def.guns;
    if (this.hp <= 0) { for (const g of this.guns) g.aim = null; return; }
    for (const g of this.guns) {
      g.kick = Math.max(0, g.kick - dt * 3);
      if (g.out > 0) { if ((g.out -= dt) <= 0) { g.out = 0; g.t = Math.max(g.t, 1); m.burst(g.x, g.y, '#ffcf4a', 14, 180); Sound.wall(300); } continue; } // (mended)
      if (g.aim) {
        if (!m.players[g.aim.i].alive) { g.aim = null; g.t = 0.5; continue; }
        g.aim.t += dt;
        const [tx, ty] = toWorld(g.aim.i, g.aim.u, 0);
        g.yaw = Math.atan2(ty - g.y, tx - g.x);
        if (g.aim.t >= gd.warn[m.difficulty] + (g.aim.late || 0)) this.fireGun(g, tx, ty);
        continue;
      }
      if ((g.t -= dt) > 0 || this.p.stun > 0) continue;
      if (this.guns.some(o => o !== g && o.aim)) { g.t = 0.25; continue; } // (one aiming at a time)
      const alive = m.alivePlayers().filter(q => q !== this.p);
      if (!alive.length) continue;
      if (m.fieldCount() >= m.boltCap(this.def.maxBalls) + gd.over) { g.t = 0.6; continue; } // (field full: try again shortly)
      g.aim = { t: 0, ...this.goalSpot(pick(alive).i) };
      const other = this.guns.find(o => o !== g && !(o.out > 0));
      if (this.phase > 1 && other) { // crossfire: each at the half of your goal across from it, but never too far apart to reach
        const mid = ARENA.S / 2, off = rand(60, 105);
        const at = g.aim.i;
        g.aim = { t: 0, i: at, u: mid - g.side * off };
        other.aim = { t: 0, i: at, u: mid - other.side * off, late: gd.cross };
        m.notice('CROSSFIRE!', '#ff5d73');
        this.tip('cross', ARENA.CX, ARENA.CY - 20, 30, 'CROSSFIRE', 'Both cannons fire, one just after the other. Knock one out and he can\'t!', '#ff3355');
      }
      Sound.power(0.4);
      this.tip('guns', g.x + (ARENA.CX - g.x) * 0.45, ARENA.T + 260, 30, 'PILLAR CANNONS', 'They fire bolts at the marked spot on your core. Hit a cannon\'s pillar 3 times to knock it out!', '#ff3355');
    }
  }
  // A player's bolt hit pillar pl (Match.hitPillars): the cannon on it is knocked out for a while.
  gunHit(pl, b) {
    const m = this.m, g = this.guns.find(o => Math.hypot(o.x - pl.x, o.y - pl.y) < 60);
    if (!g || g.out > 0 || b.owner < 0 || this.hp <= 0 || m.countdown > 0) return;
    if (m.time - (g.hitAt || -9) < 0.4) return; // (a bolt rattling in the corner counts once)
    g.hitAt = m.time;
    g.hits = (g.hits || 0) + 1;
    const need = this.def.guns.hits;
    if (g.hits < need) {
      m.notice(`CANNON ${g.hits}/${need}`, '#ffe066');
      m.burst(b.x, b.y, '#ffcf4a', 10, 200);
      g.kick = Math.max(g.kick, 0.5); // (it rocks)
      Sound.paddle(500);
      return;
    }
    g.hits = 0;
    g.out = this.def.guns.out[m.difficulty];
    g.aim = null;
    g.t = 0;
    const ix = g.x - g.side * 70, iy = g.y + 90;
    m.burst(b.x, b.y, '#ffcf4a', 26, 320);
    m.burst(g.x, g.y, '#6b7080', 18, 160); // (smoke)
    m.rings.push({ x: g.x, y: g.y, r: 14, max: 130, color: '#ffcf4a' });
    m.notice('CANNON OUT!', '#ffe066');
    m.shake = Math.max(m.shake, 7);
    Sound.smash();
    this.say('gun');
  }
  // A new bolt of his out of gun g's muzzle, at tx, ty on your goal line.
  fireGun(g, tx, ty) {
    const m = this.m, gd = this.def.guns, d = Math.hypot(tx - g.x, ty - g.y) || 1, ux = (tx - g.x) / d, uy = (ty - g.y) / d;
    const mx = g.x + ux * 75, my = g.y + uy * 75, sp = this.shotSpeed(gd.speed);
    const b = m.spawnBall(mx, my, ux * sp, uy * sp, -1, true);
    b.ignore = 2; // (it doesn't bounce off his own ship)
    b.cannon = true;
    g.aim = null;
    g.t = gd.every[m.difficulty] * (this.phase > 1 ? gd.fast : 1);
    g.kick = 1;
    m.burst(mx, my, '#ffcf4a', 14, 240);
    m.burst(mx, my, '#9aa3b8', 10, 150); // (smoke)
    m.rings.push({ x: mx, y: my, r: 8, max: 70, color: '#ffcf4a' });
    Sound.smash(0.6);
  }

  // ---------- bolts hitting him ----------

  collide(b) {
    const m = this.m, p = this.p, w = p.i, s = SIDES[w];
    if (b.grab || !p.alive) return;
    for (let k = this.kegs.length - 1; k >= 0; k--) { // a bolt knocking a keg sets it off
      const g = this.kegs[k];
      if (!g.landed || m.bounceCircle(b, g.x, g.y, 17) === null) continue;
      this.kegs.splice(k, 1);
      this.blowKeg(g);
    }
    const c = this.chest; // his treasure chest: solid, and your bolts crack it
    if (c && c.landed && !c.sink && !c.open && m.bounceCircle(b, c.x, c.y, this.def.chest.r) !== null) this.hitChest(b);
    const [u, d] = toLocal(w, b.x, b.y), vd = b.vx * s.nx + b.vy * s.ny;
    if (!this.transit && b.ignore !== 2 && (vd < 0 || d < CFG.paddleInset)) { // his sled: solid from every side (see Match.collide)
      const A = m.sledArc(p), cu = clamp(u, A.cu - A.len / 2, A.cu + A.len / 2), cd = clamp(d, 0, A.front);
      const bump = d > A.front && Math.abs(u - A.cu) <= A.len / 2 && Math.hypot(u - A.cu, d - A.cd) < A.R + b.r;
      if (bump || (u - cu) ** 2 + (d - cd) ** 2 < b.r * b.r) { this.hitSled(b, u); return; }
    }
    // his shot, still on its way out: (ignore 2 marks his shots; on the U-track it's cleared once it's well clear)
    if (b.ignore === 2) {
      if (!this.track) { if (vd > 0) return; }
      else if (Math.hypot(b.x - this.x, b.y - this.y) < 160) return;
      else b.ignore = -1;
    }
    for (const g of this.track ? (this.dock != null ? [this.dock] : []) : [2]) { // into his goal (sealed while he's under way)
      const sg = SIDES[g], [gu, gd] = toLocal(g, b.x, b.y);
      if (b.vx * sg.nx + b.vy * sg.ny < 0 && gd < b.r && gu > CFG.corner && gu < ARENA.S - CFG.corner) { this.goalHit(b, g); return; }
    }
  }

  hitSled(b, u) {
    const m = this.m, d = this.def;
    if (b.fake) { m.shatter(b); b.eaten = true; return; }
    if (b.royal != null) { // (a Boomerang Heart won't be swallowed: it bounces off him, then comes round again)
      const p = this.p, s = SIDES[p.i], v = Math.hypot(b.vx, b.vy), [, bd] = toLocal(p.i, b.x, b.y), vu = b.vx * s.tx + b.vy * s.ty, vd = Math.max(Math.abs(b.vx * s.nx + b.vy * s.ny), v * 0.5);
      b.vx = s.nx * vd + s.tx * vu; b.vy = s.ny * vd + s.ty * vu; b.back = { by: b.royal, to: -1, t: ABILITIES.heart.wait }; b.royal = null;
      if (bd < m.sledFront(p, 0) + b.r) [b.x, b.y] = toWorld(p.i, u, m.sledFront(p, 0) + b.r + 1);
      m.burst(b.x, b.y, ABILITIES.heart.color, 12, 180); Sound.paddle(v);
      return;
    }
    if (b.owner >= 0 && this.ventsOpen()) { // his gold bumper
      if (b.owner === 0) m.ventHits++;
      m.burst(b.x, b.y, '#ffd700', 12, 200);
    }
    if (this.hold.length < d.hold && !this.broad) { this.absorb(b); return; }
    m.paddleHit(b, this.p, u); // hold full (or firing): batted back like any sled
    b.owner = -1;
  }

  // A bolt went into his goal: swallowed, and if a bot hit it, that's damage.
  goalHit(b, g = 2) {
    const m = this.m, d = this.def, p = this.p;
    if (b.fake) { this.m.shatter(b); b.eaten = true; return; }
    b.eaten = true;
    const gu = clamp(toLocal(g, b.x, b.y)[0], CFG.corner, ARENA.S - CFG.corner);
    const [gx, gy] = toWorld(g, gu, 8), [rx, ry] = toWorld(g, gu, 20);
    m.burst(gx, gy, d.color, 22, 260);
    if (b.owner >= 0) m.burst(gx, gy, '#8a5a34', 16, 300); // (splinters)
    if (b.owner < 0) { Sound.wall(); return; } // nobody's bolt: no damage
    const dmg = b.fire ? 2 : 1, by = m.players[b.owner];
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.18;
    this.course.hits++; // (scored on too often here: he changes course)
    this.lastBy = b.owner;
    by.dmg += dmg;
    by.stats.goals++;
    by.joy = 1.6;
    m.kitHeal(b.owner);
    p.lifeFlash = 0.5;
    p.ouch = 1.1;
    m.rings.push({ x: rx, y: ry, r: 10, max: 150, color: d.color });
    m.shake = Math.max(m.shake, 8);
    Sound.goal(0.45);
    if (by.ctrl) Sound.say('score', m.voice(by));
    if (this.hp <= 0) { this.releaseHold(); m.slowT = d.show.ko; m.tips.length = 0; m.bossDown(); return; }
    const ph = 1 + d.phaseAt.filter(f => this.hp <= this.maxHp * f).length;
    if (ph > this.phase) this.nextPhase(ph);
    else this.say(this.hp <= this.maxHp * 0.2 ? 'low' : 'hit');
  }

  // ---------- his treasure chest (the way into the Gold Vault) ----------

  // Going FULL SAIL, his treasure chest tumbles off the deck onto the field (once a fight, solo).
  dropChest() {
    const m = this.m, cd = this.def.chest, [x0, y0] = this.nose();
    const tx = ARENA.CX + rand(-140, 140), ty = ARENA.CY + rand(-30, 60);
    this.chest = { x: x0, y: y0, x0, y0, tx, ty, t: 0, landed: false, hits: 0, life: cd.life[m.difficulty], sink: 0, open: 0 };
    m.notice('HIS TREASURE CHEST!', '#ffd700');
  }
  tickChest(dt) {
    const m = this.m, cd = this.def.chest, c = this.chest;
    c.t += dt;
    if (!c.landed) {
      const f = Math.min(1, c.t / cd.fly);
      c.x = c.x0 + (c.tx - c.x0) * f; c.y = c.y0 + (c.ty - c.y0) * f;
      if (f >= 1) {
        c.landed = true;
        m.burst(c.x, c.y, '#c9a070', 14, 160);
        m.shake = Math.max(m.shake, 5);
        Sound.wall();
        m.tips.length = 0; // (the one that matters most right now)
        m.tip('chest', c.x, c.y - 60, 30, 'TREASURE CHEST', `Hit it ${cd.hits} times before it sinks to grab his treasure map: a secret bonus stage!`, '#ffd700');
      }
      return;
    }
    if (c.open) { if ((c.open += dt) > 2.5) this.chest = null; return; } // (cracked open: it shows a moment, then it's gone)
    if (c.sink) { if ((c.sink += dt) > 1.2) this.chest = null; return; }
    c.life -= dt;
    if (c.life <= 0) { c.sink = 0.001; m.notice('IT SANK...', '#9fb3c8'); Sound.wall(400); }
  }
  hitChest(b) {
    const m = this.m, cd = this.def.chest, c = this.chest;
    m.burst(b.x, b.y, '#c9a070', 8, 140);
    if (b.owner !== 0) { Sound.wall(); return; } // (only your bolts crack it)
    c.hits++;
    m.shake = Math.max(m.shake, 4);
    if (c.hits < cd.hits) { m.notice(`CHEST ${c.hits}/${cd.hits}`, '#ffd700'); Sound.paddle(500); return; }
    c.open = 0.001;
    m.treasure = true;
    m.burst(c.x, c.y, '#ffd700', 40, 360);
    m.burst(c.x, c.y, '#fff3b0', 20, 240);
    m.rings.push({ x: c.x, y: c.y, r: 12, max: 220, color: '#ffd700' });
    m.notice('TREASURE MAP!', '#ffd700');
    m.notice('Sink him for the secret bonus stage', '#ffffff');
    m.shake = Math.max(m.shake, 10);
    Sound.power();
    this.say('chest', true);
  }

  // FULL SAIL: a faster sled and a faster cannon, and powder kegs (tickKegs); his treasure chest falls overboard.
  nextPhase(ph) {
    const m = this.m, d = this.def;
    this.phase = ph;
    if (ph === 2 && d.chest && this.solo && !m.teams && !this.chest && !m.treasure) this.chestDue = d.show.phase * EPIC.slow; // (once he's done raging)
    m.tips.length = 0; // (nothing in the way of his big moment)
    this.kegT = 6; // (his chest first, then the crossfire, then the kegs: one new thing at a time)
    this.guns.forEach(g => { g.aim = null; g.t = Math.max(g.t, 3.2); });
    this.say('phase', true);
    this.p.char.speed *= d.sail.speed;
    const [fx, fy] = this.spot(CFG.paddleInset + 40);
    m.rings.push({ x: fx, y: fy, r: 20, max: 360, color: d.color });
    m.shake = Math.max(m.shake, 16);
    m.slowT = d.show.phase; // (everything slows as his furnace flares and his topsails drop: Render3D.furnaceCaptain)
    m.notice(d.phaseNames[ph - 1], d.color);
    m.burst(fx, fy, d.color, 40, 360);
    Sound.ko();
  }

  // ---------- drawing ----------

  // body: his sled too (the 3D view builds that itself and only takes the warnings on the floor).
  // His treasure chest on the floor: a gold ring running down for the time it has left, and a pip per hit it still
  // needs (body: the chest itself too, for the flat view).
  drawChest(ctx, body) {
    const c = this.chest, cd = this.def.chest;
    if (!c || c.open || c.sink) return;
    const t = this.m.time;
    ctx.save();
    if (!c.landed) { // where it'll land
      ctx.globalAlpha = 0.5; ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.arc(c.tx, c.ty, cd.r + 10, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    } else {
      const left = clamp(c.life / cd.life[this.m.difficulty], 0, 1), low = c.life < 4;
      ctx.globalAlpha = low && Math.sin(t * 16) < 0 ? 0.5 : 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(c.x, c.y, cd.r + 16, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(c.x, c.y, cd.r + 16, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2); ctx.stroke();
      for (let k = 0; k < cd.hits; k++) { // the hits it still needs
        ctx.fillStyle = k < c.hits ? '#ffd700' : 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.arc(c.x + (k - (cd.hits - 1) / 2) * 16, c.y + cd.r + 30, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (body) {
      const lift = c.landed ? 0 : Math.sin(Math.min(1, c.t / cd.fly) * Math.PI) * 30;
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#7a4a26'; ctx.strokeStyle = '#2a190e'; ctx.lineWidth = 3;
      ctx.fillRect(c.x - cd.r, c.y - cd.r * 0.7 - lift, cd.r * 2, cd.r * 1.4); ctx.strokeRect(c.x - cd.r, c.y - cd.r * 0.7 - lift, cd.r * 2, cd.r * 1.4);
      ctx.fillStyle = '#ffd700'; ctx.fillRect(c.x - 5, c.y - 6 - lift, 10, 12);
    }
    ctx.restore();
  }

  // Powder kegs on the floor: where a flying one will land, each one's blast circle and its fuse running down
  // (body: the kegs themselves too, for the flat view).
  drawKegs(ctx, body) {
    const kd = this.def.kegs, t = this.m.time;
    if (!kd) return;
    ctx.save();
    for (const g of this.kegs) {
      if (g.t < 0) continue;
      const left = clamp(1 - (g.t - kd.fly) / kd.fuse, 0, 1), hot = g.landed ? 1 - left : 0;
      const blink = g.landed ? 0.35 + 0.35 * Math.abs(Math.sin(t * (6 + hot * 22))) : 0.3;
      ctx.globalAlpha = blink * 0.35;
      ctx.fillStyle = '#ff7a2f';
      ctx.beginPath(); ctx.arc(g.tx, g.ty, kd.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.5 + blink * 0.5;
      ctx.strokeStyle = '#ff9f43';
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -t * 40;
      ctx.beginPath(); ctx.arc(g.tx, g.ty, kd.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (g.landed) { // the fuse: a ring burning down round the keg
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(g.x, g.y, 27, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2); ctx.stroke();
      }
      if (!body) continue;
      const lift = g.landed ? 0 : Math.sin(Math.min(1, g.t / kd.fly) * Math.PI) * 26, r = 15 + lift * 0.25; // (bigger while it's up in the air)
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#7a4a26';
      ctx.beginPath(); ctx.arc(g.x, g.y - lift, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#2a190e';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath(); ctx.arc(g.x, g.y - lift, r * 0.6, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = hot > 0.6 && Math.sin(t * 30) > 0 ? '#ffffff' : '#ffb030';
      ctx.beginPath(); ctx.arc(g.x, g.y - lift, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  draw(ctx, body = true) {
    if (this.hp <= 0) return;
    this.drawWaves(ctx);
    this.drawKegs(ctx, body);
    this.drawChest(ctx, body);
    this.drawWarnings(ctx);
    if (!body) return;
    const m = this.m, p = this.p;
    if (this.transit) { // rounding a corner: his ship from above, turning as it goes
      const t = this.transitPos(), len = m.paddleLen(p);
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(Math.atan2(t.ty, t.tx));
      ctx.fillStyle = '#5a3a22';
      roundRect(ctx, -len / 2, -CFG.paddleThick / 2, len, CFG.paddleThick, 8); ctx.fill();
      ctx.strokeStyle = '#ffcf4a'; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
      skullFlag(ctx, t.x, t.y, 15, '#15151c');
      return;
    }
    m.drawPaddle(ctx, p);
    // seen from above: his gold bumper, the black flag on his deck, the bolts in his hold (drawn with the bolts)
    const A = m.sledArc(p), arc = [];
    if (this.ventsOpen()) {
      for (let k = 0; k <= 16; k++) { const o = (k / 16 - 0.5) * A.len; arc.push(toWorld(p.i, p.u + o, A.cd + Math.sqrt(A.R * A.R - o * o))); }
      ctx.save();
      ctx.shadowColor = '#ffd700';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ffd700';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath(); arc.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      ctx.restore();
    }
    const [fx, fy] = toWorld(p.i, p.u, CFG.paddleInset - 2);
    skullFlag(ctx, fx, fy, 15, this.flash > 0 ? '#ffffff' : '#15151c');
  }

  // His cannon's aim line and target mark, and the broadside's shot lines.
  drawWarnings(ctx) {
    const m = this.m, t = m.time, blink = 0.45 + Math.sin(t * 22) * 0.3;
    ctx.save();
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    const aim = this.cannon.aim;
    if (aim) {
      const [x, y] = this.nose(), [tx, ty] = toWorld(aim.i, aim.u, 6), k = Math.min(1, aim.t / this.def.cannon.warn), r = 26 - k * 8;
      ctx.globalAlpha = blink * 0.75;
      ctx.strokeStyle = '#ff3355';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.stroke();
      for (let q = 0; q < 4; q++) {
        const a = q * Math.PI / 2;
        ctx.beginPath(); ctx.moveTo(tx + Math.cos(a) * (r - 8), ty + Math.sin(a) * (r - 8)); ctx.lineTo(tx + Math.cos(a) * (r + 10), ty + Math.sin(a) * (r + 10)); ctx.stroke();
      }
      ctx.setLineDash([12, 10]);
      ctx.lineWidth = 4;
    }
    const v = this.volley;
    if (v) { // his docking volley: a line from his bow to where each shot will go
      ctx.strokeStyle = '#ffcf4a';
      v.spots.forEach((s, n) => {
        if (n < v.shots) return;
        const off = (n / Math.max(1, v.spots.length - 1) - 0.5) * 80, [x, y] = this.nose(off), [tx, ty] = toWorld(s.i, s.u, 6);
        const len = Math.min(1, v.t / this.def.volley.warn) * 0.6;
        ctx.globalAlpha = blink * 0.8;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (tx - x) * len, y + (ty - y) * len); ctx.stroke();
      });
    }
    const br = this.broad;
    if (br) { // a line from each bolt still in the hold toward where it will go
      ctx.strokeStyle = '#ffcf4a';
      this.hold.forEach((h, n) => {
        const s = br.spots[br.shots + n];
        if (!s || !h.b.grab) return;
        const [x, y] = this.nose(h.b.grab.off * 0.7), [tx, ty] = toWorld(s.i, s.u, 6), len = Math.min(1, br.t / this.def.broadside.warn) * 0.55;
        ctx.globalAlpha = blink * 0.8;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (tx - x) * len, y + (ty - y) * len); ctx.stroke();
      });
    }
    for (const g of this.guns || []) { // a pillar cannon aiming: a red line to the spot on your goal, a ring on the spot
      if (!g.aim || this.hp <= 0) continue;
      const [lx, ly] = toWorld(g.aim.i, g.aim.u, 0), k = Math.min(1, g.aim.t / this.def.guns.warn[this.m.difficulty]);
      // (bold enough to read on the cove's planks: a dark under-stroke, then the red dashes thickening as it locks on)
      ctx.setLineDash([18, 10]);
      ctx.globalAlpha = 0.5; ctx.strokeStyle = '#2a0008'; ctx.lineWidth = 11 + k * 4;
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.globalAlpha = 0.65 + blink * 0.35; ctx.strokeStyle = '#ff2244'; ctx.lineWidth = 6 + k * 4;
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(lx, ly, 40 - k * 14, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }
}

// A little skull-and-crossbones flag (Captain Rustbeard's mark), centered on x, y.
function skullFlag(ctx, x, y, s, bg = '#15151c') {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = bg;
  roundRect(ctx, -s * 1.3, -s, s * 2.6, s * 2, s * 0.25); ctx.fill();
  ctx.strokeStyle = '#f2ead8';
  ctx.lineWidth = s * 0.22;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-s * 0.8, -s * 0.55); ctx.lineTo(s * 0.8, s * 0.7); ctx.moveTo(s * 0.8, -s * 0.55); ctx.lineTo(-s * 0.8, s * 0.7); ctx.stroke();
  ctx.fillStyle = '#f2ead8';
  ctx.beginPath(); ctx.arc(0, -s * 0.1, s * 0.48, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-s * 0.26, s * 0.2, s * 0.52, s * 0.3);
  ctx.fillStyle = bg;
  for (const e of [-1, 1]) { ctx.beginPath(); ctx.arc(e * s * 0.19, -s * 0.12, s * 0.13, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

// A boss's mark for its one-on-one intro (BOSSES[id].mark): Rustbeard's skull flag, or the Junk King's crown.
function bossMark(ctx, d, x, y, s) {
  if (d.mark !== 'crown') { skullFlag(ctx, x, y, s); return; }
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#ffcf3a';
  ctx.strokeStyle = '#7a4a00';
  ctx.lineWidth = s * 0.08;
  ctx.beginPath(); // a band with five points
  ctx.moveTo(-s * 1.2, s * 0.7);
  ctx.lineTo(-s * 1.3, -s * 0.6); ctx.lineTo(-s * 0.65, -s * 0.05); ctx.lineTo(0, -s * 0.95);
  ctx.lineTo(s * 0.65, -s * 0.05); ctx.lineTo(s * 1.3, -s * 0.6); ctx.lineTo(s * 1.2, s * 0.7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#b01e48';
  ctx.fillRect(-s * 1.2, s * 0.35, s * 2.4, s * 0.35);
  for (const [px, py, c] of [[-s * 1.3, -s * 0.6, '#ff2d55'], [0, -s * 0.95, '#b46cff'], [s * 1.3, -s * 0.6, '#ff2d55']]) {
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(px, py, s * 0.17, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
