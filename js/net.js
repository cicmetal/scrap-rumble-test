// Online play: 2 to 4 players over the internet, with no server of ours.
//
// Players connect straight to each other (WebRTC) through Poki's free networking library (netlib: it hosts the room
// codes, the public list, and the relay for players whose routers block a direct line). It's only downloaded when
// somebody opens the online screen.
//
// The host's game is the real match. Twenty times a second it sends everyone what changed in it (NetSync). A guest runs
// the same match as a "puppet": it takes the host's state, then plays its own inputs the host hasn't seen yet on top
// (rebase), so its own sled answers at once and bolts are shown where they'll be when its input gets there. Whatever
// counts (goals, lives, knockouts, the winner) only ever comes from the host.
//
// Nobody leaving ends the game. The players are all linked to each other, and every guest has the whole match, so when
// the host drops out the next player in line carries on with it as the new host (hostLost, takeOver) and a bot takes the old
// host's sled. Anybody who dropped out gets their own sled back when they return: the browser remembers the room and a
// secret key to the seat (seat, claim).
//
// The screens are in online.js. The rules and the arenas are Versus's.

const NET = {
  game: '89e5b616-af1f-49d5-9ed2-2069447e7ddb', // our id on Poki's network (any fixed id; players only meet inside it)
  v: 10, // bump whenever the match or these messages change: only the same version can play together
  lib: 'lib/netlib.js', // (@poki/netlib 0.0.21, dist/legacy.js)
  max: 4,
  every: 1 / 20,   // seconds between the host's updates
  replay: 15,      // the most frames a guest plays ahead of the host's last update (a quarter second)
  away: 3,         // seconds without a word from a guest before a bot steers its sled for it
  lost: 6,         // seconds without a word from the host before the guests see about a new one
  back: 30,        // the longest somebody who lost the connection keeps trying to get back in, in seconds
  seat: 600,       // how long the browser remembers your seat, in seconds
  loadMax: 25,     // the longest the host waits for everyone's arena to load
};
// Players get a made-up name (no typing: nothing to moderate). Saved as Save.data.netName: [first, second, number].
const NET_NAMES = [
  ['Turbo', 'Rusty', 'Mighty', 'Lucky', 'Speedy', 'Shiny', 'Sneaky', 'Bouncy', 'Cosmic', 'Electric', 'Golden', 'Jolly', 'Wild', 'Brave', 'Dizzy', 'Super'],
  ['Bolt', 'Gear', 'Spanner', 'Sprocket', 'Piston', 'Magnet', 'Rivet', 'Spring', 'Cog', 'Rocket', 'Sled', 'Toaster', 'Hammer', 'Battery', 'Wrench', 'Bumper'],
];

addEventListener('offline', () => { Net.cutAt = performance.now(); });
// The page is closing: off the network in one go. (Left to itself it sees the others vanish one by one, and a host would still
// be telling the last one that the rest have left.)
addEventListener('pagehide', () => { if (Net.net) { if (Net.phase === 'lobby') Net.keepSeat(); Net.close(); } });

// ---------- the match as plain data ----------

const NetSync = {
  // what isn't sent: fixed for the whole match, each screen's own effects, and the bots' thoughts (only the host thinks)
  ROOT: new Set(['stage', 'stageNo', 'theme', 'level', 'skin', 'teams', 'party', 'riders', 'chutes', 'events', 'net', 'puppet', 'own', 'coop',
    'particles', 'notices', 'titles', 'callouts', 'banner', 'tips', 'tipSeen', 'zaps', 'rings', 'shake', 'music', 'view', 'over', 'humanOut', 'watching',
    'carryTip', 'magnetTip', 'demo', 'fpBar']),
  PLAYER: new Set(['char', 'ability', 'human', 'ctrl', 'pn', 'p2', 'design', 'ball', 'name', 'lights', 'threat', 'lookAt', 'lookX', 'lookY', 'think',
    'urgency', 'target', 'decide', 'idle', 'aimBall', 'aimErr', 'aimMiss', 'away', 'nu', 'nv', 'ou', 'want']),
  BALL: new Set(['trail', 'rot', 'rolled', 'ox', 'oy']),
  FX: ['notices', 'titles', 'callouts', 'tips', 'zaps', 'rings'],
  nid: 0,
  plain(v) { const c = v.constructor; return c === Object || c === Array || c === undefined || v instanceof Set || /^Sky/.test(c.name || ''); },
  num(v) { return Number.isFinite(v) ? (Math.abs(v) >= 10 ? Math.round(v * 100) / 100 : Math.round(v * 1000) / 1000) : { $i: v > 0 ? 1 : v < 0 ? -1 : 0 }; },

  // A match -> plain data. References become { $p: player }, { $b: bolt id }, { $l: pillar }, { $r: path } (seen before).
  encode(m) {
    for (const b of m.balls) if (!b.nid) b.nid = ++this.nid;
    const pl = new Map(m.players.map((p, k) => [p, k])), bl = new Map(m.balls.map(b => [b, b.nid])), pi = new Map(m.pillars.map((p, k) => [p, k]));
    const seen = new Map();
    const go = (v, path, skip) => {
      if (typeof v === 'number') return this.num(v);
      if (v === undefined || typeof v === 'function') return undefined;
      if (v === null || typeof v !== 'object') return v;
      if (v === m && path.length) return { $m: 1 };
      const at0 = path[0], top = path.length === 2;
      if (pl.has(v) && !(top && at0 === 'players')) return { $p: pl.get(v) };
      if (bl.has(v) && !(top && at0 === 'balls')) return { $b: bl.get(v) };
      if (pi.has(v) && !(top && at0 === 'pillars')) return { $l: pi.get(v) };
      if (!this.plain(v) && v !== m) return undefined;
      if (seen.has(v)) return { $r: seen.get(v) };
      seen.set(v, path);
      if (v instanceof Set) return { $s: [...v].map((x, k) => go(x, [...path, k])) };
      if (Array.isArray(v)) return v.map((x, k) => { const r = go(x, [...path, k], path.length === 1 ? at0 === 'players' ? this.PLAYER : at0 === 'balls' ? this.BALL : null : null); return r === undefined ? null : r; });
      const o = {};
      for (const k of Object.keys(v)) {
        if ((skip && skip.has(k)) || (k === 'm' && path.length)) continue;
        const r = go(v[k], [...path, k]);
        if (r !== undefined) o[k] = r;
      }
      return o;
    };
    return go(m, [], this.ROOT);
  },

  // Only what changed from a to b (undefined: nothing). Lists of the same length go by index; '~' lists removed keys.
  diff(a, b) {
    if (a === b) return undefined;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && a.length !== b.length)) return b;
    const r = {};
    let n = 0;
    for (const k of Object.keys(b)) {
      const d = k in a ? this.diff(a[k], b[k]) : b[k];
      if (d !== undefined) { r[k] = d; n++; }
    }
    if (!Array.isArray(a)) { const gone = Object.keys(a).filter(k => !(k in b)); if (gone.length) { r['~'] = gone; n++; } }
    return n ? r : undefined;
  },
  patch(a, d) {
    if (d === undefined) return a;
    if (!a || !d || typeof a !== 'object' || typeof d !== 'object' || Array.isArray(d)) return d;
    for (const k of Object.keys(d)) {
      if (k === '~') { for (const g of d[k]) delete a[g]; continue; }
      if (k === '__proto__' || k === 'constructor') continue;
      a[k] = Object.prototype.hasOwnProperty.call(a, k) ? this.patch(a[k], d[k]) : d[k];
    }
    return a;
  },

  // Put encoded data back into a match, into the objects it already has (so what this screen keeps on them stays).
  decode(m, data) {
    const byId = new Map(), late = [];
    for (const b of m.balls) if (b.nid) byId.set(b.nid, b);
    m.balls = (data.balls || []).map(o => {
      const b = byId.get(o.nid) || { trail: [], rot: 0 };
      byId.set(o.nid, b);
      return b;
    });
    const go = (v, cur, skip, set) => {
      if (v === null || typeof v !== 'object') return v;
      if (!Array.isArray(v)) {
        if ('$i' in v) return v.$i > 0 ? Infinity : v.$i < 0 ? -Infinity : NaN;
        if ('$m' in v) return m;
        if ('$p' in v) return m.players[v.$p];
        if ('$b' in v) return byId.get(v.$b) || null;
        if ('$l' in v) return m.pillars[v.$l];
        if ('$s' in v) return new Set(v.$s.map(x => go(x)));
        if ('$r' in v) { late.push([v.$r, set]); return cur; }
      }
      const same = cur && typeof cur === 'object' && Array.isArray(cur) === Array.isArray(v) && !(cur instanceof Set);
      const out = same ? cur : Array.isArray(v) ? [] : {};
      if (Array.isArray(v)) {
        out.length = v.length;
        const inner = v === data.players ? this.PLAYER : v === data.balls ? this.BALL : null;
        v.forEach((x, k) => { out[k] = go(x, out[k], inner, y => { out[k] = y; }); });
        return out;
      }
      for (const k of Object.keys(out)) {
        if (k in v || (skip && skip.has(k)) || k === 'm') continue;
        const c = out[k];
        if (typeof c === 'function' || (c && typeof c === 'object' && !this.plain(c))) continue; // (the 3D view's own)
        delete out[k];
      }
      for (const k of Object.keys(v)) {
        if (k === '__proto__' || (skip && skip.has(k))) continue;
        out[k] = go(v[k], out[k], null, y => { out[k] = y; });
      }
      return out;
    };
    go(data, m, this.ROOT);
    for (const [path, set] of late) { let o = m; for (const k of path) o = o && o[k]; if (o) set(o); }
  },
};

// ---------- rooms and matches ----------

const Net = {
  net: null,        // netlib's Network, while connected
  phase: null,      // null | 'connecting' | 'lobby'
  hosting: false,
  code: '',
  pub: false,
  hostId: null,
  players: [],      // in the order they joined (the host first): { id, name, bot, design, ball, ready, team, wins }
  rules: null,      // { arena (-1 random), rule: 'ffa' | '2v2', lives, bots (-1 none) }: the host's
  playing: false,   // the host's match is on (somebody who joins now waits for the next one)
  err: '',          // what went wrong, for the online screen
  menu: false,      // the in-match menu is up (an online match never pauses)
  games: null,      // the public games, once listed
  past: [],         // who dropped out of this room, for when they come back: { tag, wins, team }
  limbo: '',        // no host right now (it's being passed on, or you're getting back in): what the screen says about it

  get id() { return this.net ? this.net.id : null; },
  get me() { return this.players.find(p => p.id === this.id) || null; },
  get inMatch() { const m = game.match; return !!(m && m.net && ['vs', 'play'].includes(game.state)); },

  myName() {
    const sd = Save.data, ok = Array.isArray(sd.netName) && sd.netName.length === 3;
    if (!ok) { sd.netName = [0, 1].map(k => Math.floor(Math.random() * NET_NAMES[k].length)).concat(Math.floor(rand(1, 100))); Save.write(); }
    return sd.netName;
  },
  newName() { Save.data.netName = null; this.myName(); if (this.me) this.sendMe(); },
  nameText(n) {
    const a = Array.isArray(n) ? n : [0, 0, 1], w = k => NET_NAMES[k][clamp(Math.floor(+a[k] || 0), 0, NET_NAMES[k].length - 1)];
    return `${w(0)} ${w(1)} ${clamp(Math.floor(+a[2] || 1), 1, 99)}`;
  },
  // What the others see of you: your name, bot, its skin and your ball. Anything from outside goes through clean().
  card(extra = {}) {
    const sd = Save.data, bot = (this.me && this.me.bot) || sd.selected;
    return { name: this.myName(), bot, design: sledDesign(bot), ball: sd.skin, ...extra };
  },
  clean(c) {
    c = c && typeof c === 'object' ? c : {};
    const bot = CHARACTERS.some(q => q.id === c.bot) ? c.bot : CHARACTERS[0].id;
    return { name: Array.isArray(c.name) ? c.name.slice(0, 3).map(Number) : [0, 0, 1], bot,
      design: SLED_DESIGNS.some(d => d.bot === bot && d.id === c.design) ? c.design : null,
      ball: BOLT_SKINS.some(s => s.id === c.ball) ? c.ball : 'sig', ready: !!c.ready, team: c.team === 1 ? 1 : 0 };
  },

  // ---- connecting ----
  library() {
    if (window.netlib) return Promise.resolve();
    return this.loading || (this.loading = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = NET.lib;
      s.onload = ok;
      s.onerror = () => { this.loading = null; s.remove(); no(new Error('library')); };
      document.head.append(s);
    }));
  },
  // The line to Poki's network, opened once and kept while you're on the online screens.
  connect() {
    if (this.net) return this.ready;
    this.ready = this.library().then(() => new Promise((ok, no) => {
      const N = this.net = new window.netlib.Network(NET.game), mine = f => (...a) => { if (this.net === N) f(...a); };
      const slow = setTimeout(() => { this.close(); no(new Error('timeout')); }, 12000);
      N.on('ready', () => { clearTimeout(slow); ok(); });
      N.on('connected', mine(p => this.onPeer(p)));
      N.on('disconnected', mine(p => this.onGone(p.id)));
      N.on('message', mine((p, ch, data) => this.onMessage(p.id, data)));
      N.on('signalingerror', mine(e => { this.lastError = e && (e.code || e.message || e.type); if (e && e.code === 'socket-error') this.cutAt = performance.now(); }));
      N.on('rtcerror', () => {}); // (a line that broke: 'disconnected' or 'failed' follows)
      N.on('failed', mine(() => { if (this.again) return; if (this.phase === 'lobby') this.rejoin(); else if (this.phase) this.quit('The connection was lost'); else this.close(); }));
    }));
    this.ready.catch(() => {});
    return this.ready;
  },
  close() { const N = this.net; this.net = null; if (N) try { N.close(); } catch (e) { /* already shut */ } },
  // Out of the room (and off the network). why: a message for the online screen.
  leave(why = '') {
    if (this.phase === 'lobby' || this.again) this.keepSeat(!!why); // (gone by your own choice: a reload doesn't bring you back in)
    this.close();
    this.turn = (this.turn || 0) + 1; this.poll = (this.poll || 0) + 1; // (whatever was still being tried is off)
    Object.assign(this, { limbo: '', again: false, past: [], tookAt: 0, phase: null, hosting: false, code: '', hostId: null, players: [], playing: false, menu: false, err: why, games: null });
    this.endMatch();
  },
  // Dropped out by something other than your own choice: back to the online screen with the reason.
  quit(why) {
    this.leave(why);
    if (game.match && game.match.net) game.match = null;
    if (!['title', 'modes'].includes(game.state)) game.state = 'online';
    UI.say(why);
  },
  problem(e) {
    const c = String(this.lastError || (e && e.message) || '');
    this.lastError = null;
    return /not-found/.test(c) ? 'No game with that code' : /full/.test(c) ? 'That game is full'
      : this.blocked ? 'Online play is switched off on this page: it may not connect to other players'
      : 'Could not reach the online service. Check your connection and try again';
  },
  async attempt(what) { // one connection job at a time, its failure shown on the online screen
    if (this.phase) return;
    this.phase = 'connecting'; this.err = ''; this.lastError = null;
    const turn = this.turn = (this.turn || 0) + 1;
    try { await this.connect(); if (this.turn === turn) await what(turn); }
    catch (e) { if (this.turn === turn) { const why = this.problem(e); this.leave(why); } }
  },
  cancel() { this.leave(); },

  host(pub) {
    return this.attempt(async turn => {
      const P = Save.data.party;
      this.rules = { arena: P.arena, rule: P.rule, lives: P.lives, bots: P.bots };
      this.pub = !!pub;
      const code = await this.net.create({ public: this.pub, maxPlayers: NET.max, codeFormat: 'short', canUpdateBy: 'leader', customData: this.about() });
      if (this.turn !== turn) return;
      if (!code) throw new Error('create');
      Object.assign(this, { hosting: true, code, hostId: this.id, phase: 'lobby', playing: false });
      this.players = [{ id: this.id, ...this.clean(this.card()), ready: true, wins: 0, tag: this.tagOf(this.myKey(code)) }];
      this.keepSeat();
      game.state = 'lobby';
      game.match = null;
    });
  },
  join(code) {
    code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (!code) return;
    return this.attempt(async turn => {
      this.lastError = null;
      const info = await this.net.join(code);
      if (this.turn !== turn) return;
      if (!info) throw new Error('join');
      this.enter(info);
      // (the host answers with the room; if it never does, the two can't reach each other)
      setTimeout(() => { if (this.turn === turn && this.phase === 'connecting') this.leave('Could not connect to the host. Try again, or let them join you'); }, 15000);
    });
  },
  // In the room's network: say hello to everybody there; whoever is the host answers (it needn't be who opened the room).
  enter(info) {
    Object.assign(this, { code: info.code, hostId: null, hosting: false });
    for (const p of this.net.peers.values()) this.onPeer(p);
  },
  // Any public game with room, or a public one of your own to wait in.
  async quick() {
    await this.refresh();
    const g = (this.games || []).filter(q => !q.playing), any = g.length ? g : this.games || [];
    return any.length ? this.join(pick(any).code) : this.host(true);
  },
  async refresh() {
    try {
      await this.connect();
      const list = await this.net.list({}, undefined, 40);
      this.games = (list || []).filter(g => g.public && !g.hasPassword && g.playerCount > 0 && g.playerCount < g.maxPlayers && g.code !== this.code && g.customData && g.customData.v === NET.v)
        .map(g => ({ code: String(g.code), n: g.playerCount, max: g.maxPlayers, name: this.nameText(g.customData.name), rule: g.customData.rule === '2v2' ? '2 VS 2' : 'FREE FOR ALL',
          arena: (VERSUS_ARENAS()[g.customData.arena] || { short: 'Random' }).short, playing: !!g.customData.playing }));
      if (/online service/.test(this.err)) this.err = '';
    } catch (e) { if (!this.phase) { this.games = null; this.err = this.problem(e); } }
  },
  about() { return { v: NET.v, name: this.myName(), rule: this.rules.rule, arena: this.rules.arena, playing: this.playing }; },
  setPublic(on) { this.pub = on; this.publish(); },
  publish() { // (what the public list shows; a moment later, so a burst of changes is one message)
    clearTimeout(this.pubT);
    this.pubT = setTimeout(() => {
      if (this.hosting && this.net) Promise.resolve(this.net.setLobbySettings({ public: this.pub, maxPlayers: NET.max, customData: this.about() })).catch(() => {});
    }, 600);
  },
  link() { return `${location.origin}${location.pathname}#join=${this.code}`; },

  // ---- messages ----
  send(id, msg, ch = 'reliable') { try { this.net.send(ch, id, JSON.stringify(msg)); } catch (e) { /* a line that's closing */ } },
  guests() { return this.players.filter(p => p.id !== this.id); },
  all(msg) { for (const p of this.guests()) this.send(p.id, msg); },
  onPeer(p) { if (!this.hosting && ((this.phase === 'connecting' && this.code) || p.id === this.hostId)) this.hello(p.id); },
  hello(id) { this.send(id, { t: 'hi', v: NET.v, ...this.card(), key: this.myKey(this.code) }); },
  onGone(id) {
    if (!this.hosting) { if (id === this.hostId) this.hostLost(); return; }
    const p = this.players.find(q => q.id === id);
    if (!p) return;
    this.dropped(p);
    UI.say(`${this.nameText(p.name)} left`);
    const m = game.match, G = this.M;
    if (G && m && m.net) { // its sled plays on as a bot
      const k = G.seats.findIndex(s => s.pid === id);
      G.up.add(id);
      if (k >= 0) { this.toBot(m, k); this.all({ t: 'bot', k }); }
    }
    this.share();
    if (!this.guests().length && this.cutOff()) this.rejoin(); // (it's your own line that broke: the others play on without you)
  },
  dropped(p) {
    this.players = this.players.filter(q => q !== p);
    if (p.tag) this.past = [...this.past.filter(q => q.tag !== p.tag), { tag: p.tag, wins: p.wins, team: p.team }].slice(-12);
  },
  toBot(m, k) { const p = m.players[k]; if (p && !p.human) Object.assign(p, { ctrl: null, pn: 0, away: false }); },
  onMessage(id, data) {
    if (typeof data !== 'string') return;
    let q;
    try { q = JSON.parse(data); } catch (e) { return; }
    if (!q || typeof q !== 'object') return;
    if (q.t === 'host?') { this.send(id, { t: 'host!', ok: q.h === this.id || (q.h === this.hostId && this.hostThere()) }); return; }
    if (q.t === 'host!') { this.heardVote(id, !!q.ok); return; }
    if (q.t === 'lead') { this.newHost(id); return; }
    if (!this.hosting && this.phase === 'connecting' && !this.hostId && ['lob', 'no'].includes(q.t)) this.hostId = id; // (the one that answers is the host)
    if (this.hosting) this.fromGuest(id, q); else if (id === this.hostId) this.fromHost(q);
  },
  fromGuest(id, q) {
    const p = this.players.find(x => x.id === id);
    if (q.t === 'hi') {
      if (q.v !== NET.v) { this.send(id, { t: 'no', why: 'You two have different versions of the game: reload the page' }); return; }
      if (p) return;
      // somebody coming back? Their key says so (two tabs of one browser share it: only a seat nobody's in can be claimed)
      let tag = q.key ? this.tagOf(String(q.key).slice(0, 40)) : '';
      const same = tag && this.players.find(x => x.tag === tag);
      if (same) { if (same.id === this.id || this.there(same.id)) tag = ''; else this.onGone(same.id); }
      if (this.players.length >= NET.max) return;
      const was = tag && this.past.find(x => x.tag === tag), k = this.claim(tag);
      const team = was ? was.team : this.players.filter(x => x.team === 0).length > this.players.filter(x => x.team === 1).length ? 1 : 0;
      this.players.push({ id, ...this.clean(q), ready: false, team, wins: was ? was.wins : 0, tag });
      this.past = this.past.filter(x => x !== was);
      Sound.click();
      UI.say(`${this.nameText(q.name)} ${was ? 'is back' : 'joined'}`);
      if (k >= 0) this.dealBack(id, k);
      this.share();
    } else if (!p) return;
    else if (q.t === 'me') { Object.assign(p, this.clean(q)); this.share(); }
    else if (q.t === 'up') {
      const G = this.M, m = game.match;
      if (!G || q.n !== G.n) return;
      G.up.add(id);
      const k = G.seats.findIndex(s => s.pid === id);
      if (m && m.net && k >= 0 && !m.players[k].ctrl) { this.toPlayer(m, k, id); this.all({ t: 'seat', k, pid: id }); } // (back, and loaded: the bot hands the sled over)
    }
    else if (q.t === 'i') this.takeInputs(id, q);
  },
  fromHost(q) {
    this.heard = performance.now();
    if (this.limbo && !this.again) { this.limbo = ''; this.poll++; } // (it was only quiet for a while)
    if (q.t === 'no') { this.quit(String(q.why).slice(0, 90)); return; }
    if (q.t === 'lob') {
      if (!Array.isArray(q.players)) return;
      const first = this.phase !== 'lobby';
      this.players = q.players.slice(0, NET.max).map(p => ({ id: String(p.id), ...this.clean(p), wins: Math.floor(+p.wins || 0), tag: String(p.tag || '').slice(0, 20) }));
      this.past = (Array.isArray(q.past) ? q.past : []).slice(0, 12).map(p => ({ tag: String(p.tag).slice(0, 20), wins: Math.floor(+p.wins || 0), team: p.team === 1 ? 1 : 0 }));
      this.rules = this.cleanRules(q.rules);
      this.playing = !!q.playing; this.pub = !!q.pub;
      if (!first && !this.me && performance.now() - (this.helloAt || -1e9) > 1000) { this.helloAt = performance.now(); this.hello(this.hostId); } // (a new host that didn't know you're here)
      if (first) {
        this.phase = 'lobby';
        const back = this.again;
        this.again = false; this.limbo = '';
        this.keepSeat();
        if (q.back || (back && game.state === 'report')) return; // (your match goes on: it's dealt to you next. Or you're still reading how it went)
        if (back && this.M) UI.say('The match ended while you were gone');
        this.endMatch();
        game.match = null; game.state = 'lobby'; Sound.click();
      }
    } else if (q.t === 'go') this.begin(q);
    else if (q.t === 'bot') { const m = game.match; if (m && m.net) this.toBot(m, q.k); }
    else if (q.t === 'seat') { const m = game.match; if (m && m.net && this.M && this.M.seats[q.k]) this.toPlayer(m, q.k, String(q.pid)); }
    else if (q.t === 's') this.takeState(q);
    else if (q.t === 'end') { const m = game.match, G = this.M; if (G && m && m.net && !m.winner) G.ended = true; }
  },

  // ---- when the host drops out ----
  // Is the host still with us? (It only talks all the time during a match.)
  hostThere() { return !this.limbo && !!this.net && this.net.peers.has(this.hostId) && (!this.inPlay() || performance.now() - this.heard < 2500); },
  inPlay() { const m = game.match, G = this.M; return !!(G && G.live && m && m.net && !m.winner && game.state === 'play'); },
  // Did your own connection break, a moment ago?
  cutOff() { return navigator.onLine === false || performance.now() - (this.cutAt || -1e9) < 15000; },
  nap(ms, until = () => false) { return new Promise(ok => { const t0 = performance.now(), look = () => (until() || performance.now() - t0 >= ms ? ok() : setTimeout(look, 40)); look(); }); },
  // The host is gone, as far as this screen can tell. If the others still hear it, it's this line that broke: back in
  // again. If nobody does, the first player in line takes over and the rest wait to hear from them.
  async hostLost() {
    if (this.limbo || this.hosting || this.phase !== 'lobby') return;
    const turn = this.poll = (this.poll || 0) + 1, old = this.hostId, on = () => this.poll === turn && this.phase === 'lobby';
    this.limbo = 'THE HOST DROPPED OUT: PASSING THE GAME ON...';
    if (this.cutOff()) { this.rejoin(); return; }
    const here = p => p.id !== old && (p.id === this.id || this.net.peers.has(p.id)), others = this.players.filter(p => here(p) && p.id !== this.id);
    const vote = this.vote = new Map();
    for (const p of others) this.send(p.id, { t: 'host?', h: old });
    await this.nap(1200, () => !on() || vote.size >= others.length || [...vote.values()].includes(true));
    if (!on()) return;
    if ([...vote.values()].includes(true)) { this.rejoin(); return; }
    for (const p of this.players.filter(here)) {
      if (p.id === this.id) { this.takeOver(old); return; }
      await this.nap(4000, () => !on() || !this.net.peers.has(p.id));
      if (!on()) return;
    }
    this.rejoin();
  },
  heardVote(id, ok) {
    if (this.vote && !this.hosting) this.vote.set(id, ok);
    else if (ok && this.hosting && performance.now() - this.tookAt < 15000) this.rejoin(); // (took over too soon: the others still have their host)
  },
  // You're the host now: the match goes on from the last thing the old host said.
  takeOver(old) {
    const m = game.match, G = this.M, was = this.players.find(p => p.id === old);
    Object.assign(this, { hosting: true, hostId: this.id, limbo: '', vote: null, tookAt: performance.now(), lag: false });
    for (const p of this.net.peers.values()) this.send(p.id, { t: 'lead' }); // (the old one too: it may only have been away)
    for (const p of this.players.filter(q => q.id !== this.id && (q.id === old || !this.net.peers.has(q.id)))) this.dropped(p);
    if (this.me) this.me.ready = true;
    this.playing = this.playing && !!G && this.inMatch && !m.over;
    if (G && m && m.net) {
      if (m.puppet && G.shadow && !m.winner) { // (without what this screen had guessed ahead)
        const u = m.me.u;
        NetSync.decode(m, G.shadow);
        m.me.u = u;
        NetSync.nid = Math.max(NetSync.nid, 0, ...m.balls.map(b => b.nid || 0));
        for (const b of m.balls) b.ox = b.oy = 0;
        for (const p of m.players) p.ou = 0;
      }
      m.puppet = false;
      Object.assign(G, { live: !!G.shadow, done: !!m.winner, prev: null, up: new Set(G.loaded ? [this.id] : []), in: {}, ev: [], evIn: [], pend: [], acc: 0, wait: 0, t0: 0 });
      G.seats.forEach((s, k) => { if (s.pid && !this.players.some(p => p.id === s.pid)) { this.toBot(m, k); this.all({ t: 'bot', k }); } });
    }
    UI.say(`${was ? this.nameText(was.name) : 'The host'} dropped out: you are the host now`);
    this.share();
  },
  // Somebody says they're the host now.
  newHost(id) {
    if (this.hosting) {
      if (this.tookAt && performance.now() - this.tookAt < 5000 && this.id < id) { this.send(id, { t: 'lead' }); return; } // (two at once: one of them, and always the same one)
      this.follow(id);
      this.hello(id); // (you were away and they went on without you: your seat back, please)
      return;
    }
    if (this.phase !== 'lobby') return;
    if (id !== this.hostId && this.hostThere()) { this.send(id, { t: 'host!', ok: true }); return; }
    const p = this.players.find(q => q.id === id);
    this.follow(id);
    this.hello(id); // (in case the old host's last list, which it goes by, left you out)
    if (p) UI.say(`${this.nameText(p.name)} is the host now`);
  },
  follow(id) {
    this.poll = (this.poll || 0) + 1;
    Object.assign(this, { hosting: false, hostId: id, limbo: '', vote: null, tookAt: 0, heard: performance.now() });
    this.anew();
  },
  // A guest's side of the match, ready for a host's first full word.
  anew() {
    const G = this.M, m = game.match;
    if (!G || !m || !m.net) return;
    Object.assign(G, { shadow: null, fresh: false, based: false, ack: null, pend: [], evIn: [], ended: false });
    if (!m.winner) m.puppet = true;
    if (G.loaded) this.send(this.hostId, { t: 'up', n: G.n });
  },

  // ---- coming back ----
  // Your seat as the browser remembers it: { code, key, at, on (you didn't leave by choice) }. This tab's own first; the
  // browser's (for when it was closed) only if no other tab is keeping it up to date. tab: only this one's.
  seat(tab = false) {
    for (const s of tab ? ['sessionStorage'] : ['sessionStorage', 'localStorage']) {
      try { const q = JSON.parse(window[s].getItem('scrapRumbleSeat')); if (q && q.code && q.key && Date.now() - q.at < NET.seat * 1000 && (s === 'sessionStorage' || Date.now() - q.at > 7000)) return q; } catch (e) { /* none, or not allowed */ }
    }
    return null;
  },
  myKey(code) {
    if (this.key && this.key.code === code) return this.key.key;
    const q = this.seat(), a = new Uint32Array(3);
    crypto.getRandomValues(a);
    this.key = { code, key: q && q.code === code ? q.key : [...a].map(x => x.toString(36)).join('') };
    return this.key.key;
  },
  keepSeat(on = true) {
    if (!this.code) return;
    const text = JSON.stringify({ code: this.code, key: this.myKey(this.code), at: Date.now(), on });
    for (const s of ['sessionStorage', 'localStorage']) try { window[s].setItem('scrapRumbleSeat', text); } catch (e) { /* not allowed here */ }
    clearInterval(this.seatT);
    if (on) this.seatT = setInterval(() => { if (this.phase === 'lobby') this.keepSeat(); }, 5000);
  },
  // What the others get to see of a key: enough to know it again, not to use it.
  tagOf(key) {
    let a = 0x811c9dc5, b = 0x1b873593;
    for (const c of key) { a = Math.imul(a ^ c.charCodeAt(0), 16777619); b = Math.imul(b ^ c.charCodeAt(0), 0x5bd1e995); b ^= b >>> 15; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  },
  // (the host) Is a player really still there? The line of one who just reloaded can look fine for a few seconds.
  there(id) {
    const I = this.M && this.M.in[id];
    return !!this.net && this.net.peers.has(id) && !(this.inPlay() && I && performance.now() - I.at > 2500);
  },
  // (the host) The seat a returning player had in the match that's on, -1 if none.
  claim(tag) {
    const G = this.M, m = game.match;
    if (!tag || !G || !m || !m.net || m.winner || m.over || !this.inMatch) return -1;
    return G.seats.findIndex(s => s.tag === tag && !this.players.some(p => p.id === s.pid));
  },
  dealBack(id, k) {
    const G = this.M, m = game.match;
    G.seats[k].pid = id; G.up.delete(id); delete G.in[id];
    this.send(id, { t: 'lob', players: this.players, rules: this.rules, playing: this.playing, pub: this.pub, past: this.past, back: true });
    this.send(id, { ...G.go, seats: G.seats, back: true });
    if (G.prev) this.send(id, { t: 's', n: G.n, d: G.prev, full: 1 });
    G.seats.forEach((s, j) => { if (j !== k && s.pid) this.send(id, m.players[j].ctrl ? { t: 'seat', k: j, pid: s.pid } : { t: 'bot', k: j }); });
  },
  toPlayer(m, k, pid) {
    const s = this.M.seats[k], p = m.players[k];
    s.pid = pid;
    if (p && !p.human) Object.assign(p, { ctrl: 'net', pn: s.pn, away: false, nu: undefined, nv: 0, want: null });
  },
  // Your own connection broke: a fresh one to the same room, for as long as NET.back says. The match waits on screen.
  async rejoin() {
    if (this.again) return;
    const code = this.code, turn = this.turn = (this.turn || 0) + 1, t0 = performance.now(), on = () => this.turn === turn;
    this.poll = (this.poll || 0) + 1;
    this.keepSeat();
    Object.assign(this, { again: true, hosting: false, vote: null, limbo: 'CONNECTION LOST: GETTING YOU BACK IN...' });
    while (on() && performance.now() - t0 < NET.back * 1000) {
      this.close();
      this.phase = 'connecting'; this.lastError = null; this.hostId = null;
      try {
        await this.connect();
        if (!on()) return;
        const info = await this.net.join(code);
        if (!on()) return;
        if (info) { this.enter(info); await this.nap(9000, () => !on() || this.phase === 'lobby'); }
      } catch (e) { /* once more */ }
      if (!on() || this.phase === 'lobby') return;
      if (/not-found/.test(String(this.lastError))) break; // (nobody left in it)
      await this.nap(1000, () => !on());
    }
    if (on()) this.quit('The connection was lost');
  },

  cleanRules(r) {
    r = r && typeof r === 'object' ? r : {};
    const n = VERSUS_ARENAS().length, a = Math.floor(+r.arena);
    return { arena: a >= 0 && a < n ? a : -1, rule: r.rule === '2v2' ? '2v2' : 'ffa', lives: PARTY.lives.includes(r.lives) ? r.lives : PARTY.lives[1],
      bots: [-1, 0, 1, 2].includes(r.bots) ? r.bots : 0 };
  },

  // ---- the room ----
  share() { if (this.hosting) { this.all({ t: 'lob', players: this.players, rules: this.rules, playing: this.playing, pub: this.pub, past: this.past }); this.publish(); } },
  sendMe() { // your own card changed
    const me = this.me;
    if (!me) return;
    Object.assign(me, this.clean({ ...this.card(), ready: me.ready, team: me.team }));
    if (this.hosting) this.share(); else if (this.net) this.send(this.hostId, { t: 'me', ...me });
  },
  setBot(d) { // the next bot (d: 1 or -1) you own
    const me = this.me, own = CHARACTERS.filter(c => Save.data.unlocked.includes(c.id) && !hiddenBot(c));
    if (!me || (me.ready && !this.hosting) || !own.length) return;
    me.bot = own[(Math.max(0, own.findIndex(c => c.id === me.bot)) + d + own.length) % own.length].id;
    Save.data.selected = me.bot;
    Save.write();
    this.sendMe();
  },
  setReady() { const me = this.me; if (me && !this.hosting) { me.ready = !me.ready; this.sendMe(); } },
  setTeam() { const me = this.me; if (me && !(me.ready && !this.hosting)) { me.team ^= 1; this.sendMe(); } },
  rule(key, v) {
    if (!this.hosting) return;
    const R = this.rules, P = Save.data.party;
    R[key] = v;
    if (R.rule === '2v2' && R.bots < 0) R.bots = 0; // (2v2 always needs four sleds)
    Object.assign(P, { arena: R.arena, rule: R.rule, lives: R.lives, bots: R.bots });
    Save.write();
    this.share();
  },
  // Why the host can't start yet ('' when it can).
  notYet() {
    const g = this.guests();
    if (!g.length) return 'Waiting for players to join';
    if (this.rules.rule === '2v2' && [0, 1].some(t => this.players.filter(p => p.team === t).length > 2)) return 'Two players per team: somebody switch';
    const w = g.filter(p => !p.ready);
    return w.length ? `Waiting for ${w.map(p => this.nameText(p.name)).join(', ')} to be ready` : '';
  },
  start() {
    if (!this.hosting || this.notYet() || this.inMatch) return;
    const R = this.rules, team = R.rule === '2v2', seats = [null, null, null, null];
    const order = { 0: [0, 1], 1: [2, 3] }; // (2v2: the Blue Team's walls, then the Red Team's)
    this.players.forEach((p, n) => {
      const k = team ? order[p.team].shift() : [0, 2, 1, 3][n]; // (free for all: two players face to face)
      seats[k] = { pid: p.id, pn: n + 1, bot: p.bot, design: p.design, ball: p.ball, name: p.name, tag: p.tag };
    });
    const spare = shuffle(CHARACTERS.filter(c => rosterBot(c) && !this.players.some(p => p.bot === c.id)));
    for (let k = 0; k < 4; k++) if (!seats[k]) seats[k] = { pid: null, pn: 0, bot: spare.pop().id };
    const go = { t: 'go', n: (this.lastN || 0) + 1, arena: R.arena >= 0 ? R.arena : Math.floor(Math.random() * VERSUS_ARENAS().length),
      diff: R.bots >= 0 ? R.bots : 1, lives: R.lives, noBots: R.bots < 0 && !team, team, seats };
    this.playing = true;
    for (const p of this.guests()) p.ready = false; // (for the next one)
    this.all(go);
    this.share();
    this.begin(go);
  },

  // ---- a match ----
  M: null, // this match's network side: { n, seats, up: who's loaded, live, ... }
  begin(go) {
    const list = VERSUS_ARENAS(), seats = (go.seats || []).slice(0, 4).map(s => ({ ...this.clean(s), pid: s.pid ? String(s.pid) : null, pn: clamp(Math.floor(+s.pn || 0), 0, 4), tag: String(s.tag || '').slice(0, 20) }));
    const me = seats.findIndex(s => s.pid === this.id);
    if (seats.length < 4 || me < 0) return; // (joined after it was dealt)
    this.lastN = go.n;
    if (go.back && this.M && this.M.n === go.n && this.M.code === this.code && this.inMatch && !game.match.winner && game.match.net.me === me) {
      this.M.seats = seats; this.M.go = go; this.anew(); // (it's still on screen: on with it)
      return;
    }
    const base = list[go.arena] || list[0], R = this.cleanRules({ lives: go.lives, bots: go.diff });
    const stage = { ...base, label: `ONLINE  ·  ${go.team ? '2 VS 2' : 'FREE FOR ALL'}` };
    const m = new Match(seats[0].bot, Math.max(0, R.bots), { rivals: seats.slice(1).map(s => s.bot), stage, party: { lives: R.lives, noBots: !!go.noBots },
      ...(go.team ? { teams: { coop: true } } : {}), net: { me, seats: seats.map(s => ({ ...s, name: this.nameText(s.name).toUpperCase() })) } });
    for (const s of seats) if (s.design) Render3D.designModel(s.bot, s.design); // (its skin, loading behind the VS screen)
    this.M = { n: go.n, code: this.code, go, loaded: false, seats, up: new Set([this.id]), live: false, wait: 0, acc: 0, prev: null, ev: [], in: {}, outT: 0,
      shadow: null, fresh: false, evIn: [], seq: 0, ack: null, pend: [], sendN: 0 };
    m.puppet = !this.hosting;
    this.dress(m);
    this.menu = false;
    this.heard = performance.now();
    game.mode = 'online';
    game.match = m;
    game.results = null;
    game.brief = null; game.resumeT = 0;
    game.vsT = 2.4;
    game.state = 'vs';
    Sound.vs();
    this.keepAlive(true);
  },
  endMatch() { this.M = null; this.keepAlive(false); },
  skinsIn(m) { return m.net.seats.every(s => !s.design || !!Render3D.designModel(s.bot, s.design)); },
  loaded() { const G = this.M; if (G) G.loaded = true; if (G && !this.hosting) this.send(this.hostId, { t: 'up', n: G.n }); },
  // Everything on this screen that belongs to player p happens in here, so its sounds and effects can be told apart.
  dress(m) {
    const lists = NetSync.FX, all = () => lists.flatMap(k => m[k]);
    for (const x of all()) x.n = 1; // (the arena's own opening tips: every screen has them already)
    for (const name of ['paddleHit', 'push', 'boost', 'useAbility']) {
      const real = Match.prototype[name], at = name === 'paddleHit' ? 1 : 0;
      m[name] = (...a) => {
        const p = a[at], own = !m.puppet || (p.human && this.front), was = this.actor, quiet = Sound.silent, before = new Set(all());
        this.actor = p.k; m.own = own;
        if (m.puppet) Sound.silent = own ? this.quiet : true;
        const r = real.apply(m, a);
        for (const x of all()) if (!before.has(x)) { x.k = p.k; if (m.puppet && own) x.n = 1; }
        this.actor = was; m.own = false; Sound.silent = quiet;
        return r;
      };
    }
    const burst = Match.prototype.burst;
    m.burst = (x, y, color, n, spd) => {
      if (this.rec) this.rec.push(['b', this.actor, Math.round(x), Math.round(y), color, n, spd]);
      if (!m.puppet || m.own) burst.call(m, x, y, color, n, spd); // (a puppet's come from the host)
    };
    if (!this.taped) { // the host's match sounds are sent along too
      this.taped = true;
      for (const k of this.SOUNDS) {
        const real = Sound[k];
        Sound[k] = (...a) => { if (this.rec && !Sound.silent) this.rec.push(['s', this.actor, k, ...a]); return real.apply(Sound, a); };
      }
    }
  },
  SOUNDS: ['paddle', 'wall', 'goal', 'power', 'launch', 'fx', 'say', 'ko', 'click', 'count', 'go', 'boost', 'smash'],
  actor: -1, // whose doing the current sound or effect is (a seat, or -1)

  // This frame's input for player p (Match.updatePaddle asks).
  drive(m, p) {
    const none = { move: 0, push: false, boost: false, ability: false };
    if (p.human) {
      if (m.puppet) return this.now || none;
      return this.menu ? none : Input.drive('solo', p.i);
    }
    // the host, for a guest's sled: a press waits a moment if it comes a hair before the cooldown's over
    const w = p.want || none, out = { move: 0, push: w.push > 0, boost: w.boost > 0, ability: w.ability > 0 };
    return out;
  },
  // The host, for a guest's sled: it goes where the guest says it is (as fast as a sled can).
  place(m, p, dt) {
    if (p.nu === undefined || p.stun > 0) { p.vel = 0; return; }
    const top = CFG.paddleSpeed * p.char.speed * CFG.boostSpeed * 1.5 * dt + 3;
    p.u += clamp(p.nu - p.u, -top, top);
    p.vel = p.nv;
  },
  takeInputs(id, q) {
    const G = this.M, m = game.match;
    if (!G || !m || !m.net || q.n !== G.n || !Array.isArray(q.f)) return;
    const k = G.seats.findIndex(s => s.pid === id), p = m.players[k];
    if (!p || p.ctrl !== 'net') return;
    const I = G.in[id] || (G.in[id] = { ack: 0, u: 0, v: 0 });
    I.at = performance.now();
    p.away = false;
    q.f.forEach((bits, j) => {
      const s = q.s + j;
      if (!(s > I.ack)) return;
      const w = p.want || (p.want = { push: 0, boost: 0, ability: 0 });
      if (bits & 1) w.push = 0.15;
      if (bits & 2) w.boost = 0.15;
      if (bits & 4) w.ability = 0.15;
    });
    const last = q.s + q.f.length - 1, S = ARENA.S;
    if (last > I.ack && Number.isFinite(q.u) && Number.isFinite(q.v)) {
      Object.assign(I, { ack: last, u: q.u, v: q.v });
      p.nu = clamp(q.u, 0, S); p.nv = clamp(q.v, -3000, 3000);
    }
  },
  takeState(q) {
    const G = this.M;
    if (!G || q.n !== G.n) return;
    if (!G.shadow && !q.full) return; // (the changes make no sense without the whole it starts from)
    if (q.d !== undefined) G.shadow = G.shadow && !q.full ? NetSync.patch(G.shadow, q.d) : q.d;
    if (q.a) G.ack = q.a;
    if (Array.isArray(q.e)) G.evIn.push(...q.e.slice(0, 400));
    G.fresh = true;
    G.live = true;
  },

  // Instead of Match.update while an online match is on.
  tick(m, dt) {
    const G = this.M;
    if (!G) return;
    if (this.limbo) { G.at = performance.now(); return; } // (no host: everything stands still for a moment)
    // the match keeps real time even where frames come slowly (runFrame's dt stops at 1/30 s): a slow computer hosting
    // would have everybody play in slow motion
    const now = performance.now(), real = clamp((now - (G.at || now)) / 1000, 0, 0.25), n = real > dt * 1.2 ? Math.ceil(real * 40) : 1;
    G.at = now;
    for (let k = 0; k < n && this.M === G && !m.over; k++) this[this.hosting ? 'hostTick' : 'guestTick'](m, G, n > 1 ? real / n : dt);
    if (this.M) { const me = m.me; m.humanOut = !me.alive && !m.winner; m.watching = true; } // (out: you watch; there's no skipping ahead)
  },
  hostTick(m, G, dt) {
    if (!G.live) { // everyone's arena has to be in first
      G.wait += dt;
      const missing = this.guests().filter(p => G.seats.some(s => s.pid === p.id) && !G.up.has(p.id));
      if (missing.length && G.wait < NET.loadMax) return;
      G.live = true;
    }
    if (G.done) { m.update(dt); if (m.over) this.matchOver(m); return; } // (won: every screen plays the ending by itself)
    const now = performance.now();
    for (const p of m.players) if (p.ctrl === 'net') {
      const I = G.in[G.seats[p.k].pid];
      p.away = now - (I ? I.at : (G.t0 = G.t0 || now)) > NET.away * 1000;
    }
    this.rec = G.ev;
    try { m.update(dt); } finally { this.rec = null; }
    for (const p of m.players) if (p.want) for (const k in p.want) p.want[k] = Math.max(0, p.want[k] - dt);
    if (!m.winner && m.time > 0 && !m.players.some(p => p.ctrl && p.alive) && (G.outT += dt) > 2.5) this.conclude(m); // (only bots left)
    G.acc += dt;
    if (G.acc >= NET.every || m.winner || m.over) {
      G.acc = Math.min(G.acc - NET.every, NET.every);
      this.sendState(m, G);
      if (m.winner || m.over) { G.done = true; if (!m.winner) this.all({ t: 'end' }); }
      if (m.over) this.matchOver(m);
    }
  },
  sendState(m, G) {
    const full = NetSync.encode(m), whole = G.prev ? undefined : 1, d = NetSync.diff(G.prev, full), ev = G.ev.splice(0);
    G.prev = full;
    for (const k of NetSync.FX) for (const x of m[k]) { // new cards, rings, titles...
      if (x.n) continue;
      const o = {};
      for (const q of Object.keys(x)) if (q !== 'k') o[q] = q === 'p' ? { $p: x.p.k } : typeof x[q] === 'number' ? NetSync.num(x[q]) : x[q];
      x.n = 1;
      ev.push(['f', x.k === undefined ? -1 : x.k, k, o]);
    }
    // (a list, not one text for everybody: each guest gets its own last input back)
    for (const p of this.guests()) {
      const I = G.in[p.id];
      if (G.seats.some(s => s.pid === p.id)) this.send(p.id, { t: 's', n: G.n, d, full: whole, e: ev.length ? ev : undefined, a: I ? [I.ack, NetSync.num(I.u), NetSync.num(I.v)] : undefined });
    }
  },
  // Nobody but bots left: the one with the most lives has it.
  conclude(m) {
    const alive = m.alivePlayers().sort((a, b) => b.lives - a.lives);
    if (!alive.length) return;
    m.endPlay();
    if (m.teams) { m.winTeam = alive[0].team; for (const q of m.players) q.place = q.team === m.winTeam ? 1 : 3; }
    else alive.forEach((p, k) => { p.place = k + 1; });
    m.winner = alive[0]; m.victoryT = 0; m.endTimer = 6;
  },
  matchOver(m) { // (the host) keep the room's score
    if (!this.playing) return;
    this.playing = false;
    this.M.seats.forEach((s, k) => {
      const p = this.players.find(q => q.id === s.pid), won = m.teams ? m.players[k].team === m.winTeam : m.winner === m.players[k];
      if (p && won) p.wins++;
    });
    this.share();
  },

  // ---- a guest's match ----
  guestTick(m, G, dt) {
    if (m.winner && !m.puppet) { m.update(dt); return; } // (won: the ending plays by itself)
    const quietFor = (performance.now() - this.heard) / 1000;
    if (quietFor > NET.lost) { this.hostLost(); return; }
    this.lag = quietFor > 1.5;
    this.quiet = Sound.silent;
    if (G.fresh && G.shadow) { G.fresh = false; this.rebase(m, G); }
    if (m.winner) { m.puppet = false; m.over = false; this.playEvents(m, G); return; }
    if (G.ended) { m.over = true; return; }
    if (!G.live || !G.shadow || this.lag) return;
    const i = this.menu ? { move: 0, push: false, boost: false, ability: false } : Input.drive('solo', m.me.i);
    const f = { s: ++G.seq, dt, i };
    G.pend.push(f);
    if (G.pend.length > 120) G.pend.shift();
    this.step(m, f, true);
    this.playEvents(m, G);
    for (const b of m.balls) if (b.ox || b.oy) { const k = Math.exp(-dt * 11); b.ox *= k; b.oy *= k; }
    for (const p of m.players) if (p.ou) p.ou *= Math.exp(-dt * 11);
    // the frames the host hasn't answered yet (a lost message is made up by the next one)
    if (G.seq % 2 === 0 || i.push || i.ability || i.boost) {
      const f = G.pend.slice(-12), me = m.me;
      this.send(this.hostId, { t: 'i', n: G.n, s: f[0].s, f: f.map(q => (q.i.push ? 1 : 0) | (q.i.boost ? 2 : 0) | (q.i.ability ? 4 : 0)), u: NetSync.num(me.u), v: NetSync.num(me.vel) }, 'unreliable');
    }
  },
  // One frame of the puppet match. front: a new frame (your own hits make their sounds and effects), else a replay.
  step(m, f, front) {
    const say = UI.say, quiet = Sound.silent;
    this.front = front; this.now = f.i;
    Sound.silent = true;
    if (!front) UI.say = () => {};
    try { m.update(f.dt); } finally { Sound.silent = quiet; UI.say = say; this.front = false; this.now = null; }
    if (front) for (const k of NetSync.FX) if (m[k].some(x => !x.n)) m[k] = m[k].filter(x => x.n); // (the host's come with its events)
  },
  // The host's latest state, with everything you've done since played on top of it.
  rebase(m, G) {
    const was = new Map(m.balls.filter(b => b.nid).map(b => [b.nid, [b.x + (b.ox || 0), b.y + (b.oy || 0)]])), us = m.players.map(p => p.u + (p.ou || 0));
    const trails = new Map(m.balls.map(b => [b, b.trail])), first = !G.based, keep = {};
    G.based = true;
    NetSync.decode(m, G.shadow);
    const me = m.me;
    if (G.ack) {
      G.pend = G.pend.filter(f => f.s > G.ack[0]);
      if (me.alive && !(me.stun > 0)) { me.u = G.ack[1]; me.vel = G.ack[2]; }
    }
    if (m.winner) return;
    for (const k of [...NetSync.FX, 'particles', 'banner']) { keep[k] = m[k]; m[k] = k === 'banner' ? null : []; } // (a replay leaves the effects alone)
    const old = G.pend.slice(0, -NET.replay), late = G.pend.slice(-NET.replay);
    for (const f of old) { this.now = f.i; const q = Sound.silent; Sound.silent = true; m.updatePaddle(me, f.dt); Sound.silent = q; this.now = null; }
    for (const f of late) this.step(m, f, false);
    Object.assign(m, keep);
    for (const b of m.balls) {
      b.trail = trails.get(b) || [];
      const w = was.get(b.nid);
      b.ox = w ? w[0] - b.x : 0; b.oy = w ? w[1] - b.y : 0;
      if (Math.hypot(b.ox, b.oy) > 130) b.ox = b.oy = 0; // (it went through a portal, or was served afresh)
    }
    m.players.forEach((p, k) => { p.ou = first || Math.abs(us[k] - p.u) > 160 ? 0 : us[k] - p.u; });
  },
  playEvents(m, G) {
    const me = m.me.k;
    for (const e of G.evIn.splice(0)) {
      try {
        const [kind, k] = e;
        if (k === me) continue; // (your own: you've seen and heard them already)
        if (kind === 's') { if (this.SOUNDS.includes(e[2])) Sound[e[2]](...e.slice(3)); }
        else if (kind === 'b') Match.prototype.burst.call(m, +e[2], +e[3], String(e[4]), Math.min(60, +e[5]), +e[6]);
        else if (kind === 'f' && NetSync.FX.includes(e[2])) {
          const x = { ...e[3], n: 1 }, L = e[2];
          if (x.p) x.p = m.players[x.p.$p];
          if (L === 'callouts') m.callouts = m.callouts.filter(c => c.p !== x.p);
          if (L === 'notices') m.notices = m.notices.filter(q => q.key !== x.key);
          if (m[L].length < 40) m[L].push(x);
        }
      } catch (err) { /* a stray event */ }
    }
  },
  // Around drawing: bolts and sleds a correction moved glide to their new spot instead of jumping.
  nudge(m, d) {
    if (!m.puppet) return;
    for (const b of m.balls) if (b.ox || b.oy) { b.x += b.ox * d; b.y += b.oy * d; }
    for (const p of m.players) if (p.ou) p.u += p.ou * d;
  },
  ping() { const N = this.net, p = N && (this.hosting ? [...N.peers.values()][0] : N.peers.get(this.hostId)); return p && p.latency ? Math.round(p.latency.average || p.latency.last || 0) : 0; },

  // A browser stops drawing a tab that's hidden, which would freeze the match for everybody: while one's on, a timer in
  // a worker (those keep running) makes the frames whenever the browser doesn't (unseen: without drawing the arena).
  keepAlive(on) {
    if (!on) { if (this.clock) { this.clock.stop(); this.clock = null; } return; }
    if (this.clock) return;
    const beat = () => { if (performance.now() - (this.drawnAt || 0) > 90) { this.unseen = true; try { runFrame(performance.now()); } catch (e) { console.error(e); } this.unseen = false; } };
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),20)'], { type: 'text/javascript' })), w = new Worker(url);
      w.onmessage = beat;
      this.clock = { stop: () => { w.terminate(); URL.revokeObjectURL(url); } };
    } catch (e) { const t = setInterval(beat, 50); this.clock = { stop: () => clearInterval(t) }; }
  },
};
