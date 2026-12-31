// The online screens (added to UI): the online menu, the room everybody waits in, and what shows over an online match.
// What they do is in net.js (Net).

// Where online play works, for a page that may not connect to anybody (the preview on claude.ai).
const ONLINE_PAGE = 'https://cicmetal.github.io/scrap-rumble-test/';

Object.assign(UI, {
  codeTyped: '',
  CODE_KEYS: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',

  onlineHeader(ctx, text, color = '#e0398a') {
    ctx.save();
    ctx.fillStyle = '#10142e'; this.skewBox(ctx, W / 2 - 230, 14, 460, 56, 16); ctx.fill();
    ctx.fillStyle = color; this.skewBox(ctx, W / 2 - 230, 66, 460, 5, 2); ctx.fill();
    ctx.restore();
    this.title(ctx, text, 43, 34, W / 2, 'center', '#ffcc33');
  },
  onlineBox(ctx, x, y, w, h, head, color) {
    ctx.save(); ctx.globalAlpha = 0.92; ctx.fillStyle = '#10142e'; this.skewBox(ctx, x, y, w, h, 10); ctx.fill(); ctx.restore();
    if (head) {
      ctx.fillStyle = color; this.skewBox(ctx, x + 9, y, w, 5, 1); ctx.fill();
      ctx.font = 'italic 900 21px system-ui, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(head, x + w / 2, y + 32);
    }
  },
  small(ctx, text, x, y, color = 'rgba(255,255,255,0.75)', align = 'center', font = '15px system-ui, sans-serif', max) {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y, max);
  },

  // ---------- the online menu: host a game, join by code, or pick a public one ----------
  drawOnline(ctx, game) {
    const busy = Net.phase === 'connecting', y = 100, h = 520;
    this.selBackdrop(ctx, ['#e0398a', '#3d5afe']);
    this.onlineHeader(ctx, 'PLAY ONLINE');
    this.button(ctx, 20 - SCREEN.ex, 18, 120, 44, '◀ BACK', () => this.leaveOnline(), { color: '#2a3166', size: 18 });
    if (!busy && this.time - (this.listedAt || -9) > 5) { this.listedAt = this.time; Net.refresh(); } // (the list keeps itself fresh)

    // host
    this.onlineBox(ctx, 36, y, 380, h, 'HOST A GAME', '#14b85a');
    this.small(ctx, 'Your name', 226, y + 72);
    this.title(ctx, Net.nameText(Net.myName()).toUpperCase(), y + 100, 26, 226, 'center', '#ffcc33');
    this.button(ctx, 146, y + 124, 160, 36, 'NEW NAME', () => Net.newName(), { color: '#2a3166', size: 15 });
    this.button(ctx, 66, y + 190, 320, 70, 'WITH FRIENDS', () => Net.host(false), { color: '#14b85a', size: 26 });
    this.small(ctx, 'You get a code and a link to send them', 226, y + 280);
    this.button(ctx, 66, y + 308, 320, 60, 'PUBLIC GAME', () => Net.host(true), { color: '#3d5afe', size: 24 });
    this.small(ctx, 'Anybody can join from the list', 226, y + 388);
    this.button(ctx, 66, y + 416, 320, 60, 'FIND ME A GAME', () => Net.quick(), { color: '#8b3ff7', size: 24 });
    this.small(ctx, 'Joins a public game, or opens one for you', 226, y + 496);

    // join with a code (typed, pasted, or tapped on the keys below)
    this.onlineBox(ctx, 450, y, 380, h, 'JOIN WITH A CODE', '#ffcc33');
    const code = this.codeTyped, n = 4;
    for (let k = 0; k < n; k++) {
      const x = 508 + k * 68;
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; roundRect(ctx, x, y + 58, 60, 70, 10); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = k === code.length ? (Math.floor(this.time * 3) % 2 ? '#ffffff' : '#ffcc33') : 'rgba(255,255,255,0.25)'; ctx.stroke();
      if (code[k]) this.title(ctx, code[k], y + 94, 42, x + 30, 'center', '#ffffff');
    }
    [...this.CODE_KEYS, '⌫'].forEach((c, k) => {
      const last = c === '⌫', x = last ? 476 : 476 + (k % 7) * 47, yy = y + 146 + Math.floor(k / 7) * 47;
      const bx = last ? 476 + 47 : x;
      this.button(ctx, bx, yy, last ? 41 + 47 : 41, 41, c, () => this.typeCode(last ? '' : c), { color: last ? '#7a1f3a' : '#262c5a', size: 19 });
    });
    this.button(ctx, 510, y + h - 78, 260, 58, 'JOIN', () => this.joinTyped(), { color: code.length >= n ? '#00c853' : '#4b5170', size: 26 });

    // public games
    this.onlineBox(ctx, 864, y, 380, h, 'PUBLIC GAMES', '#3d5afe');
    const list = (Net.games || []).slice(0, 6);
    if (!list.length) {
      this.small(ctx, Net.games ? 'Nobody is hosting right now.' : Net.err ? 'The list could not be loaded.' : 'Looking for games' + '.'.repeat(1 + Math.floor(this.time * 2) % 3), 1054, y + 200, '#ffffff', 'center', 'bold 17px system-ui, sans-serif');
      if (Net.games) this.small(ctx, 'Open a public one and others can find you', 1054, y + 230);
    }
    list.forEach((g, k) => {
      const yy = y + 60 + k * 74;
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; this.skewBox(ctx, 882, yy, 344, 64, 6); ctx.fill();
      this.small(ctx, g.name, 900, yy + 21, '#ffffff', 'left', 'bold 17px system-ui, sans-serif', 215);
      this.small(ctx, `${g.n}/${g.max} players · ${g.arena}${g.playing ? ' · playing' : ''}`, 900, yy + 44, 'rgba(255,255,255,0.7)', 'left', '14px system-ui, sans-serif', 215);
      this.button(ctx, 1126, yy + 10, 92, 44, 'JOIN', () => Net.join(g.code), { color: '#00c853', size: 18 });
    });

    if (this.time - (this.seatAt || -9) > 1) { this.seatAt = this.time; this.mySeat = Net.seat(); }
    const back = !busy && this.mySeat && this.mySeat.on;
    if (back) this.button(ctx, 924, 16, 320, 58, `REJOIN YOUR GAME (${this.mySeat.code})`, () => Net.join(this.mySeat.code), { color: '#e0398a', size: 20 });
    if (Net.err) this.small(ctx, Net.err, W / 2, 648, '#ff8a9a', 'center', 'bold 18px system-ui, sans-serif');
    this.keyHint(ctx, 'Type or paste a code, ENTER to join  ·  ESC back', H - 22);
    if (Net.blocked) { // (a page that lets nothing out, like the preview on claude.ai: say where it does work)
      this.dim(ctx, 0.72);
      this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
      this.panel(ctx, W / 2 - 330, 196, 660, 330);
      this.title(ctx, Portal.on ? 'ONLINE PLAY IS OFF RIGHT NOW' : 'ONLINE PLAY IS ON THE OTHER PAGE', 250, 30);
      this.small(ctx, 'This page may not connect to other players.', W / 2, 296, '#ffffff', 'center', '19px system-ui, sans-serif');
      if (!Portal.on) this.small(ctx, 'Open the game here instead, and send your friends the same link:', W / 2, 324, '#ffffff', 'center', '19px system-ui, sans-serif');
      if (!Portal.on) this.small(ctx, ONLINE_PAGE.replace('https://', ''), W / 2, 362, '#ffcc33', 'center', 'bold 21px system-ui, sans-serif');
      if (!Portal.on) this.button(ctx, W / 2 - 290, 396, 270, 62, 'OPEN IT', () => this.openOnlinePage(), { color: '#00c853', size: 26 });
      if (!Portal.on) this.button(ctx, W / 2 + 20, 396, 270, 62, 'COPY LINK', () => this.copyText(ONLINE_PAGE), { color: '#3d5afe', size: 26 });
      this.button(ctx, W / 2 - 70, 470, 140, 40, '◀ BACK', () => this.leaveOnline(), { color: '#2a3166', size: 18 });
    } else if (busy) { // (over everything, with a way out)
      this.dim(ctx, 0.7);
      this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
      this.panel(ctx, W / 2 - 220, 260, 440, 190);
      this.title(ctx, 'CONNECTING' + '.'.repeat(Math.floor(this.time * 3) % 4), 322, 32);
      this.button(ctx, W / 2 - 90, 372, 180, 50, 'CANCEL', () => Net.cancel(), { color: '#7a1f3a', size: 20 });
    }
  },
  openOnlinePage() { if (!window.open(ONLINE_PAGE, '_blank')) this.copyText(ONLINE_PAGE); },
  typeCode(c) { this.codeTyped = c ? (this.codeTyped + c).slice(0, 4) : this.codeTyped.slice(0, -1); },
  joinTyped() { if (this.codeTyped.length >= 4) Net.join(this.codeTyped); else this.say('A code has four letters or numbers'); },

  // Keys on both screens (letters for the code come from the keydown listener below: they follow your keyboard's layout).
  onlineKey(code) {
    const enter = code === 'Enter' || code === 'NumpadEnter';
    if (game.state === 'online') {
      if (Net.blocked) { if (enter) this.openOnlinePage(); else if (code === 'Escape') this.leaveOnline(); return; }
      if (Net.phase === 'connecting') { if (code === 'Escape') Net.cancel(); return; }
      if (code === 'Backspace') this.typeCode('');
      else if (enter) this.joinTyped();
      else if (code === 'Escape') this.leaveOnline();
      return;
    }
    if (code === 'ArrowLeft') Net.setBot(-1);
    else if (code === 'ArrowRight') Net.setBot(1);
    else if (enter || code === 'Space') { if (Net.hosting) Net.start(); else Net.setReady(); }
    else if (code === 'KeyT' && Net.rules.rule === '2v2') Net.setTeam();
    else if (code === 'KeyC') this.copyLink();
    else if (code === 'Escape') this.leaveOnline();
    else return;
    Sound.click();
  },

  // Out of the room: asks twice when others would be left behind (the game goes on without you, whoever you are).
  leaveOnline() {
    if (Net.phase === 'lobby' && Net.players.length > 1 && game.giveUpT <= 0) {
      game.giveUpT = 2.5;
      this.say('Press again to leave: the others play on');
      return;
    }
    game.giveUpT = 0;
    const room = Net.phase === 'lobby';
    Net.leave();
    game.match = null;
    if (room) { game.state = 'online'; this.listedAt = -9; } else game.toTitle();
  },
  async copyLink() {
    const text = await Portal.invite(Net.code) || Net.link();
    if (navigator.share && Input.touch) navigator.share({ title: 'Scrap Rumble', text: `Join my Scrap Rumble game: ${Net.code}`, url: text }).catch(() => {});
    else this.copyText(text, 'Invite link copied: send it to your friends', `Tell them the code: ${Net.code}`);
  },
  copyText(text, yes = 'Link copied: paste it in a new tab', no = 'Type the address into a new tab') {
    const done = () => this.say(yes);
    const byHand = () => { // (where the clipboard is off limits, as inside some frames)
      const t = document.createElement('textarea');
      t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* no */ }
      t.remove(); window.focus();
      if (ok) done(); else this.say(no);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, byHand);
    else byHand();
  },

  // ---------- the room ----------
  drawLobby(ctx, game) {
    const ps = Net.players, me = Net.me, R = Net.rules, t = this.time, host = Net.hosting;
    if (!me || !R) { this.selBackdrop(ctx, ['#e0398a']); return; }
    const team = R.rule === '2v2', col = p => CHARACTERS.find(c => c.id === p.bot).color;
    this.selBackdrop(ctx, [col(me), ps.length > 1 ? col(ps.find(p => p !== me)) : '#3d5afe']);
    this.button(ctx, 20 - SCREEN.ex, 18, 120, 44, '◀ LEAVE', () => this.leaveOnline(), { color: game.giveUpT > 0 ? '#c62828' : '#2a3166', size: 18 });

    // the code, and ways to bring people in
    this.onlineBox(ctx, W / 2 - 330, 12, 660, 88);
    this.small(ctx, 'GAME CODE', W / 2 - 300, 34, 'rgba(255,255,255,0.7)', 'left', 'bold 13px system-ui, sans-serif');
    this.title(ctx, [...Net.code].join(' '), 66, 42, W / 2 - 300, 'left', '#ffcc33');
    this.button(ctx, W / 2 - 60, 32, 180, 48, navigator.share && Input.touch ? 'SHARE LINK' : 'COPY LINK', () => this.copyLink(), { color: '#00c853', size: 20 });
    if (host) this.button(ctx, W / 2 + 134, 32, 170, 48, Net.pub ? 'PUBLIC' : 'PRIVATE', () => { Net.setPublic(!Net.pub); this.say(Net.pub ? 'Anybody can find this game now' : 'Only people with the code can join now'); }, { color: Net.pub ? '#3d5afe' : '#4b5170', size: 18 });
    else this.small(ctx, Net.pub ? 'Public game' : 'Private game', W / 2 + 219, 56, '#ffffff', 'center', 'bold 16px system-ui, sans-serif');

    // a card per seat
    const cw = (W - 40 - 3 * 16) / 4, cy = 116, ch = 330;
    for (let j = 0; j < 4; j++) this.lobbyCard(ctx, ps[j], j, 20 + j * (cw + 16), cy, cw, ch, team);

    // the rules (the host's to change)
    const y = 462;
    this.onlineBox(ctx, 20, y, 800, 236);
    const list = VERSUS_ARENAS(), s = list[R.arena], pic = s && this.arenaPic(s), move = d => { const n = list.length, k = (R.arena < 0 ? n : R.arena) + d; Net.rule('arena', k < 0 ? -1 : k > n ? 0 : k === n ? -1 : k); };
    ctx.save(); roundRect(ctx, 44, y + 20, 280, 150, 10); ctx.clip();
    ctx.fillStyle = '#262c5a'; ctx.fillRect(44, y + 20, 280, 150);
    if (pic) { const ph = 280 * pic.height / pic.width; ctx.drawImage(pic, 44, y + 20 + (150 - ph) / 2, 280, ph); }
    else this.title(ctx, '?', y + 95, 70, 184, 'center', '#ffffff');
    ctx.restore();
    this.title(ctx, s ? s.name.toUpperCase() : 'RANDOM ARENA', y + 200, 20, 184, 'center', s ? THEMES[s.theme].accent : '#ffcc33');
    if (host) { this.button(ctx, 34, y + 72, 44, 46, '◀', () => move(-1), { color: '#8b3ff7', size: 18 }); this.button(ctx, 290, y + 72, 44, 46, '▶', () => move(1), { color: '#8b3ff7', size: 18 }); }
    const row = (k, label, opts, val, key) => {
      const ry = y + 16 + k * 72, x0 = 360, w = 436, sw = (w - (opts.length - 1) * 6) / opts.length;
      this.small(ctx, label, x0, ry + 8, 'rgba(255,255,255,0.75)', 'left', 'bold 13px system-ui, sans-serif');
      opts.forEach(([v, text, off], j) => {
        const x = x0 + j * (sw + 6), on = v === val;
        if (host && !off) this.button(ctx, x, ry + 20, sw, 38, '', () => Net.rule(key, v), { color: on ? '#8b3ff7' : '#262c5a' });
        else { ctx.fillStyle = on ? '#5b3aa8' : 'rgba(40,44,70,0.6)'; this.skewBox(ctx, x, ry + 20, sw, 38, 6); ctx.fill(); }
        if (on) { this.skewBox(ctx, x, ry + 20, sw, 38, 6); ctx.lineWidth = 3; ctx.strokeStyle = '#ffcc33'; ctx.stroke(); }
        this.small(ctx, text, x + sw / 2, ry + 40, off || (!host && !on) ? 'rgba(255,255,255,0.35)' : '#ffffff', 'center', `bold ${text.length > 9 ? 13 : 15}px system-ui, sans-serif`, sw - 8);
      });
    };
    row(0, 'MODE', [['ffa', 'FREE FOR ALL'], ['2v2', '2 VS 2']], R.rule, 'rule');
    row(1, team ? 'LIVES PER TEAM (SHARED)' : 'LIVES EACH', PARTY.lives.map(v => [v, String(v)]), R.lives, 'lives');
    row(2, 'BOTS ON THE EMPTY WALLS', [[-1, 'NONE', team], ...AI_LEVELS.map((l, k) => [k, l.name.toUpperCase()])], R.bots, 'bots');

    // start, or ready
    this.onlineBox(ctx, 844, y, 416, 236);
    const why = host ? Net.notYet() : '', wait = Net.playing;
    const line = wait ? 'A match is on: you play in the next one' : host ? why || 'Everybody is ready!' : me.ready ? 'Waiting for the host to start' : 'Pick your bot and get ready';
    this.small(ctx, line, 1052, y + 40, !wait && host && !why ? '#7CFC9A' : '#ffffff', 'center', 'bold 17px system-ui, sans-serif', 384);
    ctx.save();
    if (host ? !why : !me.ready) { ctx.shadowColor = '#7CFC9A'; ctx.shadowBlur = 10 + Math.sin(t * 5) * 6; }
    if (host) this.button(ctx, 882, y + 72, 340, 84, 'START', () => { if (why) this.say(why); else Net.start(); }, { color: why ? '#4b5170' : '#14b85a', size: 36 });
    else this.button(ctx, 882, y + 72, 340, 84, me.ready ? 'READY!' : 'READY?', () => Net.setReady(), { color: me.ready ? '#ffcc33' : '#14b85a', size: 36 });
    ctx.restore();
    const ms = Net.ping();
    if (ps.length > 1 && ms) this.small(ctx, `Connection: ${ms} ms`, 1052, y + 182, ms < 90 ? '#7CFC9A' : ms < 180 ? '#ffcc33' : '#ff8a9a');
    this.keyHint(ctx, `← → bot  ·  ENTER ${host ? 'start' : 'ready'}  ·  ${team ? 'T team  ·  ' : ''}C copy link`, y + 212, 1052);
  },

  // One seat in the room: its player (name, bot in the skin it wears, wins, READY), or an empty chair.
  lobbyCard(ctx, p, j, x, y, w, h, team) {
    const P = this.COOP[j], cx = x + w / 2, mine = p && p.id === Net.id;
    ctx.save();
    ctx.globalAlpha = p ? 0.9 : 0.5; ctx.fillStyle = '#121633'; this.skewBox(ctx, x, y, w, h, 8); ctx.fill();
    ctx.globalAlpha = 1; ctx.lineWidth = mine ? 4 : 2; ctx.strokeStyle = P.color; if (!p) ctx.setLineDash([10, 8]); ctx.stroke(); ctx.setLineDash([]);
    ctx.clip();
    ctx.globalAlpha = p ? 1 : 0.35; ctx.fillStyle = P.color; ctx.fillRect(x - 10, y, w + 20, 34);
    ctx.restore();
    this.small(ctx, p ? (mine ? 'YOU' : P.tag) + (j === 0 ? ' · HOST' : '') : P.tag, x + 18, y + 18, '#10142e', 'left', 'italic 900 17px system-ui, sans-serif');
    if (!p) {
      this.title(ctx, 'OPEN SEAT', y + 150, 24, cx, 'center', 'rgba(255,255,255,0.6)');
      this.small(ctx, Net.rules.bots < 0 && !team ? 'Plain wall if nobody joins' : 'A bot plays if nobody joins', cx, y + 186, 'rgba(255,255,255,0.55)');
      return;
    }
    if (p.wins) this.small(ctx, `${p.wins} WIN${p.wins > 1 ? 'S' : ''}`, x + w - 16, y + 18, '#10142e', 'right', 'bold 14px system-ui, sans-serif');
    const c = CHARACTERS.find(q => q.id === p.bot), skin = p.design && SLED_DESIGNS.find(d => d.bot === c.id && d.id === p.design);
    this.title(ctx, Net.nameText(p.name).toUpperCase(), y + 62, 19, cx, 'center', P.color);
    this.botOnSled(ctx, cx, y + 162, 46, c.color, 180, false, this.time + j, cx, y + 400, c.id, p.design);
    this.title(ctx, c.name.toUpperCase(), y + 226, 24, cx, 'center', '#ffffff');
    this.small(ctx, skin ? skin.name : ABILITIES[c.ability].name, cx, y + 250, skin ? '#ffcc33' : ABILITIES[c.ability].color, 'center', 'bold 14px system-ui, sans-serif');
    const free = mine && (Net.hosting || !p.ready);
    if (free) { this.button(ctx, x + 6, y + 122, 44, 56, '◀', () => Net.setBot(-1), { color: '#3d5afe', size: 20 }); this.button(ctx, x + w - 50, y + 122, 44, 56, '▶', () => Net.setBot(1), { color: '#3d5afe', size: 20 }); }
    if (team) {
      const T = TEAMS[p.team];
      if (free) this.button(ctx, x + 20, y + h - 58, w - 40, 42, `${T.name}  ⇄`, () => Net.setTeam(), { color: T.color, size: 17 });
      else { ctx.fillStyle = T.color; this.skewBox(ctx, x + 20, y + h - 58, w - 40, 26, 5); ctx.fill(); this.small(ctx, T.name, cx, y + h - 45, '#10142e', 'center', 'bold 14px system-ui, sans-serif'); }
      if (!free && j > 0) this.small(ctx, p.ready ? 'READY!' : 'picking a bot...', cx, y + h - 16, p.ready ? '#7CFC9A' : 'rgba(255,255,255,0.6)', 'center', 'italic 900 15px system-ui, sans-serif');
    } else if (j > 0) {
      if (p.ready) { ctx.fillStyle = P.color; this.skewBox(ctx, x + 20, y + h - 56, w - 40, 38, 6); ctx.fill(); }
      this.small(ctx, p.ready ? 'READY!' : 'picking a bot...', cx, y + h - 36, p.ready ? '#10142e' : 'rgba(255,255,255,0.6)', 'center', `italic 900 ${p.ready ? 19 : 15}px system-ui, sans-serif`);
    }
  },

  // ---------- over an online match ----------
  drawOnlineMatch(ctx, m) {
    const G = Net.M;
    if (!G) return;
    if (Net.limbo && !m.over) this.title(ctx, Net.limbo, H / 2, 30, W / 2, 'center', '#ffcc33');
    else if (!G.live) this.title(ctx, Net.hosting ? 'WAITING FOR THE OTHERS...' : 'WAITING FOR THE HOST...', H / 2, 34, W / 2, 'center', '#ffffff');
    else if (Net.lag && !m.winner) this.title(ctx, 'BAD CONNECTION...', 150, 26, W / 2, 'center', '#ff8a9a');
    if (!Net.menu || m.winner) return;
    Input.pads = []; this.buttons = [];
    this.dim(ctx, 0.5);
    this.buttons.push({ x: -SCREEN.ex, y: 0, w: W + 2 * SCREEN.ex, h: H, onClick: () => {} });
    this.drawControls(ctx, W / 2 + 216, 130, 400, m);
    ctx.fillStyle = '#10142e'; this.skewBox(ctx, W / 2 - 190, 170, 380, 80, 18); ctx.fill();
    ctx.fillStyle = '#e0398a'; this.skewBox(ctx, W / 2 - 190, 246, 380, 6, 2); ctx.fill();
    this.title(ctx, 'MENU', 210);
    this.small(ctx, 'The match goes on: it can\'t be paused online', W / 2, 276, '#ffffff');
    this.button(ctx, W / 2 - 150, 304, 300, 70, 'Back to it', () => { Net.menu = false; }, { color: '#00c853', size: 30 });
    this.button(ctx, W / 2 - 150, 394, 300, 60, game.giveUpT > 0 ? 'Sure? Leave' : 'Leave the game', () => this.leaveOnline(), { color: game.giveUpT > 0 ? '#c62828' : '#2a3166' });
    if (Fullscreen.can) this.button(ctx, W + SCREEN.ex - 200, 30, 170, 46, Fullscreen.on ? 'Exit fullscreen' : 'Fullscreen', () => Fullscreen.toggle(), { color: '#2a3166', size: 18 });
    this.slider(ctx, 30 - SCREEN.ex, 30, 252, 'Sound', 'soundVol', 'soundMute');
    this.slider(ctx, 30 - SCREEN.ex, 86, 252, 'Music', 'musicVol', 'musicMute');
    if (View.mode === '3d') {
      this.button(ctx, 30 - SCREEN.ex, 148, 200, 46, `Camera: ${Render3D.camFor(m).name}`, () => Render3D.setCam(null, m), { color: '#6a1b9a', size: 17 });
      this.gfxButton(ctx, 30 - SCREEN.ex, 206, 252, 46, false);
    }
  },
});

// Typing a code: the character itself, not the key's place on the board (other layouts).
addEventListener('keydown', e => {
  if (game.state === 'online' && !Net.phase && !e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z0-9]$/i.test(e.key)) UI.typeCode(e.key.toUpperCase());
});
// Pasting a code, or a whole invite link
const inviteCode = s => { const m = /join=([a-z0-9]{4,12})/i.exec(s) || /^\s*([a-z0-9]{4,12})\s*$/i.exec(s); return m ? m[1].toUpperCase() : ''; };
addEventListener('paste', e => {
  if (game.state !== 'online' || Net.phase || !e.clipboardData) return;
  const code = inviteCode(e.clipboardData.getData('text'));
  if (code) { UI.codeTyped = code; Net.join(code); }
});
// A page that forbids connections of its own (the claude.ai preview): say that, rather than blame the player's line
addEventListener('securitypolicyviolation', e => { if (/poki/.test(e.blockedURI)) Net.blocked = true; });
// Opened from an invite link (…#join=CODE): joined once the game has loaded (main.js), and the address tidied up.
Net.invite = '';
const takeInvite = () => {
  const code = /[#&?]join=/.test(location.hash + location.search) ? inviteCode(location.hash + location.search) : '';
  if (!code) return;
  Net.invite = code;
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* some frames forbid it */ }
};
takeInvite();
// Reloaded in the middle of an online game: straight back into it.
if (!Net.invite) { const s = Net.seat(true); if (s && s.on && Date.now() - s.at < 120000) Net.invite = s.code; }
addEventListener('hashchange', () => { takeInvite(); if (Net.invite && !Net.phase) game.toTitle(); });
