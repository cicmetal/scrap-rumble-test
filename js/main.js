// Game loop, screen switching, keyboard shortcuts and canvas scaling.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const game = {
  state: 'loading', // loading | title | select | shop | cup | vs | play | paused | report | results | cupResults | online | lobby (js/online.js)
  mode: 'quick',  // 'quick' (one match) or 'cup' (a Scrap Cup stage)
  match: null,
  results: null,
  cursor: 0,      // highlighted bot on the select screen
  vsT: 0,
  giveUpT: 0,     // "press again to give up" window on the cup screen

  toTitle() { Net.leave(); this.state = 'title'; this.match = null; this.brief = null; this.set = null; this.settingsOpen = this.creditsOpen = this.dailyOpen = false; },

  toSelect(mode = 'quick') {
    this.mode = mode;
    this.cupSwap = false;
    this.cursor = Math.max(0, CHARACTERS.findIndex(c => c.id === Save.data.selected));
    // Local co-op: everyone picks at once on one screen. Each player is a device (see CONTROLS: kb1 the W A S D
    // side of the keyboard, kb2 the arrows, pad0..3 a controller each) with a slot { dev, cur, ready }: player 1
    // is whoever opened the screen; the others join by pressing their device's join key (E / ENTER / A).
    // Up to 4 in Versus. CHANGE BOT keeps last game's players.
    this.coopSel = null;
    if (mode === 'versus') {
      const max = COOP_MAX, s = this.coopSel = { max, slots: [], goT: 0 };
      const live = dev => CONTROLS[dev].pad === undefined || Input.padOn(CONTROLS[dev].pad); // (a controller still plugged in)
      const last = (this.coopHumans || []).filter(h => CONTROLS[h.dev] && live(h.dev)).slice(0, max);
      if (last.length) for (const h of last) s.slots.push({ dev: h.dev, cur: Math.max(0, CHARACTERS.findIndex(c => c.id === h.id)), ready: false });
      else s.slots.push({ dev: Input.usingPad && Input.padOn(Input.lastPad) ? 'pad' + Input.lastPad : 'kb1', cur: this.cursor, ready: false });
    }
    this.state = 'select';
  },

  // ---- local co-op select (coopSel) ----
  coopSlot(dev) { return this.coopSel ? this.coopSel.slots.findIndex(x => x.dev === dev) : -1; },
  // A device's join / ready key: joins the game if it isn't in yet, else readies up (or un-readies).
  coopAct(dev) {
    const k = this.coopSlot(dev);
    if (k >= 0) { this.coopReady(k); return; }
    const s = this.coopSel, sd = Save.data, n = CHARACTERS.length;
    if (!s || s.goT > 0) return;
    if (s.slots.length >= s.max) { UI.say('The game is full: four players'); return; }
    const taken = s.slots.map(x => x.cur), owned = c => sd.unlocked.includes(CHARACTERS[c].id) && !hiddenBot(CHARACTERS[c]);
    let cur = 0;
    while (cur < n - 1 && (!owned(cur) || taken.includes(cur))) cur++;
    s.slots.push({ dev, cur, ready: false });
    Sound.click();
  },
  // Move player k's cursor (dx, dy on the portrait grid). A ready player has to un-ready first.
  coopMove(k, dx, dy) {
    const s = this.coopSel, n = CHARACTERS.length, C = UI.SEL_COLS, sl = s && s.slots[k]; // (the same 7-wide grid as the one-player select, no RANDOM)
    if (!sl || sl.ready || s.goT > 0) return;
    let c = sl.cur;
    const col = c % C;
    if (dx < 0) c = col === 0 ? Math.min(n - 1, c + C - 1) : c - 1;
    else if (dx > 0) c = col === C - 1 || c === n - 1 ? c - col : c + 1;
    else if (dy < 0 && c >= C) c -= C;
    else if (dy > 0 && c + C < n) c += C;
    if (c === sl.cur) return;
    sl.cur = c;
    Sound.click();
  },
  // Player k locks in (or un-readies) the bot under their cursor. Everyone ready (two or more): the match starts.
  coopReady(k) {
    const s = this.coopSel, sd = Save.data, sl = s && s.slots[k];
    if (!sl || s.goT > 0) return;
    if (sl.ready) { sl.ready = false; Sound.click(); return; }
    const c = CHARACTERS[sl.cur], other = s.slots.findIndex((x, j) => j !== k && x.ready && x.cur === sl.cur);
    if (!sd.unlocked.includes(c.id)) { UI.say(hiddenBot(c) ? 'That bot is still a secret' : `${unlockText(c, sd)} to unlock ${c.name}`); return; }
    if (other >= 0) { UI.say(`Player ${other + 1} has ${c.name}: pick another bot`); return; }
    sl.ready = true;
    Sound.click();
    if (s.slots.length >= 2 && s.slots.every(x => x.ready)) s.goT = 0.8; // (a beat to see everyone READY before the VS screen)
  },
  // Player k drops out (B on a controller); player 1 leaving goes back to the menu.
  coopLeave(k) {
    const s = this.coopSel;
    if (!s || s.goT > 0) return;
    if (k <= 0) { this.coopSel = null; this.toTitle(); return; }
    s.slots.splice(k, 1);
    Sound.click();
  },
  // A controller on the co-op select: the stick or d-pad moves its cursor, A joins / readies, B un-readies / leaves.
  coopPad(n, b, dir) {
    const dev = 'pad' + n, k = this.coopSlot(dev);
    if (dir) { if (k >= 0) this.coopMove(k, dir[0], dir[1]); }
    else if (b === 'A' || b === 'Start') this.coopAct(dev);
    else if ((b === 'B' || b === 'Back') && k >= 0) { if (this.coopSel.slots[k].ready) this.coopReady(k); else this.coopLeave(k); }
  },

  coopStart() {
    const s = this.coopSel, sd = Save.data;
    sd.selected = CHARACTERS[s.slots[0].cur].id;
    this.coopHumans = s.slots.map(x => ({ dev: x.dev, ctrl: x.dev, id: CHARACTERS[x.cur].id }));
    Save.write();
    this.coopSel = null;
    this.toArena();
  },

  // Confirm the highlighted bot. Locked bots are won in the Scrap Cup, never bought.
  confirmSelect() {
    const sd = Save.data;
    if (this.cursor >= CHARACTERS.length) { // RANDOM: any bot you have (not the one player 1 took)
      const pool = CHARACTERS.map((c, k) => k).filter(k => sd.unlocked.includes(CHARACTERS[k].id) && !hiddenBot(CHARACTERS[k]));
      this.cursor = pick(pool);
      UI.say(`Random: ${CHARACTERS[this.cursor].name}!`);
    }
    const c = CHARACTERS[this.cursor];
    if (!sd.unlocked.includes(c.id)) {
      UI.say(hiddenBot(c) ? unlockText(c, sd) : `${unlockText(c, sd)} to unlock ${c.name}`);
      return;
    }
    sd.selected = c.id;
    Save.write();
    if (this.cupSwap) this.swapCupBot(c.id);
    else if (this.mode === 'cup') this.startCup();
    else if (['vault', 'neon', 'duel', 'camtest', 'bosstest', 'training'].includes(this.mode)) this.rematch(); // (CHANGE BOT from their results)
    else this.startVS();
  },
  // CHANGE BOT on the results screen: pick a bot for the same mode again (2v2, co-op, the vault...), not a quick match.
  changeBot() { this.set = null; this.toSelect(this.mode === 'cup' ? 'quick' : this.mode); },

  // ---------- Versus: 2 to 4 local players (coopHumans, from the co-op select) ----------
  // The arena screen next: pick an arena (the highlighted one plays behind it, see updateDemo) and the rules
  // (Save.data.party). A set is rounds on it until somebody has enough round wins (set: { need, wins, round }).
  // Free for all: everyone on their own wall (two players face to face). 2v2: P1 + P2 the Blue Team, P3 + P4 the
  // Red Team. Bots (or plain wall, with them off) on the walls nobody plays.
  // (both need a keyboard or controllers: not on a phone)
  toVersus() { if (Input.touch && !Input.padCount()) UI.say('Versus needs a keyboard or controllers'); else this.toSelect('versus'); },
  // Online (js/net.js, js/online.js): host a game or join one by code, invite link or the public list. link: a code from
  // an invite link, joined straight away.
  toOnline(link = '') {
    this.set = null; this.match = null;
    this.state = 'online';
    Net.err = '';
    UI.codeTyped = '';
    if (link) Net.join(link); else Net.refresh();
  },
  toArena(keepSet = false) {
    if (!keepSet) this.set = null;
    this.state = 'arena';
    this.arenaHold = 0;
    this.match = null;
    this.results = null;
  },
  arenaMove(d) { // through the cards: the arenas, then RANDOM (-1)
    const P = Save.data.party, n = VERSUS_ARENAS().length;
    const k = (P.arena < 0 ? n : P.arena) + d;
    if (k < 0 || k > n) return;
    P.arena = k === n ? -1 : k;
    this.arenaHold = 0;
    Save.write();
    Sound.click();
  },
  // A rule's next choice (the arena screen's buttons, or its keys). 2v2 always needs four sleds: no "bots off".
  partyRule(what) {
    const P = Save.data.party, next = (list, v) => list[(list.indexOf(v) + 1) % list.length];
    if (what === 'rule') { P.rule = P.rule === 'ffa' ? '2v2' : 'ffa'; if (P.rule === '2v2' && P.bots < 0) P.bots = 0; }
    else if (what === 'lives') P.lives = next(PARTY.lives, P.lives);
    else if (what === 'wins') P.wins = next(PARTY.wins, P.wins);
    else if (what === 'bots') P.bots = P.bots + 1 >= AI_LEVELS.length ? (P.rule === '2v2' ? 0 : -1) : P.bots + 1;
    Save.write();
    Sound.click();
  },
  partyBotsOff() { const P = Save.data.party; return P.bots < 0 && P.rule === 'ffa'; },
  startVersus() {
    const P = Save.data.party, list = VERSUS_ARENAS(), humans = this.coopHumans, team = P.rule === '2v2';
    const s0 = this.set; // (a new set once one's won, or when the mode or the wins needed changed mid-set)
    if (!s0 || s0.over || s0.team !== team || s0.need !== P.wins) this.set = { need: P.wins, wins: {}, round: 0, team };
    const s = this.set;
    s.round++;
    const base = P.arena >= 0 ? list[P.arena] : pick(list);
    const stage = { ...base, label: `${team ? '2v2' : 'FREE FOR ALL'}  ·  ROUND ${s.round}` };
    const noBots = this.partyBotsOff() && humans.length >= 2;
    // (the bots' level sets the bolts' pace too: with the bots off, Pro's)
    this.match = new Match(humans[0].id, P.bots >= 0 ? P.bots : 1, { stage, party: { lives: P.lives, noBots },
      ...(team ? { teams: { coop: true, humans } } : { humans }) });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },
  // A Versus round's over: a round win to its winner (a player's seat, or a team), and the set to them at s.need.
  // Who's who is kept by seat (p.k), which stays the same for every round of a set.
  scoreRound(m) {
    const s = this.set;
    if (!s) return null;
    const key = s.team ? (m.winTeam !== undefined && m.winTeam !== null ? 't' + m.winTeam : null) : m.winner ? 'p' + m.winner.k : null;
    if (key) s.wins[key] = (s.wins[key] || 0) + 1;
    s.last = key;
    if (key && s.wins[key] >= s.need) { s.over = true; s.champ = key; }
    return { ...s, wins: { ...s.wins } };
  },

  // ---------- Scrap Cup ----------

  toCup() {
    if (Save.data.cup) { this.mode = 'cup'; this.state = 'cup'; this.giveUpT = 0; }
    else this.toDifficulty('cup');
  },

  // Drop the cup in progress and pick a bot for a new one. Asks twice, like giving up.
  newCup() {
    if (this.giveUpT <= 0) { this.giveUpT = 2.5; UI.say('Press NEW CUP again to drop your current cup'); return; }
    Save.data.cup = null;
    Save.write();
    this.giveUpT = 0;
    this.toDifficulty('cup');
  },

  // The difficulty screen (UI.drawDifficulty), after picking a Scrap Cup or a Quick Match and before the bot: three
  // cards, Rookie, Pro and Champion. diffNext: the mode it leads to; diffCursor: the card highlighted (the last pick).
  // A cup keeps the difficulty it starts on (Save.data.cup.diff); quick matches use the last one picked.
  diffNext: 'quick', diffCursor: 0,
  toDifficulty(next) {
    this.diffNext = next;
    this.diffCursor = Save.data.difficulty;
    this.state = 'difficulty';
  },
  chooseDifficulty(k = this.diffCursor) {
    Save.data.difficulty = k;
    Save.write();
    Sound.click();
    this.fromDifficulty = true;
    this.toSelect(this.diffNext);
  },
  // BACK on the bot select: to the difficulty screen it came from, else the title
  selectBack() {
    if (this.cupSwap) { this.cupSwap = false; this.state = 'cup'; return; }
    if (this.fromDifficulty && (this.mode === 'cup' || this.mode === 'quick') && !this.p2Turn) this.toDifficulty(this.mode);
    else this.toTitle();
  },

  // A new cup: the same 3 rivals for all 10 stages, led by the difficulty's featured (unlockable) bot.
  startCup() {
    const sd = Save.data, me = sd.selected;
    const featured = CHARACTERS.find(c => c.unlock && c.unlock.cup === sd.difficulty && c.id !== me);
    const others = shuffle(CHARACTERS.filter(c => c.id !== me && c !== featured && rosterBot(c)));
    const rivals = [featured, ...others].filter(Boolean).slice(0, 3).map(c => c.id);
    const pts = {};
    for (const id of [me, ...rivals]) pts[id] = 0;
    sd.cup = { diff: sd.difficulty, bot: me, rivals, featured: featured ? featured.id : null, stage: 0, pts, places: [] };
    Save.write();
    this.mode = 'cup';
    this.state = 'cup';
    this.giveUpT = 0;
  },

  // CHANGE BOT on the cup's screen: pick another bot and go on where you were, with your points. If a rival drives the
  // one you want, it takes over your old one (with its own points).
  changeCupBot() {
    const id = Save.data.cup.bot;
    this.giveUpT = 0;
    this.toSelect('cup');
    this.cupSwap = true;
    this.cursor = Math.max(0, CHARACTERS.findIndex(c => c.id === id));
  },
  swapCupBot(id) {
    const c = Save.data.cup, old = c.bot, k = c.rivals.indexOf(id);
    if (id !== old) {
      const mine = c.pts[old], theirs = c.pts[id];
      if (k >= 0) { c.rivals[k] = old; c.pts[old] = theirs; } else delete c.pts[old];
      c.pts[id] = mine; c.bot = id;
      Save.write();
    }
    this.cupSwap = false;
    this.state = 'cup';
  },

  playStage() {
    const c = Save.data.cup, st = STAGES[c.stage];
    if (c.vaultNext) { this.startVault(true, true); return; } // (the Gold Vault bonus stage, earned at Rustbeard's Cove)
    let rivals = c.rivals;
    if (st.boss) { // the boss takes the top wall: the leading rival sits this one out (the top side is rivals[1])
      const lead = [...rivals].sort((a, b) => c.pts[b] - c.pts[a])[0];
      const rest = rivals.filter(id => id !== lead);
      rivals = [rest[0], lead, rest[1]];
    }
    this.mode = 'cup';
    this.match = new Match(c.bot, c.diff, { rivals, stage: st, stageNo: c.stage + 1 });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  // Testing: play cup stage n (0-based) right away, starting a cup with the selected bot if there isn't one.
  jumpToStage(n) {
    if (!Save.data.cup) this.startCup();
    Save.data.cup.stage = n;
    Save.write();
    UI.say(`Stage ${n + 1}: ${STAGES[n].name}`);
    this.playStage();
  },

  giveUpCup() {
    if (this.giveUpT <= 0) { this.giveUpT = 2.5; UI.say('Press GIVE UP again to quit this cup'); return; }
    Save.data.cup = null;
    Save.write();
    this.toTitle();
  },

  // Standings: most points first; ties go to the better finish in the latest stage.
  standings(pts, lastPlace = {}) {
    return Object.keys(pts).sort((a, b) => pts[b] - pts[a] || (lastPlace[a] || 9) - (lastPlace[b] || 9));
  },

  cupContinue() {
    if (this.results && this.results.cup.final) this.toTitle();
    else { this.state = 'cup'; this.giveUpT = 0; }
  },

  // ---------- shop ----------
  shopTabId: 'bolts',
  shopCursor: 0,
  shopFrom: 'title',

  // The tab's items. Bolts: the ball skins. Skins: every bot's skins, whichever bot you play. kind: 'bolt' or 'skin'.
  shopInfo() {
    return { items: this.shopTabId === 'bolts' ? BOLT_SKINS.map(s => ({ ...s, kind: 'bolt' }))
      : CHARACTERS.flatMap(c => SLED_DESIGNS.filter(d => d.bot === c.id).map(d => ({ ...d, kind: 'skin', char: c }))) }; // (in the roster's order)
  },
  shopOwned(it) {
    const sd = Save.data;
    return it.kind === 'bolt' ? sd.skins.includes(it.id) : sd.designs.includes(it.bot + '__' + it.id);
  },
  shopEquipped(it) { return it.kind === 'bolt' ? Save.data.skin === it.id : sledDesign(it.bot) === it.id; },
  shopHasBot(it) { return it.kind === 'bolt' || Save.data.unlocked.includes(it.bot); }, // (no buying a skin for a bot you can't play)
  shopEquip(it) {
    if (it.kind === 'bolt') Save.data.skin = it.id;
    else Save.data.design[it.bot] = it.id;
  },

  toShop() {
    this.shopFrom = this.state;
    this.state = 'shop';
    this.shopTab(this.shopTabId);
  },

  shopTab(id) {
    this.shopTabId = id;
    const items = this.shopInfo().items; // (starts on the ball you use, or on your bot's skin: the one it wears, if any)
    const mine = items.filter(i => i.kind === 'bolt' || i.bot === Save.data.selected);
    this.shopCursor = Math.max(0, items.indexOf(mine.find(i => this.shopEquipped(i)) || mine[0]));
  },

  // The notice about the old sled paints' coins (Save.refund) is read: keep the coins. shop: on to the skins.
  refundDone(shop) {
    Save.refund = 0;
    Save.write();
    Sound.buy();
    if (shop) { this.shopTabId = 'skins'; this.toShop(); }
  },

  shopBack() { this.state = this.shopFrom; },

  // Equip the highlighted item, or buy (and equip) it if affordable. A skin that's on comes off again.
  shopConfirm() {
    const sd = Save.data, it = this.shopInfo().items[this.shopCursor];
    if (!it) return;
    if (!this.shopHasBot(it)) { UI.say(hiddenBot(it.char) ? 'That bot is still a secret' : `${unlockText(it.char, sd)} to unlock ${it.char.name}`); return; }
    if (!this.shopOwned(it)) {
      if (it.earn) { UI.say(`${it.name}: ${earnText(it.earn)} to earn it`); return; } // (trophy skins are never sold)
      if (sd.coins < it.cost) { UI.say(`${it.name} needs ${it.cost - sd.coins} more coins`); return; }
      sd.coins -= it.cost;
      if (it.kind === 'bolt') sd.skins.push(it.id);
      else sd.designs.push(it.bot + '__' + it.id);
      Sound.buy();
      UI.say(`Unlocked ${it.name}!`);
    } else if (!this.shopEquipped(it)) {
      Sound.click();
      UI.say(it.kind === 'skin' ? `${it.char.name} wears ${it.name}` : `${it.name} equipped`);
    } else if (it.kind === 'skin') {
      delete sd.design[it.bot];
      Sound.click();
      UI.say(`${it.char.name} is back in ${it.char.name}'s own look`);
      Save.write();
      return;
    }
    this.shopEquip(it);
    Save.write();
  },

  // Quick Match's arena: the Sky Shipyard's calm dock (no stage at all) and the homes outside the cup take turns, in a new order each
  // round, never the same one twice in a row.
  quickArena() {
    if (!this.quickBag || !this.quickBag.length) { this.quickBag = shuffle([null, ...HOME_ARENAS]); if (this.quickBag[this.quickBag.length - 1] === this.quickLast) this.quickBag.reverse(); }
    const s = this.quickLast = this.quickBag.pop(); return s && { ...s, label: 'QUICK MATCH' };
  },
  startVS() {
    this.mode = 'quick';
    this.match = new Match(Save.data.selected, Save.data.difficulty, { stage: this.quickArena() });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  // The Gold Vault: a duel against Nugget, the Vault Keeper, on the top wall (the side walls sealed). cup: the cup's
  // bonus stage (after Rustbeard's Cove, his chest cracked open: Save.data.cup.vaultNext), with the cup's bot and
  // difficulty; otherwise a test run (the test menu, G).
  startVault(test = false, cup = false) {
    const sd = Save.data, c = cup && sd.cup;
    if (!test && !c) return;
    this.mode = 'vault';
    this.cupVault = !!c;
    const bot = c ? c.bot : sd.selected, me = bot === VAULT_STAGE.rival ? 'sprocket' : bot; // (Nugget can't duel himself)
    const filler = CHARACTERS.find(ch => ch.id !== me && ch.id !== VAULT_STAGE.rival).id; // (the side seats sit out)
    this.match = new Match(me, c ? c.diff : sd.difficulty, { stage: c ? { ...VAULT_STAGE, bonus: true } : VAULT_STAGE, rivals: [filler, VAULT_STAGE.rival, filler] }); // (bonus: its cinematic intro, BONUS_CINE)
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  // The experimental neon arena: a one-off match against three random bots.
  startNeon() {
    this.mode = 'neon';
    this.match = new Match(Save.data.selected, Save.data.difficulty, { stage: NEON_STAGE });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  // Testing only: the plain 1v1 duel (DUEL_STAGE), you against one bot on the opposite wall.
  startDuel() {
    this.mode = 'duel';
    this.match = new Match(Save.data.selected, Save.data.difficulty, { stage: DUEL_STAGE });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  // Testing only: Rustbeard redesigned (BOSS_TEST_STAGE): docked on the top wall, cannons on his corner pillars.
  // partner: a bot shares your wall (the co-op version, half a wall each).
  startBossTest(partner = this.bossPartner) {
    this.mode = 'bosstest';
    this.bossPartner = !!partner;
    const sd = Save.data, me = sd.selected;
    const mate = partner && pick(CHARACTERS.filter(c => c.id !== me && !hiddenBot(c) && sd.unlocked.includes(c.id))) || null;
    this.match = new Match(me, sd.difficulty, { stage: BOSS_TEST_STAGE(),
      ...(mate ? { teams: { coop: true, humans: [{ id: me, ctrl: 'solo' }, { id: mate.id, ctrl: null }] } } : {}) });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  // Testing only: the camera test arena (CAM_STAGE): a normal match where C / V or 1-9, 0 switch the camera angle.
  startCamTest() {
    this.mode = 'camtest';
    this.match = new Match(Save.data.selected, Save.data.difficulty, { stage: CAM_STAGE });
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },

  rematch() {
    if (this.mode === 'duel') this.startDuel();
    else if (this.mode === 'camtest') this.startCamTest();
    else if (this.mode === 'bosstest') this.startBossTest();
    else if (this.mode === 'vault') this.startVault(true, this.cupVault);
    else if (this.mode === 'neon') this.startNeon();
    else if (this.mode === 'versus') this.startVersus();
    else if (this.mode === 'training') this.startTraining();
    else this.startVS();
  },

  // The music for what's on screen: the menu track, or the match's (ARENA_MUSIC in config.js says which arena
  // plays what; an arena that isn't in it gets one of the two battle tracks).
  musicFor() {
    const m = this.match;
    if (!m || !['vs', 'play', 'paused'].includes(this.state)) return 'menu';
    const own = ARENA_MUSIC[m.stage ? m.stage.theme : 'yard'];
    if (own) return own;
    if (m.boss) return 'boss';
    return m.music || (m.music = pick(['battle-1', 'battle-2']));
  },

  // The title's background: four bots playing a real match by themselves, silently, on a random arena (a new
  // one when it ends, or after a minute and a half).
  demo: null,
  // Start-up: the loading screen stays up until every model and texture is in, then the title's demo match is built
  // and drawn a few times behind it (its shaders compiled, its stage's textures fetched), so the title appears whole
  // and smooth instead of popping in piece by piece. Gives up waiting after 25 s (a very slow line: show what's there).
  boot: { t: 0, phase: 'assets', warm: 0, k: 0, fade: 0 },
  updateBoot(dt) {
    const b = this.boot, fontOk = !document.fonts || document.fonts.check('48px Bungee');
    b.t += dt;
    const can3d = View.mode === '3d' && Render3D.supports(null), lp = Render3D.loadProgress();
    const late = b.t > 25;
    if (b.phase === 'assets') {
      if (!this.demo && !this.nextDemo) { this.nextDemo = pick(VERSUS_ARENAS().filter(s => FIRST_ARENAS.includes(s.theme))); this.nextWait = 0; } // (the title's first arena: its world loads now too, so it's one of the small ones)
      if (can3d) Render3D.need(this.nextDemo);
      b.k = Math.max(b.k, lp.k * 0.85);
      if ((lp.done && fontOk && b.t > 0.3) || late) b.phase = 'warm';
    } else if (b.phase === 'warm') { // build the demo's scene and draw it unseen until its textures are in too
      this.updateDemo(dt);
      if (can3d) this.drawDemo();
      b.warm++;
      b.k = Math.max(b.k, 0.85 + 0.15 * Math.min(1, b.warm / 12));
      if ((b.warm >= 12 && this.demo && Render3D.loadProgress().done) || late) {
        b.phase = 'done'; b.fade = 1; b.k = 1;
        this.state = 'title';
        Portal.loaded();
        Render3D.loadRest();
        Render3D.res = 1; Render3D.fms = null; // (the slow start-up frames shouldn't lower the title's resolution)
      }
    }
  },

  demoDim: 0, // the dark veil over the title's match while it changes arenas (0-1)
  updateDemo(dt) {
    // (a new demo means building a new 3D scene, a short stall: so each one runs until it's decided, up to 4 minutes,
    // and the old one fades to dark first, so the stall happens unseen and the new arena fades in whole)
    // On the Versus arena screen it shows the highlighted arena, once the cursor has rested on it a moment.
    const A = this.state === 'arena' ? Save.data.party.arena : -1, want = A >= 0 ? VERSUS_ARENAS()[A] : null;
    if (this.state === 'arena') this.arenaHold = (this.arenaHold || 0) + dt;
    const swap = want && this.demo && this.demo.stage.name !== want.name && this.arenaHold > 0.3;
    const ending = this.demo && (this.demo.over || this.demo.time > 240 || swap);
    this.demoDim = clamp(this.demoDim + (ending ? dt : -dt) * (swap ? 5 : 2.5), 0, 1);
    // the next arena is picked as the old one starts to fade, and its world fetched (Render3D.need): the new match
    // starts once it's in (or after 10 s in the dark: a very slow line)
    if (!this.demo || ending) {
      if (!this.nextDemo || (want && this.nextDemo.name !== want.name)) { this.nextDemo = want || pick(VERSUS_ARENAS()); this.nextWait = 0; }
      this.nextWait += dt;
    }
    const nextReady = this.nextDemo && (Render3D.need(this.nextDemo) || this.nextWait > 10);
    if ((!this.demo && nextReady) || (ending && this.demoDim >= 1 && nextReady)) {
      const home = this.nextDemo.home; // (the bot that lives there always plays)
      const ids = shuffle(CHARACTERS.filter(c => rosterBot(c) && (!Render3D.ok || Render3D.models['bot:' + c.id])).map(c => c.id)).sort((a, b) => (b === home) - (a === home)).slice(0, 4); // (of those already loaded)
      if (ids.length < 4) ids.push(...CHARACTERS.map(c => c.id).filter(id => !ids.includes(id)).slice(0, 4 - ids.length));
      this.demo = new Match(ids[0], 1, { rivals: ids.slice(1), stage: this.nextDemo });
      this.nextDemo = null;
      for (const p of this.demo.players) { p.ctrl = null; p.human = false; p.pn = 0; }
      this.demo.countdown = 0;
    }
    if (!this.demo || this.demoMaking()) return;
    Sound.silent = true;
    this.demo.update(dt);
    Sound.silent = false;
  },
  demoMaking() { return !!this.demo && View.mode === '3d' && Render3D.supports(this.demo) && (Render3D.match !== this.demo || !!Render3D.warm); },
  drawDemo() {
    if (!this.demo) return;
    if (this.demoMaking()) { // (its arena is still being made, a bit each frame, in the dark)
      this.demoDim = 1;
      Render3D.prepare(this.demo, this.state === 'loading' || document.hidden ? Infinity : 8);
    } else if (View.mode === '3d' && Render3D.supports(this.demo)) {
      Render3D.cinematic = true;
      Render3D.draw(ctx, canvas, this.demo);
      Render3D.cinematic = false;
    }
    else View.drawFlat(ctx, this.demo);
    if (this.demoDim > 0) {
      ctx.fillStyle = `rgba(13,16,36,${this.demoDim})`;
      ctx.fillRect(-SCREEN.ex - 2, -2, W + 2 * SCREEN.ex + 4, H + 4);
    }
  },

  // ---------- daily rewards (DAILY_REWARDS) ----------

  // Today's state: day (0-6) is the streak day you're on, ready whether it can be claimed today. Missing a day
  // starts the streak over. (Dates are the player's local calendar days.)
  daily() {
    const key = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, now = new Date();
    const today = key(now), yesterday = key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const d = Save.data.daily, kept = d.last === today || d.last === yesterday;
    return { day: kept ? d.day : 0, ready: d.last !== today, today };
  },
  // Claim today's reward: coins, or on day 7 a bolt skin you don't own yet. Returns what you got.
  claimDaily() {
    const sd = Save.data, st = this.daily();
    if (!st.ready) return null;
    let prize;
    if (st.day < DAILY_REWARDS.length) prize = { coins: DAILY_REWARDS[st.day] };
    else if (!sd.unlocked.includes('nova')) { prize = { bot: CHARACTERS.find(c => c.id === 'nova') }; sd.unlocked.push('nova'); } // the first full week: Nova
    else {
      const left = BOLT_SKINS.filter(s => !s.earn && !sd.skins.includes(s.id)).map(s => ({ skin: s }));
      prize = left.length ? pick(left) : { coins: DAILY_DAY7_COINS };
      if (prize.skin) sd.skins.push(prize.skin.id);
    }
    if (prize.coins) sd.coins += prize.coins;
    sd.daily = { day: (st.day + 1) % (DAILY_REWARDS.length + 1), last: st.today };
    Save.write();
    Sound.buy();
    this.dailyPrize = { ...prize, t: 0 };
    return prize;
  },

  // PLAY on the title: the mode screen (new players see Training at the top, marked "start here").
  play() { this.state = 'modes'; this.giveUpT = 0; },

  // Training: a short match on the Sky Shipyard (without its cannon) against Rookie bots, with a coach (UI.drawCoach)
  // walking you through the controls one step at a time (coach.step: which step; t: seconds on it; u0: where your
  // sled started).
  startTraining() {
    this.mode = 'training';
    const stage = { ...STAGES[0], label: 'TRAINING', lives: 6, events: [], sky: [] };
    this.match = new Match(Save.data.selected, 0, { stage });
    this.match.coach = { step: 0, t: 0, done: 0, u0: this.match.players[0].u };
    // nobody loses training: you get a big cushion (and can't drop below 1 life, see Match.goal), the bots very little
    for (const p of this.match.players) p.lives = p.maxLives = p.human ? 10 : 4;
    this.results = null;
    this.vsT = 2.4;
    this.state = 'vs';
    Sound.vs();
  },
  // Each coach step ticks off when you've done it (or after a while for the harder ones); the last just says good luck.
  updateCoach(dt) {
    const m = this.match, c = m.coach, p = m.players[0], s = p.stats;
    c.done = Math.max(0, c.done - dt);
    if (m.countdown > 0 || c.step >= COACH_STEPS) return;
    c.t += dt;
    const did = [Math.abs(p.u - c.u0) > 120, s.hits >= 2, s.smashes >= 1 || c.t > 15, s.abilities >= 1 || c.t > 15, c.t > 4][c.step];
    if (!did) return;
    c.step++;
    c.t = 0;
    c.done = 1; // (a tick for a moment)
    if (c.step < COACH_STEPS) Sound.play('cheer');
  },

  // How to play (UI.drawTutorial): tutorial.page is the page showing; null when it's closed.
  tutorial: null,
  // The arena briefing (UI.drawBrief): { from: 'start' } holds the match until FIGHT!, { from: 'pause' } is opened
  // from the pause menu and goes back to it. Shown before every match unless "don't show" is ticked (Save.hideBrief);
  // not in training (it teaches the same thing) or the camera test.
  brief: null,
  wantsBrief(m) { return !!m && !m.net && !Save.data.hideBrief && !m.coach && !(m.stage && m.stage.camTest) && m.players.some(p => p.ctrl); },
  openBrief() { if (this.state === 'paused') this.brief = { from: 'pause' }; },
  closeBrief() { this.brief = null; },
  openTutorial() { this.tutorial = { page: 0 }; },
  closeTutorial() { this.tutorial = null; },

  // Paused: the pause menu. Resumed: a 3-2-1 countdown (resumeT) with the match frozen, so you're ready when it moves.
  resumeT: 0,
  // (online nobody can stop the match: the menu comes up over it, and clicking away, auto, does nothing)
  pause(auto = false) { if (this.match && this.match.net) { if (!auto && this.state === 'play') Net.menu = !Net.menu; return; } if (this.state === 'play' && !this.brief) { this.state = 'paused'; this.resumeT = 0; } }, // (the briefing already holds the match)
  resume() { if (this.state === 'paused') Portal.breakThen(() => this.unpause()); },
  unpause() {
    if (this.state !== 'paused') return;
    this.state = 'play';
    const m = this.match;
    this.resumeT = m && !m.winner && !m.over && m.countdown <= 0 && !(m.humanOut && !m.watching) ? 3 : 0; // (nothing to get ready for otherwise)
    if (this.resumeT) Sound.click();
  },

  // Pay out as soon as the match is decided, so the victory moment can show the coins.
  award() {
    const m = this.match, me = m.me, v = m.vault;
    const placeCoins = (v ? v.sunk * VAULT.coins : REWARDS.place[me.place - 1] || 0) // (the old vault run paid per bolt sunk)
      + (m.keeper ? m.keeper.bonus : 0); // (the Gold Vault's jackpot payouts)
    const koCoins = me.kos * REWARDS.ko;
    const mult = m.level.coinMult;
    const sd = Save.data, cupMode = this.mode === 'cup' && sd.cup;
    let coins = Math.round((placeCoins + koCoins) * mult * (cupMode ? CUP.coinScale : 1));
    const stageCoins = coins;
    let cup = null, vaultOpened = false;
    const unlocks = [], unlock = id => { if (id && !sd.unlocked.includes(id)) { sd.unlocked.push(id); unlocks.push(id); } };
    if (cupMode) {
      // stage-count and boss unlocks, and the gold vents that open the vault
      if (me.place === 1) sd.stageWins++;
      for (const ch of CHARACTERS) {
        const u = ch.unlock || {};
        if (u.stages && sd.stageWins >= u.stages) unlock(ch.id);
        if (u.boss && m.boss && me.place === 1 && m.stage.boss === u.boss && m.difficulty >= (u.diff || 0)) unlock(ch.id);
      }
      if (m.boss) sd.goldVents += m.ventHits;
    }
    if (this.mode === 'vault' && me.place === 1) unlock(VAULT_STAGE.rival);
    const cupVault = this.mode === 'vault' && this.cupVault && sd.cup && sd.cup.vaultNext;
    if (cupVault) { // the cup's bonus stage is played: no points, and the cup goes on to its next stage
      sd.cup.vaultNext = false;
      sd.cup.vaultWon = me.place === 1;
    }
    if (cupMode) {
      // cup stage: hand out points, move the cup on, and settle it after the last stage
      const c = sd.cup, gains = {}, lastPlace = {};
      for (const p of m.players) {
        gains[p.char.id] = p.sitOut ? CUP.sitOutPoints : CUP.points[p.place - 1] || 0;
        lastPlace[p.char.id] = p.place;
        c.pts[p.char.id] += gains[p.char.id];
      }
      c.places.push(me.place);
      const stageIdx = c.stage++;
      const standings = this.standings(c.pts, lastPlace);
      // lose to a boss (it's still standing when the stage ends) and you're out of the cup: a new one starts at stage 1
      const out = !!m.boss && m.boss.hp > 0;
      cup = { stageIdx, gains, pts: { ...c.pts }, standings, final: c.stage >= CUP.stages || out, out, boss: !!m.boss,
        bossName: m.boss && m.boss.def.name, bossColor: m.boss && m.boss.def.color,
        ventHits: m.ventHits, goldVents: sd.goldVents, stored: m.stored, holdBolts: sd.holdBolts, ship: !!(m.boss && m.boss.sled), featured: c.featured, bot: c.bot, diff: c.diff, places: [...c.places] };
      if (out) sd.cup = null;
      else if (m.treasure && !cup.final) { c.vaultNext = true; vaultOpened = true; } // (his chest cracked open and him sunk: the Gold Vault is next)
      if (!out && cup.final) {
        cup.place = standings.indexOf(c.bot) + 1;
        cup.bonus = Math.round(CUP.bonus[cup.place - 1] * mult);
        coins += cup.bonus;
        sd.cupBest[c.diff] = sd.cupBest[c.diff] ? Math.min(sd.cupBest[c.diff], cup.place) : cup.place;
        if (cup.place === 1) {
          if (!sd.cupsWon.includes(c.diff)) sd.cupsWon.push(c.diff);
          unlock(c.featured);
        }
        if (c.places.every(pl => pl === 1) && c.vaultWon) unlock('haru'); // (Haru: 1st on every stage, the Gold Vault won too)
        sd.cup = null;
      }
    }
    sd.coins += coins;
    sd.matches++;
    if (me.place === 1) sd.wins++;
    // trophy bolt skins (BOLT_SKINS earn): a boss beaten, the vault cleared, enough wins, a match's feats
    const won = me.place === 1, skins = [];
    for (const s of BOLT_SKINS) {
      const e = s.earn;
      if (!e || sd.skins.includes(s.id)) continue;
      if ((e.boss && won && m.boss && m.stage.boss === e.boss) || (e.vault && won && this.mode === 'vault') || (e.wins && sd.wins >= e.wins)
        || (e.goals && me.stats.goals >= e.goals) || (e.flawless && won && !v && !m.boss && me.lives >= me.maxLives)) {
        sd.skins.push(s.id);
        skins.push(s);
      }
    }
    if (skins.length) UI.say(`New bolt skin${skins.length > 1 ? 's' : ''}: ${skins.map(s => s.name).join(', ')}! Equip it in the shop`, true);
    // the player's numbers for the match report, and which of them beat their personal best
    if (m.coach) sd.trained = true; // (training's done once its match is: PLAY opens the mode screen from now on)
    const stats = { ...me.stats, kos: me.kos, dmg: me.dmg, lives: me.lives, ...(v ? { cleared: v.cleared, sunk: v.sunk } : {}) };
    sd.best = sd.best || {};
    const bests = [];
    const keys = v ? ['cleared', 'sunk', 'hits', 'smashes'] : ['hits', 'smashes', 'goals', 'kos', ...(m.boss ? ['dmg'] : []), 'alive'];
    for (const key of keys) {
      if (stats[key] > (sd.best[key] || 0)) { if (sd.best[key] !== undefined) bests.push(key); sd.best[key] = Math.floor(stats[key]); }
    }
    Save.write();
    this.results = {
      place: me.place, placeCoins, koCoins, kos: me.kos, mult, coins, stageCoins, cup, unlocks, vaultOpened,
      vault: this.mode === 'vault', cupVault, ranking: [...m.players].filter(p => !p.sitOut).sort((a, b) => a.place - b.place),
      stats, bests, boss: m.boss && { name: m.boss.def.name, color: m.boss.def.color, broken: m.boss.hp <= 0, track: !!m.boss.track, solo: !!m.boss.solo, words: m.boss.def.words },
      won: me.place === 1, bot: me.char, maxLives: me.maxLives, players: m.players.filter(p => !p.sitOut).length,
      vaultRun: v && { cleared: v.cleared, sunk: v.sunk, target: v.target },
      teams: !!m.teams, winTeam: m.winTeam,
      // local co-op: every local player's bot and numbers, for the report's columns (versus: they were on both teams)
      locals: m.coop ? m.players.filter(p => p.pn && !p.sitOut)
        .map(p => ({ pn: p.pn, char: p.char, team: p.team, human: p.human, name: p.name, design: p.design, stats: { ...p.stats, kos: p.kos, dmg: p.dmg } })) : null,
      online: !!m.net,
      versus: !!(m.versus && m.versus()),
      set: this.mode === 'versus' ? this.scoreRound(m) : null, // (Versus: the round wins so far)
      winner: m.winner ? { pn: m.winner.pn, char: m.winner.char, human: m.winner.human, name: m.winner.name } : null,
      teamLives: m.teams ? [0, 1].map(t => Math.max(0, ...m.players.filter(p => p.team === t && !p.sitOut).map(p => p.lives))) : null,
    };
  },

  // From the match report on to the standings (cup) or the results screen.
  reportContinue() {
    if (UI.time - this.reportShown < 0.6) return; // don't let a held key skip it
    if (this.results.online) { this.match = null; this.state = Net.phase === 'lobby' ? 'lobby' : 'online'; return; }
    if (this.results.cupVault) { this.vaultUnlock = this.results.unlocks.length ? this.results : null; this.mode = 'cup'; this.cupVault = false; this.match = null; this.state = 'cup'; this.giveUpT = 0; return; } // (bonus stage done: back to the cup)
    this.state = this.results.cup ? 'cupResults' : 'results';
    UI.cupResShown = UI.time; // the standings rows slide in from this moment
  },
};

Input.onKey = code => {
  const sd = Save.data, confirm = code === 'Enter' || code === 'Space';
  const tu = game.tutorial;
  if (tu) { // how to play: page through it
    if (code === 'Escape') game.closeTutorial();
    else if (code === 'ArrowLeft' && tu.page > 0) tu.page--;
    else if (code === 'ArrowRight' || confirm) { if (tu.page < TUTORIAL_PAGES - 1) tu.page++; else game.closeTutorial(); }
    return;
  }
  if (game.brief) { // the arena briefing: ENTER / SPACE (or ESC from the pause menu) closes it, D ticks "don't show"
    if (confirm || code === 'Escape' || (code === 'KeyI' && game.brief.from === 'pause')) game.closeBrief();
    else if (code === 'KeyD') { sd.hideBrief = !sd.hideBrief; Save.write(); }
    return;
  }
  switch (game.state) {
    case 'title':
      if (game.testMenu) { if (code === 'Escape') game.testMenu = false; break; }
      if (game.soundTest) { if (code === 'Escape') game.soundTest = false; break; }
      if (game.creditsOpen) { if (code === 'Escape' || confirm) { game.creditsOpen = false; game.settingsOpen = true; } break; }
      if (game.settingsOpen) { if (code === 'Escape' || confirm) game.settingsOpen = false; break; }
      if (Save.refund > 0) { if (confirm || code === 'Escape') game.refundDone(false); break; }
      if (game.dailyOpen) { // claim with ENTER, then ENTER (or ESC) closes
        if (confirm && !game.dailyPrize && game.daily().ready) game.claimDaily();
        else if (confirm || code === 'Escape') { game.dailyOpen = false; game.dailyPrize = null; }
        break;
      }
      if (code === 'KeyT') { game.toVersus(); break; }
      if (code === 'KeyH') { game.openTutorial(); break; }
      if (confirm) game.play();
      else if (code === 'KeyN' && sd.cup) game.newCup();
      else if (code === 'KeyQ') game.toDifficulty('quick');
      else if (code === 'KeyM') UI.say(`Sound: ${Sound.toggleMute()}`);
      else if (code === 'KeyS') game.toShop();
      else if (DEV && code === 'KeyG') game.startVault(true); // testing: play the Gold Vault outside a cup
      else if (DEV && code === 'KeyX') game.startNeon();
      else if (DEV && code === 'KeyY') game.startDuel(); // testing: the plain 1v1 duel
      else if (DEV && code === 'KeyJ') game.startCamTest(); // testing: the camera angles
      else if (DEV && code === 'KeyU') game.startBossTest(false); // testing: Rustbeard redesigned (I: with a bot partner)
      else if (DEV && code === 'KeyI') game.startBossTest(true);
      else if (DEV && /^Digit\d$/.test(code)) game.jumpToStage((+code[5] + 9) % 10); // testing: 1-9, 0 = stage 10
      break;
    case 'modes':
      if (confirm) game.toCup();
      else if (code === 'KeyO') game.toOnline();
      else if (code === 'KeyQ') game.toDifficulty('quick');
      else if (code === 'KeyT') game.toVersus();
      else if (code === 'KeyR') game.startTraining();
      else if (code === 'KeyN' && sd.cup) game.newCup();
      else if (code === 'Escape') game.toTitle();
      break;
    case 'difficulty':
      if (code === 'ArrowLeft' || code === 'ArrowUp') { game.diffCursor = Math.max(0, game.diffCursor - 1); Sound.click(); }
      else if (code === 'ArrowRight' || code === 'ArrowDown') { game.diffCursor = Math.min(AI_LEVELS.length - 1, game.diffCursor + 1); Sound.click(); }
      else if (/^Digit[1-3]$/.test(code)) game.chooseDifficulty(+code[5] - 1);
      else if (confirm) game.chooseDifficulty();
      else if (code === 'Escape') game.state = 'modes';
      break;
    case 'shop': {
      const n = game.shopInfo().items.length, c = game.shopCursor, cols = n > 8 ? 5 : 4; // (as drawShop lays them out)
      if (code === 'ArrowLeft') game.shopCursor = (c + n - 1) % n;
      else if (code === 'ArrowRight') game.shopCursor = (c + 1) % n;
      else if (code === 'ArrowUp' && c >= cols) game.shopCursor -= cols;
      else if (code === 'ArrowDown') game.shopCursor = Math.min(n - 1, c + cols);
      else if (code === 'Tab' || code === 'KeyQ' || code === 'KeyE') game.shopTab(game.shopTabId === 'bolts' ? 'skins' : 'bolts');
      else if (confirm) { game.shopConfirm(); return; }
      else if (code === 'Escape') { game.shopBack(); return; }
      else return;
      Sound.click();
      break;
    }
    case 'select': {
      if (game.coopSel) { // local co-op: each side of the keyboard is a player (see toSelect): its direction keys
        for (const dev of ['kb1', 'kb2']) { // move its cursor, its join key joins / readies
          const c = CONTROLS[dev], j = c.dirs.indexOf(code);
          if (j >= 0) { const k = game.coopSlot(dev); if (k >= 0) game.coopMove(k, ...DIR_VECS[j]); return; }
          if (c.join.includes(code)) { game.coopAct(dev); return; }
        }
        if (code === 'Escape') { game.coopSel = null; game.toTitle(); }
        return;
      }
      const n = CHARACTERS.length + 1, C = UI.SEL_COLS, col = game.cursor % C; // (the boxes: every bot, then RANDOM)
      if (code === 'ArrowLeft') game.cursor = col === 0 ? Math.min(n - 1, game.cursor + C - 1) : game.cursor - 1;
      else if (code === 'ArrowRight') game.cursor = col === C - 1 || game.cursor === n - 1 ? game.cursor - col : game.cursor + 1;
      else if (code === 'ArrowUp' && game.cursor >= C) game.cursor -= C;
      else if (code === 'ArrowDown' && game.cursor + C < n) game.cursor += C;
      else if (confirm) { game.confirmSelect(); return; }
      else if (code === 'Escape') { game.selectBack(); return; }
      else return;
      Sound.click();
      break;
    }
    case 'online': case 'lobby': UI.onlineKey(code); break;
    case 'arena': // Versus: the arena and rules
      if (code === 'ArrowLeft') game.arenaMove(-1);
      else if (code === 'ArrowRight') game.arenaMove(1);
      else if (code === 'ArrowUp') game.arenaMove(-UI.ARENA_COLS);
      else if (code === 'ArrowDown') game.arenaMove(UI.ARENA_COLS);
      else if (code === 'KeyM') game.partyRule('rule');
      else if (code === 'KeyL') game.partyRule('lives');
      else if (code === 'KeyB') game.partyRule('bots');
      else if (code === 'KeyW') game.partyRule('wins');
      else if (confirm) game.startVersus();
      else if (code === 'Escape') game.toSelect('versus');
      break;
    case 'cup':
      if (game.vaultUnlock) { if (confirm || code === 'Escape') game.vaultUnlock = null; break; } // (the bonus stage's unlock panel)
      if (confirm) game.playStage();
      else if (code === 'KeyC') game.changeCupBot();
      else if (code === 'Escape') game.toTitle();
      else if (DEV && /^Digit\d$/.test(code)) game.jumpToStage((+code[5] + 9) % 10); // testing: 1-9, 0 = stage 10
      break;
    case 'cupResults':
      if (game.results && game.results.cup && game.results.cup.out) { // knocked out: a new cup, or the menu
        if (confirm) game.toDifficulty('cup');
        else if (code === 'Escape') game.toTitle();
        break;
      }
      if (confirm) game.cupContinue();
      break;
    case 'report':
      if (confirm) game.reportContinue();
      break;
    case 'vs':
      if (confirm) game.vsT = 0;
      break;
    case 'play': {
      const m = game.match;
      if (m.net) { // online: P / ESC the menu (it goes on behind it), C the camera
        if (code === 'KeyP' || code === 'Escape') game.pause();
        else if (Net.menu && code === 'KeyQ') UI.leaveOnline();
        else if (code === 'KeyC' || code === 'KeyV') Render3D.setCam(null, m);
        else if (m.winner && confirm && m.victoryT > Match.VICTORY_ARRIVE + 1) m.over = true;
        break;
      }
      if (m.winner && confirm && m.victoryT > Match.VICTORY_ARRIVE + 1) m.over = true; // skip the victory moment
      else if (code === 'KeyP' || code === 'Escape') game.pause();
      else if (DEV && code === 'KeyK') m.devWin(); // testing: win this match now
      else if (code === 'KeyC' || code === 'KeyV') Render3D.setCam(null, m); // the next camera
      else if (m.stage && m.stage.camTest && /^Digit\d$/.test(code)) Render3D.setCam((+code[5] + 9) % 10, m); // (1-9, 0 = the 10th)
      else if (m.humanOut && !m.over && !m.winner) {
        if (code === 'Enter') m.finishEarly(); // (the results, also while watching)
        else if (code === 'KeyW') m.watching = true;
      }
      break;
    }
    case 'paused':
      if (code === 'KeyP' || code === 'Escape') game.resume();
      else if (code === 'KeyM') UI.say(`Sound: ${Sound.toggleMute()}`);
      else if (code === 'KeyQ') game.toTitle();
      else if (code === 'KeyI') game.openBrief();
      else if (code === 'KeyC' || code === 'KeyV') Render3D.setCam(null, game.match);
      break;
    case 'results':
      if (confirm) game.rematch();
      else if (code === 'KeyA' && game.mode === 'versus') game.toArena(true);
      else if (code === 'KeyC') game.changeBot();
      else if (code === 'KeyS') game.toShop();
      else if (code === 'Escape') game.toTitle();
      break;
  }
};

// A controller button (Input.pollPads: A B X Y LB RB LT RT Back Start, Up Down Left Right for the d-pad, SUp... for
// the stick). In a match the buttons drive the sled (CONTROLS); Start pauses, Back switches the camera. Screens with a grid or pages of
// their own (bot select, shop, tutorial) get them as arrow keys + ENTER / ESC; every other menu gets a focus ring
// that the d-pad moves over its buttons and A clicks (UI.padMove / padClick). The co-op select has its own.
Input.onPad = (n, b) => {
  const dir = { Up: [0, -1], SUp: [0, -1], Down: [0, 1], SDown: [0, 1], Left: [-1, 0], SLeft: [-1, 0], Right: [1, 0], SRight: [1, 0] }[b];
  const arrow = dir && (dir[0] < 0 ? 'ArrowLeft' : dir[0] > 0 ? 'ArrowRight' : dir[1] < 0 ? 'ArrowUp' : 'ArrowDown');
  const key = code => Input.onKey(code), m = game.match;
  if (game.state === 'loading') return;
  if (game.state === 'select' && game.coopSel && !game.tutorial) { game.coopPad(n, b, dir); return; }
  if (game.state === 'play' && !game.brief && !game.tutorial) {
    if (b === 'Start') { key('KeyP'); return; }
    if (b === 'Back') { key('KeyC'); return; } // (Back / View: the next camera)
    if (m.winner && b === 'A') { key('Enter'); return; }
    if (!(m.humanOut && !m.watching)) return; // (playing: the buttons are the sled's)
  }
  if (game.tutorial || game.brief || ['select', 'shop', 'vs'].includes(game.state)) {
    if (arrow) key(arrow);
    else if (b === 'A' || b === 'Start') key('Enter');
    else if (b === 'B' || b === 'Back') key('Escape');
    else if (b === 'LB' || b === 'RB') key('Tab');
    return;
  }
  if (dir) UI.padMove(dir[0], dir[1]);
  else if (b === 'A') { if (!UI.padClick()) key('Enter'); }
  else if (b === 'Start') key(game.state === 'paused' ? 'KeyP' : 'Enter');
  else if (b === 'B' || b === 'Back') key('Escape');
};

// Real fullscreen, locked to landscape where the phone allows it. iPhone Safari can't put a page in fullscreen,
// so there the button is hidden (the portals' own fullscreen covers that once the game is released).
const Fullscreen = {
  can: !Portal.on && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled), // (Poki has its own button)
  get on() { return !!(document.fullscreenElement || document.webkitFullscreenElement); },
  toggle() {
    const d = document, el = d.documentElement;
    if (this.on) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
    Promise.resolve((el.requestFullscreen || el.webkitRequestFullscreen).call(el))
      .then(() => {
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
        // ESC reaches the game (pause / close the pause menu) instead of just leaving fullscreen: holding it still
        // leaves (Chrome/Edge; elsewhere ESC just leaves fullscreen, and P still pauses and resumes)
        if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {});
      })
      .catch(() => UI.say('Fullscreen is blocked here'));
  },
};

function resize() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  SCREEN.ex = scale > 0 ? clamp((innerWidth / scale - W) / 2, 0, SCREEN.maxEx) : 0; // (a window with no size yet, e.g. a hidden frame: 0/0 would make it NaN)
  const cw = Math.floor((W + 2 * SCREEN.ex) * scale), ch = Math.floor(H * scale);
  canvas.style.width = cw + 'px';
  canvas.style.height = ch + 'px';
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.floor(cw * dpr);
  canvas.height = Math.floor(ch * dpr);
}

let pageDark = false;
function drawBackground() {
  const m = game.match, dark = !!(m && m.stage && m.stage.neon && (game.state === 'play' || game.state === 'paused'));
  if (dark !== pageDark) { // the page around the canvas too (style.css's color otherwise)
    pageDark = dark;
    document.documentElement.style.background = document.body.style.background = dark ? '#000000' : '';
  }
  if (dark) { // lights out, all the way to the edges
    ctx.fillStyle = '#000000';
    ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, H);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#151a3a');
  g.addColorStop(1, '#0d1024');
  ctx.fillStyle = g;
  ctx.fillRect(-SCREEN.ex, 0, W + 2 * SCREEN.ex, H);
}

let last = performance.now();
// (however a frame ends, the next one is on its way: one error can't freeze the whole game)
function frame(now) {
  Net.drawnAt = performance.now(); // (the browser is drawing: Net.keepAlive can rest)
  try { runFrame(now); } finally { requestAnimationFrame(frame); }
}
function runFrame(now) {
  // Battery Saver (and a phone's menus on Auto) draw 30 frames a second: skip the screen refreshes in between
  const cap = Render3D.fpsCap(game.state === 'play');
  Render3D.frameGoal = cap ? 1000 / cap : 1000 / 60;
  if (cap && now - last < 1000 / cap - 4) return;
  const dt = clamp((now - last) / 1000, 0, 1 / 30); // never negative, even if timestamps arrive out of order
  if (Portal.busy) { last = now; return; } // (an ad's up: everything waits)
  Render3D.frameMs = now - last; // (the 3D view lowers its resolution while frames come too slowly)
  last = now;
  UI.time += dt;
  const sx = canvas.width / (W + 2 * SCREEN.ex);
  ctx.setTransform(sx, 0, 0, canvas.height / H, SCREEN.ex * sx, 0); // logical x = 0 sits ex in from the left edge
  Input.pollPads(); // (before the buttons reset: a controller's A clicks the button last frame drew under its focus)
  UI.buttons = [];
  drawBackground();

  const m = game.match;
  if (game.state === 'vs') {
    if (!game.tutorial) game.vsT = Math.max(game.vsT - dt, -30); // (the match waits while the tutorial is up)
    // (and until its arena's world is loaded: Render3D.need; past 0 the splash says so. Gives up after 25 s: a very slow line)
    // and until its scene is built, a bit each frame once its world is in (see the VS screen's drawing below)
    const flat = !(View.mode === '3d' && Render3D.supports(m));
    game.worldIn = flat || (Render3D.need(m.stage) && Render3D.botsIn(m) && (!m.net || Net.skinsIn(m))) || game.vsT < -25;
    game.arenaReady = flat || (game.worldIn && Render3D.match === m && !Render3D.warm) || game.vsT <= -30;
    if (game.vsT <= 0 && game.arenaReady) {
      const go = () => { game.state = 'play'; game.brief = game.wantsBrief(m) ? { from: 'start' } : null; if (m.net) Net.loaded(); };
      if (m.net) go(); else Portal.breakThen(go); // (never online: the others would be waiting)
    }
  } else if (game.state === 'play' && game.brief) { // the arena briefing's up: the match waits for FIGHT!
  } else if (game.state === 'play' && game.resumeT > 0) { // back from the pause menu: counting down, still frozen
    const was = Math.ceil(game.resumeT);
    game.resumeT = Math.max(0, game.resumeT - dt);
    if (Math.ceil(game.resumeT) !== was && game.resumeT > 0) Sound.click();
  } else if (game.state === 'play') {
    if (m.cine > 0 && Input.consume('Space', 'Enter')) m.cine = Math.min(m.cine, 0.6); // (skip to the end of the entrance)
    if (m.net) Net.tick(m, dt); else m.update(dt);
    if (game.match !== m) return; // (an online match that dropped)
    if (m.coach) game.updateCoach(dt);
    if ((m.winner || m.over) && !game.results) game.award();
    if (m.over) {
      if (m.net) Net.keepAlive(false);
      game.state = 'report';
      game.reportShown = UI.time;
      if (game.results.won) Sound.cheer(); else Sound.lose();
    }
  }
  if (game.state === 'select' && game.coopSel && game.coopSel.goT > 0 && (game.coopSel.goT -= dt) <= 0) game.coopStart();
  // the cup's next arena is fetched while you read the results, so it's in by the time its splash comes up
  if (['report', 'cupResults', 'cup'].includes(game.state) && Save.data.cup && View.mode === '3d' && Render3D.supports(null)) Render3D.need(STAGES[Save.data.cup.stage]);
  game.giveUpT = Math.max(0, game.giveUpT - dt);
  Music.update(dt, game.musicFor(), game.state === 'paused');
  Input.pads = []; // the match read last frame's pads; the HUD registers fresh ones while drawing

  if (game.state === 'title' && Net.invite && !(game.boot.fade > 0)) { // opened from an invite link: straight into that game
    const code = Net.invite;
    Net.invite = '';
    game.dailyChecked = true;
    game.toOnline(code);
  }
  if (game.state === 'title' && !game.dailyChecked) { // once per visit: the daily reward pops up if it's waiting
    game.dailyChecked = true;
    if (Save.data.trained && game.daily().ready) game.dailyOpen = true;
  }
  if (game.state === 'loading') {
    game.updateBoot(dt);
    if (game.state === 'loading') UI.drawLoading(ctx, game.boot.k, 1);
  }
  else if (game.state === 'title' || game.state === 'modes' || game.state === 'difficulty' || game.state === 'arena') { // (the live demo match plays behind them)
    game.updateDemo(dt);
    game.drawDemo();
    if (game.state === 'title') UI.drawTitle(ctx, game); else if (game.state === 'modes') UI.drawModes(ctx, game);
    else if (game.state === 'difficulty') UI.drawDifficulty(ctx, game); else UI.drawArena(ctx, game);
    if (game.boot.fade > 0) { // the loading screen fades away over the finished title
      UI.buttons = [];
      UI.drawLoading(ctx, 1, game.boot.fade);
      game.boot.fade = Math.max(0, game.boot.fade - dt * 2.5);
    }
  }
  else if (game.state === 'select') UI.drawSelect(ctx, game);
  else if (game.state === 'shop') UI.drawShop(ctx, game);
  else if (game.state === 'online') UI.drawOnline(ctx, game);
  else if (game.state === 'lobby') UI.drawLobby(ctx, game);
  else if (game.state === 'cup') UI.drawCup(ctx, game);
  else if (game.state === 'cupResults') UI.drawCupResults(ctx, game.results, game);
  else if (game.state === 'report') UI.drawReport(ctx, game.results, game);
  else if (game.state === 'vs') {
    // build the match's 3D scene under the VS screen (it covers the whole screen): once, when its world's in and the
    // splash has slid into place, then its shaders and textures a few milliseconds a frame, so the splash never freezes
    if (m && View.mode === '3d' && Render3D.supports(m) && game.worldIn) {
      const waiting = Render3D.match !== m || Render3D.warm;
      if (waiting && game.vsT < 1.9 && Render3D.prepare(m, document.hidden ? Infinity : game.vsT > -1 ? 8 : 20)) Render3D.draw(ctx, canvas, m); // (ready: one frame drawn, the last few bits)
    }
    UI.drawVS(ctx, game);
  }
  else if (game.state === 'results') UI.drawResults(ctx, game.results, game);
  else if (m) {
    if (m.net) Net.nudge(m, 1);
    if (Net.unseen) { /* a hidden tab: the match goes on, nobody's looking */ }
    else if (View.mode === '3d' && Render3D.supports(m)) Render3D.draw(ctx, canvas, m);
    else View.drawFlat(ctx, m);
    if (m.net) Net.nudge(m, -1);
    if (m.cine > 0) UI.drawCine(ctx, m); else UI.drawHUD(ctx, m, game); // (the boss's entrance: letterboxed, no HUD)
    if (m.stage && m.stage.camTest && View.mode === '3d') UI.drawCamTest(ctx, m);
    if (m.coach) UI.drawCoach(ctx, m);
    if (m.winner) UI.drawVictory(ctx, m, game);
    if (m.net) UI.drawOnlineMatch(ctx, m);
    if (game.brief) { Input.pads = []; UI.buttons = []; UI.drawBrief(ctx, game); } // (over the HUD; only its own buttons)
    else if (game.state === 'paused') { Input.pads = []; UI.drawPause(ctx, game); } // the touch pads would swallow taps on its buttons
    else if (game.resumeT > 0) UI.drawResume(ctx, game.resumeT);
    else if (m.humanOut && !m.watching && !m.over && !m.winner) UI.drawOut(ctx, m, game);
    else if (m.humanOut && m.watching && !m.over && !m.winner) UI.drawWatching(ctx, m);
  }
  if (game.tutorial) { Input.pads = []; UI.drawTutorial(ctx, game); } // (over everything; the touch pads would eat its taps)

  UI.drawPadFocus(ctx, game);
  UI.drawToast(ctx, dt);
  if (Input.touch && innerHeight > innerWidth) {
    game.pause(true);
    UI.buttons = [];
    Input.pads = [];
    UI.drawRotate(ctx);
  }
  UI.handleClicks();
  Input.pressed.clear();
  // real play, for the portal: a match running, with nothing over it
  const q = game.match;
  Portal.sync(game.state === 'play' && !!q && !game.brief && !game.tutorial && game.resumeT <= 0 && !(q.cine > 0) && !q.over && !q.winner && !q.humanOut && !Net.menu);
}

// Portals require the game to pause when the player switches tabs or windows.
document.addEventListener('visibilitychange', () => { if (document.hidden) game.pause(true); });
// (paused by clicking away: a click back on the game gives it the keyboard again, so ESC / P resume)
canvas.addEventListener('pointerdown', () => { if (!document.hasFocus()) window.focus(); });
addEventListener('blur', () => game.pause(true));

Save.load();
Portal.init();
Sound.prefetch(); // download the sound files now, so they're ready by the first tap
if (document.fonts) document.fonts.load('48px Bungee').catch(() => {}); // canvas text only fetches a font once asked
Input.init(canvas);
addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
