// One match: 4 players on the 4 sides of a square arena; the last one with lives left wins.
//
// Each side has its own local coordinates: u runs along the goal line (0..ARENA.S),
// d is the distance from the goal line into the arena. That lets one piece of code
// handle all four paddles and goals.

const SIDES = [
  { ox: ARENA.L, oy: ARENA.B, tx: 1, ty: 0, nx: 0, ny: -1 }, // 0 bottom (human)
  { ox: ARENA.L, oy: ARENA.T, tx: 0, ty: 1, nx: 1, ny: 0 },  // 1 left
  { ox: ARENA.L, oy: ARENA.T, tx: 1, ty: 0, nx: 0, ny: 1 },  // 2 top
  { ox: ARENA.R, oy: ARENA.T, tx: 0, ty: 1, nx: -1, ny: 0 }, // 3 right
];

function toLocal(i, x, y) {
  const s = SIDES[i], dx = x - s.ox, dy = y - s.oy;
  return [dx * s.tx + dy * s.ty, dx * s.nx + dy * s.ny];
}
function toWorld(i, u, d) {
  const s = SIDES[i];
  return [s.ox + s.tx * u + s.nx * d, s.oy + s.ty * u + s.ny * d];
}
// Axis-aligned world rect from a local-space box.
function localRect(i, u0, u1, d0, d1) {
  const [x0, y0] = toWorld(i, u0, d0), [x1, y1] = toWorld(i, u1, d1);
  return [Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)];
}

// A cheap repeatable "random" number in [0, 1) for decorations that must not flicker.
const hash = k => { const s = Math.sin(k * 12.9898) * 43758.5453; return s - Math.floor(s); };
// Signed smallest difference between two angles.
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

class Match {
  // opts.rivals: 3 character ids (random if missing). opts.stage: a STAGES entry for a cup stage.
  constructor(humanCharId, difficulty, opts = {}) {
    this.difficulty = difficulty;
    this.level = AI_LEVELS[difficulty];
    this.stage = opts.stage || null;
    this.stageNo = opts.stageNo || 0; // 1-based stage number in the cup
    this.theme = THEMES[this.stage ? this.stage.theme : 'yard'];
    this.maxLives = this.stage ? this.stage.lives : CFG.lives;
    // 2v2 (opts.teams: { coop, humans }): teammates on neighbouring walls (Blue: bottom + left, Red: top + right),
    // sharing lives. Local co-op: humans is [{ id, ctrl }] in player order (P1 first, 2 to 4 of them); player n
    // rides wall n - 1, so P1 + P2 are the Blue Team and P3 (+ P4) the Red Team. Bots fill the empty walls.
    this.teams = opts.teams || null;
    // Versus (opts.party: { lives, noBots }): local players free for all (opts.humans) or in 2v2 teams, the lives
    // picked on the arena screen, the same for everyone (no edge for the humans), and with noBots the empty walls sealed
    this.party = opts.party || null;
    if (this.party) this.maxLives = this.party.lives;
    else if (this.teams && !(this.stage && (this.stage.track || this.stage.docked))) this.maxLives = Math.round(this.maxLives * TEAM_LIVES); // (the boss test's partner: the wall's usual lives)
    const human = CHARACTERS.find(c => c.id === humanCharId) || CHARACTERS[0];
    const humans = opts.humans || (this.teams && this.teams.coop ? this.teams.humans || [] : []);
    // online (js/net.js): { me: the seat (wall) this screen plays, seats: each wall's { pid, pn, bot, design, ball, name } }
    const net = this.net = opts.net || null;
    this.puppet = false; // (a guest's copy of the host's match: nothing that counts is decided here)
    this.view = net ? net.me : 0; // the wall this screen looks from (Render3D.camPreset)
    this.coop = humans.length > 1 || !!net; // local multiplayer: P1 / P2 tags, everyone's keys on the pause screen
    const guests = humans.slice(1).map(h => CHARACTERS.find(c => c.id === h.id) || CHARACTERS[0]); // P2, P3, P4's bots
    const pool = shuffle(CHARACTERS.filter(c => c !== human && !guests.includes(c) && !hiddenBot(c)));
    let rivals = opts.rivals ? opts.rivals.map(id => CHARACTERS.find(c => c.id === id)) : pool.slice(0, 3);
    // co-op against Rustbeard on his U-track: player 2 shares the bottom wall with player 1 (it's players[1], but
    // rides wall 0: p.i is the wall a player rides, p.k its place in this.players, which is what bolts' owner means)
    const shared = !!(guests.length && this.stage && (this.stage.track || this.stage.docked));
    // which rival seat (wall - 1) each guest takes: in order, except a free-for-all of two, face to face
    const seats = !this.teams && guests.length === 1 ? [1] : [0, 1, 2];
    const pnAt = [1, 0, 0, 0];
    guests.forEach((c, g) => { rivals[seats[g]] = c; pnAt[seats[g] + 1] = g + 2; });
    this.players = [human, ...rivals].map((char, i) => {
      const seat = net && net.seats[i], pn = net ? seat.pn : pnAt[i]; // a human's player number (P1...), 0 for a bot
      return {
      ...(net ? { design: seat.design, ball: seat.pid ? BOLT_SKINS.find(s => s.id === seat.ball) : null, name: seat.name } : {}), // (online: what each player wears)
      i, k: i, char, human: i === (net ? net.me : 0), p2: pn === 2, pn, team: this.teams ? (i <= 1 ? 0 : 1) : i,
      // whose keys or controller move it (see CONTROLS): null for a bot
      ctrl: !pn ? null : net ? (i === net.me ? 'solo' : 'net') : humans.length ? humans[pn - 1].ctrl : 'solo',
      lives: this.maxLives, alive: true, place: 0, kos: 0, dmg: 0, score: 0, vel: 0,
      u: ARENA.S / 2, target: ARENA.S / 2, think: 0,
      grow: 0, growN: 0, shrink: 0, stun: 0, shield: 0, freeze: 0, magnet: 0, hitFlash: 0, lifeFlash: 0,
      boostT: 0, boostCd: 0, pushT: 0, pushCd: 0, pushId: 0, urgency: 9, goldT: 0,
      lookAt: null, lookX: ARENA.CX, lookY: ARENA.CY, // where its head is turned (see updateLook)
      ability: ABILITIES[char.ability], abilityCd: ABILITIES[char.ability].cd / 2, armed: false,
      // for the end screen: hits, smashes, goals scored on rivals, abilities and power-ups used, time survived
      stats: { hits: 0, smashes: 0, goals: 0, abilities: 0, powerups: 0, alive: 0 },
    }; });
    // each player's own lives: more for you (and your teammate), fewer for the bots on easier levels (LIFE_EDGE)
    const edge = (this.stage && (this.stage.solo || this.stage.keeper)) || this.party ? { you: 1, bots: 1 } : LIFE_EDGE[difficulty] || LIFE_EDGE[2];
    for (const p of this.players) {
      const ours = this.teams ? this.players.some(q => q.pn && q.team === p.team) : p.pn; // (a team with a human on it)
      p.maxLives = p.lives = Math.max(1, Math.round(this.maxLives * (ours ? edge.you : edge.bots)));
    }
    // Versus with the bots off: only the players' sleds, the other walls plain wall
    if (this.party && this.party.noBots) for (const p of this.players) if (!p.pn) Object.assign(p, { sitOut: true, absent: true, alive: false, lives: 0 });
    // a boss takes the top wall, so the top bot sits the stage out
    if (this.stage && this.stage.boss) Object.assign(this.players[2], { sitOut: true, alive: false, lives: 0 });
    // the Junk King's hall (oneOnOne): just you against him, the side walls sealed (not in co-op)
    if (this.stage && this.stage.oneOnOne && !this.teams)
      for (const p of [this.players[1], this.players[3]]) Object.assign(p, { sitOut: true, absent: true, alive: false, lives: 0 });
    // Rustbeard's Cove: just you (and player 2 in co-op) against him; his ship guards the other three walls
    if (this.stage && (this.stage.track || this.stage.docked)) {
      for (const p of this.players.slice(shared ? 2 : 1)) Object.assign(p, { sitOut: true, absent: true, alive: false, lives: 0 });
      if (shared) { // each guards its own half of the bottom wall on a shorter sled (half: -1 left, +1 right)
        Object.assign(this.players[0], { half: -1, u: ARENA.S * 0.32, target: ARENA.S * 0.32 });
        Object.assign(this.players[1], { i: 0, half: 1, u: ARENA.S * 0.68, target: ARENA.S * 0.68 });
      }
    }
    this.riders = [0, 1, 2, 3].map(i => this.players.filter(q => q.i === i)); // the sleds on each wall
    // the Gold Vault is a solo run against the clock: the other three sides are plain walls
    this.vault = this.stage && this.stage.solo
      ? { time: VAULT.time[difficulty], cleared: 0, sunk: 0, target: VAULT.target[difficulty] } : null;
    if (this.vault) for (const p of this.players.slice(1)) Object.assign(p, { sitOut: true, absent: true, alive: false, lives: 0 });
    // the test duel: only the top bot plays you; the side walls are plain wall. duel: its bolt speed numbers (drawDuel)
    if (this.stage && this.stage.duel) {
      for (const p of [this.players[1], this.players[3]]) Object.assign(p, { sitOut: true, absent: true, alive: false, lives: 0 });
      this.duel = { top: 0, goals: [], hits: 0 };
    }
    // the Gold Vault: you against Nugget, the Vault Keeper, on the top wall (the side walls sealed). He has a boss's
    // health (KEEPER.hp) for lives, and the vault's three hazards (see updateKeeper)
    this.keeper = null;
    if (this.stage && this.stage.keeper) {
      for (const p of [this.players[1], this.players[3]]) Object.assign(p, { sitOut: true, absent: true, alive: false, lives: 0 });
      const nug = this.players[2], K = KEEPER, d = Math.min(difficulty, 2);
      nug.maxLives = nug.lives = K.hp[d];
      nug.keeperBot = true;
      this.keeper = { p: nug, rage: false, bonus: 0, d,
        door: { state: 'open', t: K.door.first, k: 0 },                       // k: how shut (0 open .. 1 shut), for the 3D door
        aval: { state: 'idle', t: K.avalanche.first, x: 0, y: 0, r: 0, src: 0, pile: [0, 0, 0, 0] }, // pile: each pile's shake
        jack: { x: ARENA.CX, y: ARENA.CY, r: K.jackpot.r, state: 'idle', t: 0, owner: -1, prize: null, flash: 0, reels: [0, 0, 0], hits: 0 } };
    }
    this.callouts = []; // name + what it does, popped up near a bot that used an ability or got a power-up
    this.banner = null; // your own ability just used: { p, key, t, max } (UI.drawPowerBanner)
    this.tips = []; this.tipSeen = new Set(); // hazard explainer tags (see tip)
    this.zaps = [];     // short lightning lines from a bot to the rivals it hit with an effect
    this.rings = []; // expanding shockwave rings
    this.pops = [];  // big goal pop-ups (see goal, drawPops)
    // the player's equipped cosmetics: the bolt skin shows on bolts the player hit last (boltSkin;
    // your bot's skin: sledDesign, see Render3D.riderModel)
    this.skin = BOLT_SKINS.find(s => s.id === Save.data.skin) || BOLT_SKINS[0];
    this.balls = [];
    this.pending = [];   // respawn timers for regular balls
    this.powerups = [];
    this.particles = [];
    this.texts = [];
    this.time = 0;
    this.countdown = 3.2;
    // the final boss's entrance (EPIC): seconds of cinematic before the countdown, and slow motion (seconds left)
    this.cine = this.stage && this.stage.epic && this.stage.boss ? EPIC.cine : this.stage && this.stage.track && this.stage.boss ? BOSSES[this.stage.boss].show.cine : this.stage && this.stage.bonus ? BONUS_CINE.cine : 0;
    this.cineT = 0;
    this.slowT = 0;
    this.nextPower = rand(...CFG.powerupEvery);
    this.shake = 0;
    this.endTimer = -1;
    this.over = false;
    this.humanOut = false;
    this.watching = false;
    this.setupHazards();
  }

  // The player at this screen (player 1; online: whichever seat is yours).
  get me() { return this.net ? this.players[this.net.me] : this.players[0]; }

  // ---------- stage hazards ----------

  setupHazards() {
    const st = this.stage || {}, { CX, CY } = ARENA;
    this.ice = !!st.ice;
    this.belts = !!st.belts;
    // lava (no stage uses it now): three pool slots. Pools come and go (see updateLava): they bubble up, stay hot a while, cool to a
    // harmless crust and vanish (r: 0 while gone).
    this.lava = st.lava ? [0, 1, 2].map(() => ({ x: CX, y: CY, r: 0, r0: 34, state: 'gone', t: 0, hot: false, erupt: 0 })) : [];
    this.lavaT = 2;
    this.bumperMode = st.bumpers || null;
    this.bumpers = this.bumperMode ? [0, 1, 2, 3].map(() => ({ x: CX, y: CY, r: 24, flash: 0 })) : [];
    this.placeBumpers();
    // storm: gust = seconds of wind left (wind = its direction); strikes = lightning about to hit
    // (cloud: the storm cloud drifting over the field; lightning only strikes under it, see updateStorm)
    this.storm = st.storm ? { gust: 0, gustT: rand(5, 7), wind: 0, strikes: [], strikeT: rand(4, 5), flash: 0,
      cloud: { x: CX, y: CY, tx: CX, ty: CY } } : null;
    this.blocks = []; // junk blocks dropped by a boss
    this.drops = [];  // blocks about to land (shadow first)
    this.ventHits = 0;
    this.stored = 0; // your bolts Rustbeard's hold swallowed this match (for the report)
    this.treasure = false; // you cracked open Rustbeard's treasure chest (BOSSES.captain.chest): the Gold Vault is next
    this.boss = st.boss ? new (BOSSES[st.boss].sled ? CaptainBoss : Boss)(this, BOSSES[st.boss]) : null;
    // a rounded pillar fills each corner (x, y: the corner itself). In the vault each one has a hole facing
    // the middle, needing `need` more bolts; elsewhere each has a bolt chute facing the middle.
    this.pillars = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy], k) => ({
      x: CX + sx * ARENA.S / 2, y: CY + sy * ARENA.S / 2, sx, sy, flash: 0,
      ...(st.solo ? { need: VAULT.start[k], max: VAULT.start[k], refill: 0 } : {}) }));
    // boss stages fire bolts from the boss's cannons, the vault from a hatch in the middle
    this.chutes = this.boss || st.solo ? [] : this.pillars;
    // the vault floor tilts now and then (x, y: downhill direction and strength, easing toward tx, ty)
    this.tilt = st.tilt ? { x: 0, y: 0, tx: 0, ty: 0, t: 5 } : null;

    // stage events (STAGE_EVENTS): the arena keeps changing. ev.k: which event is next, t: seconds until its
    // warning banner, warn: seconds of warning left before it happens (name: the one being warned about)
    const evs = this.events = st.events || [];
    this.ev = evs.length ? { k: 0, t: STAGE_EVENTS.first, warn: 0, name: null } : null;
    this.beltDir = 1; // conveyor direction: flips
    this.twister = null; // storm: a twister crossing the field
    if (evs.includes('tilt')) this.tilt = { x: 0, y: 0, tx: 0, ty: 0, t: 0 }; // the frost shelf tips (the event sets it)
    // sky dock: four thrusters hold it up. Now and then one sputters and cuts out, and the dock sags toward that
    // corner (bolts drift downhill a little) until it roars back. k: the failing one, state: ok/sputter/dead/restart
    if (st.towers === 'thrusters') {
      this.jets = { k: -1, state: 'ok', t: rand(...(st.thunder ? THUNDER : THRUSTERS).first), n: 0 }; // (n: failures so far)
      this.tilt = { x: 0, y: 0, tx: 0, ty: 0, t: 0 };
    }
    // rotor deck: a long rotor sweeping round the middle (two-sided bar, a: angle, w: turn speed)
    // (it comes and goes: folded to its hub, unfolding with a warning, sweeping a while, folding away; ext: how far out)
    this.arm = evs.includes('sweeper') ? { a: 0, w: 0.8, len: 100, th: 11, ext: 0, state: 'folded', t: rand(3, 5) } : null;
    // sky foundry: two cargo pods on each belt (u: how far round its loop, spaced so they never meet in the
    // middle) and a bolt hopper in each corner between the belts (warn: seconds of glow left before it fires)
    const F = FACTORY;
    this.crates = st.crates ? [['h', 0], ['h', 0.5], ['v', 0.25], ['v', 0.75]]
      .map(([axis, f]) => ({ axis, u: f * F.loop, x: CX, y: CY, s: F.crate, scale: 1, vx: 0, vy: 0 })) : [];
    this.placeCrates(0);
    this.hoppers = st.hoppers ? [[-1, -1], [1, -1], [-1, 1], [1, 1]]
      .map(([sx, sy]) => ({ x: CX + sx * F.hopperAt, y: CY + sy * F.hopperAt, r: F.hopperR, warn: 0, flash: 0 })) : [];
    this.hopperT = rand(...F.hopperEvery);
    this.dark = 0; // Lights Out: seconds the lamp stays dead
    this.sky = (st.sky || []).map(k => new SKY[k](this)); // the stage's signature hazards (js/sky.js)
    for (const h of this.sky) if (h.intro) h.intro(); // (their explainer tags, through the countdown)
  }

  // Hazard explainer tags (see drawTips): a card over a hazard in the arena saying what it is and what it does.
  // Each hazard (key) is explained once a match: at the start, or the first time it shows up.
  tip(key, x, y, h, title, info, color, life = 5.5) {
    if (this.tipSeen.has(key)) return;
    this.tipSeen.add(key);
    this.tips.push({ key, x, y, h, title, info, color, life, max: life });
  }

  // How lit the arena is (1: the lamp's on, 0: pitch dark). Only Lights Out's lamp ever dims: it buzzes now and
  // then, stutters during the blackout warning, is dead during the blackout and flickers back on at its end.
  light() {
    if (!this.stage || !this.stage.blackout) return 1;
    const t = this.time;
    if (this.dark > 0.7) return 0;
    if (this.dark > 0) return Math.sin(t * 55) > 0 ? 1 : 0.1; // coming back
    if (this.ev && this.ev.name === 'blackout') return Math.sin(t * 37) * Math.sin(t * 23) > 0.15 ? 0.15 : 1; // stuttering
    return Math.sin(t * 2.3) * Math.sin(t * 1.7) > 0.93 && Math.sin(t * 61) > 0 ? 0.55 : 1; // the odd buzz
  }

  // Crates ride the belts: u runs round a loop, riding from one end to the other (p: from the middle), sinking
  // through the hatch at that end, then rising at the start. When the belts flip, they run back the other way.
  placeCrates(dt) {
    const F = FACTORY, R = F.reach, hatch = (F.loop - 2 * R) / 2, { CX, CY } = ARENA;
    for (const c of this.crates) {
      c.u = ((c.u + this.beltDir * F.crateSpeed * dt) % F.loop + F.loop) % F.loop;
      let p = c.u - R;
      c.scale = 1;
      if (c.u > 2 * R + hatch) { p = -R; c.scale = (c.u - 2 * R - hatch) / hatch; } // rising at the start
      else if (c.u > 2 * R) { p = R; c.scale = 1 - (c.u - 2 * R) / hatch; }        // sinking at the far end
      const v = c.scale === 1 ? this.beltDir * F.crateSpeed : 0;
      // (the horizontal belt runs toward +x, the vertical one toward -y, like the bolts on them)
      if (c.axis === 'h') Object.assign(c, { x: CX + p, y: CY, vx: v, vy: 0 });
      else Object.assign(c, { x: CX, y: CY - p, vx: 0, vy: -v });
    }
  }

  // Now and then one hopper glows, then fires a bonus bolt (the Production Rush event fires them all at once).
  updateHoppers(dt) {
    for (const h of this.hoppers) {
      h.flash = Math.max(0, h.flash - dt);
      if (h.warn > 0 && (h.warn -= dt) <= 0) this.dispense(h);
    }
    if ((this.hopperT -= dt) > 0) return;
    this.hopperT = rand(...FACTORY.hopperEvery);
    const idle = this.hoppers.filter(h => h.warn <= 0);
    if (idle.length) pick(idle).warn = FACTORY.warn;
  }

  // Lava pools (st.lava) come and go: rising (bubbling up), hot (Overclocks bolts), cooling, crust (dark, harmless),
  // gone. At most LAVA.hot[difficulty] are hot at once; a new one rises somewhere clear every so often.
  updateLava(dt) {
    const L = LAVA;
    for (const p of this.lava) {
      p.t += dt;
      p.erupt = Math.max(0, p.erupt - dt); // erupting (the event): swells fast to double, then sinks back
      if (p.state === 'rising' && p.t >= L.rise) { p.state = 'hot'; p.t = 0; p.life = rand(...L.life); }
      else if (p.state === 'hot' && p.t >= p.life && p.erupt <= 0) { p.state = 'cooling'; p.t = 0; }
      else if (p.state === 'cooling' && p.t >= L.cool) { p.state = 'crust'; p.t = 0; }
      else if (p.state === 'crust' && p.t >= L.crust) { p.state = 'gone'; p.t = 0; }
      p.hot = p.state === 'rising' || p.state === 'hot';
      const size = p.state === 'gone' ? 0 : p.state === 'rising' ? Math.min(1, p.t / L.rise) : p.state === 'crust' ? 1 - Math.max(0, p.t - L.crust + 0.6) / 0.6 : 1;
      p.r = p.r0 * size * (1 + (p.erupt > 0 ? Math.min(1, (3 - p.erupt) / 0.3, p.erupt / 0.6) : 0));
    }
    if ((this.lavaT -= dt) <= 0) {
      this.lavaT = rand(...L.gap);
      if (this.lava.filter(p => p.hot).length < L.hot[this.difficulty]) this.addLava(...this.lavaSpot());
    }
  }
  lavaSpot() { // clear of the other pools, the geyser and the goals
    for (let k = 0; k < 20; k++) {
      const x = ARENA.CX + rand(-210, 210), y = ARENA.CY + rand(-210, 210);
      if (this.lava.every(p => p.state === 'gone' || Math.hypot(p.x - x, p.y - y) > 120)
        && this.sky.every(h => !h.vent || Math.hypot(h.x - x, h.y - y) > 90)) return [x, y];
    }
    return [ARENA.CX + rand(-150, 150), ARENA.CY + rand(-150, 150)];
  }
  addLava(x, y) { // in a free slot (or over the oldest crust)
    const p = this.lava.find(p => p.state === 'gone') || this.lava.find(p => p.state === 'crust') || this.lava.find(p => p.state === 'cooling');
    if (!p) return null;
    const hot = this.lava.filter(q => q.hot && q !== p).sort((a, b) => b.t - a.t);
    if (hot.length >= LAVA.hot[this.difficulty]) Object.assign(hot[0], { state: 'cooling', t: 0 }); // (never more than the cap hot: the oldest cools)
    Object.assign(p, { x, y, state: 'rising', t: 0, erupt: 0 });
    this.burst(x, y, '#ff7a2f', 16, 180);
    return p;
  }

  // A hopper fires a bonus bolt (an extra, not replaced once it's scored) at a bot across the field from it.
  dispense(h) {
    const alive = this.alivePlayers();
    if (!alive.length || this.fieldCount() >= this.boltCap(FACTORY.maxBolts) || this.endTimer > 0) return;
    const far = alive.filter(q => toLocal(q.i, h.x, h.y)[1] > ARENA.S / 2);
    const target = pick(far.length ? far : alive), [tx, ty] = toWorld(target.i, rand(CFG.corner + 60, ARENA.S - CFG.corner - 60), 0);
    const d = Math.hypot(tx - h.x, ty - h.y), dx = (tx - h.x) / d, dy = (ty - h.y) / d, out = h.r + CFG.ballRadius + 4;
    const speed = Math.min(this.speedCap() * 0.7, CFG.ballSpeed * (1 + this.time / CFG.spawnRamp));
    const b = this.spawnBall(h.x + dx * out, h.y + dy * out, dx * speed, dy * speed, -1, true);
    if (h.reforge) { // a bolt that fell through a trapdoor, reprinted molten (Overclocked) above Rookie (see SkyTrapdoors)
      h.reforge = false;
      if (this.difficulty > 0) b.fire = true;
      this.text(h.x, h.y - 40, 'REFORGED!', '#ff7a2f', 0.9, 22);
    }
    h.flash = 0.3;
    this.burst(h.x + dx * out, h.y + dy * out, '#ffa94d', 16, 200);
    Sound.launch();
  }

  // ---------- stage events ----------

  updateEvents(dt) {
    const ev = this.ev;
    if (!ev || this.endTimer > 0) return;
    if (ev.warn > 0) {
      if ((ev.warn -= dt) <= 0) { this.fireEvent(ev.name); ev.name = null; }
      return;
    }
    if ((ev.t -= dt) > 0) return;
    ev.name = this.events[ev.k];
    ev.k = (ev.k + 1) % this.events.length;
    ev.t = rand(...STAGE_EVENTS.every);
    ev.warn = STAGE_EVENTS.warn;
    const say = { ...SKY_SAYS,
      shuffle: ['BUOYS DRIFTING!', '#c9d4e3'], junk: ['DEBRIS INCOMING!', '#ff3355'], reverse: ['BELTS FLIPPING!', '#f2c230'],
      tilt: ['THE SHELF TIPS!', '#9be7ff'], erupt: ['ERUPTION!', '#ff7a2f'], twister: ['TWISTER!', '#e8fbff'],
      sweeper: ['ROTOR REVERSING!', '#ffcc33'], rush: ['PRODUCTION RUSH!', '#ffa94d'], blackout: ['LIGHTS OUT!', '#ffe9a0'],
    }[ev.name];
    if (ev.name === 'erupt') { // a hot pool swells (one bubbles up for it if there's none)
      const hot = this.lava.filter(p => p.hot);
      ev.pool = hot.length ? pick(hot) : this.addLava(...this.lavaSpot());
    }
    if (ev.name === 'twister') { // it comes in from one side and crosses to the other
      const side = pick([0, 1, 2, 3]), s = SIDES[side];
      const [x, y] = toWorld(side, rand(CFG.corner + 60, ARENA.S - CFG.corner - 60), 70);
      ev.from = { x, y, nx: s.nx, ny: s.ny };
    }
    this.text(ARENA.CX, ARENA.CY - 90, say[0], say[1], STAGE_EVENTS.warn + 0.4, 32);
    if (say[2]) this.text(ARENA.CX, ARENA.CY - 55, say[2], '#ffffff', STAGE_EVENTS.warn + 0.4, 18);
    Sound.count();
  }

  fireEvent(name) {
    const { CX, CY } = ARENA;
    Sound.power();
    for (const h of this.sky) if (h.event) h.event(name);
    switch (name) {
      case 'shuffle': { // the buoys drift to new spots, spread out over the field
        const spots = [];
        for (const bp of this.bumpers) {
          for (let tries = 0; tries < 30; tries++) {
            const a = rand(0, Math.PI * 2), d = rand(110, 230), x = CX + Math.cos(a) * d, y = CY + Math.sin(a) * d;
            if (spots.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 110)) continue;
            spots.push([x, y]); bp.tx = x; bp.ty = y;
            break;
          }
        }
        break;
      }
      case 'junk': for (let k = 0; k < 3; k++) this.dropJunk(); break;
      case 'reverse': this.beltDir *= -1; this.shake = Math.max(this.shake, 5); break;
      case 'tilt': { // tips one way for a few seconds, then levels out again
        const a = pick([0, 1, 2, 3, 4, 5, 6, 7]) * Math.PI / 4;
        Object.assign(this.tilt, { tx: Math.cos(a) * 0.7, ty: Math.sin(a) * 0.7, t: 5 });
        break;
      }
      case 'erupt': { // a pool swells and blasts nearby bolts outward
        const pool = this.ev.pool;
        if (!pool) break;
        pool.erupt = 3;
        this.shake = Math.max(this.shake, 10);
        this.burst(pool.x, pool.y, '#ff7a2f', 40, 420);
        this.burst(pool.x, pool.y, '#ffe066', 20, 300);
        for (const b of this.balls) {
          const dx = b.x - pool.x, dy = b.y - pool.y, d = Math.hypot(dx, dy);
          if (b.held || b.grab || b.scoring !== -1 || d > 170 || d < 1) continue;
          const sp = Math.min(this.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 380) * 1.15);
          b.vx = dx / d * sp; b.vy = dy / d * sp;
          b.curve = null;
        }
        break;
      }
      case 'twister': { const f = this.ev.from; this.twister = { x: f.x, y: f.y, vx: f.nx * 85, vy: f.ny * 85, r: 105, t: 7, a: 0 }; break; }
      case 'sweeper': // reverses (and unfolds now if it was folded away)
        this.arm.w = -Math.sign(this.arm.w) * Math.min(1.5, Math.abs(this.arm.w) * 1.15);
        if (this.arm.state === 'folded') { this.arm.state = 'unfold'; this.arm.t = 0.6; }
        else if (this.arm.state === 'sweep') this.arm.t = Math.max(this.arm.t, 6);
        break;
      case 'rush': for (const h of this.hoppers) { h.warn = 0; this.dispense(h); } this.shake = Math.max(this.shake, 6); break; // every hopper fires
      case 'blackout': this.dark = 5.5; break; // the lamp dies for a while (see light)
    }
  }

  // Things the events keep moving every frame.
  updateEventHazards(dt) {
    const { CX, CY } = ARENA, t = this.time;
    this.dark = Math.max(0, this.dark - dt);
    for (const bp of this.bumpers) if (bp.tx !== undefined) { // buoys drifting to their new spots
      const k = Math.min(1, dt * 2.5);
      bp.x += (bp.tx - bp.x) * k; bp.y += (bp.ty - bp.y) * k;
    }
    if (this.lava.length) this.updateLava(dt);
    const tl = this.tilt;
    if (tl && !this.vault && tl.t > 0 && (tl.t -= dt) <= 0) { tl.tx = tl.ty = 0; this.text(CX, CY - 90, 'LEVEL', '#9be7ff', 1, 26); }
    const tw = this.twister;
    if (tw) {
      tw.x += tw.vx * dt; tw.y += tw.vy * dt;
      tw.a += dt * 9;
      if ((tw.t -= dt) <= 0 || tw.x < ARENA.L || tw.x > ARENA.R || tw.y < ARENA.T || tw.y > ARENA.B) this.twister = null;
    }
    if (this.arm) this.updateArm(dt);
    if (this.jets) this.updateJets(dt);
  }

  // The Sky Shipyard's thrusters: one sputters (a short warning), cuts out (the dock sags toward it), then fires back up.
  updateJets(dt) {
    const J = this.jets, T = this.stage.thunder ? { ...THRUSTERS, ...THUNDER } : THRUSTERS, tl = this.tilt;
    if (this.endTimer > 0 && J.state !== 'ok') { J.state = 'ok'; J.t = 99; tl.tx = tl.ty = 0; return; }
    if ((J.state === 'sputter' || J.state === 'alarm') && Math.random() < dt * 14) // sparks spit out of the failing one(s)
      this.burst(...this.mouth(J.k >= 0 ? this.pillars[J.k] : pick(this.pillars), CFG.pillar + 4), pick(['#ffb347', '#ffe066', '#9aa0b5']), 3, 220);
    if (J.state === 'spin') { // total power failure: the dock tips hard and the low side sweeps round in a circle
      J.age += dt;
      const env = Math.max(0, Math.min(1, J.age / 1.2, (T.spinTime - J.age) / 1.2));
      J.a = J.a0 + J.dir * Math.PI * 2 * J.age / T.spinPeriod;
      tl.tx = tl.x = Math.cos(J.a) * T.spinSag * env;
      tl.ty = tl.y = Math.sin(J.a) * T.spinSag * env;
      this.shake = Math.max(this.shake, 2.5);
    }
    if ((J.t -= dt) > 0) return;
    const pl = this.pillars[J.k];
    switch (J.state) {
      case 'ok':
        if (++J.n % T.bigEvery === 0) { // every few failures, they all go at once
          J.k = -1; J.state = 'alarm'; J.t = T.spinWarn;
          J.a0 = rand(0, Math.PI * 2); J.dir = pick([-1, 1]); J.age = 0; J.a = J.a0;
          this.text(ARENA.CX, ARENA.CY - 90, 'TOTAL POWER FAILURE!', '#ff4d5e', T.spinWarn + 0.5, 34);
          this.shake = Math.max(this.shake, 6);
          Sound.count(); // (the alarm)
          break;
        }
        J.k = Math.floor(rand(0, 4));
        if (this.stage.thunder) { // the Thunder Works: lightning gathers over one thruster's corner, then strikes it (see engineStruck)
          J.state = 'charge'; J.t = 99;
          const pl = this.pillars[J.k];
          this.storm.strikes.push({ x: pl.x, y: pl.y, r: T.r, t: T.warn, engine: J.k });
          this.text(...this.mouth(pl, CFG.pillar + 40), 'LIGHTNING!', '#9be7ff', T.warn + 0.3, 24);
          Sound.fx('charge');
          break;
        }
        J.state = 'sputter'; J.t = T.sputter;
        this.text(...this.mouth(this.pillars[J.k], CFG.pillar + 40), 'THRUSTER FAILING!', '#ffb347', T.sputter + 0.3, 22);
        Sound.count(); // (the alarm)
        break;
      case 'alarm': J.state = 'spin'; J.t = T.spinTime; Sound.fx('powerCut'); break;
      case 'spin': // all of them catch again at once
        J.state = 'restart'; J.t = T.restart;
        tl.tx = tl.ty = 0;
        this.shake = Math.max(this.shake, 8);
        this.text(ARENA.CX, ARENA.CY - 90, 'POWER RESTORED', '#78e6ff', 1.2, 30);
        Sound.boost();
        break;
      case 'sputter': // it cuts out: the dock sags toward that corner
        J.state = 'dead'; J.t = rand(...T.dead);
        tl.tx = pl.sx * T.sag; tl.ty = pl.sy * T.sag;
        this.shake = Math.max(this.shake, 7);
        Sound.fx('powerCut');
        break;
      case 'dead': // it roars back to life and the dock levels out
        J.state = 'restart'; J.t = T.restart;
        tl.tx = tl.ty = 0;
        this.shake = Math.max(this.shake, 4);
        if (pl) this.text(...this.mouth(pl, CFG.pillar + 40), 'BACK ONLINE', '#78e6ff', 1, 22);
        Sound.boost();
        break;
      default: J.state = 'ok'; J.k = -1; J.t = rand(...T.every);
    }
  }

  // The Thunder Works: lightning hits thruster k. It dies on the spot and the dock lurches hard toward its corner (the strike
  // itself also flings the bolts round it, see lightning).
  engineStruck(k) {
    const J = this.jets, T = { ...THRUSTERS, ...THUNDER }, pl = this.pillars[k], tl = this.tilt;
    if (!J || this.endTimer > 0) return;
    J.k = k; J.state = 'dead'; J.t = rand(...T.dead);
    tl.tx = pl.sx * T.sag; tl.ty = pl.sy * T.sag;
    tl.x += pl.sx * T.sag * 0.35; tl.y += pl.sy * T.sag * 0.35; // (a jolt: the first lurch comes all at once)
    this.shake = Math.max(this.shake, 16);
    this.storm.flash = 0.13;
    const [mx, my] = this.mouth(pl, CFG.pillar + 10);
    this.burst(mx, my, '#e8fbff', 30, 380);
    this.burst(mx, my, '#ffb347', 24, 300);
    this.burst(mx, my, '#3b3f4a', 16, 160); // (smoke)
    this.rings.push({ x: mx, y: my, r: 20, max: 260, color: '#9be7ff' });
    this.text(...this.mouth(pl, CFG.pillar + 60), 'ENGINE HIT!', '#ffb347', 1.4, 28);
    Sound.ko();
    Sound.fx('powerCut');
  }

  // How hard thruster k is firing (0: dead .. 1: full, flickering while it sputters or catches again). For the view.
  jetPower(k) {
    const J = this.jets, t = this.time;
    if (J && J.k === -1) { // all of them: flickering on the alarm, then each dies as the low side passes it
      if (J.state === 'alarm') return Math.sin(t * 37 + k * 2) * Math.sin(t * 19 + k) > 0.2 ? 0.2 : 0.8;
      if (J.state === 'spin') {
        const pl = this.pillars[k], low = Math.cos(Math.atan2(pl.sy, pl.sx) - J.a); // 1: the dip is right at it
        return Math.max(0, Math.min(1, 0.45 - low * 0.9)) * (Math.sin(t * 43 + k * 3) > -0.6 ? 1 : 0.4);
      }
      if (J.state === 'restart') { const f = 1 - J.t / THRUSTERS.restart; return Math.sin(t * 50 + k) > 0.3 ? f : f * 1.3; }
    }
    if (!J || J.k !== k) return 1;
    if (J.state === 'charge') return Math.sin(t * 47) * Math.sin(t * 23) > 0.3 ? 0.55 : 1; // (crackling as the strike gathers)
    if (J.state === 'sputter') return Math.sin(t * 41) * Math.sin(t * 17) > 0.1 ? 0.15 : 0.85 * (J.t / THRUSTERS.sputter) + 0.15;
    if (J.state === 'dead') return 0;
    if (J.state === 'restart') { const f = 1 - J.t / THRUSTERS.restart; return Math.sin(t * 50) > 0.3 ? f : f * 1.3; }
    return 1;
  }

  updateArm(dt) {
    const A = this.arm;
    A.a += A.w * dt * (0.25 + A.ext * 0.75);
    A.t -= dt;
    if (A.state === 'folded' && A.t <= 0) { A.state = 'unfold'; A.t = 1; Sound.fx('charge', 0.6); }
    else if (A.state === 'unfold') { A.ext = Math.min(1, 1 - A.t); if (A.t <= 0) { A.state = 'sweep'; A.t = rand(9, 12); A.ext = 1; } }
    else if (A.state === 'sweep' && A.t <= 0) { A.state = 'fold'; A.t = 0.6; }
    else if (A.state === 'fold') { A.ext = Math.max(0, A.t / 0.6); if (A.t <= 0) { A.state = 'folded'; A.t = rand(5, 7); A.ext = 0; } }
  }

  // The sweeper arm: a two-sided bar turning round the middle. A bolt bounces off it and picks up the bar's own
  // movement where it hits (so the tips fling hardest).
  hitArm(b) {
    const A = this.arm, { CX, CY } = ARENA, dx = Math.cos(A.a), dy = Math.sin(A.a), L = A.len * A.ext; // (folded: just the hub)
    const s = clamp((b.x - CX) * dx + (b.y - CY) * dy, -L, L), px = CX + dx * s, py = CY + dy * s;
    let nx = b.x - px, ny = b.y - py, d = Math.hypot(nx, ny);
    if (d >= A.th + b.r) return;
    if (d < 0.01) { nx = -dy; ny = dx; d = 1; }
    nx /= d; ny /= d;
    b.x = px + nx * (A.th + b.r + 0.5);
    b.y = py + ny * (A.th + b.r + 0.5);
    const ax = -A.w * (py - CY), ay = A.w * (px - CX); // the bar's velocity at the contact point
    const vn = (b.vx - ax) * nx + (b.vy - ay) * ny;
    if (vn >= 0) return;
    b.vx -= (1 + CFG.wallBounce) * vn * nx;
    b.vy -= (1 + CFG.wallBounce) * vn * ny;
    const sp = Math.hypot(b.vx, b.vy), cap = this.speedCap();
    if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
    b.curve = null;
    Sound.wall(Math.hypot(b.vx, b.vy));
  }

  // The middle of a pillar's chute or hole, where it meets the floor (d: how far out from the corner).
  mouth(pl, d = CFG.pillar - 18) {
    return [pl.x - pl.sx * d * Math.SQRT1_2, pl.y - pl.sy * d * Math.SQRT1_2];
  }

  // Bolts bounce off the pillars. In the vault a bolt that hits a pillar's open hole drops in.
  hitPillars(b) {
    for (const pl of this.pillars) {
      const dx = b.x - pl.x, dy = b.y - pl.y;
      if (dx * dx + dy * dy >= (CFG.pillar + b.r) ** 2) continue;
      if (pl.need > 0 && Math.abs(angDiff(Math.atan2(dy, dx), Math.atan2(-pl.sy, -pl.sx))) < VAULT.mouth) {
        this.sink(pl);
        return true;
      }
      if (this.bounceCircle(b, pl.x, pl.y, CFG.pillar) !== null) { b.curve = null; Sound.wall(Math.hypot(b.vx, b.vy)); }
    }
    return false;
  }

  // A bolt dropped into a vault hole: its sign counts down; at 0 the hole is cleared, buys time and refills bigger.
  sink(pl) {
    const v = this.vault, [x, y] = this.mouth(pl);
    pl.need--;
    v.sunk++;
    pl.flash = 0.5;
    this.burst(x, y, '#ffd700', 20, 240);
    Sound.power();
    if (pl.need > 0) { this.text(x, y - 34, `${pl.need} more`, '#ffd700', 0.9); return; }
    v.cleared++;
    v.time += VAULT.bonus;
    pl.max = Math.min(VAULT.maxNeed, pl.max + 1);
    pl.refill = VAULT.refill;
    this.shake = Math.max(this.shake, 8);
    this.burst(x, y, '#ffffff', 24, 320);
    Sound.smash();
    this.text(x, y - 34, `CLEARED!  +${VAULT.bonus}s`, '#ffd700', 1.4, 26);
    if (v.cleared === v.target) this.text(ARENA.CX, ARENA.CY - 60, 'VAULT CRACKED! Keep going!', '#ffd700', 2.2, 32);
  }

  // The vault run ends when the clock hits zero: enough holes cleared is a win, with the victory moment.
  timeUp() {
    const v = this.vault, me = this.players[0];
    v.time = 0;
    this.endPlay();
    me.place = v.cleared >= v.target ? 1 : 2;
    this.text(ARENA.CX, ARENA.CY - 60, "TIME'S UP!", '#ffd700', 2, 40);
    if (me.place === 1) { this.winner = me; this.victoryT = 0; this.endTimer = 6; }
    else { Sound.ko(); this.endTimer = 2.5; }
  }

  // Bolts are capped lower at the start of a match, so it opens slower, and reach the full cap over CFG.capRamp.
  speedCap() {
    return (this.vault ? CFG.ballSpeedMax : PACE.cap[this.difficulty]) * Math.min(1, CFG.capStart + (1 - CFG.capStart) * this.time / CFG.capRamp);
  }

  updateStorm(dt) {
    const s = this.storm, { L, T, S } = ARENA;
    s.flash = Math.max(0, s.flash - dt);
    if (s.gust > 0) s.gust -= dt;
    else if ((s.gustT -= dt) <= 0) {
      s.gust = 3.2;
      s.wind = pick([0, 1, 2, 3]) * Math.PI / 2 + rand(-0.35, 0.35);
      s.gustT = rand(8, 12);
      this.text(ARENA.CX, ARENA.CY - 60, 'GUST!', '#9be7ff', 1, 28);
    }
    // the storm cloud drifts from spot to spot (slower while it's about to strike); lightning hits right under it
    const c = s.cloud, dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy);
    if (d < 6) { c.tx = rand(L + 150, L + S - 150); c.ty = rand(T + 150, T + S - 150); }
    else { const v = (s.strikes.some(z => z.t > 0) ? 12 : 55) * dt; c.x += dx / d * Math.min(v, d); c.y += dy / d * Math.min(v, d); }
    if ((s.strikeT -= dt) <= 0) {
      s.strikeT = rand(6, 8);
      s.strikes.push({ x: c.x, y: c.y, r: 62, t: 1.3 });
    }
    for (let k = s.strikes.length - 1; k >= 0; k--) {
      const z = s.strikes[k];
      z.t -= dt;
      if (z.t <= 0 && !z.hit) { z.hit = true; this.lightning(z); if (z.engine != null) this.engineStruck(z.engine); }
      if (z.t < -0.4) s.strikes.splice(k, 1);
    }
  }

  // A lightning strike blasts every free bolt inside its circle straight outward from the strike, a bit faster, and
  // plants a charged lightning rod where it hit (see SkyRods).
  lightning(z) {
    this.storm.flash = 0.12;
    this.shake = Math.max(this.shake, 7);
    this.burst(z.x, z.y, '#e8fbff', 22, 300);
    Sound.smash();
    for (const h of this.sky) if (h.plant) h.plant(z.x, z.y);
    for (const b of this.balls) {
      if (b.held || b.scoring !== -1 || b.inWell > 0 || Math.hypot(b.x - z.x, b.y - z.y) > z.r + b.r) continue;
      const sp = Math.min(this.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 360) * 1.2), a = Math.atan2(b.y - z.y, b.x - z.x);
      b.vx = Math.cos(a) * sp;
      b.vy = Math.sin(a) * sp;
      b.curve = null;
      this.text(b.x, b.y - 20, 'ZAP!', '#9be7ff', 0.7);
    }
  }

  placeBumpers() {
    const { CX, CY } = ARENA, m = this.bumperMode;
    this.bumpers.forEach((bp, k) => {
      let a, d;
      if (m === 'quad') { a = Math.PI / 4 + k * Math.PI / 2; d = 185; }
      else if (m === 'cross') { a = k * Math.PI / 2; d = 150; }
      else { a = this.time * 0.6 + k * Math.PI / 2; d = 170; } // orbit
      bp.x = CX + Math.cos(a) * d;
      bp.y = CY + Math.sin(a) * d;
    });
  }

  updateHazards(dt) {
    this.updateEvents(dt);
    this.updateEventHazards(dt);
    for (const h of this.sky) h.update(dt);
    if (this.bumperMode === 'orbit') this.placeBumpers();
    if (this.crates.length) this.placeCrates(dt);
    if (this.hoppers.length) this.updateHoppers(dt);
    if (this.storm) this.updateStorm(dt);
    for (const bp of this.bumpers) bp.flash = Math.max(0, bp.flash - dt);
    for (let k = this.blocks.length - 1; k >= 0; k--) {
      const bl = this.blocks[k];
      bl.life -= dt;
      if (bl.life <= 0) { this.burst(bl.x, bl.y, '#8a93a8', 14, 160); this.blocks.splice(k, 1); }
    }
    for (let k = this.drops.length - 1; k >= 0; k--) {
      const dr = this.drops[k];
      dr.t -= dt;
      if (dr.t <= 0) {
        this.drops.splice(k, 1);
        this.blocks.push({ x: dr.x, y: dr.y, s: 26, life: 12, rot: rand(-0.3, 0.3) });
        this.burst(dr.x, dr.y, '#c9d4e3', 16, 200);
        this.shake = Math.max(this.shake, 4);
        Sound.fx('land');
      }
    }
    for (const pl of this.pillars) {
      pl.flash = Math.max(0, pl.flash - dt);
      if (pl.refill > 0 && (pl.refill -= dt) <= 0) { // a cleared vault hole reopens, needing one more bolt
        pl.need = pl.max;
        this.text(...this.mouth(pl, CFG.pillar + 30), `OPEN: ${pl.need}`, '#ffd700', 1);
      }
    }
    const tl = this.tilt;
    if (tl) {
      if (this.vault && (tl.t -= dt) <= 0) { // the vault floor tips another way (or levels out now and then)
        tl.t = rand(...VAULT.tiltEvery);
        const level = Math.random() < 0.2, a = pick([0, 1, 2, 3, 4, 5, 6, 7]) * Math.PI / 4;
        [tl.tx, tl.ty] = level ? [0, 0] : [Math.cos(a), Math.sin(a)];
        this.text(ARENA.CX, ARENA.CY - 80, level ? 'LEVEL' : 'TILT!', '#ffd700', 1.1, 30);
        Sound.boost();
      }
      const e = Math.min(1, dt * 1.6);
      tl.x += (tl.tx - tl.x) * e;
      tl.y += (tl.ty - tl.y) * e;
    }
    if (this.boss && this.boss.hp > 0) this.boss.update(dt);
    if (this.keeper) this.updateKeeper(dt);
  }

  // ---------- the Gold Vault's keeper and hazards (KEEPER) ----------

  // Nugget's rage (at half health), the cave gate's portcullis across his goal, the coin avalanches and the wheel of
  // fortune (still 'door' and 'jack' in the code, from the bank vault it was).
  updateKeeper(dt) {
    const V = this.keeper, K = KEEPER, d = V.d, nug = V.p, S = ARENA.S, { CX, CY } = ARENA;
    if (this.countdown > 0 || this.endTimer > 0) return;
    if (!V.rage && nug.alive && nug.lives <= nug.maxLives * K.rage) { // half his gold gone: he gets nasty
      V.rage = true;
      nug.rage = true;
      nug.abilityCd = 0;
      this.text(...toWorld(nug.i, S / 2, 150), 'NUGGET IS FURIOUS!', '#ffd700', 2, 32);
      this.shake = Math.max(this.shake, 8);
      Sound.fx('warn');
    }
    // the vault door: open .. rolling shut (warn) .. shut .. rolling open
    const D = V.door, DK = K.door;
    D.t -= dt;
    if (D.state === 'open' && D.t <= 0) {
      D.state = 'warn'; D.t = DK.warn;
      this.text(...toWorld(nug.i, S / 2, 120), 'CAVE GATE CLOSING!', '#ffd700', DK.warn, 26);
      this.tip('door', ...toWorld(nug.i, S / 2, 70), 60, 'CAVE GATE', 'An iron portcullis slams down in front of Nugget now and then: his core is sealed until it lifts again. Hit him while it\'s up!', '#ffd700');
      Sound.fx('warn');
    } else if (D.state === 'warn' && D.t <= 0) {
      D.state = 'shut'; D.t = DK.shut[d] * (V.rage ? 1.25 : 1);
      this.shake = Math.max(this.shake, 6);
      Sound.fx('land');
    } else if (D.state === 'shut' && D.t <= 0) {
      D.state = 'opening'; D.t = 0.7;
      Sound.fx('land');
    } else if (D.state === 'opening' && D.t <= 0) {
      D.state = 'open'; D.t = DK.every[d] * (V.rage ? 0.85 : 1);
      this.text(...toWorld(nug.i, S / 2, 120), 'GATE UP!', '#7CFC9A', 1, 24);
    }
    const want = D.state === 'shut' ? 1 : D.state === 'warn' ? 1 - D.t / DK.warn : D.state === 'opening' ? D.t / 0.7 : 0;
    D.k += (want - D.k) * Math.min(1, dt * 12);
    // the coin avalanche: a treasure pile by the field shakes, then spills a field of coins that slows bolts
    const A = V.aval, AK = K.avalanche;
    for (let k = 0; k < 4; k++) A.pile[k] = Math.max(0, A.pile[k] - dt);
    A.t -= dt;
    if (A.state === 'idle' && A.t <= 0) {
      // a pile beside one of the two side walls (sealed: nobody's goal), its coins spilling toward the middle
      A.src = Math.floor(Math.random() * 4);
      const side = A.src < 2 ? 1 : 3, u = A.src % 2 ? S * 0.68 : S * 0.32;
      [A.x, A.y] = toWorld(side, u, AK.r + 25);
      A.state = 'warn'; A.t = AK.warn; A.r = 0;
      this.text(A.x, A.y - 40, 'AVALANCHE!', '#ffd700', AK.warn, 26);
      this.tip('avalanche', A.x, A.y, 40, 'COIN AVALANCHE', 'A treasure pile collapses! Bolts crossing the coins slow down and skid.', '#ffd700');
      Sound.fx('warn');
    } else if (A.state === 'warn') {
      A.pile[A.src] = 0.2;
      if (A.t <= 0) {
        A.state = 'spill'; A.t = AK.dur;
        this.shake = Math.max(this.shake, 7);
        this.burst(A.x, A.y, '#ffd700', 40, 320);
        Sound.fx('erupt');
      }
    } else if (A.state === 'spill') {
      A.r += (AK.r - A.r) * Math.min(1, dt * 5); // (pours out fast)
      if (A.t <= 0) { A.state = 'idle'; A.t = AK.every[d]; }
    }
    if (A.state === 'spill' && A.t < 1) A.r = AK.r * A.t; // (the coins get swept up at the end)
    if (A.state === 'spill') for (const b of this.balls) {
      if (b.scoring !== -1 || b.held || b.grab || Math.hypot(b.x - A.x, b.y - A.y) > A.r) continue;
      const sp = Math.hypot(b.vx, b.vy), k = Math.max(0, 1 - AK.drag * dt);
      const a = Math.atan2(b.vy, b.vx) + rand(-1, 1) * AK.jitter / Math.max(sp, 200) * dt; // (a skid: its heading wanders)
      b.vx = Math.cos(a) * sp * k; b.vy = Math.sin(a) * sp * k;
      if (Math.random() < dt * 8) this.particles.push({ x: b.x, y: b.y, vx: rand(-60, 60), vy: rand(-60, 60), life: 0.4, max: 0.4, color: '#ffd700', size: 4 });
    }
    // the jackpot machine: spinning after a hit, then paying out, then cooling down
    const J = V.jack, JK = K.jackpot;
    J.flash = Math.max(0, J.flash - dt);
    if (J.state === 'spin') {
      for (let k = 0; k < 3; k++) J.reels[k] += dt * (14 - k * 2.5);
      if ((J.t -= dt) <= 0) this.payJackpot();
    } else if (J.state === 'cool' && (J.t -= dt) <= 0) J.state = 'idle';
  }

  // A bolt hits the wheel of fortune: it bounces off, and if the wheel's ready it spins for that bolt's hitter.
  hitJackpot(b) {
    const J = this.keeper.jack;
    if (this.bounceCircle(b, J.x, J.y, J.r) === null) return;
    J.flash = 0.2;
    Sound.wall(Math.hypot(b.vx, b.vy));
    if (J.state !== 'idle') return;
    J.state = 'spin'; J.t = KEEPER.jackpot.spin; J.owner = b.owner; J.hits++;
    J.next = this.players[b.owner] ? pick(KEEPER.jackpot.prizes) : 'bust'; // (decided now: the 3D wheel spins down onto it)
    this.tip('jackpot', J.x, J.y, 50, 'WHEEL OF FORTUNE', 'Hit it with a bolt to spin it: extra bolts at your rival, a freeze, bonus coins... or a bust!', '#ffd700');
    Sound.power(b.owner === 0 ? 1 : 0.6);
  }

  // The reels stop: a prize for whoever hit the bolt that spun them (owner: a player's k; anyone else: a bust).
  payJackpot() {
    const J = this.keeper.jack, JK = KEEPER.jackpot, V = this.keeper;
    const p = this.players[J.owner], foe = p && (p === V.p ? this.players[0] : V.p);
    const prize = p && p.alive && foe ? J.next || pick(JK.prizes) : 'bust';
    J.prize = prize; J.state = 'cool'; J.t = JK.cool; J.flash = 0.6;
    const show = (s, c) => { this.text(J.x, J.y - 60, s, c, 1.6, 30); this.burst(J.x, J.y, c, 30, 300); };
    const shoot = (at, owner, n) => { // n bolts flying out of the machine at at's goal
      for (let k = 0; k < n; k++) {
        const [tx, ty] = toWorld(at.i, rand(CFG.corner + 60, ARENA.S - CFG.corner - 60), 0);
        const a = Math.atan2(ty - J.y, tx - J.x), sp = Math.min(this.speedCap(), CFG.ballSpeed * 1.2);
        const b = this.spawnBall(J.x + Math.cos(a) * (J.r + 14), J.y + Math.sin(a) * (J.r + 14), Math.cos(a) * sp, Math.sin(a) * sp, owner, true);
        b.ignore = -1;
      }
      Sound.launch();
    };
    if (prize === 'bolts') { show('JACKPOT! BOLTS!', '#ffd700'); shoot(foe, p.k, JK.bolts); }
    else if (prize === 'freeze') { show(`${foe.char.name.toUpperCase()} FROZEN!`, '#9be7ff'); foe.freeze = JK.freeze; Sound.power(1); }
    else if (prize === 'coins') {
      if (p === V.p) { // Nugget pockets it: his gold patched up (a bit of health back)
        p.lives = Math.min(p.maxLives, p.lives + 1);
        show('NUGGET POCKETS IT! +1', '#ffd700');
      } else { V.bonus += JK.coins; show(`+${JK.coins} COINS!`, '#ffd700'); }
      Sound.fx('swallow');
    } else { // bust: it fires a bolt at the hitter's own goal (or at a random player, if nobody hit it)
      const at = p && p.alive ? p : pick(this.alivePlayers());
      show('BUST!', '#ff5d73');
      if (at) shoot(at, -1, 1);
    }
  }

  // A junk block lands somewhere in the field below the boss (a shadow shows where first).
  dropJunk() {
    if (this.blocks.length + this.drops.length >= 4) return;
    const m = 120, top = this.boss ? this.boss.front + 70 : ARENA.T + m;
    for (let tries = 0; tries < 20; tries++) {
      const x = rand(ARENA.L + m, ARENA.R - m), y = rand(top, ARENA.B - m);
      if ([...this.blocks, ...this.drops].some(o => Math.hypot(o.x - x, o.y - y) < 110)) continue;
      this.drops.push({ x, y, t: 1.1 });
      return;
    }
  }

  // Bounce a bolt off a round obstacle. Returns the contact angle (from the obstacle's center), or null.
  // e: speed kept (bounces lose a little energy; a kicking bumper passes 1).
  bounceCircle(b, cx, cy, R, e = CFG.wallBounce) {
    const dx = b.x - cx, dy = b.y - cy, dist = Math.hypot(dx, dy);
    if (dist >= R + b.r || dist < 0.01) return null;
    const nx = dx / dist, ny = dy / dist, vn = b.vx * nx + b.vy * ny;
    b.x = cx + nx * (R + b.r + 0.5);
    b.y = cy + ny * (R + b.r + 0.5);
    if (vn >= 0) return null;
    b.vx = (b.vx - 2 * vn * nx) * e;
    b.vy = (b.vy - 2 * vn * ny) * e;
    return Math.atan2(ny, nx);
  }

  bounceBlock(b, bl) {
    const s = bl.s, cx = clamp(b.x, bl.x - s, bl.x + s), cy = clamp(b.y, bl.y - s, bl.y + s);
    let dx = b.x - cx, dy = b.y - cy, dist = Math.hypot(dx, dy);
    if (dist >= b.r) return false;
    if (dist < 0.01) { // center inside the block: push out the shortest way
      const px = s - Math.abs(b.x - bl.x), py = s - Math.abs(b.y - bl.y);
      if (px < py) { dx = Math.sign(b.x - bl.x) || 1; dy = 0; } else { dx = 0; dy = Math.sign(b.y - bl.y) || 1; }
      dist = 1;
    }
    const nx = dx / dist, ny = dy / dist, vn = b.vx * nx + b.vy * ny;
    if (Math.abs(nx) > Math.abs(ny)) b.x = bl.x + Math.sign(nx) * (s + b.r + 0.5); else b.y = bl.y + Math.sign(ny) * (s + b.r + 0.5);
    if (vn < 0) { b.vx = (b.vx - 2 * vn * nx) * CFG.wallBounce; b.vy = (b.vy - 2 * vn * ny) * CFG.wallBounce; Sound.wall(Math.hypot(b.vx, b.vy)); }
    return true;
  }

  // Obstacles in the field (buoys, debris pods, cargo pods, printers, the rotor, the stage's sky hazards, the
  // boss). Called every sub-step for free bolts.
  collideObstacles(b) {
    if (this.keeper) this.hitJackpot(b);
    for (const bp of this.bumpers) {
      if (this.bounceCircle(b, bp.x, bp.y, bp.r, 1) !== null) {
        const sp = Math.hypot(b.vx, b.vy), k = Math.max(1, Math.min(this.speedCap(), sp * CFG.wallSpeedup) / sp);
        b.vx *= k; b.vy *= k;
        bp.flash = 0.15;
        Sound.wall(Math.hypot(b.vx, b.vy));
      }
    }
    for (const bl of this.blocks) this.bounceBlock(b, bl);
    for (const c of this.crates) { // (not while it's down in a hatch) a crate shoves bolts in front of it along
      if (c.scale > 0.6 && this.bounceBlock(b, c) && (b.x - c.x) * c.vx + (b.y - c.y) * c.vy > 0) { b.vx += c.vx; b.vy += c.vy; }
    }
    for (const h of this.hoppers) {
      if (this.bounceCircle(b, h.x, h.y, h.r) !== null) { h.flash = Math.max(h.flash, 0.12); Sound.wall(Math.hypot(b.vx, b.vy)); }
    }
    if (this.arm) this.hitArm(b);
    for (const h of this.sky) if (h.collide) h.collide(b);
    if (this.boss && this.boss.hp > 0) this.boss.collide(b);
  }

  bossDown() {
    const B = this.boss;
    if (B.p) { B.p.alive = false; B.p.koAt = this.time; } // (a sled-riding boss: its sled sinks away like a scrapped bot's)
    // (the 3D view then plays its destruction: chain blasts as it sinks and keels over, then one last explosion)
    for (let k = 0; k < 6; k++) this.burst(B.x + rand(-B.def.w, B.def.w), B.y + rand(-30, 30), pick([B.def.color, '#ffffff', '#ffcc33']), 40, 460);
    this.rings.push({ x: B.x, y: B.front, r: 20, max: 520, color: '#ffffff' });
    this.shake = 22;
    Sound.ko();
    this.endPlay();
    this.rankBoss();
    this.winner = this.players.find(p => p.place === 1);
    this.victoryT = 0;
    this.endTimer = 6;
  }

  // Testing shortcut (K): the player wins on the spot. Rivals are knocked out, or the boss breaks to the player.
  devWin() {
    if (this.endTimer > 0 || this.over) return;
    if (this.vault) { this.vault.cleared = Math.max(this.vault.cleared, this.vault.target); this.timeUp(); return; }
    if (this.boss) {
      this.players[0].dmg += this.boss.hp;
      this.boss.hp = 0;
      this.boss.lastBy = 0;
      this.bossDown();
      return;
    }
    this.players[0].alive = true;
    for (const p of this.alivePlayers()) if (!this.sameTeam(p.i, 0)) { p.lives = 0; this.eliminate(p.i, 0); }
  }

  // Boss stage placing: damage dealt + bonuses for surviving and for the final blow.
  rankBoss() {
    const B = this.boss;
    const fighters = this.players.filter(p => !p.sitOut);
    for (const p of fighters) {
      p.score = p.dmg + (p.alive ? Math.round(B.maxHp * BOSS_SCORE.survive) : 0)
        + (B.hp <= 0 && B.lastBy === p.i ? Math.max(1, Math.round(B.maxHp * BOSS_SCORE.lastHit)) : 0);
    }
    fighters.sort((a, b) => b.score - a.score || b.lives - a.lives).forEach((p, k) => { p.place = k + 1; });
    if (B.solo) { // 1v1 (or co-op: you win or lose together): beat him, or he's still standing and you lost
      for (const p of fighters) p.place = B.hp > 0 ? 4 : 1;
      if (this.teams) this.winTeam = B.hp > 0 ? 1 : 0;
    }
    for (const p of this.players) if (p.sitOut) p.place = 4;
  }

  // Stop play: every bolt bursts so a leftover one can't score during the ending.
  endPlay() {
    for (const ball of this.balls) this.burst(ball.x, ball.y, '#ffffff', 10, 160);
    this.balls.length = 0;
    this.pending.length = 0;
    this.powerups.length = 0;
    this.drops.length = 0;
  }

  // Belts and lava act on free bolts once per frame.
  floorEffects(b, dt) {
    b.heat = Math.max(0, (b.heat || 0) - dt);
    const sp = Math.hypot(b.vx, b.vy);
    let bent = false; // belts, wind and magnets steer bolts, they don't speed them up
    if (this.belts) {
      const push = 300 * dt * this.beltDir;
      if (Math.abs(b.y - ARENA.CY) < 34) b.vx += push;
      if (Math.abs(b.x - ARENA.CX) < 34) b.vy -= push;
      bent = true;
    }
    const s = this.storm;
    if (s && s.gust > 0) {
      const ramp = Math.min(1, (3.2 - s.gust) / 0.6, s.gust / 0.4); // eases in and out
      b.vx += Math.cos(s.wind) * 340 * ramp * dt;
      b.vy += Math.sin(s.wind) * 340 * ramp * dt;
      bent = true;
    }
    const tw = this.twister;
    if (tw) { // a twister whirls bolts round it, harder near its middle
      const d = Math.hypot(b.x - tw.x, b.y - tw.y);
      if (d < tw.r) {
        const a = 4.2 * (1 - d / tw.r) * dt, c = Math.cos(a), sn = Math.sin(a), vx = b.vx;
        b.vx = vx * c - b.vy * sn;
        b.vy = vx * sn + b.vy * c;
        bent = true;
      }
    }
    // a pulling boss bends bolts toward itself, harder the closer they are
    const pull = this.boss && this.boss.hp > 0 ? this.boss.pull() : null;
    if (pull) {
      const dx = pull[0] - b.x, dy = pull[1] - b.y, dist = Math.hypot(dx, dy);
      if (dist < pull[3] && dist > 1) {
        const f = pull[2] * (1 - dist / pull[3]) * dt / dist;
        b.vx += dx * f; b.vy += dy * f;
        bent = true;
      }
    }
    for (const h of this.sky) if (h.floor && h.floor(b, dt)) bent = true; // (a well's pull, a vent's blast)
    if (b.curve) { // Curve Ball: the velocity turns a little every frame, homing on the open side of its goal
      const a = b.curve.home ? this.homeTurn(b, dt) : b.curve.w * dt, c = Math.cos(a), sn = Math.sin(a), vx = b.vx;
      b.vx = vx * c - b.vy * sn;
      b.vy = vx * sn + b.vy * c;
      if ((b.curve.t -= dt) <= 0) b.curve = null;
    }
    const v = Math.hypot(b.vx, b.vy);
    if (bent && v > 0) {
      const k = sp / v;
      b.vx *= k; b.vy *= k;
    }
    if (b.spin) { // spin from a moving sled: the bolt curves a little, less and less as the spin wears off
      const a = b.spin * dt, c = Math.cos(a), sn = Math.sin(a), vx = b.vx;
      b.vx = vx * c - b.vy * sn;
      b.vy = vx * sn + b.vy * c;
      b.spin *= Math.max(0, 1 - dt * 1.2);
      if (Math.abs(b.spin) < 0.02) b.spin = 0;
    }
    const tl = this.tilt;
    if (tl) { // a tilted floor (the vault's, or the ice rink tipping): plain gravity, so bolts roll like real balls. They speed up downhill,
      // slow down going uphill and can stop and roll back. Only the top speed is capped.
      const pull = this.jets ? THRUSTERS.pull : VAULT.tiltForce; // (sky dock's bolts are fast: they need a harder pull to feel it)
      b.vx += tl.x * pull * dt;
      b.vy += tl.y * pull * dt;
      const v = Math.hypot(b.vx, b.vy), cap = Math.max(sp, this.speedCap());
      if (v > cap) { b.vx *= cap / v; b.vy *= cap / v; }
    }
    // rolling drag. Outside the tilting vault (where bolts may stop and roll back) and a Time Brake's slow-down,
    // a bolt never drops below the minimum speed
    const v2 = Math.hypot(b.vx, b.vy);
    if (v2 > 0) {
      let ns = v2 * (1 - (this.vault ? CFG.floorDrag : PACE.drag[this.difficulty]) * dt);
      if (!(tl && this.vault) && !(b.slowT > 0)) ns = Math.max(ns, CFG.minSpeed);
      // the difficulty's top speed holds for every bolt, however it got its speed (hits, smashes, hazards, slopes);
      // an Overclocked one may go a little past it
      if (!this.vault && !b.held) ns = Math.min(ns, this.speedCap() * this.capBoost(b));
      b.vx *= ns / v2; b.vy *= ns / v2;
    }
    for (const pool of this.lava) {
      if (pool.hot && !b.fire && b.heat <= 0 && Math.hypot(b.x - pool.x, b.y - pool.y) < pool.r) {
        b.fire = true;
        b.vx *= 1.5; b.vy *= 1.5;
        b.heat = 5;
        this.burst(b.x, b.y, '#ff7a2f', 14, 200);
        Sound.power(0.6);
      }
    }
  }

  alivePlayers() { return this.players.filter(p => p.alive); }
  // Whose goal wall i is (null for a wall nobody rides, like player 2's own wall when it shares player 1's).
  wallOwner(i) { const p = this.players[i]; return p.i === i ? p : null; }
  // How a player is named on pop-ups and screens: YOU, or P1 / P2 in local co-op, or the bot's name.
  // (online: YOU, or the player's name)
  tag(p) { return this.net && p.pn ? (p.human ? 'YOU' : p.name) : p.pn ? (this.coop ? 'P' + p.pn : 'YOU') : p.char.name.toUpperCase(); }
  // 2v2: the humans on team t, as "P1 + P2" ("YOU" outside local co-op), or '' for a team of bots
  teamTags(t) { return this.players.filter(p => p.pn && p.team === t && !p.sitOut).map(p => this.tag(p)).join(' + '); }
  // local co-op with humans on both teams (3 or 4 players): they play against each other
  versus() { return this.coop && (this.teams ? this.players.some(p => p.pn && p.team === 1) : !!this.party); }

  // A bot's voice pitch for its lines (Sound.say): bigger bots speak lower.
  voice(p) { return 1.1 - (p.char.size - 1) * 0.6; }

  // Something stands in the middle of the field (the cannon, the geyser, the black hole, the rotor).
  centerTaken() { return !!this.arm || !!this.keeper || this.sky.some(h => h.x === ARENA.CX && h.y === ARENA.CY); } // (the vault: its jackpot machine)

  // In 2v2 your teammate is on your side: effects that hit "rivals" skip it, and its goals and knockouts aren't yours.
  // 2v2: the team's shared lives (every teammate still in it carries the same count)
  teamLives(t) { const q = this.players.find(q => q.alive && q.team === t); return q ? q.lives : 0; }
  // The most bolts the field may hold at once on this difficulty (see BOLTS): hazards and printers ask before adding one.
  boltCap(base) { return this.vault ? base : Math.min(base, BOLTS.field[this.difficulty]); }
  // The bolts that count toward the field's cap (BOLTS.field): all but Split Bolt's extra two.
  fieldCount() { let n = 0; for (const b of this.balls) if (!b.split) n++; return n; }
  teamMax(t) { const q = this.players.find(q => q.team === t); return q ? q.maxLives : this.maxLives; }
  teamFlash(t) { return this.players.some(q => q.team === t && q.lifeFlash > 0); }
  sameTeam(a, b) { return a === b || (!!this.teams && a >= 0 && b >= 0 && this.players[a].team === this.players[b].team); }
  rivalsOf(p) { return this.alivePlayers().filter(q => !this.sameTeam(q.i, p.i)); }

  // The sled's curved front, in the side's local frame (u along the wall, d into the arena): an arc of the circle
  // centered (cu, cd) with radius R, spanning the sled's length and bulging h in front of its flat back.
  // (cu: where along the wall the sled is; Chrome's Mirror Sled hologram uses the mirrored spot)
  sledArc(p, cu = p.u) {
    const len = this.paddleLen(p), h = len * CFG.sledBulge, R = (len * len / 4 + h * h) / (2 * h);
    const front = CFG.paddleInset + CFG.paddleThick / 2;
    return { len, h, R, cu, cd: front + h - R, front };
  }

  // Where p's sleds are along its wall: its own, plus the Mirror Sled hologram on the other half of the goal.
  sledCenters(p) { return p.mirror > 0 ? [p.u, ARENA.S - p.u] : [p.u]; }

  // How far into the arena the front of p's sled reaches at offset `off` from its middle.
  sledFront(p, off) {
    const A = this.sledArc(p), o = clamp(off, -A.len / 2, A.len / 2);
    return A.cd + Math.sqrt(A.R * A.R - o * o);
  }

  paddleLen(p) {
    // Wide Sleds (each one picked up while it lasts) stack, x1.35 each, up to 80% of the goal;
    // Short Circuit shrinks, but never below CFG.paddleMin
    const len = CFG.paddleLen * p.char.size * (p.grow > 0 ? 1.35 ** p.growN : 1) * (p.shrink > 0 ? 0.6 : 1) * (p.half ? 0.8 : 1);
    return clamp(len, CFG.paddleMin, (ARENA.S - 2 * CFG.corner) * (p.half ? 0.45 : CFG.paddleMaxGoal)); // (sharing a wall: half of it at most)
  }

  // ---------- update ----------

  update(dt) {
    if (this.slowT > 0) { this.slowT = Math.max(0, this.slowT - dt); dt *= EPIC.slow; } // (slow motion: a phase, the final blow)
    this.shake = Math.max(0, this.shake - dt * 30);
    for (const p of this.players) this.updatePaddle(p, dt);
    this.updateEffects(dt);

    if (this.cine > 0) { // the final boss's entrance: the camera's flight in (Render3D), then he rises and roars
      this.cine = Math.max(0, this.cine - dt);
      this.cineT += dt;
      if (this.boss && this.cineT > (this.boss.def.show || EPIC).rise) this.boss.introTick(dt);
      return;
    }
    if (this.countdown > 0) {
      if (this.boss) this.boss.introTick(dt); // its entrance
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before) after > 0 ? Sound.count(after) : Sound.go();
      return;
    }

    if (this.winner) { this.updateVictory(dt); return; }

    this.time += dt;
    for (const p of this.players) {
      if (p.alive) {
        p.stats.alive += dt;
        const was = p.abilityCd;
        p.abilityCd = Math.max(0, p.abilityCd - dt);
        if (p.ctrl && p.ctrl !== 'net' && was > 0 && p.abilityCd <= 0) { // tell the player it's ready, and how to use it
          const how = Input.touch && p.ctrl === 'solo' ? 'Tap the ability button' : `Press ${p.ctrl === 'solo' && Input.usingPad ? 'X' : CONTROLS[p.ctrl].abilityKey}`;
          // (local co-op: say whose it is, and keep P2's a row higher so two on one wall don't overlap)
          const coop = this.coop && !this.net, say = coop ? `${this.tag(p)} · ${p.ability.name} ready! ${how}` : `${p.ability.name} ready! ${how}`;
          this.text(...toWorld(p.i, p.u, coop ? (p.p2 ? 195 : 150) : 64), say, p.ability.color, 1.6, 20); // (co-op: clear of the P1 / P2 tags)
          if (this.net) this.texts.forEach(t => { if (t.str === say) t.n = 1; }); // (only for this screen)
        }
      }
      p.grow = Math.max(0, p.grow - dt);
      if (p.grow <= 0) p.growN = 0;
      p.stun = Math.max(0, p.stun - dt);
      p.magnet = Math.max(0, p.magnet - dt);
      p.shrink = Math.max(0, p.shrink - dt);
      p.shield = Math.max(0, p.shield - dt);
      p.freeze = Math.max(0, p.freeze - dt);
      p.goldT = Math.max(0, p.goldT - dt);
      p.mirror = Math.max(0, (p.mirror || 0) - dt);
      if (!p.alive) p.mirror = 0;
      if (p.wormhole && (p.wormhole.t -= dt) <= 0) p.wormhole = null;
      if (p.heart && ((p.heart.t -= dt) <= 0 || !p.alive)) p.heart = null;
      this.updateTurret(p, dt);
    }

    if (this.vault && this.endTimer < 0 && (this.vault.time -= dt) <= 0) this.timeUp();
    this.updateHazards(dt);
    this.updateSpawning(dt);
    for (let k = this.balls.length - 1; k >= 0; k--) {
      if (k >= this.balls.length) continue; // a knockout that ends the match clears all balls
      if (this.updateBall(this.balls[k], dt)) this.balls.splice(k, 1);
    }
    this.collideBalls();
    this.updatePushes();
    this.updatePowerups(dt);
    // last of all: the difficulty's top speed holds for every bolt, whatever sped it up this frame (bolts trading
    // momentum, push waves, power-ups); an Overclocked one may go a little past it
    if (!this.vault) for (const b of this.balls) {
      const v = Math.hypot(b.vx, b.vy), top = this.speedCap() * this.capBoost(b);
      if (v > top && !b.held) { b.vx *= top / v; b.vy *= top / v; }
    }

    if (this.endTimer > 0) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.over = true;
    }
  }

  updatePaddle(p, dt) {
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.lifeFlash = Math.max(0, p.lifeFlash - dt);
    p.joy = Math.max(0, (p.joy || 0) - dt); // (the face screens: scored on a rival / was scored on)
    p.ouch = Math.max(0, (p.ouch || 0) - dt);
    p.boostT = Math.max(0, p.boostT - dt);
    p.boostCd = Math.max(0, p.boostCd - dt);
    p.pushT = Math.max(0, p.pushT - dt);
    p.pushCd = Math.max(0, p.pushCd - dt);
    if (!p.alive) { p.mv = 0; return; }
    const len = this.paddleLen(p), u0 = p.u, remote = this.puppet && !p.human; // (a guest's screen: the others just glide on till the host's next word)
    let speed = CFG.paddleSpeed * p.char.speed * (p.freeze > 0 ? 0.4 : 1) * (p.stun > 0 ? 0 : 1) * (p.rage ? 1.15 : 1); // stunned: stuck (rage: Nugget's half-health fury)
    if (p.boostT > 0) { // a boost surges in fast and fades out (no sudden jump or stop at either end)
      const into = (CFG.boostTime - p.boostT) / 0.06, left = p.boostT / 0.22;
      speed *= 1 + (CFG.boostSpeed - 1) * clamp(Math.min(into, left), 0, 1);
    }

    if (remote) p.u += p.vel * dt;
    else if (p.ctrl && !p.away) {
      // danger warning (the color language: red = danger): how close the next bolt at your core is, 0..1, for your
      // goal line to flash red (Render3D placeBalls)
      const inc = this.predict(p);
      p.threat = inc && inc.t < 0.6 && p.ctrl !== 'net' ? 1 - inc.t / 0.6 : 0;
      const c = this.net ? Net.drive(this, p) : Input.drive(p.ctrl, p.i);
      if (c.push) this.push(p);
      if (c.boost) this.boost(p);
      if (c.ability) this.useAbility(p);
      if (p.ctrl === 'net') Net.place(this, p, dt); else this.move(p, c.move * speed, dt);
    } else {
      if (p.brain) p.brain(dt); else this.think(p, dt); // (a boss may steer itself)
      if (this.wantsAbility(p)) this.useAbility(p);
      if (this.wantsPush(p)) this.push(p);
      if (p.idle) p.target = ARENA.S * (p.half ? 0.5 + p.half * 0.18 : 0.5) + Math.sin(this.time * 0.8 + p.i * 2) * 50; // (sharing a wall: the middle of its half) // nothing coming: drift (every frame, so it's smooth)
      const s = speed * this.level.speed;
      const diff = p.target - p.u;
      if (this.level.boost && p.urgency < 0.45 && Math.abs(diff) > 90) this.boost(p);
      if (this.ice) this.move(p, clamp(diff * 5, -s, s), dt);
      else { // eases in and out: full speed while far, slowing over the last stretch (no dash-and-freeze)
        const k = p.snap || this.level.snap; // (a boss's ship may ease more gently: its own snap)
        p.vel = s ? p.vel + (clamp(diff * k, -s, s) - p.vel) * Math.min(1, dt * k * 2.3) : 0; // (stunned: stops dead)
        p.u += p.vel * dt;
      }
    }
    let lo = CFG.corner + len / 2, hi = ARENA.S - CFG.corner - len / 2;
    if (p.half < 0) hi = ARENA.S / 2 - len / 2 - 2; // (sharing a wall: each keeps to its own half)
    else if (p.half > 0) lo = ARENA.S / 2 + len / 2 + 2;
    if (p.u < lo || p.u > hi) { p.u = clamp(p.u, lo, hi); p.vel = 0; }
    p.mv = p.ctrl === 'net' && !p.away ? p.vel : dt > 0 ? (p.u - u0) / dt : 0; // how fast the sled actually moved this frame (it passes this on to bolts)
    this.updateLook(p, dt);
  }

  // Where the bot looks: the bolt that matters most to it (near, and coming its way counts double), sticking with
  // it until another clearly matters more, and turning toward it smoothly instead of snapping between bolts.
  updateLook(p, dt) {
    const [x, y] = toWorld(p.i, p.u, CFG.paddleInset), s = SIDES[p.i];
    const score = b => Math.hypot(b.x - x, b.y - y) * (b.vx * s.nx + b.vy * s.ny < 0 ? 0.5 : 1);
    let best = null;
    for (const b of this.balls) if (!b.held && (!best || score(b) < score(best))) best = b;
    if (!this.balls.includes(p.lookAt) || p.lookAt.held) p.lookAt = null;
    if (best && (!p.lookAt || score(best) < score(p.lookAt) * 0.65)) p.lookAt = best;
    const tx = p.lookAt ? p.lookAt.x : ARENA.CX, ty = p.lookAt ? p.lookAt.y : ARENA.CY, k = Math.min(1, dt * 6);
    p.lookX += (tx - p.lookX) * k;
    p.lookY += (ty - p.lookY) * k;
  }

  // Move a sled at velocity `want`. It speeds up and turns round quickly but not instantly, so mashing left and right
  // (or boosting the other way) swings it smoothly instead of jerking it. On ice it only drifts (boosting grips harder).
  move(p, want, dt) {
    if (this.ice) { // slow to get going, slower to stop: it coasts on after you let go (boosting grips harder)
      const grip = p.boostT > 0 ? 9 : want === 0 ? 2 :p.vel * want < 0 ? 2.2 : 2.6, dv = (want - p.vel) * Math.min(1, dt * grip);
      p.vel += dv;
      if (Math.abs(dv) > 900 * dt && Math.random() < 0.6) { // skates scraping: a spray of ice off the sled
        const [x, y] = toWorld(p.i, p.u, CFG.paddleInset), s = SIDES[p.i];
        this.particles.push({ x, y, vx: s.nx * rand(20, 70) + rand(-40, 40), vy: s.ny * rand(20, 70) + rand(-40, 40), life: 0.35, max: 0.35, color: '#f2fbff', size: rand(2, 4) });
      }
    }
    else if (p.stun > 0) p.vel = 0;
    else p.vel += (want - p.vel) * Math.min(1, dt * (want === 0 ? 22 : p.vel * want < 0 ? 15 : 18));
    p.u += p.vel * dt;
  }

  boost(p) {
    if (!CFG.boostOn || p.boostCd > 0 || !p.alive) return;
    p.boostT = CFG.boostTime;
    p.boostCd = CFG.boostCooldown / p.char.boost;
    Sound.boost(p.human ? 1 : 0.4);
  }

  // Push: a short wave pulses out from the front of the sled. Every bolt it reaches is SMASHED away (see
  // updatePushes), and a bolt the sled's magnet is holding fires as a smash too.
  push(p) {
    if (p.pushCd > 0 || !p.alive || this.countdown > 0) return;
    p.pushT = CFG.pushTime;
    p.pushCd = CFG.pushCooldown;
    p.pushId++;
    this.fireHeld(p);
    Sound.boost(p.human ? 1 : 0.4);
  }

  // Everything p's magnet holds fires at once, as smashes (Magna's even faster, see paddleHit).
  fireHeld(p) {
    for (const held of this.heldBy(p)) {
      const s = SIDES[p.i], sp = Math.max(held.held.speed, CFG.ballSpeed), u = p.u + held.held.off;
      held.held = null;
      held.vx = -s.nx * sp; held.vy = -s.ny * sp;
      this.paddleHit(held, p, u, true, true);
      held.pushed = `${p.k}:${p.pushId}`;
    }
  }

  // How far the push wave has reached from the curve's center right now (0 when p isn't pushing).
  pushRadius(p) {
    if (p.pushT <= 0) return 0;
    const A = this.sledArc(p), k = 1 - p.pushT / CFG.pushTime;
    return A.R + CFG.pushReach * (0.35 + 0.65 * k);
  }

  // The wave hits each bolt in front of the sled within its reach, once per push.
  updatePushes() {
    for (const p of this.players) {
      const r = this.pushRadius(p);
      if (!r || !p.alive) continue;
      const tag = `${p.k}:${p.pushId}`;
      for (const cu of this.sledCenters(p)) { // a Mirror Sled pushes too
        const A = this.sledArc(p, cu);
        for (const b of this.balls) {
          if (b.held || b.grab || b.scoring !== -1 || b.pushed === tag) continue;
          const [u, d] = toLocal(p.i, b.x, b.y);
          if (d < A.front - b.r || Math.abs(u - A.cu) > A.len / 2 + CFG.pushReach * 0.6) continue;
          if (Math.hypot(u - A.cu, d - A.cd) > r + b.r) continue;
          b.pushed = tag;
          this.paddleHit(b, p, u, true, true, cu);
        }
      }
    }
  }

  // Bots push a bolt coming at them once it's within reach (better bots more often, and they don't waste it).
  wantsPush(p) {
    if (p.pushCd > 0 || this.countdown > 0) return false;
    // a full magnet: fire the lot (3 or more, or once the first has sat a while; better bots wait for more)
    const held = this.heldBy(p);
    if (held.length && (held.length >= 3 || Math.max(...held.map(b => b.held.t)) > [0.8, 1.4, 2][this.difficulty])) return true;
    const A = this.sledArc(p), s = SIDES[p.i], reach = A.R + CFG.pushReach * 0.8;
    for (const b of this.balls) {
      if (b.held || b.scoring !== -1 || b.vx * s.nx + b.vy * s.ny >= 0) continue;
      const [u, d] = toLocal(p.i, b.x, b.y);
      if (d < A.front || Math.abs(u - A.cu) > A.len / 2 + 20 || Math.hypot(u - A.cu, d - A.cd) > reach) continue;
      b.rolled = b.rolled || {};
      if (!(p.i in b.rolled)) b.rolled[p.i] = Math.random() < [0.2, 0.4, 0.6][this.difficulty];
      if (b.rolled[p.i]) return true;
    }
    return false;
  }

  // Where (u) and when (t) the first incoming ball will reach p's paddle line, or null.
  predict(p) {
    const s = SIDES[p.i];
    let best = null, bestT = Infinity, bestB = null;
    for (const b of this.balls) {
      if (b.scoring !== -1) continue;
      const vd = b.vx * s.nx + b.vy * s.ny;
      if (vd >= 0) continue;
      const [u, d] = toLocal(p.i, b.x, b.y);
      const t = (d - CFG.paddleInset) / -vd;
      if (t < 0 || t >= bestT) continue;
      bestT = t;
      best = u + (b.vx * s.tx + b.vy * s.ty) * t;
      bestB = b;
    }
    if (best === null) return null;
    // Fold the prediction to account for bounces off the neighbouring walls.
    const S = ARENA.S;
    let m = ((best % (2 * S)) + 2 * S) % (2 * S);
    if (m > S) m = 2 * S - m;
    return { u: m, t: bestT, b: bestB };
  }

  // AI: every so often, pick the ball that will reach our paddle line first and guess where.
  think(p, dt) {
    p.think -= dt;
    if (p.think > 0) return;
    p.think = this.level.reaction * rand(0.7, 1.3);
    p.decide = true; // lets wantsAbility() run once per decision instead of every frame
    const hit = this.predict(p);
    p.urgency = hit ? hit.t : Infinity;
    p.idle = !hit; // (see updatePaddle)
    if (!hit) return;
    // the aim error is picked once per incoming bolt (shrinking as it nears), so the bot doesn't twitch between guesses
    // ...and now and then (level.miss) it misjudges the bolt outright: it settles just past its sled's end, doesn't
    // push at it, and lets it by
    if (p.aimBall !== hit.b) {
      p.aimBall = hit.b; p.aimErr = rand(-1, 1); p.aimMiss = 0;
      if (Math.random() < this.level.miss) {
        p.aimMiss = (Math.random() < 0.5 ? -1 : 1) * (this.paddleLen(p) / 2 + hit.b.r + rand(18, 45));
        hit.b.rolled = hit.b.rolled || {}; hit.b.rolled[p.i] = false; // (see wantsPush)
      }
    }
    p.target = hit.u + p.aimMiss + p.aimErr * this.level.error * Math.min(1.5, 0.4 + hit.t);
  }

  // ---------- character abilities ----------

  useAbility(p) {
    if (p.abilityCd > 0 || !p.alive || this.countdown > 0 || p.armed) return;
    const a = p.ability, rivals = this.rivalsOf(p);
    const [px, py] = toWorld(p.i, p.u, CFG.paddleInset);
    switch (p.char.ability) {
      case 'wall': p.shield = Math.max(p.shield, a.dur); break;
      case 'static': case 'glitch': case 'wrecker': case 'curve': p.armed = true; break; // the next hit carries it
      case 'turret': p.turret = { t: a.dur, u: p.u }; break; // see updateTurret
      case 'mirror': p.mirror = a.dur; break; // see sledCenters
      case 'wormhole': p.wormhole = { t: a.dur, left: a.warps }; break; // see warp
      case 'heart': p.heart = { t: a.dur, left: a.blocks }; break; // see heartBounce
      case 'grab': p.magnet = p.magnetMax = Math.max(p.magnet, a.dur); p.grabShot = true; break; // (see fireHeld)
      case 'gold': p.goldT = a.dur; break;
      case 'fix':
        if (p.lives >= p.maxLives && p.tape) { if (p.human) this.text(px, py - 30, 'Already in one piece', '#ffffff', 0.8); return; }
        if (p.lives < p.maxLives) {
          for (const q of this.teams ? this.players.filter(q => q.alive && q.team === p.team) : [p]) { // 2v2: the team's shared lives
            q.lives = Math.min(q.maxLives, q.lives + a.heal);
          }
          this.text(...toWorld(p.i, ARENA.S / 2, 60), `+${a.heal}`, '#7CFC9A', 1, 30);
        }
        p.fixN = (p.fixN || 0) + 1; // (sets off Patch's siren and his emergency face)
        p.tape = true; // the goal's taped over: the next bolt that comes at it bounces off (see collide)
        break;
      case 'brake': {
        const s = SIDES[p.i];
        p.rewN = (p.rewN || 0) + 1; // (brings out Tick's cuckoo, his clocks running backwards)
        this.rings.push({ x: px, y: py, r: 0, max: 360, color: a.color });
        let n = 0;
        for (const b of this.balls) { // every free bolt coming at you in your half winds back to whoever hit it
          if (b.scoring !== -1 || b.held || b.grab || b.inWell > 0 || b.frozenT > 0) continue;
          const [, d] = toLocal(p.i, b.x, b.y);
          if (d > ARENA.S * 0.6 || b.vx * s.nx + b.vy * s.ny >= 0) continue;
          b.frozenT = a.stop; // (see updateBall: it hangs a moment, then flies back)
          b.rewind = { by: p.k, to: b.owner };
          b.slowT = a.stop; // (the 2D view draws its clock ring)
          b.vx = -b.vx; b.vy = -b.vy; // (already pointing back, so the bots and the 3D view read it right)
          if (p.aimBall === b) p.aimBall = null;
          this.burst(b.x, b.y, a.color, 10, 140);
          n++;
        }
        if (n) this.text(px, py - 30, 'REWIND!', a.color, 0.9);
        break;
      }
    }
    p.abilityCd = a.cd * (p.rage ? KEEPER.cd : 1); // (Nugget in a rage: his Gold Rush comes round sooner)
    p.stats.abilities++;
    p.abilityAt = this.time; // (the 3D view fires its burst: a column of light and a shockwave, see Render3D.animatePowers)
    if (p.human || (p.ctrl && p.ctrl !== 'net')) this.banner = { p, key: p.char.ability, t: 1.7, max: 1.7 }; // your own: a big banner (UI.drawPowerBanner)
    Sound.power(p.human ? 1 : 0.5);
    this.burst(px, py, a.color, 24, 260);
    this.rings.push({ x: px, y: py, r: 10, max: 120, color: a.color });
    this.callout(p, 'ability', p.char.ability, a.name, a.info, a.color);
  }

  // Is p's ability doing something right now, and how much of it is left? { on, frac: 0..1 of its time left (null
  // when it waits for something instead), wait: what it's waiting for ('NEXT HIT', '1 BOLT', '2 LEFT'...) }.
  // Shown over the sled (Render3D.animatePowers) so everyone can see who has what going.
  abilityState(p) {
    const a = p.ability, off = { on: false };
    if (!p.alive || !a) return off;
    if (p.armed) return { on: true, frac: null, wait: 'NEXT HIT' };
    switch (p.char.ability) {
      case 'wall': return p.shield > 0 ? { on: true, frac: p.shield / a.dur } : off;
      case 'turret': return p.turret ? { on: true, frac: p.turret.t / a.dur } : off;
      case 'mirror': return p.mirror > 0 ? { on: true, frac: p.mirror / a.dur } : off;
      case 'wormhole': return p.wormhole ? { on: true, frac: p.wormhole.t / a.dur, wait: `${p.wormhole.left} LEFT` } : off;
      case 'heart': return p.heart ? { on: true, frac: p.heart.t / a.dur, wait: `${p.heart.left} LEFT` } : off;
      case 'grab': return p.magnet > 0 && p.grabShot ? { on: true, frac: p.magnet / (p.magnetMax || a.dur) } : off;
      case 'gold': return p.goldT > 0 ? { on: true, frac: p.goldT / a.dur } : off;
      case 'fix': return p.tape ? { on: true, frac: null, wait: '1 BOLT' } : off;
    }
    return off;
  }

  // AI: fire the ability when it would actually help (checked once per AI decision).
  wantsAbility(p) {
    if (!p.decide) return false;
    p.decide = false;
    if (p.abilityCd > 0 || p.armed || this.countdown > 0) return false;
    if (Math.random() > [0.25, 0.6, 0.9][this.difficulty]) return false; // weaker AI hesitates
    const miss = Math.abs(p.target - p.u) > this.paddleLen(p) / 2 + 20;
    switch (p.char.ability) {
      case 'wall': return p.urgency < 0.35 && miss;
      case 'static': case 'glitch': case 'wrecker': case 'curve': return p.urgency < 0.7 && !miss;
      case 'turret': return p.urgency < 0.8;
      case 'mirror': return p.urgency < 0.8;
      case 'wormhole': case 'heart': return p.urgency < 0.35 && miss;
      case 'grab': case 'gold': return p.urgency < 0.6;
      case 'fix': return p.lives <= p.maxLives - 2 || (!p.tape && p.urgency < 0.35 && miss);
      case 'brake': return p.urgency < 0.5;
    }
    return false;
  }

  updateSpawning(dt) {
    for (let k = this.pending.length - 1; k >= 0; k--) {
      const q = this.pending[k];
      if ((q.t -= dt) > 0) continue;
      this.pending.splice(k, 1);
      this.launch(q);
    }
    if (this.endTimer > 0) return;
    const d = this.difficulty, bb = this.boss && this.boss.def.balls;
    const [start, max] = bb || (this.vault ? VAULT.balls : [BOLTS.start[d], BOLTS.max[d]]);
    const want = Math.min(max, start + Math.floor(this.time / (this.vault ? VAULT.extraEvery : BOLTS.every[d])));
    const regular = this.balls.filter(b => !b.extra && !(b.inWell > 0 && !b.dunk)).length; // (one the black hole ate is replaced; a dunked one bobs back up)
    // (and never past the field's cap, counting the hazards' bolts too: they don't stack on top of the regular ones)
    if (regular + this.pending.length < want && this.fieldCount() + this.pending.length < this.boltCap(99)) this.queueBolt();
  }

  // Pick where the next bolt comes from and who it heads for. It's shown (chute lit, aim line) before it fires.
  queueBolt() {
    const alive = this.alivePlayers();
    if (!alive.length) return;
    const target = pick(alive), [tx, ty] = toWorld(target.i, rand(CFG.corner + 60, ARENA.S - CFG.corner - 60), 0);
    const t = Math.max(CFG.respawnDelay, CHUTE_WARN);
    if (this.vault) { this.pending.push({ t, max: t, hatch: true, tx, ty }); return; }
    if (this.boss) { this.pending.push({ t, max: t, side: tx < this.boss.x ? -1 : 1, tx, ty }); return; }
    // a chute on the far side from the target, so the bolt crosses the arena
    const far = this.chutes.filter(c => toLocal(target.i, c.x, c.y)[1] > ARENA.S / 2);
    const busy = new Set(this.pending.map(q => q.chute));
    const c = pick(far.filter(f => !busy.has(f)).length ? far.filter(f => !busy.has(f)) : far);
    this.pending.push({ t, max: t, chute: c, tx, ty });
  }

  // Where a queued bolt leaves from, and its direction.
  launchPoint(q) {
    const [x, y] = q.hatch ? [ARENA.CX, ARENA.CY]
      : q.chute ? this.mouth(q.chute, CFG.pillar + CFG.ballRadius + 4) : this.boss.muzzle(q.side);
    const dist = Math.hypot(q.tx - x, q.ty - y);
    return [x, y, (q.tx - x) / dist, (q.ty - y) / dist];
  }

  launch(q) {
    if (q.side !== undefined && !(this.boss && this.boss.hp > 0)) return;
    if (!this.vault && this.fieldCount() >= this.boltCap(99)) return; // (a hazard filled the field while it was queued: it comes later)
    const [x, y, dx, dy] = this.launchPoint(q);
    const speed = Math.min(this.speedCap() * 0.7, CFG.ballSpeed * (this.vault ? 1 : PACE.launch[this.difficulty]) * (1 + this.time / CFG.spawnRamp));
    this.spawnBall(x + dx * 4, y + dy * 4, dx * speed, dy * speed);
    if (q.chute) q.chute.flash = 0.3;
    this.burst(x, y, this.boss ? this.boss.def.color : this.theme.accent, 14, 180);
    Sound.launch();
  }

  spawnBall(x, y, vx, vy, owner = -1, extra = false) {
    const b = { x, y, vx, vy, r: CFG.ballRadius, owner, extra, fire: false, scoring: -1, trail: [], rot: rand(0, 6) };
    this.balls.push(b);
    return b;
  }

  // ---------- magnet: caught bolts ride the sled until it runs out (or a push fires them) ----------

  // The bolts p's magnet is holding.
  heldBy(p) { return this.balls.filter(o => o.held && o.held.p === p.k); }

  // While p's magnet lasts, every bolt that hits the sled sticks to its front, as many as fit side by side. A bolt
  // lands where it hit, nudged along to the nearest free spot; with no room left it just bounces off. True if caught.
  catchBall(b, p, u) {
    const len = this.paddleLen(p), lo = -len / 2 + b.r, hi = len / 2 - b.r, gap = 2 * b.r + 2;
    const taken = this.heldBy(p).map(o => o.held.off), free = o => taken.every(t => Math.abs(t - o) >= gap);
    const want = clamp(u - p.u, lo, hi);
    let off = null;
    for (let d = 0; d <= len && off === null; d += 2) for (const o of [want - d, want + d]) if (o >= lo && o <= hi && free(o)) { off = o; break; }
    if (off === null) return false;
    b.held = { p: p.k, off, t: 0, speed: Math.hypot(b.vx, b.vy) / (b.fire ? 1.5 : 1) }; // (catching defuses an Overclocked bolt)
    b.vx = b.vy = 0;
    b.trail = [];
    b.owner = p.k;
    b.fire = false;
    this.carryPower(b); // (catching it counts too)
    Sound.power(p.human ? 1 : 0.5);
    this.burst(b.x, b.y, POWERUPS.magnet.color, 10, 140);
    return true;
  }

  // The magnet ran out (or its sled is out): everything it holds drops off, rolling weakly out the way it faces.
  // (Magna's own Magnet Grab fires them out instead, as a push would)
  dropHeld(p) {
    if (p.grabShot && p.alive) { p.pushId++; this.fireHeld(p); p.grabShot = false; return; } // (fired as Magnet Shots, see paddleHit)
    for (const b of this.heldBy(p)) {
      const [dx, dy] = this.heldAim(b), sp = CFG.minSpeed * CFG.magnetDrop;
      b.held = null;
      b.vx = dx * sp; b.vy = dy * sp; // (moving away from the sled, it isn't batted back by it)
      this.burst(b.x, b.y, POWERUPS.magnet.color, 6, 90);
    }
  }

  updateBall(b, dt) {
    if (b.held) {
      const p = this.players[b.held.p];
      b.held.t += dt;
      const len = this.paddleLen(p);
      b.held.off = clamp(b.held.off, -len / 2 + b.r, len / 2 - b.r); // sled may have shrunk
      [b.x, b.y] = toWorld(p.i, p.u + b.held.off, this.sledFront(p, b.held.off) + b.r + (p.i === 0 ? CFG.magnetGap : 0.5));
      b.rot += dt * 6;
      if (!p.alive || p.magnet <= 0) this.dropHeld(p);
      return false;
    }
    if (b.grab) { this.boss.ride(b); return false; } // stuck to a pulling boss
    if (b.inWell > 0) return false; // swallowed by the Gravity Well (it spits it back out, see SkyWell)
    if (b.frozenT > 0) { // Tick's Rewind: it hangs a moment, then flies back at the goal of whoever hit it
      if ((b.frozenT -= dt) <= 0 && b.rewind) {
        const q = this.players[b.rewind.by], back = b.rewind.to;
        b.rewind = null;
        if (q) {
          const rivals = this.rivalsOf(q), r = rivals.find(o => o.k === back) || (rivals.length ? pick(rivals) : null), boss = !r && this.bossGoal();
          let tx, ty;
          if (r) [tx, ty] = toWorld(r.i, this.openU(r), 0);
          else if (boss) [tx, ty] = [boss.x, boss.y];
          if (tx !== undefined) {
            const sp = Math.max(Math.hypot(b.vx, b.vy) * ABILITIES.brake.back, CFG.minSpeed), d = Math.hypot(tx - b.x, ty - b.y) || 1;
            b.vx = (tx - b.x) / d * sp; b.vy = (ty - b.y) / d * sp;
          }
          Object.assign(b, { owner: q.k, curve: null, spin: 0, ignore: -1 });
        }
        this.burst(b.x, b.y, ABILITIES.brake.color, 12, 180);
      }
      return false;
    }
    const speed = Math.hypot(b.vx, b.vy);
    const steps = Math.max(1, Math.ceil(speed * dt / (b.r * 0.7)));
    const h = dt / steps;
    for (let k = 0; k < steps; k++) {
      b.x += b.vx * h;
      b.y += b.vy * h;
      if (this.collide(b)) return true;
      if (b.held || b.grab) return false; // just caught by a magnet or a boss: it stops moving on its own
    }
    if (b.scoring === -1) { this.floorEffects(b, dt); this.ballEffects(b, dt); }
    b.rot += speed * dt * 0.02;
    if (this.duel && b.scoring === -1) this.duel.top = Math.max(this.duel.top, speed);
    b.trail.push(b.x, b.y);
    if (b.trail.length > 16) b.trail.splice(0, 2);
    if (b.fire && Math.random() < 0.5) this.particles.push({ x: b.x, y: b.y, vx: rand(-30, 30), vy: rand(-30, 30), life: 0.3, max: 0.3, color: '#ff9f43', size: 5 });
    return false;
  }

  // The Gold Vault's floor marks (on the 3D floor too): the coin avalanche (a warning ring, then a spill of gold
  // coins), the wheel of fortune's base, and a gold stripe across Nugget's goal while the cave gate is shut.
  // solid: the flat 2D view, which also draws the wheel itself and the gate.
  drawKeeper(ctx, solid) {
    const V = this.keeper, A = V.aval, J = V.jack, t = this.time;
    if (A.state === 'warn') {
      const f = 1 - A.t / KEEPER.avalanche.warn;
      ctx.strokeStyle = `rgba(255,215,0,${0.5 + 0.4 * Math.sin(t * 20)})`; ctx.lineWidth = 4; ctx.setLineDash([12, 10]);
      ctx.beginPath(); ctx.arc(A.x, A.y, KEEPER.avalanche.r * (0.6 + 0.4 * f), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (A.state === 'spill' && A.r > 4) { // a heap of overlapping coins, thinning toward its edge (seeded: they don't swim)
      const n = Math.round(A.r * 1.4);
      for (let k = 0; k < n; k++) {
        const a = hash(k * 7.1 + A.src) * Math.PI * 2, r = Math.sqrt(hash(k * 3.3 + 1)) * A.r, x = A.x + Math.cos(a) * r, y = A.y + Math.sin(a) * r, s = 7 + hash(k) * 4;
        ctx.fillStyle = k % 3 ? '#e8b020' : '#ffd84a';
        ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.82, a, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#9a6a10'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
    // the jackpot machine's round base, glowing while it spins
    ctx.fillStyle = J.state === 'spin' ? '#ffd700' : '#6a4a12';
    ctx.beginPath(); ctx.arc(J.x, J.y, J.r + 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 3; ctx.stroke();
    if (solid) { // (the 3D view has the wheel and the gate as models)
      const spin = J.state === 'spin' ? t * 14 : 0, cols = ['#d0302c', '#8fdcff', '#ffcc40', '#1a1820'];
      for (let k = 0; k < 8; k++) { // the wheel of fortune from above: its 8 wedges (bolts, freeze, coins, bust)
        ctx.fillStyle = cols[k % 4]; ctx.beginPath(); ctx.moveTo(J.x, J.y);
        ctx.arc(J.x, J.y, J.r, spin + k * Math.PI / 4, spin + (k + 1) * Math.PI / 4); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = '#6a3a1e'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(J.x, J.y, J.r, 0, Math.PI * 2); ctx.stroke();
      if (V.door.k > 0.05) {
        const [x0, y0] = toWorld(V.p.i, CFG.corner, 0), [x1, y1] = toWorld(V.p.i, ARENA.S - CFG.corner, 0);
        ctx.strokeStyle = `rgba(255,215,0,${V.door.k})`; ctx.lineWidth = 12;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    }
  }

  // Returns true when the ball should be removed.
  collide(b) {
    if (b.scoring !== -1) {
      const [u, d] = toLocal(b.scoring, b.x, b.y);
      // in: far enough past the goal line, or (a flat shot sliding along inside the mouth) past its end
      if (d < -b.r * 2 || u < CFG.corner || u > ARENA.S - CFG.corner) {
        if (this.heartBounce(b.scoring, b)) return false; // Haru's Heart Shield: it bounces back at its hitter
        if (this.warp(b.scoring, b)) return false; // Nova's Wormhole: it comes out at a rival instead
        if (this.puppet) { b.vx = b.vy = 0; return false; } // (online: whether it's a goal is the host's word)
        this.goal(b.scoring, b);
        return true;
      }
      return false;
    }
    if (this.hitPillars(b)) return true;
    this.collideObstacles(b);
    if (b.eaten) return true; // swallowed by a boss's mouth
    for (let i = 0; i < 4; i++) {
      // the wall's owner (its goal and lives), and every sled riding it (two in co-op against Rustbeard)
      const p = this.wallOwner(i), s = SIDES[i];
      const [u, d] = toLocal(i, b.x, b.y);
      const vd = b.vx * s.nx + b.vy * s.ny;
      // a Wrecking Ball that plowed through this wall's sled: once it's well clear, the sled is solid to it again
      // (it used to stay see-through to that bolt for good, so the bolt could come back and pass through it again)
      if (b.plowed && b.ignore === i && d > CFG.paddleInset + 70) { b.ignore = -1; b.plowed = false; }

      // The sled is solid from every side: a bolt sneaking in behind it from a corner bounce
      // still gets batted back out. Bolts in front moving away (just hit) are left alone.
      for (const q of this.riders[i]) {
        if (!q.alive || b.ignore === i || !(vd < 0 || d < CFG.paddleInset)) continue;
        let hit = false;
        for (const c of this.sledCenters(q)) {
          const A = this.sledArc(p, c);
          const cu = clamp(u, c - A.len / 2, c + A.len / 2);
          // the body: solid from the goal line up to the sled's front, so nothing skims under the sled's ends
          const cd = clamp(d, 0, A.front);
          // the curved bumper in front of it
          const bump = d > A.front && Math.abs(u - A.cu) <= A.len / 2 && Math.hypot(u - A.cu, d - A.cd) < A.R + b.r;
          if (!bump && (u - cu) ** 2 + (d - cd) ** 2 >= b.r * b.r) continue;
          if (b.heavy > 0 && !this.sameTeam(b.owner, q.k)) { this.plow(b, q, u); hit = true; break; } // a Wrecking Ball goes straight through
          this.paddleHit(b, q, u, false, false, c);
          return false;
        }
        if (hit) break;
      }
      // a scrapped bot's wreck stays where it powered down (see Render3D.placeSled) and is still solid: bolts bounce
      // off its body and bumper like off a wall (no hit, no ability, nobody's bolt changes hands)
      if (vd < 0 || d < CFG.paddleInset) for (const q of this.riders[i]) {
        if (q.alive || q.koAt == null || q.sitOut || q.absent || (this.boss && this.boss.p === q) || this.winner === q) continue;
        if (this.wreckBounce(b, i, u, d, p || q, q)) return false;
      }
      // Rusty's Scrap Turret: a little block sliding along just in front of the goal line, batting bolts back
      for (const q of this.riders[i]) {
        const tr = q.turret;
        if (!(tr && vd < 0 && b.ignore !== i && d < 16 + b.r && d > -b.r && Math.abs(u - tr.u) < ABILITIES.turret.w / 2 + b.r)) continue;
        if (b.heavy > 0 && !this.sameTeam(b.owner, q.k)) { // it can't stop a Wrecking Ball: smashed to bits
          q.turret = null;
          this.burst(...toWorld(i, tr.u, 8), ABILITIES.turret.color, 20, 240);
        } else { // the cannon fires it straight back out at a rival's goal, at top speed
          [b.x, b.y] = toWorld(i, u, 16 + b.r + 0.5);
          this.cannonShot(b, q, tr);
          return false;
        }
      }
      if (vd >= 0) continue;

      if (d < b.r) {
        const inGoal = u > CFG.corner && u < ARENA.S - CFG.corner, shielded = this.riders[i].some(q => q.alive && q.shield > 0)
          || !!(this.keeper && i === this.keeper.p.i && this.keeper.door.state === 'shut'); // (the vault door rolled shut)
        const taped = inGoal && !shielded && this.riders[i].find(q => q.alive && q.tape); // Patch's Duct Tape: holds for one bolt
        if (taped) {
          taped.tape = false;
          this.wallBounce(b, i, u);
          this.burst(b.x, b.y, ABILITIES.fix.color, 16, 220);
          this.text(...toWorld(i, u, 45), 'TAPED!', ABILITIES.fix.color, 1, 24);
          Sound.power(taped.human ? 1 : 0.5);
        } else if (inGoal && p && p.alive && !shielded) {
          if (d < 0) b.scoring = i;
        } else {
          this.wallBounce(b, i, u);
          if (inGoal && shielded) this.burst(b.x, b.y, POWERUPS.shield.color, 8, 160);
        }
      }
    }
    return false;
  }

  // A true mirror bounce off a wall, losing a little energy. A spinning bolt kicks off a bit to the side of its spin,
  // and the spin is mostly used up.
  wallBounce(b, i, u) {
    const s = SIDES[i];
    const vd = -(b.vx * s.nx + b.vy * s.ny) * CFG.wallBounce;
    let vu = (b.vx * s.tx + b.vy * s.ty) * CFG.wallBounce;
    if (b.spin) { vu -= b.spin * 40; b.spin *= 0.3; }
    b.curve = null;
    b.vx = s.nx * vd + s.tx * vu;
    b.vy = s.ny * vd + s.ty * vu;
    [b.x, b.y] = toWorld(i, u, b.r + 0.5);
    Sound.wall(Math.hypot(b.vx, b.vy));
  }

  // Bolts knock into each other: equal weights, so they trade momentum along the line between them.
  collideBalls() {
    const free = this.balls.filter(b => !b.held && !b.grab && !(b.inWell > 0) && !(b.frozenT > 0) && b.scoring === -1);
    for (let a = 0; a < free.length; a++) {
      for (let c = a + 1; c < free.length; c++) {
        const p = free[a], q = free[c], dx = q.x - p.x, dy = q.y - p.y, dist = Math.hypot(dx, dy), min = p.r + q.r;
        if (dist >= min || dist < 0.01) continue;
        const nx = dx / dist, ny = dy / dist, push = (min - dist) / 2 + 0.25;
        p.x -= nx * push; p.y -= ny * push;
        q.x += nx * push; q.y += ny * push;
        const vn = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
        if (vn >= 0) continue; // already moving apart
        const j = -(1 + CFG.ballBounce) / 2 * vn;
        p.vx -= j * nx; p.vy -= j * ny;
        q.vx += j * nx; q.vy += j * ny;
        p.curve = q.curve = null;
        this.burst((p.x + q.x) / 2, (p.y + q.y) / 2, '#ffffff', 5, 110);
        Sound.wall();
      }
    }
  }

  // A Wrecking Ball meets a rival's sled: the sled is shoved aside and stunned, and the bolt keeps going.
  plow(b, p, u) {
    const ab = ABILITIES.wrecker, len = this.paddleLen(p);
    const side = Math.sign(p.u - u) || 1, lo = CFG.corner + len / 2, hi = ARENA.S - CFG.corner - len / 2;
    p.u = clamp(u + side * (len / 2 + b.r + 30), lo, hi);
    p.stun = Math.max(p.stun, ab.stun);
    b.ignore = p.i; b.plowed = true; // it doesn't bounce off this sled on its way through (only that once: see collide)
    this.unheavy(b);
    this.shake = Math.max(this.shake, 10);
    this.burst(b.x, b.y, ab.color, 26, 300);
    this.text(b.x, b.y - 24, 'WRECKED!', ab.color, 1);
    Sound.smash();
  }

  unheavy(b) { b.heavy = 0; b.r = CFG.ballRadius; }

  // How far past the top speed a bolt may go: an Overclocked one a little, and one fired by an ability (b.fast: a
  // Lightning Shot, a bolt out of Magna's magnet) by as much as that ability allows.
  capBoost(b) { return Math.max(b.fire ? PACE.fireCap : 1, b.fast || 1); }

  // Effects a bolt carries from an armed hit, each frame: Static Shot freezes the sled it's flying at once it's
  // close, Glitch Bolt jumps sideways once, and a Wrecking Ball turns back into a bolt after a while.
  ballEffects(b, dt) {
    if (b.heavy > 0 && (b.heavy -= dt) <= 0) this.unheavy(b);
    if (b.charged) { // Lightning Shot: as it leaves the sled, lightning freezes the sled it's flying at
      const ab = ABILITIES.static, q = this.headingFor(b);
      b.charged = false;
      if (q) {
        const [tx, ty] = toWorld(q.i, this.openU(q), -10), sp = Math.hypot(b.vx, b.vy), dd = Math.hypot(tx - b.x, ty - b.y) || 1;
        q.stun = Math.max(q.stun, Math.min(3, Math.max(ab.stun, dd / (sp || 1) + 0.2))); // (frozen till the bolt gets there, even a slow one)
        b.vx = (tx - b.x) / dd * sp; b.vy = (ty - b.y) / dd * sp; // dead straight at the side its frozen sled leaves open
        b.spin = 0;
        const [qx, qy] = toWorld(q.i, q.u, CFG.paddleInset);
        this.zaps.push({ x1: b.x, y1: b.y, x2: qx, y2: qy, color: ab.color, life: 0.5 });
        this.burst(qx, qy, ab.color, 16, 200);
        this.text(qx, qy - 40, 'FROZEN!', ab.color, 1);
        Sound.power(q.human || (this.players[b.owner] || {}).human ? 1 : 0.5); // (a boss can own it: its magnet caught it)
      }
    }
    if (b.glitch) { // Glitch Bolt: close to the goal it's flying at, it blinks across to the side its sled leaves open
      const ab = ABILITIES.glitch, q = this.headingFor(b);
      if (!q) b.glitch = false;
      else {
        const [, d] = toLocal(q.i, b.x, b.y);
        if (d < Math.min(ab.at, Math.hypot(b.vx, b.vy) * ab.lead) && d > 30) { // (a slow bolt blinks later, so the sled can't get back)
          const sp = Math.hypot(b.vx, b.vy), s = SIDES[q.i], [nx, ny] = toWorld(q.i, this.openU(q), d);
          this.burst(b.x, b.y, ab.color, 12, 160);
          this.zaps.push({ x1: b.x, y1: b.y, x2: nx, y2: ny, color: ab.color, life: 0.3 });
          b.x = nx; b.y = ny;
          b.vx = -s.nx * sp; b.vy = -s.ny * sp; // straight in
          Object.assign(b, { trail: [], curve: null, spin: 0, glitch: false });
          this.burst(nx, ny, ab.color, 12, 160);
          this.text(nx, ny - 30, 'GLITCH!', ab.color, 0.8);
          Sound.power(this.players[b.owner] && this.players[b.owner].human ? 1 : 0.5);
        }
      }
    }
  }

  // The rival whose goal line a bolt reaches first going the way it's going (null if it isn't heading for any).
  headingFor(b) {
    let best = null, first = Infinity;
    for (const q of this.players) {
      if (!q.alive || q.boss || (b.owner >= 0 && this.sameTeam(q.i, b.owner))) continue;
      const s = SIDES[q.i], vd = b.vx * s.nx + b.vy * s.ny;
      if (vd >= 0) continue;
      const t = toLocal(q.i, b.x, b.y)[1] / -vd;
      if (t < first) { first = t; best = q; }
    }
    return best;
  }

  // Curve Ball: how far the bolt turns this frame, steering for the open side of the goal it was hit at.
  homeTurn(b, dt) {
    const c = b.curve, ab = ABILITIES.curve;
    if (c.target == null) { const q = this.headingFor(b); c.target = q ? q.i : -1; }
    const q = this.players[c.target];
    if (!q || !q.alive) return 0;
    const [bu, bd] = toLocal(q.i, b.x, b.y);
    if (bd > ab.late) return 0; // (straight at first: it hooks in late, close to the goal)
    c.t = Math.max(c.t, 0.4); // (once it's hooking, it finishes the hook)
    if (c.u == null) { // the hook's spot, picked as it starts: just round the end of the sled, the end its line is nearer
      const s = SIDES[q.i], vd = -(b.vx * s.nx + b.vy * s.ny), at = bu + (b.vx * s.tx + b.vy * s.ty) * bd / Math.max(vd, 1);
      const half = this.paddleLen(q) / 2 + b.r + ab.clear, lo = CFG.corner + b.r + 8, hi = ARENA.S - CFG.corner - b.r - 8;
      const ends = [q.u - half, q.u + half].filter(u => u > lo && u < hi);
      c.u = Math.abs(at - q.u) > half ? clamp(at, lo, hi) // (already going wide of it: on it goes)
        : ends.length ? ends.reduce((a, e) => Math.abs(e - at) < Math.abs(a - at) ? e : a) : this.openU(q);
      const k = ab.whip, sp = Math.hypot(b.vx, b.vy), v = Math.min(this.speedCap() * k, sp * k) / (sp || 1); // (it whips in faster)
      b.vx *= v; b.vy *= v; b.fast = k;
      this.burst(b.x, b.y, ab.color, 10, 160);
    }
    const [tx, ty] = toWorld(q.i, c.u, -10);
    let diff = Math.atan2(ty - b.y, tx - b.x) - Math.atan2(b.vy, b.vx);
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    return clamp(diff, -ab.spin * dt, ab.spin * dt);
  }

  // Rusty's Scrap Cannon fires a bolt it stopped: aimed at the open side of a rival's goal (the side its sled leaves
  // wider), as fast as a bolt may go, now Rusty's bolt.
  cannonShot(b, q, tr) {
    const rivals = this.rivalsOf(q), boss = !rivals.length && this.bossGoal();
    let tx, ty;
    if (boss) [tx, ty] = [boss.x, boss.y];
    else if (rivals.length) { const r = pick(rivals); [tx, ty] = toWorld(r.i, this.openU(r), 0); }
    else { const s = SIDES[q.i]; [tx, ty] = [b.x + s.nx * 100, b.y + s.ny * 100]; }
    const k = ABILITIES.turret.shot, sp = this.speedCap() * k, d = Math.hypot(tx - b.x, ty - b.y) || 1;
    b.vx = (tx - b.x) / d * sp; b.vy = (ty - b.y) / d * sp;
    Object.assign(b, { owner: q.k, curve: null, spin: 0, ignore: -1, fast: k }); // (faster than a bolt may usually go)
    tr.shot = [b.vx, b.vy]; // (the 3D barrel turns to it)
    tr.flash = 0.2;
    this.burst(b.x, b.y, ABILITIES.turret.color, 16, 260);
    this.text(b.x, b.y - 20, 'BOOM!', ABILITIES.turret.color, 0.8);
    this.shake = Math.max(this.shake, 4);
    Sound.smash(q.human ? 1 : 0.45);
  }

  // Where along p's goal to aim: the middle of the wider gap its sled leaves open.
  openU(p) {
    const half = this.paddleLen(p) / 2, lo = CFG.corner + 10, hi = ARENA.S - CFG.corner - 10;
    const a = p.u - half, c = p.u + half, u = a - lo > hi - c ? (lo + a) / 2 : (c + hi) / 2;
    return clamp(u, lo + 15, hi - 15);
  }

  // Rusty's Scrap Turret slides along just in front of its goal, guarding what the sled doesn't: it heads for the
  // first incoming bolt the sled isn't already covering, and otherwise waits in the middle of the wider open gap.
  updateTurret(p, dt) {
    const tr = p.turret;
    if (!tr) return;
    tr.flash = Math.max(0, (tr.flash || 0) - dt);
    if (!p.alive || (tr.t -= dt) <= 0) { p.turret = null; return; }
    const ab = ABILITIES.turret, s = SIDES[p.i], S = ARENA.S, half = this.paddleLen(p) / 2;
    const lo = CFG.corner, hi = S - CFG.corner, sledLo = p.u - half, sledHi = p.u + half;
    let want = sledLo - lo > hi - sledHi ? (lo + sledLo) / 2 : (sledHi + hi) / 2, first = Infinity;
    for (const b of this.balls) {
      if (b.scoring !== -1 || b.held) continue;
      const vd = b.vx * s.nx + b.vy * s.ny;
      if (vd >= 0) continue;
      const [u, d] = toLocal(p.i, b.x, b.y), t = d / -vd;
      let at = u + (b.vx * s.tx + b.vy * s.ty) * t; // where it reaches the goal line (folded for side-wall bounces)
      at = ((at % (2 * S)) + 2 * S) % (2 * S);
      if (at > S) at = 2 * S - at;
      if (t < first && (at < sledLo + 8 || at > sledHi - 8)) { first = t; want = at; }
    }
    tr.u += clamp(want - tr.u, -ab.speed * dt, ab.speed * dt);
    tr.u = clamp(tr.u, CFG.corner + ab.w / 2, ARENA.S - CFG.corner - ab.w / 2);
  }

  // A bolt hits p's sled (or its push wave, `push`; `release` fires a bolt its magnet was holding).
  // (cu: which of p's sleds it hit, see sledCenters)
  paddleHit(b, p, u, release = false, push = false, cu = p.u) {
    if (b.frost > 0 && !release) { const fr = this.sky.find(h => h.frostbite && h.pylons); if (fr) fr.frostbite(p, b); } // Frost Shelf: a frosted bolt freezes the sled it touches
    if (!release && !push && cu === p.u && p.magnet > 0 && this.catchBall(b, p, u)) return; // (stuck to its magnet, if there's room)
    const s = SIDES[p.i], A = this.sledArc(p, cu), d = toLocal(p.i, b.x, b.y)[1];
    // whoever hits a bolt takes it over: the last hitter's armed effects drop off (a push even stops a Wrecking Ball)
    b.charged = false;
    b.glitch = false;
    if (b.heavy > 0) this.unheavy(b);
    b.wreck = b.volt = false; b.fast = 0; b.frozenT = 0; b.rewind = null;
    b.ignore = -1;
    // Real bounce off the curved front: the bolt reflects off the curve where it hits (so off-center hits angle it
    // away, the further out the more), and picks up some of the sled's own sideways movement. A push wave shoves
    // straight out from the curve's center instead. Never flatter than ~66 degrees off straight.
    const nu0 = push ? u - A.cu : clamp(u - A.cu, -A.len / 2, A.len / 2);
    const nd0 = push ? Math.max(d - A.cd, 1) : Math.sqrt(A.R * A.R - nu0 * nu0), nl = Math.hypot(nu0, nd0);
    const nu = nu0 / nl, nd = nd0 / nl;
    const mv = clamp(p.mv || 0, -2400, 2400) * (cu === p.u ? 1 : -1); // the hologram moves mirrored
    let vd = b.vx * s.nx + b.vy * s.ny, vu = b.vx * s.tx + b.vy * s.ty;
    const vn = vu * nu + vd * nd;
    if (vn < 0) { vu -= 2 * vn * nu; vd -= 2 * vn * nd; } // coming at the curve: mirror it off the surface
    if (push) { const sp0 = Math.hypot(vu, vd); vu = nu * sp0; vd = nd * sp0; }
    vd = Math.abs(vd);
    vu += mv * CFG.sledCarry;
    let ang = clamp(Math.atan2(vu, vd), -1.15, 1.15);
    const B = this.boss;
    if (B && !p.human && !p.boss && B.hp > 0 && Math.random() < 0.3) {
      // bots in a boss fight sometimes aim for a gap under its legs (less precisely on lower difficulties)
      const [tu, td] = toLocal(p.i, ...B.aimSpot()), [, d] = toLocal(p.i, b.x, b.y);
      ang = clamp(Math.atan2(tu - u, td - d) + rand(-1, 1) * [0.34, 0.24, 0.18][this.difficulty], -1.1, 1.1);
    }
    p.stats.hits++;
    let sp = Math.max(Math.hypot(vd, vu), CFG.minSpeed);
    if (b.fire) { b.fire = false; sp /= 1.5; }
    const pace = this.vault ? { hit: CFG.ballSpeedup, smash: CFG.smashBonus } : { hit: PACE.hit[this.difficulty], smash: PACE.smash[this.difficulty] };
    sp *= pace.hit + (p.char.power - 1) * 0.15;
    const smash = push;
    if (smash) {
      p.stats.smashes++;
      sp *= pace.smash;
      Sound.smash(p.human ? 1 : 0.45);
      this.shake = Math.max(this.shake, 5);
      this.burst(b.x, b.y, '#ffb347', 16, 260);
      this.text(b.x, b.y - 20, 'SMASH!', '#ffb347', 0.8);
    }
    sp = Math.min(this.speedCap() * (smash ? [1, 1.08, 1.15][this.difficulty] : 1), sp); // (a smash may beat the cap a little, not on Rookie)
    if (release && p.grabShot) { // Magna's Magnet Grab: what she caught fires out faster than a bolt may usually go
      const k = ABILITIES.grab.shot;
      sp = Math.max(sp, this.speedCap()) * k;
      b.fast = k;
      this.text(b.x, b.y - 20, 'MAGNET SHOT!', ABILITIES.grab.color, 0.8);
    }
    if (this.duel) Object.assign(this.duel, { hits: this.duel.hits + 1, last: Math.round(sp), lastBy: p.i, lastSmash: smash });
    b.curve = null;
    if (p.goldT > 0) { // Gold Rush: every hit for a while is Overclocked
      b.fire = true;
      sp *= 1.5;
      this.text(b.x, b.y - 20, 'GOLD!', '#ffd700', 0.8);
      this.burst(b.x, b.y, '#ffd700', 16, 240);
    }
    if (p.armed) { // a "next hit" ability fires now
      const ab = p.ability, say = t => { this.text(b.x, b.y - 20, t, ab.color, 0.9); this.burst(b.x, b.y, ab.color, 16, 220); };
      switch (p.char.ability) {
        case 'curve': b.curve = { home: true, w: 1, t: ab.dur, target: null }; say('CURVE!'); break; // see homeTurn
        case 'static': b.charged = b.volt = true; sp *= ab.boost; b.fast = ab.boost; say('LIGHTNING!'); break; // see ballEffects
        case 'glitch': b.glitch = true; say('GLITCH!'); break;
        case 'wrecker': b.heavy = ab.dur; b.r = ab.r; b.wreck = true; say('WRECKING BALL!'); this.shake = Math.max(this.shake, 6); break;
      }
    }
    // a sled moving as it hits puts spin on the bolt, which curves it a little (a Curve Ball does its own thing)
    b.spin = b.curve ? 0 : -mv / 1000 * CFG.sledSpin * (s.tx * s.ny - s.ty * s.nx);
    p.armed = false;
    vd = Math.cos(ang) * sp; vu = Math.sin(ang) * sp;
    b.vx = s.nx * vd + s.tx * vu;
    b.vy = s.ny * vd + s.ty * vu;
    // a contact hit leaves the bolt just touching the curve where it hit (a pushed bolt stays where the wave caught it)
    if (!push) [b.x, b.y] = toWorld(p.i, A.cu + nu * (A.R + b.r + 0.5), A.cd + nd * (A.R + b.r + 0.5));
    b.rolled = null; // bots get a fresh chance to push it next time it comes their way
    b.owner = p.k;
    this.carryPower(b); // (a cube it was carrying: yours now)
    p.hitFlash = 0.12;
    Sound.paddle(Math.hypot(b.vx, b.vy), p.human ? 1 : 0.55);
    // the sled's lights play from where it was hit (Render3D.lightSled), with sparks in its skin's colours
    p.hit = { at: this.time, off: clamp(nu * A.R, -A.len / 2, A.len / 2) * (cu === p.u ? 1 : -1), pow: smash ? 1.5 : 1 };
    if (!p.lights) p.lights = sledLights(p.char.id, p.design !== undefined ? p.design : p.human ? sledDesign(p.char.id) : null) || { cols: [p.char.color, p.char.color] };
    if (p.lights.style === 'pixels') this.pixelBurst(b.x, b.y, smash ? 1.4 : 1);
    else for (const c of p.lights.cols) this.burst(b.x, b.y, c, smash ? 5 : 4, 130);
  }

  // Pixel's hit: chunky 8-bit pixels on a grid, a square ring of them blowing out and a few loose ones (drawn
  // snapped to the grid, blinking out in steps: see draw)
  pixelBurst(x, y, k = 1) {
    const pal = ['#ff9a3a', '#4cc9f0', '#7bd88f', '#ffd23f'];
    for (let n = 0; n < 16; n++) { // (the ring: evenly round a square, so it grows as one)
      const s = n / 16 * 8, e = Math.floor(s / 2), f = s % 2 - 1, dx = [1, -f, -1, f][e], dy = [f, 1, -f, -1][e], v = 190 * k;
      this.particles.push({ x, y, vx: dx * v, vy: dy * v, life: 0.55, max: 0.55, color: pal[n % 4], size: 10, px: 10 });
    }
    for (let n = 0; n < 8 * k; n++) {
      const a = rand(0, Math.PI * 2), v = rand(50, 140) * k, life = rand(0.45, 0.8);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color: pick(pal), size: 10, px: 10 });
    }
  }

  // In a boss fight: the spot on the boss's goal worth aiming at (where the bots aim), with the way into it from the
  // middle of the arena (dx, dy). Null without a boss to aim at.
  bossGoal() {
    const B = this.boss;
    if (!B || !B.aimSpot || B.dead || B.hp <= 0) return null;
    const [x, y] = B.aimSpot(), l = Math.hypot(x - ARENA.CX, y - ARENA.CY) || 1;
    return { x, y, dx: (x - ARENA.CX) / l, dy: (y - ARENA.CY) / l };
  }

  // Nova's Wormhole: while it's open, a bolt going into p's goal (up to its warps left) shoots back out just in
  // front of a rival's goal, flying at it, now p's bolt. True if it warped.
  warp(i, b) {
    const p = this.players[i], w = p.wormhole;
    if (!w || w.t <= 0 || w.left <= 0 || !p.alive) return false;
    const rivals = this.rivalsOf(p), boss = !rivals.length && this.bossGoal();
    if (!rivals.length && !boss) return false;
    const ab = ABILITIES.wormhole;
    const [ox, oy] = toWorld(i, clamp(toLocal(i, b.x, b.y)[0], CFG.corner, ARENA.S - CFG.corner), 20);
    const sp = Math.min(this.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 460));
    if (boss) { // a boss fight (no rivals): out in front of the boss's open goal, flying straight in
      b.x = boss.x - boss.dx * 190; b.y = boss.y - boss.dy * 190;
      b.vx = boss.dx * sp; b.vy = boss.dy * sp;
    } else {
      const r = pick(rivals), u = rand(CFG.corner + 70, ARENA.S - CFG.corner - 70), s = SIDES[r.i];
      [b.x, b.y] = toWorld(r.i, u, 190);
      b.vx = -s.nx * sp; b.vy = -s.ny * sp; // straight at its goal
    }
    Object.assign(b, { scoring: -1, owner: i, curve: null, spin: 0, trail: [] });
    w.left--;
    this.rings.push({ x: ox, y: oy, r: 10, max: 140, color: ab.color }, { x: b.x, y: b.y, r: 10, max: 140, color: ab.color });
    this.burst(ox, oy, ab.color, 22, 260);
    this.burst(b.x, b.y, ab.color, 22, 260);
    this.text(b.x, b.y - 30, 'WARPED!', ab.color, 1, 26);
    this.shake = Math.max(this.shake, 6);
    Sound.power();
    return true;
  }

  // Haru's Heart Shield: while it's up, a bolt going into p's goal (up to its blocks left) bounces off the barrier
  // straight back at the goal of whoever hit it last (a random rival if that was nobody, a teammate or a bot that's
  // out), now p's bolt. True if it bounced.
  heartBounce(i, b) {
    const p = this.players[i], h = p.heart;
    if (!h || h.left <= 0 || !p.alive) return false;
    const rivals = this.rivalsOf(p), boss = !rivals.length && this.bossGoal();
    if (!rivals.length && !boss) return false;
    const ab = ABILITIES.heart;
    [b.x, b.y] = toWorld(i, clamp(toLocal(i, b.x, b.y)[0], CFG.corner + 20, ARENA.S - CFG.corner - 20), 24);
    let tx, ty;
    if (boss) [tx, ty] = [boss.x, boss.y]; // a boss fight (no rivals): back at the boss's open goal
    else {
      const r = rivals.includes(this.players[b.owner]) ? this.players[b.owner] : pick(rivals);
      [tx, ty] = toWorld(r.i, ARENA.S / 2 + rand(-60, 60), 0);
    }
    const sp = Math.min(this.speedCap(), Math.max(Math.hypot(b.vx, b.vy), 480)), d = Math.hypot(tx - b.x, ty - b.y);
    b.vx = (tx - b.x) / d * sp; b.vy = (ty - b.y) / d * sp;
    Object.assign(b, { scoring: -1, owner: i, curve: null, spin: 0, trail: [] });
    if (--h.left <= 0) p.heart = null;
    this.rings.push({ x: b.x, y: b.y, r: 10, max: 150, color: ab.color });
    this.burst(b.x, b.y, ab.color, 26, 280);
    this.text(b.x, b.y - 30, 'BOUNCED!', ab.color, 1, 26);
    this.shake = Math.max(this.shake, 5);
    Sound.power();
    return true;
  }

  goal(i, b) {
    const p = this.players[i];
    if (this.puppet || !p.alive || this.endTimer > 0) return; // the match is already decided
    // where it crossed the goal line (the view strikes lightning from there into the power core, see Render3D.cores)
    p.hit = { u: clamp(toLocal(i, b.x, b.y)[0], CFG.corner, ARENA.S - CFG.corner), t: this.time };
    if (this.vault) { // no lives in the vault: a bolt in your goal costs time
      this.vault.time = Math.max(0.01, this.vault.time - VAULT.penalty);
      p.lifeFlash = 0.5;
      this.shake = Math.max(this.shake, 8);
      Sound.goal();
      const [gx, gy] = toWorld(i, clamp(toLocal(i, b.x, b.y)[0], CFG.corner, ARENA.S - CFG.corner), 40);
      this.text(gx, gy, `-${VAULT.penalty}s`, '#ff5d73', 1.2, 28);
      return;
    }
    let dmg = b.fire || b.wreck ? 2 : 1; // (Overclocked, or a Wrecking Ball)
    if (this.duel) this.duel.goals.push({ on: i, by: b.owner, sp: Math.round(Math.hypot(b.vx, b.vy)), cap: Math.round(this.speedCap()), t: this.time });
    if (b.owner >= 0 && !this.sameTeam(b.owner, i)) this.players[b.owner].stats.goals++;
    // in 2v2 a goal in either teammate's goal comes off the team's shared lives
    const team = this.teams ? this.players.filter(q => q.alive && q.team === p.team) : [p];
    if (this.coach && p.human) dmg = Math.min(dmg, p.lives - 1); // (training can't knock you out)
    for (const q of team) { q.lives = Math.max(0, q.lives - dmg); q.lifeFlash = 0.5; }
    this.shake = Math.max(this.shake, 8);
    Sound.goal(0.55 + (CHARACTERS.indexOf(p.char) % 5) * 0.05); // each bot powers down in its own (low) voice
    const [gx, gy] = toWorld(i, clamp(toLocal(i, b.x, b.y)[0], CFG.corner, ARENA.S - CFG.corner), 30);
    this.burst(gx, gy, p.char.color, 26, 320);
    this.rings.push({ x: gx, y: gy, r: 10, max: 150, color: p.char.color });
    // a big pop-up so nobody misses it: how many lives, in the bot's color, and who scored
    const by = b.owner >= 0 && b.owner !== i ? this.players[b.owner] : null;
    for (const q of team) { q.ouch = 1.1; q.joy = 0; }
    if (by && !this.sameTeam(by.i, i)) by.joy = 1.6;
    else if (!by && b.owner !== i && this.boss && this.boss.p) this.boss.p.joy = 1.6; // (Rustbeard laughs at his goals)
    const [qx, qy] = toWorld(i, toLocal(i, gx, gy)[0], 130); // (a little out from the goal, clear of the edge)
    // (it replaces an earlier pop-up at this goal, and clears the small texts round it, so they don't pile up)
    this.pops = this.pops.filter(q => Math.hypot(q.x - qx, q.y - qy) > 200);
    this.texts = this.texts.filter(t => t.size >= 28 || Math.hypot(t.x - qx, t.y - qy) > 170);
    this.pops.push({ x: qx, y: qy, str: dmg ? `-${dmg}` : 'SAVED!', color: p.char.color,
      sub: by ? `${by.char.name} hit the core!` : this.boss ? `${this.boss.def.short || 'The boss'} hit the core!` : 'Zapped its own core!', t: 1.5, max: 1.5 });
    // your bot talks: it scored on a rival, or it was hit (worried when it's nearly out); KOs speak in eliminate
    if (p.lives > 0 && by && by.ctrl && !this.sameTeam(by.i, i)) Sound.say('score', this.voice(by));
    else if (p.lives > 0 && p.ctrl) Sound.say(p.lives <= 2 ? 'low' : 'hurt', this.voice(p));
    if (p.lives === 0) for (const q of team) this.eliminate(q.k, b.owner);
  }

  eliminate(i, by) {
    if (this.puppet) return;
    const p = this.players[i];
    p.alive = false;
    p.koAt = this.time; // (the 3D view keeps its sled a moment longer: its death face, then it sinks away)
    const alive = this.alivePlayers();
    p.place = alive.length + 1;
    if (by >= 0 && !this.sameTeam(by, i)) this.players[by].kos++;
    Sound.ko();
    const killer = by >= 0 ? this.players[by] : null;
    if (killer && killer.ctrl && !this.sameTeam(by, i)) Sound.say('ko', this.voice(killer));
    else if (!p.ctrl && this.teams && this.players.some(q => q.ctrl && q.team === p.team)) Sound.say('ally');
    this.shake = 14;
    const [x, y] = toWorld(p.i, p.half ? p.u : ARENA.S / 2, 70);
    this.text(x, y, 'KNOCKED OUT!', '#ffffff', 1.4);
    this.burst(x, y, p.char.color, 40, 380);
    if (this.boss) {
      // a boss fight goes on until the boss breaks or every bot is scrapped
      if (!alive.length) {
        this.endPlay();
        this.rankBoss();
        this.bossWon = true;
        this.text(ARENA.CX, ARENA.CY - 110, `${this.boss.def.name} WINS`, this.boss.def.color, 2.5, 34);
        this.endTimer = 3;
      } else if (p.human) this.humanOut = true;
      return;
    }
    if (this.teams) { // 2v2: over when only one team has anyone left; both its bots win
      const left = new Set(alive.map(q => q.team));
      if (left.size > 1) { if (p.ctrl && !alive.some(q => q.ctrl)) this.humanOut = true; return; }
      this.endPlay();
      this.winTeam = alive[0].team;
      for (const q of this.players) q.place = q.team === this.winTeam ? 1 : 3;
      // the victory moment stars a human on the winning team if there is one
      this.winner = alive.find(q => q.ctrl) || alive[0];
      this.victoryT = 0;
      this.endTimer = 6;
      return;
    }
    if (alive.length <= 1) {
      // stop play so a leftover bolt can't knock out the winner during the ending
      this.endPlay();
      this.endTimer = 2;
      if (alive[0]) { // victory moment: the winner drives out to the middle (see drawVictory)
        this.winner = alive[0];
        this.winner.place = 1;
        this.victoryT = 0;
        this.endTimer = 6;
      }
    } else if (p.ctrl && !alive.some(q => q.ctrl)) { // (local multiplayer: once every player is out)
      this.humanOut = true;
    }
  }

  // ---------- victory moment ----------

  static VICTORY_ARRIVE = 1.15; // seconds until the winner reaches the middle
  static TEXTS_MAX = 4; // floating texts showing at once (see text)

  updateVictory(dt) {
    const before = this.victoryT;
    this.victoryT += dt;
    const arrive = Match.VICTORY_ARRIVE;
    if (before < arrive && this.victoryT >= arrive) {
      this.burst(ARENA.CX, ARENA.CY + 40, this.winner.char.color, 60, 480);
      this.burst(ARENA.CX, ARENA.CY + 40, '#ffffff', 25, 300);
      this.shake = 10;
      if (this.winner.human || (this.coop && !this.net && this.winner.ctrl) || (this.teams && this.winTeam === this.me.team)) Sound.win(); else Sound.smash();
    }
    if (this.victoryT > arrive && this.victoryT < arrive + 3.5) {
      const colors = ['#ffcc33', '#ff5d73', '#4cc9f0', '#7bd88f', '#c77dff', this.winner.char.color];
      for (let k = 0; k < 3; k++) {
        this.particles.push({ x: rand(ARENA.L, ARENA.R), y: ARENA.T - 10, vx: rand(-40, 40), vy: rand(60, 160),
          g: 140, spin: rand(0, 6), life: 3, max: 3, color: pick(colors), size: rand(6, 11) });
      }
    }
    this.endTimer -= dt;
    if (this.endTimer <= 0) this.over = true;
  }

  // Where the winner's sled is during the victory moment: sliding from its spot to the middle (e: 0..1 of the way).
  victoryPose() {
    const p = this.winner, k = clamp((this.victoryT - 0.2) / (Match.VICTORY_ARRIVE - 0.2), 0, 1), e = k * k * (3 - 2 * k);
    const [sx, sy] = toWorld(p.i, p.u, CFG.paddleInset);
    return { e, x: sx + (ARENA.CX - sx) * e, y: sy + (ARENA.CY + 60 - sy) * e };
  }

  // full: also the sled and bot (the 3D view builds those itself and only takes the dimmed floor and spotlight).
  drawVictory(ctx, full = true) {
    const p = this.winner, t = this.victoryT;
    ctx.fillStyle = `rgba(8,10,25,${Math.min(0.6, t * 0.9)})`;
    ctx.fillRect(ARENA.L, ARENA.T, ARENA.S, ARENA.S);

    const { e, x, y } = this.victoryPose();

    // spotlight
    if (e > 0) {
      const g = ctx.createRadialGradient(ARENA.CX, ARENA.CY + 20, 10, ARENA.CX, ARENA.CY + 20, 280);
      g.addColorStop(0, `rgba(255,255,255,${0.22 * e})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(ARENA.L, ARENA.T, ARENA.S, ARENA.S);
    }
    if (!full) return;

    const arrived = t >= Match.VICTORY_ARRIVE;
    const hop = arrived ? -Math.abs(Math.sin((t - Match.VICTORY_ARRIVE) * 5)) * 16 : 0;
    const len = this.paddleLen(p) * (1 + e * 0.8), h = CFG.paddleThick * (1 + e * 0.9), r = 16 + e * 46;
    const vertical = p.i === 1 || p.i === 3;
    ctx.save();
    ctx.translate(x, y + hop);
    ctx.rotate(vertical ? Math.PI / 2 * (1 - e) : 0);
    drawSled(ctx, 0, 0, len, h, p.char.color, false, !arrived || t % 0.6 < 0.2, this.time);
    ctx.restore();
    // the bot slides from its riding spot on the sled to standing proudly on top of it
    const botY = y + hop - (h / 2 + r * 0.72) * e;
    drawBot(ctx, x, botY, r, p.char.color, x, botY + 300, p.char.id);
  }

  // Human chose "Results" after being knocked out: rank whoever's left by remaining lives.
  finishEarly() {
    if (this.boss) { this.rankBoss(); this.over = true; return; }
    const alive = this.alivePlayers().sort((a, b) => b.lives - a.lives);
    alive.forEach((p, k) => { p.place = k + 1; });
    this.over = true;
  }

  // The power cubes that can turn up in this match (the arena briefing lists them too). Just you and a boss: no
  // rivals for Short Circuit or EMP to hit, so those don't turn up.
  powerupTypes() {
    if (this.vault) return VAULT.powerups;
    const solo = this.boss && this.players.every(q => !q.alive || this.rivalsOf(q).length === 0);
    const own = this.stage && this.stage.powerups; // (each arena has its own few, fitting its theme; see STAGES)
    return (own || Object.keys(POWERUPS)).filter(k => !solo || (k !== 'shrink' && k !== 'freeze'));
  }

  // Where the next cube goes: anywhere across the open field (not just the middle), clear of the towers, bumpers,
  // the arena's hazards and the goals' lanes, and well away from where the last one was, so they turn up all over.
  powerupSpot() {
    const { CX, CY } = ARENA, S = ARENA.S, edge = 150;
    const x0 = this.boss ? CX - 200 : ARENA.L + edge, x1 = this.boss ? CX + 200 : ARENA.L + S - edge;
    const y0 = this.boss ? this.boss.front + 100 : ARENA.T + edge, y1 = ARENA.T + S - (this.boss ? 170 : edge);
    const last = this.lastPowerAt, blocks = [
      ...this.pillars.map(p => [p.x, p.y, CFG.pillar + 60]),
      ...this.bumpers.map(b => [b.x, b.y, b.r + 60]),
      ...this.lava.filter(l => l.state !== 'gone').map(l => [l.x, l.y, (l.r || l.r0) + 60]),
      ...this.sky.filter(h => h.x != null && h.y != null).map(h => [h.x, h.y, 110]),
      ...this.powerups.map(p => [p.x, p.y, 160]),
      ...(this.centerTaken() || this.vault ? [[CX, CY, 90]] : []),
    ];
    let best = null, bestScore = -1;
    for (let k = 0; k < 24; k++) {
      const x = rand(x0, x1), y = rand(y0, y1);
      if (blocks.some(([bx, by, r]) => Math.hypot(x - bx, y - by) < r)) continue;
      const score = last ? Math.min(Math.hypot(x - last[0], y - last[1]), 320) + rand(0, 80) : rand(0, 1); // (far from the last, with some luck)
      if (score > bestScore) { best = [x, y]; bestScore = score; }
    }
    return best || [CX + rand(-120, 120), this.boss ? (y0 + y1) / 2 : CY + rand(-120, 120)];
  }

  updatePowerups(dt) {
    this.nextPower -= dt;
    if (this.powerups.length >= CFG.powerupMax) this.nextPower = Math.max(this.nextPower, 3); // (a gap once the last one's gone)
    if (this.nextPower <= 0 && this.endTimer < 0) {
      this.nextPower = rand(...CFG.powerupEvery);
      const type = pick(this.powerupTypes()), [x, y] = this.powerupSpot();
      this.lastPowerAt = [x, y];
      this.powerups.push({ type, x, y, life: CFG.powerupLife, t: 0 });
      if (!this.cubeTip && !this.demo && this.players.some(q => q.human)) { // the first cube: how to get one
        this.cubeTip = true;
        UI.say('Power cube! Hit it with a bolt to get its power');
      }
    }
    for (let k = this.powerups.length - 1; k >= 0; k--) {
      const pu = this.powerups[k];
      pu.life -= dt;
      pu.t += dt;
      if (pu.life <= 0) { this.powerups.splice(k, 1); continue; }
      // (one on one with a boss: its own shots get cubes for you too, so nothing seems to pass through one)
      const yours = this.boss && this.boss.solo && this.players[0].alive ? 0 : -1;
      for (const b of this.balls) {
        if (b.grab || b.carry) continue; // (a caught bolt, or one already carrying a cube, passes by)
        // a bolt with nobody to give the power to (nobody's hit it yet, or its hitter's out) carries the cube instead:
        // whoever hits it next gets the power (see carryPower)
        const nobody = (b.owner < 0 && yours < 0) || (b.owner >= 0 && !this.players[b.owner].alive);
        // (along the bolt's path this frame, so a fast bolt can't skip past it)
        const px = b.x - b.vx * dt, py = b.y - b.vy * dt, sx = b.x - px, sy = b.y - py, ss = sx * sx + sy * sy;
        const f = ss > 0 ? clamp(((pu.x - px) * sx + (pu.y - py) * sy) / ss, 0, 1) : 1;
        if (Math.hypot(px + sx * f - pu.x, py + sy * f - pu.y) < CFG.powerupRadius + b.r) {
          if (nobody) {
            b.carry = pu.type;
            this.burst(pu.x, pu.y, POWERUPS[pu.type].color, 12, 160);
            Sound.click();
            if (!this.carryTip && !this.demo && this.players.some(q => q.human)) { this.carryTip = true; UI.say('That bolt took the cube: hit it to get the power!'); }
          } else {
            if (b.owner < 0) b.owner = yours; // (and the bolt's yours now)
            this.applyPowerup(pu, b);
          }
          this.powerups.splice(k, 1);
          break;
        }
      }
    }
  }

  // A bolt carrying a cube (picked up while it had nobody to give it to): the player who's just hit or caught it gets
  // the power, from where the bolt is.
  carryPower(b) {
    if (!b.carry) return;
    const type = b.carry;
    b.carry = null;
    this.applyPowerup({ type, x: b.x, y: b.y }, b);
  }

  applyPowerup(pu, b) {
    const p = this.players[b.owner], def = POWERUPS[pu.type];
    const rivals = this.rivalsOf(p);
    switch (pu.type) {
      case 'grow': p.grow = def.dur; p.growN++; p.shrink = 0; break; // stacks while it lasts
      case 'magnet':
        p.magnet = p.magnetMax = def.dur;
        p.grabShot = false; // (a cube's magnet: its bolts don't fire out fast like Magna's)
        if (p.human && !this.magnetTip) {
          this.magnetTip = true;
          UI.say(Input.touch ? 'Magnet! Bolts stick to your sled: tap PUSH to fire them all' : `Magnet! Bolts stick to your sled: press ${Input.usingPad ? 'A' : ctrlLabels(p.ctrl, p.i).push} to fire them all`);
        }
        break;
      case 'shrink': for (const q of rivals) { q.shrink = def.dur; q.grow = q.growN = 0; } this.hitRivals(p, rivals, def.color, 'SHRUNK!'); break;
      case 'shield': p.shield = def.dur; break;
      case 'freeze': for (const q of rivals) q.freeze = def.dur; this.hitRivals(p, rivals, def.color, 'SLOWED!'); break;
      case 'fire':
        if (!b.fire) { b.fire = true; b.vx *= 1.5; b.vy *= 1.5; }
        break;
      case 'multi':
        for (const a of [-0.45, 0.45]) {
          const c = Math.cos(a), s = Math.sin(a);
          this.spawnBall(b.x, b.y, b.vx * c - b.vy * s, b.vx * s + b.vy * c, b.owner, true).split = true; // (not counted on the field)
        }
        break;
    }
    Sound.power(p.human ? 1 : 0.5);
    p.stats.powerups++;
    this.burst(pu.x, pu.y, def.color, 20, 220);
    this.callout(p, 'power', pu.type, def.label, def.what, def.color);
  }

  // Lightning lines from p to every rival an effect hit; the player gets told what happened to them.
  hitRivals(p, rivals, color, what) {
    const from = toWorld(p.i, p.u, CFG.paddleInset);
    for (const q of rivals) {
      const to = toWorld(q.i, q.u, CFG.paddleInset);
      this.zaps.push({ x1: from[0], y1: from[1], x2: to[0], y2: to[1], color, life: 0.5 });
      if (q.ctrl) this.text(...toWorld(q.i, q.u, 70), what, color, 1.3, 30);
    }
  }

  // A pop-up by a bot's sled: an icon, what it just used or picked up, and what that does.
  callout(p, kind, key, title, info, color) {
    this.callouts = this.callouts.filter(c => c.p !== p);
    this.callouts.push({ p, kind, key, title: title.toUpperCase(), info, color, life: 2.2, max: 2.2 });
  }

  updateEffects(dt) {
    if (this.banner && (this.banner.t -= dt) <= 0) this.banner = null;
    for (let k = this.particles.length - 1; k >= 0; k--) {
      const q = this.particles[k];
      q.life -= dt;
      if (q.life <= 0) { this.particles.splice(k, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.g) { // confetti falls and flutters, and stays inside the arena
        q.vy += q.g * dt; q.spin += dt * 8;
        if (q.y > ARENA.B - 6) q.life = 0;
      }
      else { q.vx *= 0.92; q.vy *= 0.92; }
    }
    for (let k = this.rings.length - 1; k >= 0; k--) {
      const g = this.rings[k];
      g.r += 700 * dt;
      if (g.r >= g.max) this.rings.splice(k, 1);
    }
    for (const list of [this.callouts, this.zaps, this.tips]) {
      for (let k = list.length - 1; k >= 0; k--) if ((list[k].life -= dt) <= 0) list.splice(k, 1);
    }
    for (const b of this.balls) if (b.slowT > 0) b.slowT -= dt;
    for (let k = this.pops.length - 1; k >= 0; k--) if ((this.pops[k].t -= dt) <= 0) this.pops.splice(k, 1);
    for (let k = this.texts.length - 1; k >= 0; k--) {
      const t = this.texts[k];
      t.life -= dt;
      t.y -= 30 * dt;
      if (t.life <= 0) this.texts.splice(k, 1);
    }
  }

  burst(x, y, color, n, spd) {
    for (let k = 0; k < n; k++) {
      const a = rand(0, Math.PI * 2), v = rand(0.3, 1) * spd, life = rand(0.3, 0.7);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size: rand(2, 5) });
    }
  }

  // A bolt looks like the ball of whoever hit it last: the player's equipped skin (or, with 'sig', its own bot's
  // ball), a rival's signature ball; nobody's (or the boss's) is a plain Hex Nut. Ids are skin ids or bot ids.
  boltSkin(b) {
    if (b.owner < 0) return 'nut';
    const p = this.players[b.owner];
    const s = this.net ? p.ball : p.i === 0 ? this.skin : null; // (online: everyone's own)
    return s && s.id !== 'sig' ? s.id : p.char.id;
  }
  boltTrail(b) {
    if (b.owner < 0) return '#7df9ff';
    const p = this.players[b.owner];
    const s = this.net ? p.ball : p.i === 0 ? this.skin : null;
    return s && s.trail ? s.trail : p.char.color;
  }

  // A bolt against wreck q (a scrapped bot's sled, on wall i; owner: the wall's owner, for its shape): the same solid
  // body and bumper as a live sled (see collide), but it just bounces off, losing a little speed, with a clank.
  // True if it touched.
  wreckBounce(b, i, u, d, owner, q) {
    const s = SIDES[i];
    for (const c of this.sledCenters(q)) {
      const A = this.sledArc(owner, c);
      let nu, nd, pu, pd;
      if (d > A.front && Math.abs(u - A.cu) <= A.len / 2 && Math.hypot(u - A.cu, d - A.cd) < A.R + b.r) { // the bumper
        const dist = Math.hypot(u - A.cu, d - A.cd) || 1;
        nu = (u - A.cu) / dist; nd = (d - A.cd) / dist; pu = A.cu + nu * (A.R + b.r + 0.5); pd = A.cd + nd * (A.R + b.r + 0.5);
      } else { // the body: a box from the goal line to the sled's front
        const cu = clamp(u, c - A.len / 2, c + A.len / 2), cd = clamp(d, 0, A.front);
        const dist = Math.hypot(u - cu, d - cd);
        if (dist >= b.r) continue;
        if (dist > 0.001) { nu = (u - cu) / dist; nd = (d - cd) / dist; } else { nu = 0; nd = 1; }
        pu = cu + nu * (b.r + 0.5); pd = cd + nd * (b.r + 0.5);
      }
      const nx = s.tx * nu + s.nx * nd, ny = s.ty * nu + s.ny * nd, vn = b.vx * nx + b.vy * ny;
      if (vn >= 0) return false; // (already moving away)
      b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny;
      b.vx *= 0.9; b.vy *= 0.9;
      [b.x, b.y] = toWorld(i, pu, Math.max(b.r + 0.5, pd));
      this.burst(b.x, b.y, '#8a8f9c', 6, 140);
      Sound.wall(Math.hypot(b.vx, b.vy));
      return true;
    }
    return false;
  }

  // A floating text (x, y in the arena, size: its height in px). Kept from piling up: the same text again nearby just
  // refreshes the one showing; one that would overlap another is stacked above it; small ones aren't put next to a
  // big core-hit pop-up; and at most TEXTS_MAX show at once (the oldest smaller ones make way).
  text(x, y, str, color, life = 1, size = 22) {
    // (sizes in arena units: the 3D camera looks down at an angle, so the floor's depth is squashed on screen: a
    // text needs nearly twice its height of floor to clear the next one)
    const T = this.texts, w = s => Math.max(30, s.str.length * s.size * 0.62), h = s => s.size * 1.9;
    const same = T.find(t => t.str === str && t.max - t.life < 0.6 && Math.hypot(t.x - x, t.y - y) < 140);
    if (same) { same.life = same.max = Math.max(same.life, life); same.color = color; return; }
    if (size < 28 && this.pops.some(p => p.max - p.t < 1 && Math.hypot(p.x - x, p.y - y) < 170)) return; // (the pop-up says it)
    const t = { x, y, str, color, life, max: life, size };
    for (let k = 0; k < 10; k++) { // stack above whatever it would cover (checking all of them again each time)
      const o = T.find(q => Math.abs(q.x - t.x) < (w(q) + w(t)) / 2 && Math.abs(q.y - t.y) < (h(q) + h(t)) / 2);
      if (!o) break;
      t.y = o.y - (h(o) + h(t)) / 2 - 2;
    }
    if (T.length >= Match.TEXTS_MAX) {
      let drop = -1;
      T.forEach((q, k) => { if (q.size <= size && (drop < 0 || q.life < T[drop].life)) drop = k; });
      if (drop < 0) return; // (everything showing matters more)
      T.splice(drop, 1);
    }
    T.push(t);
  }

  // ---------- drawing ----------

  // layer 'floor': only what lies flat on the floor (the real 3D view textures its floor with this and builds
  // the walls, pillars, sleds, bots and bolts itself, then adds the text and pop-ups with drawOverlay).
  draw(ctx, layer = 'all') {
    const all = layer === 'all';
    ctx.save();
    this.drawArena(ctx);
    this.drawHazards(ctx, all);
    if (all) this.drawPillars(ctx);
    else if (this.vault) this.drawHatch(ctx);
    this.drawLaunches(ctx);
    this.drawThreats(ctx);
    if (all) for (const pu of this.powerups) this.drawPowerup(ctx, pu);
    const lit = this.light();
    if (all && lit < 1) { // Lights Out: the arena goes dark under the bots and bolts
      ctx.fillStyle = `rgba(2,3,10,${0.82 * (1 - lit)})`;
      ctx.fillRect(ARENA.L - 40, ARENA.T - 40, ARENA.S + 80, ARENA.S + 80);
    }
    if (all) for (const p of this.players) this.drawPaddle(ctx, p);
    for (const b of this.balls) {
      if (all) this.drawBall(ctx, b);
      else { this.drawTrail(ctx, b); if (b.held) this.drawHeld(ctx, b); }
    }
    for (const z of this.zaps) { // jagged lightning from a bot to whoever its effect hit
      ctx.globalAlpha = z.life / 0.5;
      ctx.strokeStyle = z.color;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(z.x1, z.y1);
      for (let k = 1; k < 8; k++) {
        const f = k / 8, j = (hash(k + z.x2 + Math.floor(this.time * 20)) - 0.5) * 30;
        ctx.lineTo(z.x1 + (z.x2 - z.x1) * f + j, z.y1 + (z.y2 - z.y1) * f - j);
      }
      ctx.lineTo(z.x2, z.y2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for (const g of this.rings) {
      ctx.globalAlpha = 1 - g.r / g.max;
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2); ctx.stroke();
    }
    if (this.storm && this.storm.flash > 0) { // lightning lights up the whole pit
      ctx.fillStyle = `rgba(230,250,255,${this.storm.flash * 2.5})`;
      ctx.fillRect(ARENA.L, ARENA.T, ARENA.S, ARENA.S);
    }
    if (this.winner) this.drawVictory(ctx, all);
    for (const q of this.particles) {
      ctx.globalAlpha = Math.min(1, q.life / q.max * (q.g ? 3 : 1));
      ctx.fillStyle = q.color;
      if (q.g) { // confetti: a flat strip that flips as it falls
        const hh = q.size * 0.5 * Math.abs(Math.cos(q.spin));
        ctx.fillRect(q.x - q.size / 2, q.y - hh / 2, q.size, hh);
      } else if (q.px) { // an 8-bit pixel: on the grid, fading in steps
        ctx.globalAlpha = Math.ceil(q.life / q.max * 3) / 3;
        ctx.fillRect(Math.round(q.x / q.px) * q.px - q.px / 2, Math.round(q.y / q.px) * q.px - q.px / 2, q.px, q.px);
      } else ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;
    if (all) { this.drawHealthBars(ctx, (x, y) => [x, y]); this.drawPops(ctx, (x, y) => [x, y]); this.drawOverlay(ctx); this.drawTips(ctx, (x, y) => [x, y - 30]); }
    ctx.restore();
    if (all) this.drawCountdown(ctx);
  }

  // Floating text and pop-ups. place maps an arena point to where it shows (the 3D view projects it to the screen).
  // callouts: the pop-up boxes (the 3D view shows those on the bots' pillar displays instead).
  // The goal pop-ups: a big "-1" in the scored-on bot's color that slams in and rises, and who scored under it.
  // (place: arena point and height -> screen point)
  drawPops(ctx, place) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const p of this.pops) {
      const age = p.max - p.t, [x, y] = place(p.x, p.y, 60 + age * 50);
      const s = age < 0.15 ? 0.6 + age / 0.15 * 0.8 : Math.max(1, 1.4 - (age - 0.15) * 2);
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.t * 2.5);
      ctx.translate(x, y - age * 30);
      ctx.scale(s, s);
      ctx.font = '58px Bungee, system-ui, sans-serif';
      ctx.lineWidth = 10; ctx.strokeStyle = '#10142e'; ctx.strokeText(p.str, 0, 0);
      ctx.fillStyle = p.color; ctx.fillText(p.str, 0, 0);
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.lineWidth = 5; ctx.strokeText(p.sub, 0, 42);
      ctx.fillStyle = '#ffffff'; ctx.fillText(p.sub, 0, 42);
      ctx.restore();
    }
  }

  // The hazard explainer tags (see tip): a card standing over the hazard on a short stem, its name in the hazard's
  // colour and a line or two on what it does. It pops in, then fades. (place: arena point and height -> screen point)
  // The test duel's speed readout (left middle): the fastest bolt on the field now, against the cap;
  // the last hit's speed and who made it; the top speed so far; and every goal's speed, per side.
  drawDuel(ctx, flat = false) {
    const D = this.duel;
    if (!D) return;
    const cap = Math.round(this.speedCap()), free = this.balls.filter(b => !b.held && b.scoring === -1);
    const now = Math.round(Math.max(0, ...free.map(b => Math.hypot(b.vx, b.vy)))), who = i => i === 0 ? 'YOU' : i === 2 ? this.players[2].char.name.toUpperCase() : '-';
    const side = i => { const g = D.goals.filter(g => g.by === i); return `${g.length}${g.length ? ` (avg ${Math.round(g.reduce((s, g) => s + g.sp, 0) / g.length)})` : ''}`; };
    const lines = [
      [`BOLT ${now}`, `cap ${cap}  ·  ${Math.round(now / cap * 100)}%`],
      [`last hit ${D.last || 0}${D.lastSmash ? ' SMASH' : ''} by ${who(D.lastBy)}`, `top ${Math.round(D.top)}  ·  hits ${D.hits}`],
      [`core hits by you ${side(0)}`, `by ${who(2).toLowerCase()} ${side(2)}`],
    ];
    // (3D: left middle, where the side wall has no bot in the duel; flat: the left column, under the two bots' cards)
    const w = flat ? 276 : 390, x = flat ? 22 : 16, y = flat ? 530 : H / 2 - 42, small = flat ? 12 : 14, big = flat ? 16 : 20;
    ctx.save();
    ctx.fillStyle = 'rgba(10,14,34,0.82)'; roundRect(ctx, x, y, w, 84, 12); ctx.fill();
    ctx.strokeStyle = now >= cap * 0.95 ? '#ff5d73' : '#4cc9f0'; ctx.lineWidth = 2; ctx.stroke();
    const bar = Math.min(1, now / cap); // how close to the cap
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 12, y + 74, w - 24, 4);
    ctx.fillStyle = bar >= 0.95 ? '#ff5d73' : '#4cc9f0'; ctx.fillRect(x + 12, y + 74, (w - 24) * bar, 4);
    ctx.textBaseline = 'middle';
    lines.forEach(([a, b], k) => {
      ctx.font = k ? `${small}px system-ui, sans-serif` : `bold ${big}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.fillText(a, x + 14, y + 16 + k * 22);
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.textAlign = 'right'; ctx.fillText(b, x + w - 14, y + 16 + k * 22);
    });
    ctx.restore();
  }

  // Several at once (a boss changing course, then docking, before the first card's gone): a card that would cover
  // another moves up above it (below it when there's no room above), and the stems are all drawn under the cards,
  // so a stem passes behind a card that's between it and its hazard. A card never rises under the HUD up top (the
  // vault's keeper bar across the middle, the boss's card top left, the clock): it goes below its spot instead.
  drawTips(ctx, place) {
    const cards = [], w = 248;
    const top = x => this.keeper ? (x + w > W / 2 - 270 && x < W / 2 + 270 ? 90 : 8)
      : this.boss ? (x < 300 ? 74 : 8) : (x + w > W / 2 - 70 && x < W / 2 + 70 ? 76 : 8);
    for (const c of this.tips) {
      const [ax, ay] = place(c.x, c.y, c.h), age = c.max - c.life;
      ctx.font = '14px system-ui, sans-serif';
      const lines = [];
      for (const word of c.info.split(' ')) {
        const next = lines.length ? lines[lines.length - 1] + ' ' + word : word;
        if (!lines.length) lines.push(word);
        else if (ctx.measureText(next).width > w - 28) lines.push(word);
        else lines[lines.length - 1] = next;
      }
      const h = 36 + lines.length * 18, x = clamp(ax - w / 2, -SCREEN.ex + 8, W + SCREEN.ex - w - 8);
      const over = yy => cards.find(o => x < o.x + w + 6 && o.x < x + w + 6 && yy < o.y + o.h + 6 && o.y < yy + h + 6);
      const t0 = top(x);
      let y = ay - 34 - h;
      if (y < t0) y = ay + 34;
      for (let o = over(y), n = 0; o && n < 8; o = over(y), n++) y = o.y - h - 8 >= t0 ? o.y - h - 8 : o.y + o.h + 8;
      cards.push({ c, ax, ay, x, y, h, lines, pop: age < 0.18 ? 0.7 + age / 0.18 * 0.3 : 1, alpha: Math.min(1, c.life * 1.5, age * 6) });
    }
    const show = (k, draw) => { // (each card pops in and fades out around its hazard's spot)
      ctx.save();
      ctx.globalAlpha = k.alpha;
      ctx.translate(k.ax, k.ay); ctx.scale(k.pop, k.pop); ctx.translate(-k.ax, -k.ay);
      draw(k);
      ctx.restore();
    };
    for (const k of cards) show(k, ({ c, ax, ay, y, h }) => { // the stem down (or up) to the hazard
      ctx.strokeStyle = c.color; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(ax, y > ay ? y : y + h); ctx.lineTo(ax, y > ay ? ay + 5 : ay - 5); ctx.stroke();
      ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(ax, ay, 5, 0, Math.PI * 2); ctx.fill();
    });
    for (const k of cards) show(k, ({ c, x, y, h, lines }) => {
      ctx.fillStyle = 'rgba(12,15,35,0.9)';
      roundRect(ctx, x, y, w, h, 10); ctx.fill();
      ctx.strokeStyle = c.color; ctx.lineWidth = 2;
      roundRect(ctx, x, y, w, h, 10); ctx.stroke();
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 16px system-ui, sans-serif'; ctx.fillStyle = c.color;
      ctx.fillText(c.title, x + 14, y + 18);
      ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
      lines.forEach((l, n) => ctx.fillText(l, x + 14, y + 40 + n * 18));
    });
  }

  // Rookie only: bolts heading for a human's goal (arriving within TT seconds, inside the goal mouth) get a ring on
  // the floor under them, a dashed line along the path they'll take (bouncing off the side walls) to where they'll
  // cross your sled's line, and a target there, all in the player's color and brighter the sooner it arrives.
  // (A straight-line guess, redrawn every frame, so it follows curving bolts as they go.)
  drawThreats(ctx) {
    if (this.vault || this.countdown > 0 || this.cine > 0 || this.difficulty !== 0 || this.winner) return;
    const TT = 3, S = ARENA.S, line = CFG.paddleInset;
    for (const p of this.players) {
      if (!p.ctrl || !p.alive || p.ctrl === 'net') continue;
      const s = SIDES[p.i];
      for (const b of this.balls) {
        if (b.held || b.grab || b.scoring !== -1 || b.inWell > 0) continue;
        let [u, d] = toLocal(p.i, b.x, b.y), vu = b.vx * s.tx + b.vy * s.ty;
        const vd = b.vx * s.nx + b.vy * s.ny;
        if (vd >= -1 || d < line) continue;
        const t = (d - line) / -vd;
        if (t > TT) continue;
        // follow it to the sled's line, bouncing off the side walls (at most 3 times)
        const pts = [[u, d]], lo = b.r, hi = S - b.r;
        let left = t;
        for (let k = 0; k < 4 && left > 0; k++) {
          const tw = vu > 0 ? (hi - u) / vu : vu < 0 ? (lo - u) / vu : Infinity;
          const step = Math.min(left, Math.max(0, tw));
          u += vu * step; d += vd * step; left -= step;
          pts.push([u, d]);
          if (left > 0) vu = -vu;
        }
        if (left > 0) continue; // (bouncing about in a corner: no clear guess)
        const hu = u;
        if (hu < CFG.corner || hu > S - CFG.corner) continue;
        const a = clamp(1 - t / TT, 0, 1), pulse = 0.75 + Math.sin(this.time * 14) * 0.25, [hx, hy] = toWorld(p.i, hu, line);
        ctx.save();
        ctx.strokeStyle = p.char.color;
        ctx.globalAlpha = 0.35 + a * 0.65 * pulse;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 9 + (1 - a) * 6, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.3 + a * 0.5;
        ctx.lineWidth = 4;
        ctx.setLineDash([12, 10]);
        ctx.lineDashOffset = -this.time * 60; // (the dashes run toward your goal)
        ctx.beginPath();
        pts.forEach(([pu, pd], k) => { const [x, y] = toWorld(p.i, pu, pd); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.stroke();
        ctx.setLineDash([]);
        // the target where it'll arrive: rings closing in as it gets near, a white dot, and a bar on the goal line
        ctx.globalAlpha = 0.5 + a * 0.5;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(hx, hy, 16 + (1 - a) * 22, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(hx, hy, 8 + (1 - a) * 10, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = p.char.color;
        ctx.fillRect(...localRect(p.i, hu - 24, hu + 24, 0, 7));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(...localRect(p.i, hu - 10, hu + 10, 1, 5));
        ctx.restore();
      }
    }
  }

  // A health bar over every bot still in it, easy to spot: its lives as a bar (green, then yellow, then red as
  // they run out) with the count beside it, flashing white just after it's scored on.
  drawHealthBars(ctx, place) {
    if (this.vault) return; // (the vault runs on time)
    if (this.teams) { // 2v2 shows one shared bar per team up top; in local co-op each player's sled gets a P1 / P2 tag
      if (this.coop) this.drawCoopTags(ctx, place);
      return;
    }
    if (this.coop) this.drawCoopTags(ctx, place, 150); // free for all: each player's tag over their own lives bar
    for (const p of this.players) {
      if (!p.alive || p.sitOut || p.absent || p === this.winner) continue; // (the winner drives off to the middle for the victory)
      const [wx, wy] = toWorld(p.i, p.u, CFG.paddleInset + 30);
      const [x, y] = p === this.fpBar ? [W / 2, H - 34] : place(wx, wy, 115); // (first person: yours sits at the bottom)
      const f = clamp(p.lives / p.maxLives, 0, 1), w = clamp(p.maxLives * 4.2, 86, 150), h = 13, bx = x - w / 2, by = y - h / 2, ah = 5; // (longer with lots of lives: a cell each)
      ctx.fillStyle = 'rgba(10,12,30,0.75)'; roundRect(ctx, bx - 3, by - 3, w + 6, h + ah + 9, 8); ctx.fill();
      // the lives: a battery (its power core, see Render3D.cores) whose cells go out as it drains (see battery)
      ctx.fillStyle = '#d9893a'; roundRect(ctx, bx + w + 2, by + 3, 4, h - 6, 1.5); ctx.fill(); // (the copper + terminal, as on the core)
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5; roundRect(ctx, bx - 1, by - 1, w + 2, h + 2, 3); ctx.stroke();
      ctx.fillStyle = p.lifeFlash > 0 && Math.floor(this.time * 20) % 2 ? '#ffffff' : batteryColor(f);
      const { n, lit } = battery(p), gap = n > 16 ? 1 : 1.5, cw = (w - (n - 1) * gap) / n;
      for (let c = 0; c < lit; c++) { roundRect(ctx, bx + c * (cw + gap), by + 1, cw, h - 2, Math.min(1.5, cw / 2)); ctx.fill(); }
      // the ability's charge, a slim bar under the lives in the ability's color: filling up while it recharges,
      // full and pulsing once it's ready, blinking white while a "next hit" ability waits for its hit
      const ab = p.ability, ready = p.abilityCd <= 0 && !p.armed, af = p.armed || ready ? 1 : clamp(1 - p.abilityCd / ab.cd, 0, 1), ay = by + h + 3;
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; roundRect(ctx, bx, ay, w, ah, 2.5); ctx.fill();
      ctx.save();
      if (ready) { ctx.shadowColor = ab.color; ctx.shadowBlur = 6 + Math.sin(this.time * 6) * 4; }
      ctx.globalAlpha = ready || p.armed ? 1 : 0.55;
      ctx.fillStyle = p.armed && Math.floor(this.time * 6) % 2 ? '#ffffff' : ab.color;
      if (af > 0) { roundRect(ctx, bx, ay, Math.max(ah, w * af), ah, 2.5); ctx.fill(); }
      if (ready) { // (ready: a pulsing white outline, so it can't be mistaken for nearly full)
        ctx.shadowBlur = 0; ctx.globalAlpha = 0.55 + Math.sin(this.time * 6) * 0.45;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; roundRect(ctx, bx - 1, ay - 1, w + 2, ah + 2, 3.5); ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = p.char.color; // whose bar: a dot in the bot's color, and its lives
      ctx.beginPath(); ctx.arc(bx - 14, y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#10142e'; ctx.stroke();
      ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeText(p.lives, bx + w + 8, y + 1);
      ctx.fillStyle = '#ffffff'; ctx.fillText(p.lives, bx + w + 8, y + 1);
    }
  }

  // Local co-op: a tag over each player's sled (P1 gold, P2 cyan, as on the select screen) so both can tell at a
  // glance which sled is theirs, with their ability's charge under it (the lives are the team's, up top).
  // over (a height): free for all, a plain tag above the sled's own lives bar (which has the ability charge)
  drawCoopTags(ctx, place, over = 0) {
    for (const p of this.players) {
      if (!p.alive || !(p.ctrl || p.pn) || p === this.winner) continue; // (the boss test's bot partner: a grey BOT tag; the winner's off to the middle)
      const j = Math.max(0, p.pn - 1), col = p.ctrl ? UI.COOP[j].color : '#9aa3bd';
      const [wx, wy] = toWorld(p.i, p.u, CFG.paddleInset + 30);
      const [x, y] = place(wx, wy, over || 115), label = this.net ? (p.pn ? this.tag(p) : 'BOT') : p.ctrl ? UI.COOP[j].tag : 'BOT';
      ctx.font = `italic 900 ${this.net ? 14 : 17}px system-ui, sans-serif`;
      const w = this.net ? Math.max(54, ctx.measureText(label).width + 18) : 54, h = 24, bx = x - w / 2, by = y - h / 2;
      ctx.fillStyle = '#10142e'; roundRect(ctx, bx - 3, by - 3, w + 6, h + (over ? 6 : 15), 9); ctx.fill();
      ctx.fillStyle = col; roundRect(ctx, bx, by, w, h, 7); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#10142e'; ctx.fillText(label, x, y + 1);
      if (over) continue;
      // the ability: filling while it recharges, pulsing in its color when ready, blinking while armed
      const ab = p.ability, ready = p.abilityCd <= 0 && !p.armed, af = p.armed || ready ? 1 : clamp(1 - p.abilityCd / ab.cd, 0, 1), ay = by + h + 3;
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; roundRect(ctx, bx, ay, w, 6, 3); ctx.fill();
      ctx.save();
      if (ready) { ctx.shadowColor = ab.color; ctx.shadowBlur = 6 + Math.sin(this.time * 6) * 4; }
      ctx.fillStyle = p.armed && Math.floor(this.time * 6) % 2 ? '#ffffff' : ab.color;
      ctx.globalAlpha = ready || p.armed ? 1 : 0.6;
      if (af > 0) { roundRect(ctx, bx, ay, Math.max(6, w * af), 6, 3); ctx.fill(); }
      ctx.restore();
    }
  }

  drawOverlay(ctx, place = (x, y) => [x, y], callouts = true) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const [x, y] = place(t.x, t.y);
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2);
      ctx.save();
      ctx.translate(x, y);
      ctx.font = `bold ${t.size}px system-ui, sans-serif`;
      ctx.lineWidth = 4 + t.size / 12;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(t.str, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (callouts) for (const c of this.callouts) this.drawCallout(ctx, c, place);
  }

  drawCountdown(ctx) {
    if (this.countdown > 0 && !this.cine) {
      const n = Math.ceil(this.countdown);
      const f = this.countdown - Math.floor(this.countdown);
      ctx.font = `bold ${90 + f * 40}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(n > 3 ? 3 : n, ARENA.CX, ARENA.CY);
    }
  }

  drawArena(ctx) {
    const { L, T, S } = ARENA, rim = 16, th = this.theme;
    ctx.fillStyle = th.rim;
    roundRect(ctx, L - rim, T - rim, S + rim * 2, S + rim * 2, 10);
    ctx.fill();
    ctx.fillStyle = this.litFloor && th.litFloor || th.floor;
    ctx.fillRect(L, T, S, S);
    // the theme's detailed floor (js/floors.js); the plain riveted plates below are the fallback
    const art = typeof Floors !== 'undefined' && Floors.get(this.stage ? this.stage.theme : 'yard');
    if (art) { const k = Floors.RES / art.full; ctx.drawImage(art.color, art.pad * k, art.pad * k, S * k, S * k, L, T, S, S); }
    this.drawFloorTheme(ctx);

    // floor: riveted metal plates (the neon arena is just dark glass)
    const plate = S / 4, neon = this.stage && this.stage.neon;
    if (!art) {
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 3;
    for (let g = plate; g < S; g += plate) {
      ctx.beginPath(); ctx.moveTo(L + g, T); ctx.lineTo(L + g, T + S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(L, T + g); ctx.lineTo(L + S, T + g); ctx.stroke();
    }
    ctx.fillStyle = neon ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0.08)';
    for (let gx = 0; gx < 4; gx++) {
      for (let gy = 0; gy < 4; gy++) {
        for (const [ox, oy] of [[12, 12], [plate - 12, 12], [12, plate - 12], [plate - 12, plate - 12]]) {
          ctx.beginPath(); ctx.arc(L + gx * plate + ox, T + gy * plate + oy, 3, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    }
    // center drain grate
    if (!this.boss && !this.belts && !this.centerTaken() && !neon && !(this.stage && /^(ice|space|lava|yard|storm|garden|mirror|scrap|toybox)$/.test(this.stage.theme))) { // (the ice has its emblem; the station deck has none)
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(ARENA.CX, ARENA.CY, 90, 0, Math.PI * 2); ctx.stroke();
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath(); ctx.moveTo(ARENA.CX + k * 22, ARENA.CY - 40); ctx.lineTo(ARENA.CX + k * 22, ARENA.CY + 40); ctx.stroke();
      }
    }

    for (let i = 0; i < 4; i++) {
      const p0 = this.wallOwner(i) || { i, alive: false, absent: true }; // (a wall nobody rides is plain wall)
      // a sled-riding boss guards the top goal itself; on its U-track, the wall it's docked at (the other two are sealed)
      const B = this.boss, sealed = B && B.track && i > 0 && B.dock !== i && B.hp > 0;
      const bw = B && B.p && (B.track ? i === B.dock : i === 2);
      const p = bw ? B.p : sealed ? { i, alive: false } : p0;
      const g0 = CFG.corner, g1 = S - CFG.corner;
      // the solid wall stretches on each side of a goal (dark with a neon edge in the neon arena)
      for (const [u0, u1] of [[0, g0], [g1, S]]) {
        if (!neon) { hazard(ctx, ...localRect(i, u0, u1, -rim, 0)); continue; }
        ctx.fillStyle = th.rim;
        ctx.fillRect(...localRect(i, u0, u1, -rim, 0));
        ctx.fillStyle = th.accent;
        ctx.fillRect(...localRect(i, u0, u1, -2, 1));
      }
      if (p.alive) {
        // open goal: a dark gap in the rim with a glowing line in the owner's color
        ctx.fillStyle = neon ? '#000000' : '#0d1024';
        ctx.fillRect(...localRect(i, g0, g1, -rim, 0));
        // (the 3D view draws its gate instead: an energy field and curtain, see Render3D.makeGate)
        if (!(this.gates3d && this.gates3d[i])) {
          ctx.globalAlpha = (neon ? 0.12 : 0.25) + (p.lifeFlash > 0 ? 0.5 : 0);
          ctx.fillStyle = p.char.color;
          ctx.fillRect(...localRect(i, g0, g1, 0, 40));
          ctx.globalAlpha = 1;
          if (neon) { ctx.save(); ctx.shadowColor = p.char.color; ctx.shadowBlur = 16; }
          ctx.fillRect(...localRect(i, g0, g1, -2, neon ? 4 : 2));
          if (neon) ctx.restore();
        }
        if (p.wormhole) { // Nova's Wormhole: the goal mouth swirls teal while it's open
          const [rx, ry, rw, rh] = localRect(i, g0, g1, -4, 34), t = this.time;
          ctx.save();
          ctx.globalAlpha = 0.35 + Math.sin(t * 8) * 0.15;
          ctx.fillStyle = ABILITIES.wormhole.color;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = '#e6fffa';
          ctx.lineWidth = 3;
          ctx.setLineDash([14, 12]);
          ctx.lineDashOffset = -t * 60;
          ctx.strokeRect(rx + 3, ry + 3, rw - 6, rh - 6);
          ctx.restore();
        }
        if (p.heart) { // Haru's Heart Shield: a pink barrier across the goal, a heart for each block left
          const [rx, ry, rw, rh] = localRect(i, g0, g1, -2, 14), ab = ABILITIES.heart;
          ctx.save();
          ctx.globalAlpha = 0.6 + Math.sin(this.time * 6) * 0.15;
          ctx.fillStyle = ab.color;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.globalAlpha = 1;
          for (let k = 0; k < p.heart.left; k++) {
            const [hx, hy] = toWorld(i, ARENA.S / 2 + (k - (p.heart.left - 1) / 2) * 44, 30);
            heartShape(ctx, hx, hy, 13 + Math.sin(this.time * 6 + k) * 1.5, '#ffffff');
          }
          ctx.restore();
        }
        if (p.tape && p.shield <= 0) { // Patch's Duct Tape: strips of tape across the goal
          ctx.fillStyle = ABILITIES.fix.color;
          ctx.fillRect(...localRect(i, g0, g1, 0, 10));
          ctx.fillStyle = 'rgba(255,255,255,0.4)';
          for (let u = g0 + 20; u < g1; u += 60) ctx.fillRect(...localRect(i, u, u + 22, 2, 8));
        }
        if (p.shield > 0) { // force field / Junk Wall: a thick glowing barrier across the goal
          const c = p.char.ability === 'wall' && p.shield <= ABILITIES.wall.dur ? ABILITIES.wall.color : POWERUPS.shield.color;
          ctx.globalAlpha = 0.75 + Math.sin(this.time * 12) * 0.2;
          ctx.fillStyle = c;
          ctx.fillRect(...localRect(i, g0, g1, 0, 14));
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          for (let u = g0 + 12; u < g1; u += 28) ctx.fillRect(...localRect(i, u, u + 4, 0, 14));
          ctx.globalAlpha = 1;
        }
      } else if (p.absent) { // the vault's empty sides are plain wall
        ctx.fillStyle = th.rim;
        ctx.fillRect(...localRect(i, g0, g1, -rim, 0));
      } else {
        // knocked out: the goal is welded shut with a scrap plate
        ctx.fillStyle = '#6b7189';
        ctx.fillRect(...localRect(i, g0, g1, -rim, 4));
        ctx.fillStyle = '#3b4055';
        for (let u = g0 + 20; u < g1; u += 46) {
          const [bx, by] = toWorld(i, u, -rim / 2 + 2);
          ctx.beginPath(); ctx.arc(bx, by, 3.5, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  // Theme decorations painted on the floor under everything else.
  drawFloorTheme(ctx) {
    const { L, T, S, CX, CY } = ARENA, id = this.stage ? this.stage.theme : 'yard';
    ctx.save();
    ctx.beginPath(); ctx.rect(L, T, S, S); ctx.clip();
    if (id === 'ice') {
      const g = ctx.createLinearGradient(L, T, L + S, T + S);
      g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.06)');
      ctx.fillStyle = g;
      ctx.fillRect(L, T, S, S);
      ctx.strokeStyle = 'rgba(220,245,255,0.16)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 22; k++) { // skate scratches
        const x = L + hash(k) * S, y = T + hash(k + 50) * S, a = hash(k + 99) * 3, l = 40 + hash(k + 7) * 90;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 15, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
      }
    } else if (id === 'lava') { // the Bomb Foundry: pulses of melt running down the casting channels (Floors: lava) to the ring
      const P = [[380, 380], [290, 290], [190, 190], [190, 152], [150, 112], [112, 112], [90, 90]], { CX, CY } = ARENA, at = u => { const f = clamp(u, 0, 0.999) * 6, i = Math.floor(f), k = f - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * k, P[i][1] + (P[i + 1][1] - P[i][1]) * k]; };
      ctx.lineCap = ctx.lineJoin = 'round';
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy], c) => { for (let j = 0; j < 2; j++) {
        const u = (this.time * 0.16 + j * 0.5 + c * 0.13) % 1.15; if (u > 1) continue;
        ctx.globalAlpha = 0.5 * Math.sin(Math.PI * u); ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 5; ctx.beginPath();
        for (let q = 0; q <= 6; q++) { const [x, y] = at(u - 0.12 + q * 0.02); ctx[q ? 'lineTo' : 'moveTo'](CX + sx * x, CY + sy * y); } ctx.stroke();
      } });
      ctx.globalAlpha = 0.12 + 0.06 * Math.sin(this.time * 2.2); ctx.strokeStyle = '#ff8a2c'; ctx.lineWidth = 22; ctx.beginPath(); ctx.arc(CX, CY, 128, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    } else if (id === 'factory') {
      ctx.strokeStyle = 'rgba(242,194,48,0.18)';
      ctx.lineWidth = 4;
      ctx.setLineDash([24, 18]);
      ctx.strokeRect(L + 60, T + 60, S - 120, S - 120);
      ctx.setLineDash([]);
    } else if (id === 'storm') {
      ctx.fillStyle = 'rgba(120,170,220,0.12)';
      for (let k = 0; k < 7; k++) { // puddles
        ctx.beginPath(); ctx.ellipse(L + hash(k + 4) * S, T + hash(k + 40) * S, 30 + hash(k) * 40, 14 + hash(k + 9) * 14, hash(k + 2), 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(190,225,255,0.16)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 40; k++) { // rain falling across the pit
        const x = L + ((hash(k) * S + this.time * 90) % S), y = T + ((hash(k + 70) * S + this.time * 520) % S);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 16); ctx.stroke();
      }
    } else if (id === 'magnet') {
      ctx.strokeStyle = 'rgba(255,93,143,0.12)';
      ctx.lineWidth = 3;
      for (let r = 70; r < 330; r += 52) { ctx.beginPath(); ctx.arc(CX, CY, r, 0, Math.PI * 2); ctx.stroke(); }
    } else if (id === 'plant') { // a deck: the rotor's landing circle and guide stripes out to the vents
      ctx.strokeStyle = 'rgba(255,204,51,0.22)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(CX, CY, 126, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.setLineDash([16, 14]);
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + k * Math.PI / 2;
        ctx.beginPath(); ctx.moveTo(CX + Math.cos(a) * 132, CY + Math.sin(a) * 132); ctx.lineTo(CX + Math.cos(a) * 152, CY + Math.sin(a) * 152); ctx.stroke();
      }
      ctx.setLineDash([]);
    } else if (id === 'king') {
      ctx.fillStyle = 'rgba(180,108,255,0.12)'; // royal carpet running from the throne down to your goal
      ctx.fillRect(CX - 80, T, 160, S);
      ctx.strokeStyle = 'rgba(255,215,0,0.35)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 10]);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(CX + s * 80, T); ctx.lineTo(CX + s * 80, T + S); ctx.stroke(); }
      ctx.setLineDash([]);
    } else if (id === 'gold') {
      const g = ctx.createRadialGradient(CX, CY, 40, CX, CY, S * 0.7);
      g.addColorStop(0, 'rgba(255,215,0,0.16)'); g.addColorStop(1, 'rgba(255,215,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(L, T, S, S);
      for (let k = 0; k < 26; k++) { // scattered coins
        const x = L + 40 + hash(k + 5) * (S - 80), y = T + 40 + hash(k + 55) * (S - 80);
        ctx.globalAlpha = 0.35;
        coinIcon(ctx, x, y, 7 + hash(k + 1) * 4);
      }
      ctx.globalAlpha = 1;
    } else if (id === 'neon') { // lights out: a glowing grid, circuit traces, rings in the middle and a border
      // (Neon World: always in the same colors, NEON.floor, so the bolts never blend into it; dimmed with the lights'
      // power, see SkyNeon). Its glow (canvas blur) is slow to paint, so it's painted into a picture of its own, kept
      // until the power changes, and the floor just copies that in (only the small pulsing ring in the middle is live).
      const ng = this.neonGlow, pulse = 0.75 + Math.sin(this.time * 2) * 0.25;
      const [c1, c2] = NEON.floor, lv = ng ? Math.round(ng.level * 20) / 20 : 1;
      if (lv <= 0.01) { ctx.restore(); return; }
      const tf = ctx.getTransform(), px = Math.min(1024, Math.ceil(S * Math.hypot(tf.a, tf.b))), key = `${c1}|${c2}|${lv}|${px}`;
      const nc = this.neonArt = this.neonArt || { canvas: document.createElement('canvas'), key: '' };
      if (nc.key !== key) {
        nc.key = key;
        if (nc.canvas.width !== px) nc.canvas.width = nc.canvas.height = px;
        const g = nc.canvas.getContext('2d');
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px);
        g.setTransform(px / S, 0, 0, px / S, -L * px / S, -T * px / S);
        this.drawNeonArt(g, c1, c2, lv);
      }
      ctx.drawImage(nc.canvas, L, T, S, S);
      ctx.globalAlpha = lv; ctx.shadowBlur = 10; ctx.shadowColor = ctx.strokeStyle = c1; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(CX, CY, 40 + pulse * 6, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    } else if (id === 'crusher') {
      ctx.globalAlpha = 0.45; // a hazard line marking the crusher's reach
      hazard(ctx, L, T + 150, S, 14);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // The neon arena's floor art (see drawArena): a glowing grid, circuit traces from the corners, rings in the middle
  // and a border, in colors c1 (c2 for the traces), at power lv.
  drawNeonArt(ctx, c1, c2, lv) {
    const { L, T, S, CX, CY } = ARENA;
    {
      ctx.shadowBlur = 10;
      ctx.shadowColor = c1;
      ctx.strokeStyle = c1;
      ctx.globalAlpha = 0.24 * lv;
      ctx.lineWidth = 2;
      for (let g = 80; g < S; g += 80) {
        ctx.beginPath(); ctx.moveTo(L + g, T); ctx.lineTo(L + g, T + S); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(L, T + g); ctx.lineTo(L + S, T + g); ctx.stroke();
      }
      ctx.shadowColor = c2;
      ctx.strokeStyle = c2;
      ctx.lineWidth = 3;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { // circuit traces from the corners toward the middle
        const x0 = CX + sx * 230, y0 = CY + sy * 150;
        ctx.globalAlpha = 0.85 * lv;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(CX + sx * 150, y0); ctx.lineTo(CX + sx * 110, CY + sy * 110); ctx.stroke();
        ctx.beginPath(); ctx.arc(x0, y0, 5, 0, Math.PI * 2); ctx.fillStyle = c2; ctx.fill();
      }
      ctx.globalAlpha = lv;
      ctx.shadowColor = c1;
      ctx.strokeStyle = c1;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(CX, CY, 92, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeRect(L + 10, T + 10, S - 20, S - 20);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }
  }

  // solid: also the things that stand up (debris pods, buoys, cargo pods, printers, the rotor, sky hazards); the 3D
  // view builds those itself.
  drawHazards(ctx, solid = true) {
    const { L, T, S, CX, CY } = ARENA, t = this.time;
    if (this.keeper) this.drawKeeper(ctx, solid);
    const tl = this.tilt, mag = tl ? Math.min(1, Math.hypot(tl.x, tl.y)) : 0;
    if (mag > 0.05) { // the vault floor is tilted: big arrows slide downhill
      ctx.save();
      ctx.beginPath(); ctx.rect(L, T, S, S); ctx.clip();
      ctx.translate(CX, CY);
      ctx.rotate(Math.atan2(tl.y, tl.x));
      ctx.strokeStyle = this.vault ? `rgba(255,215,0,${0.22 * mag})` : `rgba(155,231,255,${0.3 * mag})`;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      for (let x = -480 + (t * 70) % 120; x < 480; x += 120) {
        for (let y = -240; y <= 240; y += 160) {
          ctx.beginPath(); ctx.moveTo(x - 20, y - 34); ctx.lineTo(x + 14, y); ctx.lineTo(x - 20, y + 34); ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (this.belts) {
      const band = 34;
      for (const vertical of [false, true]) {
        ctx.save();
        ctx.translate(CX, CY);
        if (vertical) ctx.rotate(-Math.PI / 2); // the vertical belt runs "up"
        ctx.fillStyle = '#1b1b21';
        ctx.fillRect(-S / 2, -band, S, band * 2);
        ctx.fillStyle = 'rgba(242,194,48,0.6)';
        ctx.fillRect(-S / 2, -band, S, 3);
        ctx.fillRect(-S / 2, band - 3, S, 3);
        ctx.beginPath(); ctx.rect(-S / 2, -band, S, band * 2); ctx.clip();
        // about to flip: the chevrons flash red
        const flipping = this.ev && this.ev.name === 'reverse' && Math.sin(t * 24) > 0;
        ctx.strokeStyle = flipping ? 'rgba(255,51,85,0.6)' : 'rgba(255,255,255,0.13)';
        ctx.lineWidth = 6;
        ctx.scale(this.beltDir, 1); // a flipped belt runs the other way
        const off = (t * 70) % 48;
        for (let x = -S / 2 - 48 + off; x < S / 2 + 48; x += 48) { // chevrons moving with the belt
          ctx.beginPath(); ctx.moveTo(x - 10, -18); ctx.lineTo(x + 6, 0); ctx.lineTo(x - 10, 18); ctx.stroke();
        }
        ctx.restore();
      }
      if (this.crates.length) { // the hatches the crates sink into and rise out of, at both ends of each belt
        const R = FACTORY.reach, s = FACTORY.crate + 4;
        for (const [x, y] of [[CX - R, CY], [CX + R, CY], [CX, CY - R], [CX, CY + R]]) {
          ctx.fillStyle = '#08080c';
          ctx.fillRect(x - s, y - s, s * 2, s * 2);
          ctx.strokeStyle = 'rgba(242,194,48,0.8)';
          ctx.lineWidth = 3;
          ctx.strokeRect(x - s, y - s, s * 2, s * 2);
        }
      }
    }
    for (const pool of this.lava) {
      if (pool.r < 1) continue;
      if (!pool.hot) { // cooling into a dark crust, its cracks fading from orange
        const k = pool.state === 'cooling' ? 1 - pool.t / LAVA.cool : 0;
        ctx.fillStyle = '#2a1a18';
        ctx.beginPath(); ctx.arc(pool.x, pool.y, pool.r * 1.1, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,${90 + k * 100},40,${0.25 + k * 0.6})`; ctx.lineWidth = 2;
        for (let c = 0; c < 6; c++) { const a = c * 1.05 + pool.x; ctx.beginPath(); ctx.moveTo(pool.x, pool.y); ctx.lineTo(pool.x + Math.cos(a) * pool.r, pool.y + Math.sin(a) * pool.r); ctx.stroke(); }
        continue;
      }
      const g = ctx.createRadialGradient(pool.x, pool.y, 4, pool.x, pool.y, pool.r * 1.5);
      g.addColorStop(0, '#ffe066'); g.addColorStop(0.45, '#ff7a2f'); g.addColorStop(0.75, 'rgba(200,40,20,0.8)'); g.addColorStop(1, 'rgba(120,20,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(pool.x, pool.y, pool.r * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,240,180,0.8)';
      for (let k = 0; k < 3; k++) { // bubbles
        const ph = (t * 0.7 + k / 3) % 1, a = k * 2.1 + Math.floor(t * 0.7 + k / 3);
        ctx.globalAlpha = 1 - ph;
        ctx.beginPath(); ctx.arc(pool.x + Math.cos(a) * pool.r * 0.5, pool.y + Math.sin(a) * pool.r * 0.5, 2 + ph * 5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (this.ev && this.ev.name === 'erupt' && this.ev.pool === pool) { // about to erupt: a pulsing warning ring
        ctx.strokeStyle = `rgba(255,122,47,${0.5 + Math.sin(t * 22) * 0.4})`;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(pool.x, pool.y, 170, 0, Math.PI * 2); ctx.stroke();
      }
    }
    const tw = this.twister, from = this.ev && this.ev.name === 'twister' ? this.ev.from : null;
    if (from) { // where the twister is about to come in
      ctx.strokeStyle = `rgba(232,251,255,${0.4 + Math.sin(t * 20) * 0.35})`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(from.x, from.y, 60, 0, Math.PI * 2); ctx.stroke();
    }
    if (tw) { // a twister: a dark swirl spinning on the floor
      const g = ctx.createRadialGradient(tw.x, tw.y, 5, tw.x, tw.y, tw.r);
      g.addColorStop(0, 'rgba(40,50,70,0.55)'); g.addColorStop(1, 'rgba(40,50,70,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(tw.x, tw.y, tw.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(232,251,255,0.55)';
      ctx.lineWidth = 3;
      for (let k = 0; k < 4; k++) {
        const r = tw.r * (0.3 + k * 0.18), a = tw.a * (1.4 - k * 0.2) + k * 1.7;
        ctx.beginPath(); ctx.arc(tw.x, tw.y, r, a, a + 2.2); ctx.stroke();
      }
    }
    for (const dr of this.drops) { // a shadow grows where junk is about to land
      const k = 1 - dr.t / 1.1;
      ctx.fillStyle = `rgba(0,0,0,${0.15 + k * 0.35})`;
      ctx.beginPath(); ctx.ellipse(dr.x, dr.y + 6, 30 * (0.4 + k * 0.6), 18 * (0.4 + k * 0.6), 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(255,51,85,${0.4 + Math.sin(t * 20) * 0.3})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    for (const bl of solid ? this.blocks : []) { // a debris pod a boss dropped
      if (bl.life < 1.5 && Math.floor(bl.life * 8) % 2 === 0) continue; // blinks before crumbling
      const s = bl.s;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(bl.x - s + 5, bl.y - s + 7, s * 2, s * 2);
      ctx.fillStyle = '#3a4054';
      roundRect(ctx, bl.x - s, bl.y - s, s * 2, s * 2, 8); ctx.fill();
      ctx.strokeStyle = '#ff3355';
      ctx.lineWidth = 3;
      roundRect(ctx, bl.x - s + 4, bl.y - s + 4, s * 2 - 8, s * 2 - 8, 6); ctx.stroke();
      ctx.fillStyle = '#ff3355';
      ctx.beginPath(); ctx.arc(bl.x, bl.y, 4, 0, Math.PI * 2); ctx.fill();
    }
    const beacon = !!(this.stage && this.stage.blackout);
    for (const bp of solid ? this.bumpers : []) { // hover buoys (beacon pylons on Lights Out)
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.arc(bp.x + 4, bp.y + 6, bp.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = bp.flash > 0 ? '#c9d4e3' : '#5d6680';
      ctx.beginPath();
      if (beacon) for (let k = 0; k < 6; k++) ctx.lineTo(bp.x + Math.cos(k * Math.PI / 3) * bp.r, bp.y + Math.sin(k * Math.PI / 3) * bp.r);
      else ctx.arc(bp.x, bp.y, bp.r, 0, Math.PI * 2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = beacon ? '#ffe9a0' : this.theme.accent;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = beacon ? (this.light() < 0.5 ? '#fff4c8' : '#4a4636') : '#3a4054';
      ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r * 0.4, 0, Math.PI * 2); ctx.fill();
    }
    for (const c of solid ? this.crates : []) { // a white cargo pod riding the belt (shrinking into its hatch)
      if (c.scale <= 0) continue;
      const s = c.s * c.scale;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(c.x - s + 4, c.y - s + 6, s * 2, s * 2);
      ctx.fillStyle = '#dfe4ee';
      roundRect(ctx, c.x - s, c.y - s, s * 2, s * 2, s * 0.4); ctx.fill();
      if (s > 8) { // (its glowing seam, until it's almost down its hatch)
        ctx.strokeStyle = '#78e6ff';
        ctx.lineWidth = 3;
        roundRect(ctx, c.x - s + 4, c.y - s + 4, s * 2 - 8, s * 2 - 8, (s - 4) * 0.3); ctx.stroke();
      }
      ctx.fillStyle = '#ffcc33';
      ctx.beginPath(); ctx.arc(c.x, c.y, 3, 0, Math.PI * 2); ctx.fill();
    }
    const rushing = this.ev && this.ev.name === 'rush';
    for (const h of solid ? this.hoppers : []) { // a bolt printer: a hex base and an emitter that glows before it fires
      const glow = h.warn > 0 || rushing ? 0.5 + Math.sin(t * 18) * 0.5 : h.flash > 0 ? 1 : 0;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.arc(h.x + 4, h.y + 6, h.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a4054';
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(h.x + Math.cos(k * Math.PI / 3) * h.r, h.y + Math.sin(k * Math.PI / 3) * h.r);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffa94d';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = glow ? `rgba(255,169,77,${0.35 + glow * 0.65})` : '#1b1b21';
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
    const arm = this.arm;
    if (arm) { // the rotor: two white blades with lit tips on a turbine hub (only its swept circle on the 3D floor)
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(arm.a);
      const len = Math.max(arm.th, arm.len * arm.ext);
      if (solid) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(-len + 5, -arm.th + 7, len * 2, arm.th * 2);
        ctx.fillStyle = '#dfe4ee';
        roundRect(ctx, -len, -arm.th, len * 2, arm.th * 2, arm.th); ctx.fill();
        if (arm.ext > 0.3) { ctx.fillStyle = '#ff3355'; ctx.fillRect(len - 12, -arm.th, 10, arm.th * 2); ctx.fillStyle = '#7CFC9A'; ctx.fillRect(-len + 2, -arm.th, 10, arm.th * 2); }
        ctx.fillStyle = '#3a4054';
        ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffcc33';
        ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      } else { // the swept circle, faintly (flashing while it's about to unfold)
        const warn = arm.state === 'unfold' || (arm.state === 'folded' && arm.t < 1.2);
        ctx.strokeStyle = warn ? `rgba(255,204,51,${0.5 + Math.sin(this.time * 24) * 0.4})` : arm.ext > 0 ? 'rgba(255,204,51,0.12)' : 'rgba(255,204,51,0)';
        ctx.lineWidth = warn ? 5 : 3;
        ctx.setLineDash([10, 12]);
        ctx.beginPath(); ctx.arc(0, 0, arm.len + arm.th, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
    const s = this.storm;
    if (s) {
      { // the storm cloud's shadow on the floor (darker, with a crackle, while it's about to strike)
        const c = s.cloud, charging = s.strikes.some(z => z.t > 0), g = ctx.createRadialGradient(c.x, c.y, 10, c.x, c.y, 140);
        g.addColorStop(0, `rgba(6,8,20,${charging ? 0.6 + Math.sin(this.time * 20) * 0.08 : 0.42})`); g.addColorStop(1, 'rgba(10,14,30,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(c.x, c.y, 150, 120, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (s.gust > 0) { // wind streaks blowing across the pit
        const ramp = Math.min(1, (3.2 - s.gust) / 0.6, s.gust / 0.4), ca = Math.cos(s.wind), sa = Math.sin(s.wind);
        ctx.strokeStyle = `rgba(220,245,255,${0.5 * ramp})`;
        ctx.lineWidth = 4;
        ctx.save();
        ctx.beginPath(); ctx.rect(L, T, S, S); ctx.clip();
        for (let k = 0; k < 18; k++) {
          const along = ((hash(k) * 900 + t * 520) % 900) - 450, across = (hash(k + 30) - 0.5) * 640;
          const x = CX + ca * along - sa * across, y = CY + sa * along + ca * across;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - ca * 60, y - sa * 60); ctx.stroke();
        }
        ctx.restore();
      }
      for (const z of s.strikes) {
        if (z.t > 0) { // warning: a ring closing in on the spot
          const k = z.t / 1.3;
          ctx.fillStyle = `rgba(155,231,255,${0.08 + (1 - k) * 0.15})`;
          ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = `rgba(155,231,255,${0.5 + Math.sin(t * 22) * 0.3})`;
          ctx.lineWidth = 3;
          ctx.setLineDash([10, 8]);
          ctx.beginPath(); ctx.arc(z.x, z.y, z.r * (0.4 + k * 0.6), 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        } else { // the strike: a jagged bolt from the sky and a scorch mark
          ctx.globalAlpha = 1 + z.t / 0.4;
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.beginPath(); ctx.arc(z.x, z.y, z.r * 0.6, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#e8fbff';
          ctx.lineWidth = 5;
          ctx.beginPath();
          let x = z.x, y = T - 20;
          ctx.moveTo(x, y);
          for (let k = 1; k <= 6; k++) { y = T - 20 + (z.y - T + 20) * k / 6; x = z.x + (k < 6 ? (hash(z.x + k) - 0.5) * 50 : 0); ctx.lineTo(x, y); }
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    for (const h of this.sky) h.draw(ctx, solid);
    if (this.boss) this.boss.draw(ctx, solid);
  }

  // The rounded corner pillars. Elsewhere each has a bolt chute facing the middle; in the vault each has a
  // hole there instead, with a sign on top counting the bolts it still needs.
  drawPillars(ctx) {
    const R = CFG.pillar, th = this.theme, t = this.time, neon = this.stage && this.stage.neon;
    for (const pl of this.pillars) {
      ctx.save();
      ctx.beginPath(); ctx.rect(ARENA.L, ARENA.T, ARENA.S, ARENA.S); ctx.clip();
      if (neon) { // pitch black, outlined by its glowing band and an LED ring
        ctx.fillStyle = '#000000';
        ctx.beginPath(); ctx.arc(pl.x, pl.y, R, 0, Math.PI * 2); ctx.fill();
        ctx.shadowColor = th.accent; ctx.shadowBlur = 12;
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(t * 2 + pl.sx + pl.sy * 2));
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(pl.x, pl.y, R - 12, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; // shadow on the floor
        ctx.beginPath(); ctx.arc(pl.x + 4, pl.y + 8, R + 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3d4256'; // steel, so it stands out from any floor
        ctx.beginPath(); ctx.arc(pl.x, pl.y, R, 0, Math.PI * 2); ctx.fill();
        const g = ctx.createRadialGradient(pl.x, pl.y, R * 0.2, pl.x, pl.y, R);
        g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = th.accent; // a band in the arena's color around its base
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)'; // the cap's rim
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(pl.x, pl.y, R - 10, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }

      const [mx, my] = this.mouth(pl);
      if (this.vault) {
        const open = pl.need > 0;
        ctx.save();
        if (open) { ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 14 + Math.sin(t * 6) * 8; }
        ctx.fillStyle = open ? '#0b0d16' : '#6b7189';
        ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = open ? '#ffd700' : '#3b4055';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.stroke();
        if (pl.flash > 0) {
          ctx.fillStyle = `rgba(255,240,160,${pl.flash * 1.6})`;
          ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.fill();
        }
        // the sign on top of the pillar: bolts still needed, or a tick while the hole refills
        const [sx, sy] = this.mouth(pl, -12), pop = 1 + pl.flash * 0.6; // over the arena's corner
        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(pop, pop);
        ctx.fillStyle = '#10142e';
        roundRect(ctx, -25, -22, 50, 44, 9); ctx.fill();
        ctx.strokeStyle = open ? '#ffd700' : '#7CFC9A';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = open ? '#ffd700' : '#7CFC9A';
        ctx.font = 'bold 28px system-ui, sans-serif';
        ctx.fillText(open ? pl.need : '✓', 0, -2);
        ctx.font = 'bold 9px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(open ? 'BOLTS' : 'CLEARED', 0, 15);
        ctx.restore();
        continue;
      }
      if (!this.chutes.length) continue;
      const lit = this.pending.some(q => q.chute === pl);
      ctx.save();
      if (lit || pl.flash > 0) { ctx.shadowColor = th.accent; ctx.shadowBlur = 22; }
      ctx.fillStyle = '#3b4055';
      ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#0b0d16';
      ctx.beginPath(); ctx.arc(mx, my, 13, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = lit ? th.accent : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.stroke();
      if (pl.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${pl.flash * 2})`;
        ctx.beginPath(); ctx.arc(mx, my, 13, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (this.vault) this.drawHatch(ctx);
  }

  // The hatch in the middle of the vault that its bolts come out of.
  drawHatch(ctx) {
    const { CX, CY } = ARENA, lit = this.pending.length > 0;
    ctx.save();
    if (lit) { ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 24; }
    ctx.fillStyle = '#4a3c1c';
    ctx.beginPath(); ctx.arc(CX, CY, 32, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#0b0d16';
    ctx.beginPath(); ctx.arc(CX, CY, 20, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = lit ? '#ffd700' : '#8a6d2a';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(CX, CY, 32, 0, Math.PI * 2); ctx.stroke();
  }

  // A bolt about to launch: its chute (or the boss's cannon) glows and a dashed line shows where it's headed.
  drawLaunches(ctx) {
    for (const q of this.pending) {
      if (q.side !== undefined && !(this.boss && this.boss.hp > 0)) continue;
      const [x, y, dx, dy] = this.launchPoint(q), k = 1 - q.t / q.max, color = this.boss ? this.boss.def.color : this.theme.accent;
      ctx.save();
      ctx.fillStyle = color;
      if (this.difficulty === 0) { // (the path it'll take: Rookie only, like the bolt guide)
        ctx.globalAlpha = 0.35 + 0.35 * Math.abs(Math.sin(this.time * 12));
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 10]);
        ctx.lineDashOffset = -this.time * 60;
        const len = 60 + k * 120;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * len, y + dy * len); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.9;
        const ax = x + dx * (len + 12), ay = y + dy * (len + 12); // arrowhead
        ctx.beginPath(); ctx.moveTo(ax + dx * 12, ay + dy * 12); ctx.lineTo(ax - dy * 9, ay + dx * 9); ctx.lineTo(ax + dy * 9, ay - dx * 9); ctx.fill();
      }
      ctx.globalAlpha = k;
      ctx.beginPath(); ctx.arc(x, y, 6 + k * 8, 0, Math.PI * 2); ctx.fill(); // the bolt showing in the mouth
      ctx.restore();
    }
  }

  // Pop-up by the sled: icon, name, and what it does.
  drawCallout(ctx, c, place = (x, y) => [x, y]) {
    const p = c.p, [x, y] = place(...toWorld(p.i, clamp(p.u, 170, ARENA.S - 170), p.i === 0 ? 100 : 160));
    const age = c.max - c.life, pop = 1 + Math.max(0, 0.15 - age) * 3;
    ctx.save();
    ctx.globalAlpha = Math.min(1, c.life * 2.5);
    ctx.translate(x, y);
    ctx.scale(pop, pop);
    ctx.font = 'bold 19px system-ui, sans-serif';
    const w = Math.max(ctx.measureText(c.title).width, (ctx.font = '14px system-ui, sans-serif', ctx.measureText(c.info).width)) + 74;
    ctx.fillStyle = 'rgba(12,15,35,0.88)';
    roundRect(ctx, -w / 2, -26, w, 52, 14); ctx.fill();
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 3;
    ctx.stroke();
    if (c.kind === 'power') drawPowerIcon(ctx, c.key, -w / 2 + 28, 0, 12);
    else drawAbilityBadge(ctx, c.key, -w / 2 + 28, 0, 15);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillStyle = c.color;
    ctx.fillText(c.title, -w / 2 + 54, -9);
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(c.info, -w / 2 + 54, 12);
    // who it was: a little name tab on top of the box
    const who = this.tag(p);
    ctx.font = 'bold 12px system-ui, sans-serif';
    const tw = ctx.measureText(who).width + 16;
    ctx.fillStyle = p.char.color;
    roundRect(ctx, -w / 2 + 14, -38, tw, 16, 6); ctx.fill();
    ctx.fillStyle = '#10142e';
    ctx.fillText(who, -w / 2 + 22, -29);
    ctx.restore();
  }

  drawPaddle(ctx, p) {
    if (!p.alive || p === this.winner) return; // the winner is drawn by drawVictory
    const len = this.paddleLen(p), half = CFG.paddleThick / 2;
    const vertical = p.i === 1 || p.i === 3, pr = this.pushRadius(p);
    const tr = p.turret;
    if (tr) { // Rusty's Scrap Turret: a little rusty block with a dome, just in front of the goal line
      const ab = ABILITIES.turret, [tx, ty] = toWorld(p.i, tr.u, 8);
      ctx.fillStyle = tr.flash > 0 ? '#ffffff' : '#5b4636';
      roundRect(ctx, ...localRect(p.i, tr.u - ab.w / 2, tr.u + ab.w / 2, 0, 16), 5); ctx.fill();
      ctx.strokeStyle = ab.color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = ab.color;
      ctx.beginPath(); ctx.arc(tx, ty, 7, 0, Math.PI * 2); ctx.fill();
    }
    if (this.teams) { // 2v2: a glowing bar in the team's color behind the sled
      ctx.fillStyle = TEAMS[p.team].color;
      ctx.globalAlpha = 0.75;
      roundRect(ctx, ...localRect(p.i, p.u - len / 2 - 6, p.u + len / 2 + 6, CFG.paddleInset - half - 9, CFG.paddleInset - half - 3), 3);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // each sled: the curved bumper on its front (what bolts bounce off), the sled body behind it, and its push wave.
    // A Mirror Sled hologram is drawn see-through on the other half of the goal.
    for (const c of this.sledCenters(p)) {
      const holo = c !== p.u, A = this.sledArc(p, c), arc = [];
      ctx.globalAlpha = holo ? 0.45 + Math.sin(this.time * 20) * 0.08 : 1;
      for (let k = 0; k <= 16; k++) {
        const o = (k / 16 - 0.5) * len;
        arc.push(toWorld(p.i, c + o, A.cd + Math.sqrt(A.R * A.R - o * o)));
      }
      ctx.beginPath(); // the steel nose
      arc.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = holo ? ABILITIES.mirror.color : '#4f566b';
      ctx.fill();
      if (!holo) { // a chevron pointing forward, in the bot's color
        const f = (u, d) => toWorld(p.i, c + u, CFG.paddleInset + half + d), k = len / CFG.paddleLen, tip = A.h * 0.55;
        ctx.fillStyle = p.char.color;
        ctx.beginPath();
        for (const [u, d] of [[0, tip], [14 * k, tip - 10], [14 * k, tip - 15], [0, tip - 6], [-14 * k, tip - 15], [-14 * k, tip - 10]]) ctx.lineTo(...f(u, d));
        ctx.closePath();
        ctx.fill();
      }
      ctx.beginPath(); // the bumper: a thick band along the curve, lighter along its top
      arc.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.lineCap = 'round';
      ctx.strokeStyle = holo ? '#ffffff' : p.char.color;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineCap = 'butt';
      drawSled(ctx, ...toWorld(p.i, c, CFG.paddleInset), len, CFG.paddleThick, holo ? ABILITIES.mirror.color : p.char.color,
        vertical, p.boostT > 0, this.time + p.i);
      if (pr) { // the push wave: a bright arc sweeping out in front
        const [ox, oy] = toWorld(p.i, A.cu, A.cd), s = SIDES[p.i], a0 = Math.atan2(s.ny, s.nx), sw = 0.5 + 0.5 * (A.len / 2) / pr;
        ctx.globalAlpha *= p.pushT / CFG.pushTime;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(ox, oy, pr, a0 - sw, a0 + sw); ctx.stroke();
        ctx.strokeStyle = p.char.color;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(ox, oy, pr - 7, a0 - sw, a0 + sw); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const [x, y, w, h] = localRect(p.i, p.u - len / 2, p.u + len / 2, CFG.paddleInset - half, CFG.paddleInset + half);
    if (p.freeze > 0 || p.stun > 0) { ctx.fillStyle = 'rgba(160,230,255,0.55)'; roundRect(ctx, x, y, w, h, half); ctx.fill(); }
    if (p.stun > 0) { // stunned (Static Shot, Wrecking Ball): crackling sparks, it can't move
      ctx.strokeStyle = '#9ff3ff';
      ctx.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const sx = x + Math.random() * w, sy = y + Math.random() * h;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + rand(-12, 12), sy + rand(-12, 12)); ctx.lineTo(sx + rand(-14, 14), sy + rand(-14, 14)); ctx.stroke();
      }
    }
    if (p.hitFlash > 0) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; roundRect(ctx, x, y, w, h, half); ctx.fill(); }
    for (const [key, on] of [['grow', p.grow > 0], ['shrink', p.shrink > 0]]) { // bigger / shrunk: colored outline
      if (!on) continue;
      ctx.strokeStyle = POWERUPS[key].color;
      ctx.globalAlpha = 0.6 + Math.sin(this.time * 8) * 0.3;
      ctx.lineWidth = 3;
      roundRect(ctx, x - 9, y - 9, w + 18, h + 18, half + 9); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (p.magnet > 0) { // magnet active: pink pulse along the sled
      ctx.strokeStyle = `rgba(244,114,182,${0.5 + Math.sin(this.time * 10) * 0.3})`;
      ctx.lineWidth = 3;
      roundRect(ctx, x - 6, y - 6, w + 12, h + 12, half + 6); ctx.stroke();
    }
    if (p.armed || p.goldT > 0) { // a "next hit" ability primed, or Gold Rush on: the sled glows
      ctx.strokeStyle = p.ability.color;
      ctx.globalAlpha = 0.6 + Math.sin(this.time * 14) * 0.3;
      ctx.lineWidth = 4;
      roundRect(ctx, x - 3, y - 3, w + 6, h + 6, half + 3); ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // the bot riding the sled, sitting slightly toward its own goal, watching its bolt (see updateLook)
    const [bx, by] = toWorld(p.i, p.u, CFG.paddleInset - 7);
    const bob = Math.sin(this.time * 6 + p.i) * 1.2;
    drawBot(ctx, bx, by + bob, 16, p.freeze > 0 || p.stun > 0 ? '#a8d8ea' : p.char.color, p.lookX, p.lookY, p.char.id);
  }

  // The direction a caught bolt will fire when it's released: set by where it sits on the sled, the same
  // way a normal hit is aimed (see paddleHit).
  heldAim(b) {
    const p = this.players[b.held.p], s = SIDES[p.i];
    // fired straight at the curve, it reflects off it at twice the curve's slope there
    const ang = clamp(2 * Math.asin(clamp(b.held.off / this.sledArc(p).R, -1, 1)), -1.15, 1.15);
    const vd = Math.cos(ang), vu = Math.sin(ang);
    return [s.nx * vd + s.tx * vu, s.ny * vd + s.ty * vu];
  }

  // A caught bolt: a magnetic glow with a ring counting down to its automatic release, and a dashed arrow
  // (like a chute's) showing where it will fire.
  drawHeld(ctx, b) {
    const p = this.players[b.held.p], f = clamp(p.magnet / (p.magnetMax || POWERUPS.magnet.dur), 0, 1); // (the ring: the magnet's time left)
    const c = POWERUPS.magnet.color, [dx, dy] = this.heldAim(b);
    ctx.save();
    ctx.globalAlpha = 0.25 + Math.sin(this.time * 20) * 0.1;
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 7, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
    if (this.difficulty !== 0) { ctx.restore(); return; } // (where it'll fire: Rookie only, like the bolt guide)
    const x0 = b.x + dx * 22, y0 = b.y + dy * 22, len = 150;
    ctx.globalAlpha = 0.55 + 0.35 * Math.abs(Math.sin(this.time * 10));
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 10]);
    ctx.lineDashOffset = -this.time * 60;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + dx * len, y0 + dy * len); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = c;
    const ax = x0 + dx * (len + 12), ay = y0 + dy * (len + 12);
    ctx.beginPath(); ctx.moveTo(ax + dx * 14, ay + dy * 14); ctx.lineTo(ax - dy * 10, ay + dx * 10); ctx.lineTo(ax + dy * 10, ay - dx * 10); ctx.fill();
    ctx.restore();
  }

  // The fading trail behind a bolt.
  drawTrail(ctx, b) {
    for (let k = 0; k < b.trail.length; k += 2) {
      const f = k / b.trail.length;
      ctx.globalAlpha = f * 0.35;
      const kind = boltKind(b);
      ctx.fillStyle = kind ? BOLT_DANGER[kind] : this.boltTrail(b); // (the color language: red-hot, ice blue, violet)
      ctx.beginPath(); ctx.arc(b.trail[k], b.trail[k + 1], b.r * (0.4 + f * 0.6), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawBall(ctx, b) {
    if (b.inWell > 0) return; // (inside the Gravity Well)
    if (b.held) this.drawHeld(ctx, b);
    this.drawTrail(ctx, b);
    const kind = boltKind(b), glowCol = { danger: 'rgba(255,59,47,0.42)', stun: 'rgba(76,201,240,0.35)', tricky: 'rgba(180,108,255,0.35)' };
    ctx.fillStyle = kind ? glowCol[kind] : 'rgba(125,249,255,0.18)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (kind ? 2 : 1.6), 0, Math.PI * 2); ctx.fill();
    // an Overclocked bolt always shows as the orange nut, so the danger reads whatever the skin
    if (b.heavy > 0) { // Wrecking Ball: a big dark iron ball
      ctx.fillStyle = '#2a2d3a';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = BOLT_DANGER.danger; // (red-hot: it costs 2 lives)
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.3, 0, Math.PI * 2); ctx.fill();
    } else if (b.fire || b.wreck) drawNut(ctx, b.x, b.y, b.r + 1, b.rot, '#ff6a50'); // (red-hot: costs 2 lives)
    else if (b.frost > 0 || b.frozenT > 0) drawNut(ctx, b.x, b.y, b.r + 1, b.rot, '#bfeeff'); // (ice blue: frosted, or held still by Rewind)
    else {
      if (b.glitch > 0 && Math.random() < 0.3) ctx.globalAlpha = 0.35; // flickers before it jumps
      drawBolt(ctx, this.boltSkin(b), b.x, b.y, b.r + 1, b.rot);
      ctx.globalAlpha = 1;
    }
    if (b.charged || b.volt) { // Lightning Shot: crackling sparks around it
      ctx.strokeStyle = BOLT_DANGER.stun;
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const a = rand(0, Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r);
        ctx.lineTo(b.x + Math.cos(a + 0.3) * (b.r + 7), b.y + Math.sin(a + 0.3) * (b.r + 7));
        ctx.lineTo(b.x + Math.cos(a - 0.1) * (b.r + 13), b.y + Math.sin(a - 0.1) * (b.r + 13));
        ctx.stroke();
      }
    }
    if (b.carry) { // carrying a cube: a ring in its color, pulsing, round the owner's ring
      ctx.save(); ctx.globalAlpha = 0.6 + 0.4 * Math.sin(this.time * 10);
      ctx.strokeStyle = POWERUPS[b.carry].color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 7, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (b.owner >= 0) {
      ctx.strokeStyle = this.players[b.owner].char.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 2, 0, Math.PI * 2); ctx.stroke();
    }
    if (b.slowT > 0 || b.curve) { // slowed by Time Brake (clock ring) or bending from a Curve Ball (spinning arcs)
      const r = b.r + 8;
      ctx.strokeStyle = BOLT_DANGER[b.curve ? 'tricky' : 'stun']; // (violet: a tricky path; ice blue: slowed)
      ctx.lineWidth = 3;
      ctx.globalAlpha = b.curve ? 1 : Math.min(1, b.slowT * 2);
      if (b.curve) {
        const a = this.time * 14 * Math.sign(b.curve.w);
        for (const o of [0, Math.PI]) { ctx.beginPath(); ctx.arc(b.x, b.y, r, a + o, a + o + 1.6); ctx.stroke(); }
      } else {
        ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.stroke();
        const a = this.time * 3;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  drawPowerup(ctx, pu) {
    const def = POWERUPS[pu.type];
    if (pu.life < 2 && Math.floor(pu.life * 8) % 2 === 0) return; // blink before vanishing
    // a glowing supply crate that bobs and sways, with the power-up's icon inside
    const r = CFG.powerupRadius * Math.min(1, pu.t * 4);
    const y = pu.y + Math.sin(pu.t * 4) * 3;
    ctx.globalAlpha = 0.25 + Math.sin(pu.t * 6) * 0.08;
    ctx.fillStyle = def.color;
    ctx.beginPath(); ctx.arc(pu.x, y, r * 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(pu.x, y);
    ctx.rotate(Math.sin(pu.t * 2) * 0.15);
    ctx.fillStyle = '#1c2133';
    roundRect(ctx, -r * 1.1, -r * 1.1, r * 2.2, r * 2.2, r * 0.45);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = def.color;
    ctx.stroke();
    drawPowerIcon(ctx, pu.type, 0, 0, r * 0.95);
    ctx.restore();
    // its name underneath, so you know what you're aiming at
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(def.label.toUpperCase(), pu.x, y + r * 1.1 + 14);
    ctx.fillStyle = def.color;
    ctx.fillText(def.label.toUpperCase(), pu.x, y + r * 1.1 + 14);
    ctx.font = 'bold 11px system-ui, sans-serif'; // ...and what it does
    ctx.lineWidth = 3;
    ctx.strokeText(def.info, pu.x, y + r * 1.1 + 30);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(def.info, pu.x, y + r * 1.1 + 30);
  }
}
