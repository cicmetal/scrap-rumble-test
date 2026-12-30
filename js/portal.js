// The web portal the game runs on (Poki). Everything Poki-specific goes through here, so the game itself doesn't care where
// it is: without their SDK (our own pages, a blocked script) every call below does nothing and the game carries on.
// The SDK's script is only in the build made for Poki (tools/build-poki.py); index.html here doesn't load it.
//   sync(playing)  every frame: tells them when real play starts and stops (never twice in a row, as they require)
//   breakThen(go)  a natural pause on the way back into play: they may show an ad (they decide), then go() runs.
//                  While it shows, the game stands still, its sound is off and no key or click gets through.
//   invite(code)   an invite link that opens the game on poki.com
const Portal = {
  sdk: null,      // PokiSDK, once it's ready
  busy: false,    // an ad is up
  playing: false, // what they were last told
  on: typeof PokiSDK !== 'undefined',
  init() {
    if (!this.on) return;
    PokiSDK.init().then(() => this.ready(), () => this.ready()); // (their docs: carry on either way)
  },
  ready() {
    this.sdk = PokiSDK;
    if (this.isLoaded) this.tell('gameLoadingFinished');
    const code = this.param('join');
    if (code) Net.invite = inviteCode(code);
  },
  tell(what, ...a) { try { return this.sdk && this.sdk[what] ? this.sdk[what](...a) : undefined; } catch (e) { return undefined; } },
  loaded() { if (this.isLoaded) return; this.isLoaded = true; this.tell('gameLoadingFinished'); },
  sync(playing) {
    if (!this.sdk || this.busy || playing === this.playing) return;
    this.playing = playing;
    this.tell(playing ? 'gameplayStart' : 'gameplayStop');
  },
  breakThen(go) {
    if (!this.sdk || this.busy) { go(); return; }
    this.sync(false);
    this.busy = true;
    if (Sound.ctx) Sound.ctx.suspend();
    const back = () => {
      if (!this.busy) return;
      this.busy = false;
      Input.keys = {}; Input.held.clear(); Input.pressed.clear(); Input.clicks.length = 0;
      if (Sound.ctx) Sound.ctx.resume();
      go();
    };
    const p = this.tell('commercialBreak', () => {});
    if (p && p.then) p.then(back, back); else back();
  },
  param(k) { return (this.sdk && this.tell('getURLParam', k)) || ''; },
  async invite(code) { return (await this.tell('shareableURL', { join: code })) || ''; },
};
// (before the game's own listeners: this file loads first)
for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'pointermove', 'click']) addEventListener(ev, e => { if (Portal.busy) { e.stopImmediatePropagation(); if (ev === 'keydown') e.preventDefault(); } }, true);
// The page the game sits in must not scroll under it.
addEventListener('wheel', e => e.preventDefault(), { passive: false });
