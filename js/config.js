// All tuning numbers and content live here so balancing doesn't mean digging through game code.

const W = 1280, H = 720; // logical resolution (16:9), scaled to fit the window
// Developer tools: the title's test buttons (SOUND TEST, BOSS TEST, NEON, TEST MENU...), the pause screen's
// "TEST: win this match" and the testing keys (1-0 jump to a stage, K win, G vault, X Y J U I). On while the game
// is in development; false hides them all.
const DEV = true;
// The title's first arenas: the ones that download quickest (the rest come up once the game's running).
const FIRST_ARENAS = ['yard', 'neon'];
// On screens wider than 16:9 (most phones) the canvas grows sideways instead of leaving bars: ex is the extra
// logical width on each side (x runs from -ex to W + ex). Menus stay in the middle 1280; the 3D arena fills it all.
const SCREEN = { ex: 0, maxEx: 220 };

// Square arena: left, top, size, centered on the 1280x720 screen. It's taller than the screen: the 3D view
// doesn't care, and the flat view is scaled down to fit (View.flatScale).
const ARENA = { S: 736 };
ARENA.L = W / 2 - ARENA.S / 2;
ARENA.T = H / 2 - ARENA.S / 2;
ARENA.R = ARENA.L + ARENA.S;
ARENA.B = ARENA.T + ARENA.S;
ARENA.CX = ARENA.L + ARENA.S / 2;
ARENA.CY = ARENA.T + ARENA.S / 2;

const CFG = {
  lives: 12,           // quick match (cup stages set their own): about 2.5 minutes
  corner: 120,         // solid wall length at each end of a side (the pillar covers it); the goal is between them
  paddleLen: 140,
  paddleMin: 85,       // a sled is never shorter than this
  paddleMaxGoal: 0.8,  // stacked growing stops at this fraction of the goal's width
  paddleThick: 22,
  paddleInset: 26,     // distance from the goal line to the paddle
  paddleSpeed: 610,    // (was 760: slowed so sleds can't reach everything)
  ballRadius: 10,
  ballSpeed: 230,      // (sleds and bolts sped up ~10% when the arena grew 640 -> 736, to keep the pace)
  ballSpeedMax: 830,
  capStart: 0.6,       // bolts are capped at this fraction of ballSpeedMax when a match starts...
  capRamp: 80,         // ...and reach the full cap after this many seconds, so matches open slower
  pillar: 115,         // radius of the rounded pillar filling each arena corner
  ballSpeedup: 1.11,   // multiplier per paddle hit (the only thing that speeds a bolt up, besides boosts and power-ups)
  wallSpeedup: 1.025,  // multiplier per bumper (buoy) hit: they kick
  // real-ish bolt physics: bounces lose a little energy, the floor drags a little, bolts knock into each other
  wallBounce: 0.97,    // speed kept after bouncing off a wall, pillar or block
  ballBounce: 0.95,    // energy kept when two bolts collide (equal weights, so they trade momentum)
  floorDrag: 0.03,     // fraction of speed lost per second rolling on the floor
  minSpeed: 250,      // bolts never slow below this (a dead bolt would stall the match)
  sledCarry: 0.35,     // how much of the sled's own sideways movement goes into the bolt
  sledBulge: 0.25,     // the sled's front is a curved bumper bulging this fraction of its length into the arena:
                       // a bolt bounces off the curve, so hitting it off-center sends it off at an angle
  sledSpin: 0.9,       // spin (curve, radians/s) from a moving sled per 1000 px/s of sled movement
  spawnRamp: 150,      // new balls start faster as the match goes on: +100% every this many seconds
  startBalls: 1,
  maxBalls: 4,
  extraBallEvery: 14,  // seconds until another ball joins
  respawnDelay: 0.7,
  boostOn: false,      // boost is switched off for now (no button, no key, bots don't use it); true brings it back
  boostTime: 0.55,    // seconds of boosted speed: a longer, gentler dash
  boostSpeed: 1.55,    // speed multiplier while boosting (at its peak: it eases in and out, see Match.updatePaddle)
  boostCooldown: 2.6,  // seconds to recharge (divided by the bot's boost stat)
  // push: every bot's short pulse wave in front of its sled. A bolt it catches is SMASHED back harder.
  pushTime: 0.18,      // seconds the wave lasts (expanding from the sled)
  pushReach: 95,       // how far in front of the sled it reaches
  pushCooldown: 1.4,   // seconds to recharge
  smashBonus: 1.3,     // bolt speed multiplier for a smash
  magnetGap: 9,        // on the wall nearest the camera a magnet holds its bolts this far off the sled, or the sled would hide them
  magnetDrop: 1,       // when a magnet runs out, the bolts it holds roll off at this x minSpeed (weakly); a push fires them all
  powerupEvery: [8, 13], // seconds between cubes
  powerupMax: 1,         // cubes on the field at once
  powerupLife: 11,
  powerupRadius: 26, // (a bolt that looks like it touches the floating cube in 3D gets it)
};

const GAME_TITLE = 'SCRAP RUMBLE';
const STUDIO = 'New Eden Games'; // the developer's studio name: the title's copyright line and the Credits screen
const COPYRIGHT = `© 2026 ${STUDIO}. All rights reserved.`;

// Junkyard bots, each riding a hover sled. Bots are never bought: one without `unlock` is
// playable from the start. unlock: { cup: n } win the Scrap Cup on difficulty n (that cup's featured rival),
// { boss: id } win that boss stage (diff: n: on difficulty n or harder), { stages: n } win n cup stages in total, { vault: true } win the secret Gold Vault.
// Stats are multipliers: speed (sled speed), size (sled length), boost (recharge rate), power (how hard hits are).
// ability: the bot's own special move (see ABILITIES), usable whenever it has recharged.
const CHARACTERS = [
  { id: 'sprocket', name: 'Rivet',    color: '#d4d9e1', tag: 'Still standing', ability: 'wall',    speed: 1.00, size: 1.00, boost: 1.00, power: 1.00 },
  { id: 'volt',     name: 'Volt',     color: '#4cc9f0', tag: 'Too fast to fix',          ability: 'static',    speed: 1.15, size: 1.05, boost: 1.00, power: 1.00 },
  { id: 'rusty',    name: 'Rusty',    color: '#a0562e', tag: 'Slow, wide and stubborn',  ability: 'turret',   speed: 0.88, size: 1.18, boost: 0.90, power: 1.00 },
  { id: 'pixel',    name: 'Pixel',    color: '#7bd88f', tag: 'Now you see it...',        ability: 'glitch',  speed: 1.00, size: 1.00, boost: 1.40, power: 0.95 },
  { id: 'boomer',   name: 'Boomer',   color: '#ff7a2a', tag: 'Hits like a wrecking ball', ability: 'wrecker',   speed: 1.00, size: 1.15, boost: 1.00, power: 1.20, unlock: { cup: 0 } },
  { id: 'chrome',   name: 'Chrome',   color: '#4a505e', body: '#24252d', tag: 'Polished to perfection', ability: 'mirror',speed: 1.07, size: 1.04, boost: 1.10, power: 1.05, unlock: { cup: 1 } },
  { id: 'magna',    name: 'Magna',    color: '#e63946', tag: 'Nothing gets past her pull', ability: 'grab',  speed: 1.05, size: 1.14, boost: 0.95, power: 1.05, unlock: { cup: 2 } },
  { id: 'patch',    name: 'Patch',    color: '#2dd4bf', tag: 'Held together with tape',  ability: 'fix',     speed: 0.95, size: 1.00, boost: 1.00, power: 0.95, unlock: { boss: 'captain' } },
  { id: 'tick',     name: 'Tick',     color: '#818cf8', tag: 'Always right on time',     ability: 'brake',   speed: 1.05, size: 0.95, boost: 1.15, power: 1.00, unlock: { stages: 8 } },
  { id: 'spinner',  name: 'Spinner',  color: '#8e0c26', tag: 'Never hits it straight',   ability: 'curve',   speed: 1.04, size: 1.13, boost: 1.05, power: 1.08, unlock: { boss: 'junkking' } },
  { id: 'nugget',   name: 'Nugget',   color: '#ffd23f', tag: 'Found at the bottom of the vault', ability: 'gold', speed: 1.08, size: 1.06, boost: 1.15, power: 1.10, unlock: { vault: true } },
  { id: 'nova',     name: 'Nova',     color: '#a970ff', body: '#3f4fa8', tag: 'Comes back every day', ability: 'wormhole', speed: 1.02, size: 1.00, boost: 1.15, power: 1.00, unlock: { daily: true } },
  { id: 'haru',     name: 'Haru',     color: '#ff7eb6', body: '#eef1f8', tag: 'The princess of the scrapyard', ability: 'heart', speed: 1.04, size: 1.00, boost: 1.10, power: 1.05, unlock: { haru: true } },
  { id: 'rustbeard', name: 'Rustbeard', color: '#b3202c', body: '#7c1c18', tag: 'Terror of the Scrap Seas', ability: 'keg', speed: 0.94, size: 1.12, boost: 0.95, power: 1.10, unlock: { boss: 'captain', diff: 1 } },
];

// Shop cosmetics: looks only, never stats. Every bot has a signature ball (made in Blender, named after the bot; each of its
// costumes has one too),
// and a bolt looks like the ball of whoever hit it last: a rival's signature ball, or for the player the skin
// equipped here ('sig': your own bot's signature ball). A bolt nobody has hit is a plain Hex Nut.
// cost 0 = owned from the start. earn: a trophy skin, never sold, won by
// beating a boss (boss), the Gold Vault (vault), a number of wins in all (wins), scoring this many goals in
// one match (goals) or winning a match without losing a life (flawless).
const BOLT_SKINS = [
  { id: 'sig',     name: 'Signature',  cost: 0,   trail: null },
  { id: 'nut',     name: 'Hex Nut',    cost: 0,   trail: '#7df9ff' },
  { id: 'cog',     name: 'Cog',        cost: 120, trail: '#c9d4e3' },
  { id: 'washer',  name: 'Washer',     cost: 120, trail: '#a5f3fc' },
  { id: 'cap',     name: 'Bottle Cap', cost: 180, trail: '#ff6b6b' },
  { id: 'battery', name: 'Battery',    cost: 180, trail: '#7bd88f' },
  { id: 'plasma',  name: 'Plasma Orb', cost: 260, trail: '#c77dff' },
  { id: 'minibot', name: 'Mini Bot',   cost: 350, trail: '#ffc94a' },
  { id: 'gold',    name: 'Golden Nut', cost: 500, trail: '#ffd700' },
  { id: 'crusher', name: 'Cursed Core', earn: { boss: 'captain' }, trail: '#ff3355' },
  { id: 'crown',   name: 'King\'s Jewel', earn: { boss: 'junkking' }, trail: '#b46cff' },
  { id: 'vault',   name: 'Vault Coin',  earn: { vault: true },       trail: '#ffd700' },
  { id: 'champ',   name: 'Champion',    earn: { wins: 25 },          trail: '#ffe14a' },
  { id: 'blaze',   name: 'Hat Trick',   earn: { goals: 5 },          trail: '#ff7a1a' },
  { id: 'diamond', name: 'Flawless',    earn: { flawless: true },    trail: '#bff6ff' },
];
// A boss's name in normal case ('The Junk King', 'Captain Rustbeard').
function bossName(id) { return BOSSES[id].name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); }
// How a trophy skin is won, for the shop.
function earnText(e) {
  if (e.boss) return 'Beat ' + bossName(e.boss);
  if (e.vault) return 'Clear the Gold Vault';
  if (e.wins) return `Win ${e.wins} matches`;
  if (e.goals) return `Hit rival cores ${e.goals} times in one match`;
  return 'Win a match without losing a life';
}
// The bots' anime art for the bot select (made from art/robot-refs, see PROMPTS.md there): a bot listed here has
// assets/art/<id>_splash.png (tall, the big picture) and assets/art/<id>_icon.png (square, its grid box). Bots not
// listed show a 3D picture of their model instead (Render3D.heroPic / portraits).
const ROBOT_ART = [];

// Bot skins: a whole costume for one bot, made in Blender (tools/blender/skin_<bot>_<id>.py, exported to
// assets/models/bots/<bot>__<id>.gltf.json): the bot, its sled, its effects and hit lights change together. Looks only.
// Each bot wears its own look or a skin you own; the choice is per bot (Save.data.design). The shop's tile shows
// assets/skins/<bot>__<id>.webp (made by tools/skin-pictures.js); the model loads when it's worn or looked at.
const SLED_DESIGNS = [
  { id: 'sakura', bot: 'haru',     name: 'Blossom Samurai',  cost: 900, full: true, info: 'Horned helmet, war fan, cherry blossom sled' },
  { id: 'steam',  bot: 'sprocket', name: 'Chief Steamwhistle', cost: 900, full: true, info: 'Goggles, apron, back boiler, steam engine sled' },
  { id: 'derby',  bot: 'boomer',   name: 'Derby Dynamite',   cost: 900, full: true, info: 'Race helmet, flag, tyres, derby sled' },
  { id: 'thunder', bot: 'volt',    name: 'Lord Thunderclap', cost: 900, full: true, info: 'Crown of lightning, cloud beard, thunderbolt, cloud chariot' },
  { id: 'viking', bot: 'rusty',    name: 'Jarl Ironhorn',    cost: 900, full: true, info: 'Horned helmet, braided beard, axe, dragon longship' },
  { id: 'ninja',  bot: 'pixel',    name: 'Sensei Eightbit',  cost: 900, full: true, info: 'Hood and mask, pixel sword, throwing star, bamboo skiff' },
  { id: 'count',  bot: 'chrome',   name: 'Count Chromula',   cost: 900, full: true, info: 'Bat-wing cape, goblet, ruby medallion, candlelit coach' },
  { id: 'queen',  bot: 'magna',    name: 'Queen Buzzbolt',   cost: 900, full: true, info: 'Beehive hair, crown, honey dipper, bees, honeycomb sled' },
  { id: 'pharaoh', bot: 'patch',   name: 'Pharaoh Fixit',    cost: 900, full: true, info: 'Bandages, striped headdress, crook, flying scarab, sun barge' },
  { id: 'nutcracker', bot: 'spinner', name: 'General Crackjaw', cost: 900, full: true, info: 'Nutcracker jaw, shako, candy-cane sabre, snowy sleigh' },
  { id: 'professor', bot: 'tick',  name: 'Professor Backwhen', cost: 900, full: true, info: 'Pocket-watch head, hourglass, cloak, portal, time machine' },
  { id: 'sun',    bot: 'nova',     name: 'Emperor Daybreak', cost: 900, full: true, info: 'A living sun, burning cloak, planets, sun chariot' },
  { id: 'galleon', bot: 'nugget',  name: 'Captain Brainbeard', cost: 900, full: true, info: 'Captain\'s hat, hook, parrot, treasure galleon' },
];
// full: its file holds the bot as well as the sled.
const fullSkin = (botId, design) => !!design && SLED_DESIGNS.some(d => d.bot === botId && d.id === design && d.full);
// The skin a bot wears: its equipped one, if owned and still in the game; null for its own look.
function sledDesign(botId) {
  const sd = typeof Save !== 'undefined' && Save.data, id = sd && sd.design[botId];
  return id && sd.designs.includes(botId + '__' + id) && SLED_DESIGNS.some(d => d.bot === botId && d.id === id) ? id : null;
}
// The ball of a bot wearing that skin (or none): the skin's own, or the bot's (Render3D.ballModel, tools/blender/bolts.py).
const ballOf = (botId, design = sledDesign(botId)) => design ? botId + '__' + design : botId;
// The lights on each sled (3D only, see Render3D.lightSled): how they play on their own and what they do when the sled
// hits a bolt, from the spot it was hit. style: one of SLED_LIGHT_STYLES; cols: the hit's two colours (its light on
// the floor and its sparks too); also: parts (Blender material names) that light up besides the usual gems and lamps.
// A skin has its own.
const SLED_LIGHT_STYLES = ['pulse', 'twinkle', 'electric', 'pixels', 'siren', 'clock', 'chase', 'glint', 'magnet', 'faulty', 'ember', 'checks', 'marquee'];
const SLED_LIGHTS = {
  bots: {
    sprocket: { style: 'ember',    cols: ['#ffb02e', '#ff5a1f'], also: ['Accent', 'SCopper'] }, // hot from the foundry
    haru:     { style: 'twinkle',  cols: ['#ff8fc4', '#ffd86a'], also: ['SHeart', 'SGold'] },   // hearts and gold
    volt:     { style: 'electric', cols: ['#fff27a', '#6fe6ff'] },                              // sparks jump along it
    rusty:    { style: 'faulty',   cols: ['#ff9a4a', '#ffd9a0'] },                              // an old lamp with a loose wire
    pixel:    { style: 'pixels',   cols: ['#4cc9f0', '#7bd88f'], also: ['PxGreen', 'Body'] },  // 8-bit: lights blink on and off in blocks; a hit sets off a pixel explosion across the bumper's blocks and a +1 on his screen
    boomer:   { style: 'ember',    cols: ['#ff7a2a', '#ffd24a'], also: ['Accent', 'SBlade'] },  // a blast
    chrome:   { style: 'glint',    cols: ['#e8dcff', '#9a4dff'], also: ['SBlade', 'SViolet'] }, // a gleam along the blades
    magna:    { style: 'magnet',   cols: ['#ff3a1a', '#4a8cff'] },                              // light pulled in to the hit
    patch:    { style: 'siren',    cols: ['#ff4a4a', '#4ad8ff'] },                              // an ambulance
    tick:     { style: 'clock',    cols: ['#ffd98a', '#ff9f3a'], also: ['SBrass'] },            // ticks every second, chimes on a hit
    spinner:  { style: 'marquee',  cols: ['#ff3a1a', '#ffd24a'], also: ['SBlade', 'SGold'] },   // circus bulbs: every other one blinks; a hit flashes them all, ta-da
    nugget:   { style: 'electric', cols: ['#ffe27a', '#3dff9a'], also: ['SLiquid'] },          // his lab: green current
    rustbeard: { style: 'ember',   cols: ['#ff6a1c', '#ffd24a'], also: ['SLamp'] },             // his furnaces flare
    nova:     { style: 'twinkle',  cols: ['#a970ff', '#4ff0d6'], also: ['SRune', 'SCrystal'] }, // runes and crystals
  },
  designs: {
    haru__sakura:    { style: 'twinkle', cols: ['#ffb3d6', '#ff5f9e'] },
    sprocket__steam: { style: 'ember',   cols: ['#ffa03a', '#ffe0b0'], also: ['DBrass', 'DFire'] },
    boomer__derby:   { style: 'ember',   cols: ['#ff6a1a', '#ffd24a'], also: ['DFire'] },
    volt__thunder:   { style: 'electric', cols: ['#fff27a', '#bfe9ff'], also: ['SVolt'] },
    rusty__viking:   { style: 'twinkle', cols: ['#5dffc0', '#4aa8ff'], also: ['VFrost'] }, // northern lights
    pixel__ninja:    { style: 'pixels',  cols: ['#5dff8a', '#eafff0'], also: ['NGlow', 'NNode'] },
    chrome__count:   { style: 'glint',   cols: ['#ff3a4a', '#ffd9a0'], also: ['CoRuby', 'CoFlame'] }, // rubies and candlelight
    magna__queen:    { style: 'twinkle', cols: ['#ffb52e', '#fff0b0'], also: ['BzHoney'] }, // honey in the sun
    patch__pharaoh:  { style: 'twinkle', cols: ['#ffc83d', '#3dffe0'], also: ['PhGlow', 'PhCap'] }, // gold and turquoise
    spinner__nutcracker: { style: 'marquee', cols: ['#ff4a3d', '#fff2cc'], also: ['TyStar'] }, // fairy lights
    tick__professor: { style: 'clock',   cols: ['#45dcff', '#ffa040'], also: ['TmChrono'] }, // time's light and its sand
    nova__sun:       { style: 'ember',   cols: ['#ffb020', '#fff2b8'], also: ['SuGlow'] }, // sunlight
    nugget__galleon: { style: 'glint',   cols: ['#ffe27a', '#ffb53a'], also: ['DLamp', 'DGoldGem', 'DRuby'] },
  },
};
function sledLights(botId, design) {
  const own = SLED_LIGHTS.bots[botId], other = design && SLED_LIGHTS.designs[botId + '__' + design];
  return other ? { ...other, also: [...(other.also || []), ...(own && own.also || [])] } : own || null;
}
// The shop used to sell sled paints, which clashed with the bots' own colours. A save that still has some gets what
// they cost back, once (Save.load, UI.drawRefund).
const PAINT_REFUNDS = { flames: 150, checker: 150, camo: 200, hazard: 250, neon: 320, gold: 480 };

// Character abilities. cd: seconds to recharge (the first charge is ready halfway into the match's first cd).
// info: what it does, short (cards, the select screen); you: the same said to you, for your banner when you use it
const ABILITIES = {
  // ("next hit" abilities arm the sled: the next bolt it hits carries the effect)
  wall:    { name: 'Junk Wall',  color: '#ffc94a', cd: 25, dur: 3,   info: 'Seals your core for 3s', you: 'A wall seals your core for 3 seconds' },
  // (house rule: no power ever acts on a rival's sled. No stuns, slowing, shrinking or shoving: powers help you, your
  // core or your bolts, and every bolt can be blocked)
  // static: a lightning bolt, far past the usual top speed (boost)
  // (it flies dead straight, like lightning: at the open side of the goal it was hit toward)
  static:  { name: 'Lightning Shot', color: '#4cc9f0', cd: 5, boost: 1.9, info: 'Next hit is a lightning bolt: dead straight, super fast', you: 'Your next hit is a lightning bolt: dead straight and super fast' },
  // (only Junk Wall and the Force Field cube are walls: every other power does something of its own)
  // turret: a launcher on his sled fires `shots` extra bolts, `gap` seconds apart, at the open side of one rival after another.
  // Extra bolts (these and the keg's cannonballs) crumble after `life` seconds
  turret:  { name: 'Scrap Launcher', color: '#e76f51', cd: 9.5, shots: 4, gap: 0.42, speed: 1.05, life: 5, info: 'Fires 4 extra scrap bolts at your rivals', you: 'Your launcher fires 4 extra scrap bolts at your rivals' },
  // glitch: once the bolt is `lead` seconds (and at most `at`) from its target's goal, it teleports in front of the
  // open side of that goal
  glitch:  { name: 'Glitch Bolt', color: '#7bd88f', cd: 7, at: 190, lead: 0.3, info: 'Next hit teleports past the sled it flies at', you: 'Your next hit teleports past the sled it flies at' },
  // wrecker: a huge iron ball (r), faster (boost), that costs 2 lives if it goes in; a sled that blocks it turns it back into a bolt
  wrecker: { name: 'Wrecking Ball', color: '#c77dff', cd: 5, dur: 5, r: 18, boost: 1.6, info: 'Next hit is a huge iron ball: 2 lives if it gets in', you: 'Your next hit is a huge iron ball: 2 lives if it gets in' },
  // mirror: the bolt leaves with `fakes` copies beside it. A fake can't score: it shatters on whatever it reaches
  mirror:  { name: 'Mirror Shot', color: '#9ff3ff', cd: 7, fakes: 2, life: 3.5, info: 'Next hit has 2 fake copies: only one bolt is real', you: 'Your next hit flies with 2 fake copies: only one is real' },
  // wormhole: a portal on each side of the field; whatever flies into one shoots out of the other at a rival's goal, now Nova's
  wormhole: { name: 'Twin Portals', color: '#5eead4', cd: 22, dur: 8, r: 36, boost: 1.12, info: 'Two portals open: bolts fly out of one straight at a rival', you: 'For 8s any bolt into a portal flies out of the other at a rival' },
  // heart: blocked by a rival's sled, the bolt turns round after `wait` seconds and flies at the side that sled left open
  heart:   { name: 'Boomerang Heart', color: '#ff8fc8', cd: 4, wait: 0.35, boost: 1.12, info: 'Next hit: if a rival blocks it, it comes back for a second try', you: 'If a rival blocks your next hit, it comes back for a second try' },
  // grab: the bolts she catches fire out `shot` times faster (with a push, or all at once when it runs out)
  grab:    { name: 'Magnet Grab', color: '#ff5d8f', cd: 8, dur: 5, shot: 1.5, info: 'Catch bolts for 5s, then fire them out fast', you: 'Catch bolts for 5s, then push to fire them all out fast' },
  // fix: for `dur` seconds each goal he scores repairs a life, `heal` at most
  fix:     { name: 'Repair Kit',  color: '#2dd4bf', cd: 22, dur: 12, heal: 2, info: 'For 12s, scoring gives you lives back (up to 2)', you: 'For 12s, every time you score you get a life back (up to 2)' },
  // brake: every bolt coming at you in your half hangs for `stop` seconds, then flies back at whoever hit it
  // (at `back` of its speed, never slower than the usual minimum)
  brake:   { name: 'Rewind', color: '#818cf8', cd: 11, stop: 0.35, back: 1, info: 'Sends every bolt coming at you back at its hitter', you: 'Every bolt coming at you flies back at whoever hit it' },
  // curve: flies straight, then once it's `late` from the goal it flies at hooks hard (up to `spin` radians a second)
  // into the side that goal's sled left open as it was hit; it gives up after `dur` seconds
  curve:   { name: 'Curve Ball', color: '#a3e635', cd: 3.5, spin: 11, dur: 2, late: 230, clear: 30, whip: 1.45, info: 'Next hit curves around the sled it flies at', you: 'Your next hit curves around the sled it flies at' },
  // keg: flies into the middle in `fly` seconds and bursts after `fuse` more, or as soon as a bolt touches it, into `balls`
  // cannonballs aimed at the rivals' goals
  keg:     { name: 'Powder Keg', color: '#ff8a3a', cd: 20, fly: 0.8, fuse: 2.4, balls: 4, r: 19, speed: 1.1, life: 5, info: 'Lobs a keg into the middle: it bursts into 4 cannonballs', you: 'Your keg bursts into 4 cannonballs. Hit it to set it off early' },
  gold:    { name: 'Gold Rush',  color: '#ffd700', cd: 12, dur: 6,   info: 'Every hit is Overclocked for 6s', you: 'For 6s every hit you make is Overclocked: faster, and worth 2 lives' },
};
// Ranges used to draw the stat bars on the select screen.
const STAT_RANGES = { speed: [0.8, 1.2], size: [0.85, 1.2], boost: [0.8, 1.5], power: [0.9, 1.25] };

// The color language: one meaning per color, everywhere (DESIGN.md, Colors).
// Bolts by danger: red-hot costs 2 lives (Overclock, Gold Rush, a Wrecking Ball), ice blue is electric or held (Lightning
// Shot, Rewind), violet takes a tricky path (Glitch, Curve). Anything else shows its skin.
const BOLT_DANGER = { love: '#ff5fae', danger: '#ff3b2f', ice: '#4cc9f0', tricky: '#b46cff' };
function boltKind(b) {
  if (b.fire || b.wreck || b.heavy > 0) return 'danger';
  if (b.charged || b.volt || b.frozenT > 0 || b.frost > 0 || b.slowT > 0) return 'ice';
  if (b.glitch || b.curve) return 'tricky';
  if (b.love > 0 || b.back) return 'love'; // (a Boomerang Heart)
  return null;
}
// Power cubes by kind: blue helps your sled and core, orange makes a bolt hit harder, green controls the bolt (shades apart within one).
const POWER_KINDS = { protect: '#3b82f6', attack: '#ff8a1a', control: '#22c55e' };

// info: short line for the legend; what: said on the cards in the margin, when the first of its kind turns up and when a bot gets it.
// Its 3D object is the arena's own: Pw_<theme>_<id> in models/pickups/<theme> (tools/blender/pickup_icons.py), over its stand (Render3D.makeCrate).
// (a cube goes to whoever last hit the bolt that touches it)
const POWERUPS = {
  grow:   { label: 'Wide Sled',     kind: 'protect', color: '#5aa9ff', icon: 'W', dur: 8, info: 'Your sled gets wider', what: 'Bigger sled for 8s' },
  magnet: { label: 'Magnet',        kind: 'control', color: '#22c55e', icon: 'M', dur: 8, info: 'Catch bolts, PUSH fires them', what: 'Bolts stick to your sled for 8s: PUSH fires them all' },
  charge: { label: 'Recharge',      kind: 'protect', color: '#9db8ff', icon: 'R', dur: 0, info: 'Your ability is ready at once', what: 'Ability ready right now' },
  multi:  { label: 'Split Bolt',    kind: 'control', color: '#86efac', icon: '3', dur: 0, info: 'The bolt splits into 3', what: 'The bolt split into 3' },
  shield: { label: 'Force Field',   kind: 'protect', color: '#2f6bff', icon: 'F', dur: 6, info: 'Shields your core for 6s', what: 'Core shielded for 6s' },
  fire:   { label: 'Overclock',     kind: 'attack',  color: '#ff6a1a', icon: 'O', dur: 0, info: 'Bolt speeds up, hits for 2', what: 'This bolt costs 2 lives' },
  turbo:  { label: 'Turbo',         kind: 'protect', color: '#38bdf8', icon: 'T', dur: 8, speed: 1.45, info: 'Your sled moves faster', what: 'Faster sled for 8s' },
};
// speed: fraction of paddle speed, error: aim error in px, reaction: seconds between decisions,
// snap: how sharply the sled eases into its spot (higher: gets there sooner, settles harder),
// miss: chance per incoming bolt that the bot misjudges it and ends up just off its sled's end (a real miss)
const AI_LEVELS = [
  { name: 'Rookie',   speed: 0.55, error: 70, reaction: 0.30, snap: 5,  miss: 0.35, coinMult: 1,    boost: false },
  { name: 'Pro',      speed: 0.72, error: 45, reaction: 0.20, snap: 8,  miss: 0.22, coinMult: 1.75, boost: true },
  { name: 'Champion', speed: 0.9,  error: 25, reaction: 0.13, snap: 10, miss: 0.12, coinMult: 2.5,  boost: true },
];

// roughly doubled when lives went 10 -> 25 so coins per minute stay about the same
const REWARDS = { place: [120, 70, 40, 20], ko: 20 };

// 2v2: teammates sit on neighbouring walls (Blue: bottom + left, Red: top + right) and share one pool of lives.
const TEAMS = [{ name: 'BLUE TEAM', color: '#4cc9f0' }, { name: 'RED TEAM', color: '#ff5d73' }];
// Stage events: every stage (not bosses or the neon arena) keeps changing. One fires every every seconds, taking
// turns when a stage has more than one, after a warning banner of warn seconds.
const STAGE_EVENTS = { first: 12, every: [13, 17], warn: 1.4 };

// Daily rewards: a 7-day login streak (miss a day and it starts over). Coins for days 1-6; day 7 gives a
// bolt skin you don't own yet (or day7Coins once you own them all), then the streak starts again at day 1.
const DAILY_REWARDS = [25, 40, 60, 80, 100, 150];
const DAILY_DAY7_COINS = 400;

// How to play's pages: the goal, controls, 2 vs 2 co-op, tips (see UI.drawTutorial).
const TUTORIAL_PAGES = 4;

// Training's coach steps: move, block, push, ability, good luck (see game.updateCoach and UI.drawCoach).
const COACH_STEPS = 5;

// The Sky Foundry's machinery. Cargo pods (crate: half their size) ride the belts from the middle out to reach,
// then sink through a hatch and come back up at the other end (gap: seconds that takes). Four bolt hoppers stand
// in the corners between the belts (hopperAt from the middle, radius hopperR): every hopperEvery seconds one glows
// for warn seconds, then fires a bonus bolt (not while the field already has maxBolts).
const FACTORY = { crate: 20, reach: 240, crateSpeed: 85, gap: 0.8, hopperAt: 185, hopperR: 26, hopperEvery: [12, 16], warn: 1.2, maxBolts: 6 };
FACTORY.loop = 2 * FACTORY.reach + FACTORY.crateSpeed * FACTORY.gap; // one crate's trip round, riding and through the hatches

// Bolts on the field per difficulty (Rookie, Pro, Champion): start regular bolts, max regular bolts (another joins
// every `every` seconds), field: the most bolts of any kind at once (hazards, printers and bosses stop adding past
// it), burst: how far a hazard's burst (the Sky Shipyard cannon's barrage, the geyser's eruption) may go over it for a
// moment; once those bolts are gone it's back to the cap.
// (Split Bolt's extra bolts don't count toward any of these: see Match.fieldCount)
const BOLTS = { start: [1, 1, 2], max: [3, 4, 5], every: [20, 16, 13], field: [3, 5, 6], burst: [1, 0, 1] };
// Bolt pace per difficulty: cap: top speed (reached after the match's first capRamp seconds; no bolt ever goes past
// it, see Match.moveBalls, except an Overclocked one, by fireCap), hit: speed-up per sled hit, smash: extra for a
// SMASH (the push, Space), drag: speed lost per second rolling (a long rally calms down), launch: how fast new bolts
// come out of the chutes (x the usual speed).
const PACE = { cap: [460, 640, 820], hit: [1.04, 1.07, 1.10], smash: [1.08, 1.15, 1.25], drag: [0.015, 0.022, 0.03],
  launch: [0.85, 1, 1.15], fireCap: 1.3 };
// (drag was [0.09, 0.055, 0.03]: on Rookie and Pro it took back more than a hit gave over a crossing, so bolts sank to
// minSpeed and never built up; now every level's rally speeds up, as the test duel showed)
// Volcano Rim's lava pools (see Match.updateLava): hot: most hot at once per difficulty, seconds to rise, stay hot
// (life), cool and lie as crust before vanishing, and between new ones.
const LAVA = { hot: [1, 2, 2], rise: 0.8, life: [9, 13], cool: 1.5, crust: 4, gap: [3, 5] };
const TEAM_LIVES = 2; // x the stage's lives: a team guards two goals
// A bot's lives are the charge in its power core, the battery behind its goal: a bolt that gets past the sled smashes
// into it and knocks some out; empty, the bot is scrapped. Shown as a battery of this many cells (over the sled and
// on the core itself), green, then yellow, then red as it runs down. One cell per life, so every goal visibly knocks
// a cell out. battery(p): { n cells, lit of them }.
const battery = p => {
  const n = Math.max(1, p.maxLives);
  return { n, lit: p.alive === false ? 0 : clamp(p.lives, 0, n) };
};
const batteryColor = f => f > 0.5 ? '#4ade80' : f > 0.25 ? '#ffcc33' : '#ff4d5e';
// Per difficulty (Rookie, Pro, Champion): x the stage's lives for you (your team in 2v2) and for the rival bots, so
// easier levels give you a cushion and the bots a shorter fuse. Champion is a fair fight.
// Rookie: a big cushion for you. Pro and Champion: you and the bots get the same, about 20 on most stages.
const LIFE_EDGE = [{ you: 2.2, bots: 0.6 }, { you: 1.5, bots: 1.5 }, { you: 1.5, bots: 1.5 }];

// The controls for each human (see Input.drive). solo: one player: either side of the keyboard, the touch pads or
// any controller. In local co-op each player has a device of their own:
//   kb1: the left of the keyboard (W A S D, E ability), kb2: the right (the arrows, ENTER ability). Their four
//        direction keys (dirs: left, right, up, down) follow the player's wall: the two along it move the sled,
//        the one pointing into the arena pushes, the one pointing out boosts.
//   pad0..pad3: a controller each: stick or d-pad moves, A push, B / bumpers boost, X / Y / triggers ability.
// join: the keys that join a co-op game (and ready up) on the select screen.
const PAD_ACTS = n => ({ push: [`${n}:A`], boost: [`${n}:B`, `${n}:LB`, `${n}:RB`], ability: [`${n}:X`, `${n}:Y`, `${n}:LT`, `${n}:RT`] });
const CONTROLS = {
  solo: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], push: ['Space', 'Pad:A'],
    boost: ['ShiftLeft', 'ShiftRight', 'ArrowUp', 'KeyW', ...PAD_ACTS('Pad').boost], ability: ['KeyE', 'ArrowDown', 'KeyS', ...PAD_ACTS('Pad').ability],
    touch: true, anyPad: true, abilityKey: 'E' },
  net: { push: [], boost: [], ability: [], abilityKey: '' }, // (a player on another computer: js/net.js)
  kb1: { dirs: ['KeyA', 'KeyD', 'KeyW', 'KeyS'], push: ['Space'], boost: ['ShiftLeft'], ability: ['KeyE'], abilityKey: 'E',
    join: ['KeyE', 'Space'], name: 'KEYS: W A S D', short: 'WASD' },
  kb2: { dirs: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], push: [], boost: ['ShiftRight'], ability: ['Enter', 'NumpadEnter'],
    abilityKey: 'ENTER', join: ['Enter', 'NumpadEnter'], name: 'KEYS: ARROWS', short: 'ARROWS' },
};
const COOP_MAX = 4; // how many local players Versus takes (up to 4)
// Versus (2-4 local players): the arena screen's rule choices. lives: each sled's (each team's in 2v2); wins: round
// wins that take the set. The arenas: every cup stage but the bosses, in cup order, then the
// ones outside the cup (VERSUS_ARENAS).
const PARTY = { lives: [5, 10, 15], wins: [1, 2, 3] };
const VERSUS_ARENAS = () => [...STAGES.filter(s => !s.boss), ...HOME_ARENAS];
for (let n = 0; n < 4; n++) {
  CONTROLS['pad' + n] = { pad: n, ...PAD_ACTS('Pad' + n), abilityKey: 'X', join: [`Pad${n}:A`, `Pad${n}:Start`], name: `CONTROLLER ${n + 1}`, short: `PAD ${n + 1}` };
}

// ---------- Scrap Cup: a 10-stage tournament against the same 3 rivals ----------
// points: per stage by place. coinScale: stage coins vs a quick match (stages are shorter).
// bonus: coins for the final cup placing (times the difficulty multiplier).
// sitOutPoints: for the rival who sits out a boss stage (the boss takes the top wall).
const CUP = { stages: 10, points: [10, 7, 4, 2], sitOutPoints: 4, coinScale: 0.6, bonus: [300, 150, 80, 40] };

// Arena looks. floor/rim/line: base colors; accent: the theme's glow color.
const THEMES = {
  yard:    { floor: '#2c394a', rim: '#4a5a70', line: 'rgba(0,0,0,0.35)', accent: '#ffa63a' }, // (the Sky Shipyard)
  factory: { floor: '#2b2b33', rim: '#55524a', line: 'rgba(0,0,0,0.4)',  accent: '#f2c230' },
  jungle:  { floor: '#4a3428', rim: '#6b4a2c', line: 'rgba(0,0,0,0.35)', accent: '#ffc24e' }, // (the Clockwork Forest)
  ice:     { floor: '#4f7898', rim: '#8aa2b8', line: 'rgba(200,240,255,0.18)', accent: '#7ff0e6' }, // (Summit Rescue)
  lava:    { floor: '#34323c', rim: '#5a4a4c', line: 'rgba(0,0,0,0.45)', accent: '#ff7a2f' }, // (the Bomb Foundry)
  crusher: { floor: '#262a36', rim: '#3e4456', line: 'rgba(0,0,0,0.4)',  accent: '#ff3355' },
  pirate:  { floor: '#3a3739', rim: '#2a2628', line: 'rgba(0,0,0,0.4)',  accent: '#ffcf4a' },
  storm:   { floor: '#263149', rim: '#3d4f74', line: 'rgba(0,0,0,0.35)', accent: '#7fe0ff' }, // (the Thunder Works)
  magnet:  { floor: '#2c2433', rim: '#5a4660', line: 'rgba(0,0,0,0.4)',  accent: '#ff5d8f' },
  space:   { floor: '#26223c', rim: '#4a4470', line: 'rgba(0,0,0,0.4)',  accent: '#5ae6da' }, // (the Eclipse Temple)
  egypt:   { floor: '#a8794a', rim: '#7a4a2c', line: 'rgba(80,50,20,0.4)', accent: '#ffb43c' }, // (the Scrap Dig)
  plant:   { floor: '#2e2a26', rim: '#5c5246', line: 'rgba(0,0,0,0.4)',  accent: '#ffa94d' },
  night:   { floor: '#252a38', rim: '#3a4056', line: 'rgba(0,0,0,0.4)',  accent: '#ffe9a0' },
  king:    { floor: '#2a2228', rim: '#6e5a48', line: 'rgba(0,0,0,0.4)',  accent: '#b46cff' },
  gold:    { floor: '#3a3020', rim: '#8a6d2a', line: 'rgba(0,0,0,0.35)', accent: '#ffd700' },
  // litFloor: the 3D view's floor color, which stays black until a headlight hits it
  garden:  { floor: '#a98a9c', rim: '#d88aae', line: 'rgba(90,40,66,0.35)', accent: '#ff7ab4' }, // (the Blossom Castle)
  mirror:  { floor: '#24252f', rim: '#5a5e70', line: 'rgba(0,0,0,0.4)',  accent: '#cfe0ff' }, // (the Hall of Mirrors)
  scrap:   { floor: '#38343e', rim: '#6a5a5e', line: 'rgba(0,0,0,0.4)',  accent: '#ff5548' }, // (the Magnet Yard)
  toybox:  { floor: '#6a5a78', rim: '#c23a4a', line: 'rgba(30,14,40,0.35)', accent: '#ffc83c' }, // (the Giant Toy Box)
  neon:    { floor: '#000000', litFloor: '#1d2029', rim: '#000000', line: 'rgba(0,0,0,0)', accent: '#00f0ff' },
};

// Testing only: a plain 1v1 (you against one bot on the opposite wall, the side goals walled off, no hazards), with
// a bolt speed readout, for testing how hard it is to score (TEST MENU, or Y on the title).
const DUEL_STAGE = { name: 'Test Duel', short: 'Duel', theme: 'yard', lives: 10, events: [], sky: [], duel: true,
  tip: 'Just you and one bot. Test how hard it is to hit its core.' };

// Testing only: the camera test arena, a normal 4-bot match where C / V (or 1-9 and 0, or the button up top)
// switches between camera angles (Render3D.TEST_CAMS: the match cameras besides first person, and new ones to try).
const CAM_STAGE = { name: 'Camera Test', short: 'Camera', theme: 'yard', lives: 10, events: [], sky: [], camTest: true,
  tip: 'Press C (or 1-9, 0) to switch camera angles.' };

// The music of each arena, by theme (musicFor in main.js). MUSIC_NEXT: the track that follows once one has played
// through; after that the arena's own comes back (Music in engine.js). A track not in it just loops.
const ARENA_MUSIC = {
  king: 'king', neon: 'neon',
  yard: 'machines', lava: 'machines', storm: 'machines', egypt: 'machines', scrap: 'machines', // Rivet, Boomer, Volt, Rusty, Magna
  jungle: 'chase', ice: 'chase', garden: 'chase', toybox: 'chase', // Tick, Patch, Haru, Spinner
  space: 'scifi', gold: 'scifi', mirror: 'scifi', // Nova, Nugget, Chrome
};
const MUSIC_NEXT = { machines: 'battle-1', chase: 'battle-2', scifi: 'battle-1' };

// Experimental arena: lights out, only neon. The bots' eyes are headlights, bolts glow, pillars are lined with LEDs.
// Played as a one-off match from the title screen (X).
const NEON_STAGE = { name: 'Neon Grid', short: 'Neon', theme: 'neon', lives: 10, neon: true,
  tip: 'Lights out. Follow the glow.', experimental: true };

// The 10 stages, each a floating arena in the sky. lives: per bot. powerups: the power cubes that turn up there
// (a few that fit the arena, more the further in; the last two leave it out and get all of them). Hazards:
//   bumpers: 'quad' (four hover buoys on the diagonals), 'cross' (four beacon pylons in front of the goals), 'orbit' (four circling buoys)
//   belts: a + shaped conveyor across the middle that pushes bolts along
//   crates: cargo pods riding the belts (bolts bounce off them)   hoppers: bolt printers between the belts (see FACTORY)
//   ice: sleds slide (momentum)        lava: diagonal pools that Overclock bolts crossing them
//   storm: wind gusts bend bolts, lightning strikes fling the bolts it hits
//   blackout: one lamp lights the arena; its 'blackout' event puts it out for a while (bots' headlights only)
//   sky: the stage's signature pieces (js/sky.js):
//     'frost' (the frozen lake: the middle breaks open and swallows bolts, a cold wind blows them and refreezes it),
//     'eruption' (a corner pillar erupts, shooting out 5 bolts), 'well' (a black hole),
//     'gates' (paired warp gates), 'pyramid' and 'sands' (the Scrap Dig), 'neon' (Inside the Arcade's lights)
//     'clock' (the Clockwork Forest's great clock: its hands stand up and tick round),
//     'waltz' (the Hall of Mirrors' two dancing mirrors),
//     'poles' and 'car' (the Magnet Yard: two magnet poles that bend bolts, a car dropped by the crane),
//     'train' (the Giant Toy Box's train drives across from drum to drum),
//     'stream' (the Blossom Castle), 'dominoes' (the Giant Toy Box), 'drums' (the Magnet Yard's corner magnets), 'piano' (the Hall of Mirrors), 'time' (the Clockwork
//     Forest): those arenas' second pieces, out toward the sides
//     'bloom' (the Blossom Castle's great flower: its petals stand up and turn), 'love' (ties two bolts together with a string of hearts)
//   boss: a BOSSES id â€” the boss takes the top wall; most damage wins the stage
const STAGES = [
  { name: 'Sky Shipyard',     short: 'Shipyard', theme: 'yard',    home: 'sprocket', lives: 15, towers: 'thrusters', powerups: ['grow', 'multi'], tip: 'Rivet\'s home, a shipyard in the clouds. The old thrusters sputter: when one dies the dock sags and bolts drift.' },
  // (the old Sky Foundry, with belts, cargo pods, printers, trapdoors and rush/reverse events, was here; its theme
  // and the rest are still in the code, its trapdoors removed: { theme: 'factory', belts: true, crates: true, hoppers: true, events: ['rush', 'reverse'] })
  { name: 'Clockwork Forest', short: 'Forest',   theme: 'jungle',  home: 'tick', lives: 12, sky: ['clock', 'time'], powerups: ['grow', 'multi', 'shield'], tip: 'Tick\'s home, a wood grown round a giant cuckoo clock. Its hands tick round and bat bolts away, and in the time bubbles bolts go in slow motion!' },
  // (the old Frost Shelf had crystals that froze rivals and a tipping shelf; the crystals were removed: { events: ['tilt'] })
  { name: 'Summit Rescue',    short: 'Summit',   theme: 'ice',     home: 'patch', lives: 11, ice: true, sky: ['frost'], events: [], powerups: ['turbo', 'shield', 'multi'], tip: 'Patch\'s home, a rescue station on a peak. Sleds slide! The middle breaks: bolts that fall in are gone.' },
  { name: 'Bomb Foundry',     short: 'Foundry',  theme: 'lava',    home: 'boomer', lives: 14, sky: ['eruption'], events: [], powerups: ['fire', 'multi', 'grow'], tip: 'Boomer\'s home, a foundry in a volcano. A corner erupts now and then, shooting out a burst of bolts!' },
  // (the old stage 5 boss, still in the code: { name: 'The Compactor', theme: 'crusher', lives: 16, boss: 'compactor', tip: 'Hit him when a leg lifts!' })
  { name: 'Rustbeard\'s Cove', short: 'BOSS',     theme: 'pirate',  lives: 16, boss: 'captain', docked: true, powerups: ['magnet', 'multi', 'fire', 'charge'],
    tip: 'Just you and him! His ship is docked on the top wall, and the cannons on his corner pillars fire at the marked spot on your core. Hit a cannon\'s pillar 3 times to knock it out!' },
  // (the old stage 6, still in the code: { name: 'Thunderhead', theme: 'storm', lives: 12, storm: true, events: ['twister'] }; its lightning rods were removed)
  { name: 'Thunder Works',    short: 'Thunder',  theme: 'storm',   home: 'volt', lives: 13, towers: 'thrusters', storm: true, thunder: true, powerups: ['charge', 'turbo', 'multi', 'shield'],
    tip: 'Volt\'s home, a power station in a storm. When lightning hits a thruster, the whole dock lurches toward it!' },
  // (an orbital station's deck out in deep space; its old pink-sky look is the 'magnet' theme, still in the code)
  { name: 'Eclipse Temple',   short: 'Eclipse',  theme: 'space',   home: 'nova', lives: 12, sky: ['well'], events: ['surge'], powerups: ['magnet', 'shield', 'multi', 'grow'], tip: 'Nova\'s home, a temple among the stars. A roaming black hole eats bolts, then goes SUPERNOVA!' },
  // (the old stage 8, still in the code: { name: 'Rotor Deck', theme: 'plant', lives: 13, events: ['sweeper'] }; its vents were removed)
  { name: 'Scrap Dig',        short: 'Dig',      theme: 'egypt',   home: 'rusty', lives: 13, sky: ['pyramid', 'sands'], events: [], powerups: ['grow', 'shield', 'fire', 'magnet', 'charge'],
    tip: 'Rusty\'s home, a dig in the desert. A buried machine rises out of the floor! Watch for quicksand and sandstorms.' },
  // (the old stage 9, still in the code: { name: 'Lights Out', theme: 'night', lives: 13, bumpers: 'cross', blackout: true, sky: ['gates'], events: ['blackout'] })
  // (the neon arena, inside Pixel's arcade machine: its lights shift color and cut out, see SkyNeon; warp gates come and go)
  { name: 'Inside the Arcade', short: 'Arcade',  theme: 'neon',    home: 'pixel', lives: 13, neon: true, sky: ['neon', 'gates'], events: [],
    tip: 'Pixel\'s home, inside an arcade machine. The lights change color, and every third time the POWER CUTS OUT! Warp gates come and go.' },
  // (the old King fight had all three rivals in it, most damage won: { lives: 20, boss: 'junkking' })
  // (epic: the final boss's show, see EPIC)
  { name: 'The Junk King',    short: 'KING',     theme: 'king',    lives: 20, boss: 'junkking', oneOnOne: true, epic: true,
    tip: 'Just you and the King! Shoot between his hands into his hoard. Three phases, and he gets nastier in each.' },
];

// The arenas outside the cup: four more homes, for Quick Match (they take turns with the Sky Shipyard) and Versus.
const HOME_ARENAS = [
  { name: 'Blossom Castle',   short: 'Castle',   theme: 'garden',  home: 'haru',    lives: CFG.lives, sky: ['bloom', 'love', 'stream'], tip: 'Haru\'s home, a castle in the sky. The great blossom rises and turns, then BLOOMS! And now and then two bolts fall in love.' },
  { name: 'Hall of Mirrors',  short: 'Mirrors',  theme: 'mirror',  home: 'chrome',  lives: CFG.lives, sky: ['waltz', 'piano'], tip: 'Chrome\'s home, a ballroom of mirrors. Two of them waltz: crack the glass 3 times and the reflections fly out as bolts!' },
  { name: 'Magnet Yard',      short: 'Magnets',  theme: 'scrap',   home: 'magna',   lives: CFG.lives, sky: ['poles', 'car', 'drums'], tip: 'Magna\'s home, a scrapyard under a giant magnet. Two poles bend every bolt, and the crane drops cars to crush!' },
  { name: 'Giant Toy Box',    short: 'Toys',     theme: 'toybox',  home: 'spinner', lives: CFG.lives, sky: ['train', 'dominoes'], tip: 'Spinner\'s home, a toy box for giants. The toy train drives right through: its open wagons catch bolts and the chimney fires them!' },
];

// Sky Shipyard's thrusters: seconds before the first one fails and between failures, the warning sputter, how long it
// stays dead, the catch-up when it restarts, how far the dock sags toward it, and how hard bolts roll downhill then.
const THRUSTERS = { first: [9, 13], every: [13, 19], sputter: 1.6, dead: [3.5, 5], restart: 0.9, sag: 0.5, pull: 700,
  // every bigEvery-th failure is a total power failure: spinWarn s of alarm, then for spinTime s the dock tips hard
  // (spinSag) with the low side circling round once every spinPeriod s
  bigEvery: 3, spinWarn: 2, spinTime: 7.5, spinPeriod: 3.2, spinSag: 1.1 };

// The Thunder Works (stage 6): the Sky Shipyard's thrusters in a thunderstorm. Instead of sputtering out, a thruster is struck
// by lightning (warn: seconds its corner crackles first) and dies at once, and the dock tips much harder toward it
// (sag, spinSag for a total power failure). look: how far the 3D dock visibly tips per unit of tilt (Sky Shipyard: 0.09).
// first/every: seconds before the first strike and between strikes (they replace THRUSTERS'). The rest is THRUSTERS'.
const THUNDER = { warn: 1.3, sag: 1.05, spinSag: 1.5, first: [7, 9], every: [9, 13], look: 0.17, r: 110 };

// Testing only (TEST MENU, or U on the title): the cup's Rustbeard fight on its own, no cup needed; a second player (or
// a bot partner) can share your wall.
const BOSS_TEST_STAGE = () => ({ ...STAGES.find(s => s.boss === 'captain'), label: 'BOSS TEST' });

// The cup's bonus stage, right after Rustbeard's Cove when you cracked open his treasure chest (BOSSES.captain.chest)
// and beat him: a duel against Nugget, the Vault Keeper (KEEPER below). No cup points either way; beat him to unlock
// him (rival). (The old version, a solo run against the clock on a tilting floor sinking bolts in the corner holes, is
// still in the code behind stage.solo, with VAULT.)
const VAULT_STAGE = { name: 'The Gold Vault', short: 'Vault', theme: 'gold', home: 'nugget', lives: 10, keeper: true, rival: 'nugget', secret: true,
  events: [], sky: [], powerups: ['grow', 'multi', 'shield', 'turbo'],
  tip: 'Rustbeard\'s hidden treasure cave, and Nugget has built his secret lab in it! Hit him while the gate\'s portcullis is up, dodge the coin avalanches, and hit the wheel of fortune for a lucky spin.' };
// The Gold Vault, v3 (Rustbeard's hidden treasure cave): a duel against Nugget, the Vault Keeper, on the top wall (the side walls sealed). He fights like a
// boss: hp (per difficulty) instead of lives, shown in a bar along the top; at half (rage) he gets meaner (his AI
// sharper, Gold Rush ready more often: cd). His three hazards:
//  door: the cave gate's iron portcullis slams down across his goal (warn seconds of warning, then shut for `shut`),
//    every `every` seconds (per difficulty): bolts bounce off his goal while it's shut.
//  avalanche: a treasure pile by the field collapses (after warn seconds of shaking) and spills a field of coins
//    (radius r) across the floor for `dur` seconds: bolts crossing it are slowed (drag per second) and skid (jitter).
//  jackpot: a ship's-wheel of fortune in the middle (radius r) that bolts bounce off. A hit (when it's not spinning or
//    cooling down) spins it for `spin` seconds, then it pays out for whoever hit that bolt: one of `prizes` (its wedges).
const KEEPER = { hp: [16, 20, 24], rage: 0.5, cd: 0.6,
  door: { first: 8, every: [11, 9, 7.5], warn: 1.4, shut: [3.5, 4.5, 5.5] },
  avalanche: { first: 14, every: [16, 13, 11], warn: 1.6, dur: 7, r: 105, drag: 1.6, jitter: 160 },
  jackpot: { r: 34, spin: 1.3, cool: 4, prizes: ['bolts', 'ice', 'coins', 'bust'], bolts: 2, ice: 5, coins: 15 } };
// The vault run. Each corner pillar has a hole facing the middle (mouth: half-angle in radians) and a sign
// counting the bolts it still needs (start: per corner, top-left, top-right, bottom-left, bottom-right).
// A hole that reaches 0 is cleared: +bonus seconds, and after refill seconds it reopens needing one more
// (up to maxNeed). A bolt in your own goal costs penalty seconds. time and target (holes to clear to win)
// are per difficulty. coins: per bolt sunk. The floor tilts every tiltEvery seconds, pulling bolts downhill.
const VAULT = { time: [100, 90, 80], target: [5, 6, 7], start: [3, 3, 2, 2], maxNeed: 6, refill: 1.2,
  bonus: 6, penalty: 5, coins: 12, mouth: 0.24, tiltEvery: [6, 8], tiltForce: 230, balls: [1, 3], extraEvery: 25,
  powerups: ['grow', 'magnet', 'multi'] };

// Bosses are big walking robots with their back to the top wall, in place of the top bot (one rival sits the
// stage out). w, h: half size of the body. Its goal is the glowing furnace mouth along the front of its body,
// guarded by a row of heavy legs (legs: how many) whose feet (footH deep) stand in front of it. Every legEvery
// seconds a leg shakes for legWarn seconds, then lifts for legUp seconds, opening the mouth behind it (at most
// legMax legs up at once). A bolt through an open gap is a goal: hp is shared damage from everyone's goals.
// Dazed, its legs buckle and the whole mouth is open. Now and then the outer feet's toes turn gold: hits on
// them count toward the secret. Per-phase values are arrays. sway: [speed, range] of its walk along the wall.
// seq: the attack sequence for each phase, played in order and looped (see BOSS_MOVES); phaseAt: the HP
// fractions where the next phases start. rest: seconds between moves in each phase.
// balls: [start, max] regular bolts (fired from its shoulder cannons); maxBalls caps every bolt on the field.
const BOSSES = {
  // (title: shown under its name in its entrance, during the countdown)
  compactor: { name: 'THE COMPACTOR', title: 'Crusher of the Scrapyard', color: '#ff3355', w: 150, h: 50, hp: 44, legs: 4, footH: 34,
    legEvery: [1.5, 1.1, 0.95], legWarn: 0.6, legUp: [2.1, 1.7, 1.5], legMax: [1, 2, 2],
    sway: [0.55, 120], balls: [2, 3], maxBalls: 7, rest: [1.6, 1.1, 0.85], phaseAt: [0.6, 0.25],
    phaseNames: ['', 'PHASE 2: OVERDRIVE', 'PHASE 3: MELTDOWN'],
    seq: [['volley3', 'junk', 'aimed', 'slam'], ['volley5', 'aimed', 'charge', 'junk', 'rapid', 'slam'],
      ['inferno', 'volley5', 'charge', 'rapid', 'inferno', 'slam']] },
  // The Junk King sits on a throne of scrap: no legs, its goal is its gold hoard, guarded by two huge hands
  // (guard: 'hands', handW half-width, footH deep) sweeping back and forth across it, faster every phase (handSpeed).
  // He attacks with those hands too (smash, hurl, double): a hand that's out leaves its post, the time to score.
  // soloHp: his health one on one (his stage, oneOnOne). mark: his sign in the one-on-one intro. words: how the
  // screens talk about beating him (see Rustbeard's)
  junkking: { name: 'THE JUNK KING', title: 'Tyrant of the Scrap Throne', color: '#b46cff', w: 168, h: 56, hp: 90, soloHp: 38, hpScale: [0.36, 0.8, 1], guard: 'hands', handW: 44, footH: 36,
    mark: 'crown', words: { goal: 'Topple the King before he crushes you!', coop: 'Topple the King together!', guard: 'The side walls are sealed: just you and him',
      broken: 'is toppled!', board: ['His throne', 'Toppled!', 'Still his'] },
    handSpeed: [0.9, 1.3, 1.8], // (sway 0: he sits still on his throne, only his hands move, so you can aim)
    sway: [0.4, 0], balls: [2, 4], maxBalls: 9, rest: [1.2, 0.9, 0.6], phaseAt: [2 / 3, 1 / 3],
    // v4, the Gauntlet King: his hands are the fight (smash, hurl, clap; BOSS_MOVES), his crown beam joins in phase 2,
    // and in phase 3, in a fury, both hands smash at once (double)
    phaseNames: ['', 'PHASE 2: THE CROWN BEAM', 'PHASE 3: ROYAL FURY'], drones: 2, droneHp: 3, droneBack: 6,
    seq: [['volley3', 'smash', 'aimed', 'hurl', 'clap', 'smash'], ['beam', 'smash', 'hurl', 'volley5', 'clap', 'hurl', 'smash'],
      ['double', 'beam', 'hurl', 'rapid', 'double', 'clap', 'smash', 'hurl']] },
  // Captain Rustbeard (sled: a pilot on a sled like the bots, only bigger and meaner; see CaptainBoss). He guards
  // the top goal himself: every bolt in it is damage. pilot: his rider (size: sled length, speed, power, like a bot's
  // stats). hold: bolts that hit his sled are swallowed into his hold (up to hold); he fires them all back, one by
  // one (gap seconds apart, after warn), once it's full, once nothing's left on the field, or holdWait seconds after
  // the first went in. cannon: his bow cannon fires a bolt at a rival's goal every `every` seconds per difficulty
  // (after warn seconds of aiming; x fast in phase 2). phaseAt: at half health he goes FULL SAIL (faster sled and cannon).
  // A broadside's recoil (broadside.recoil) leaves his sled stuck for a moment: the time to score.
  captain: { name: 'CAPTAIN RUSTBEARD', short: 'Rustbeard', title: 'Terror of the Scrap Seas', color: '#e0313f', sled: true, hp: 30, hpScale: [0.45, 0.8, 1.05], w: 120, h: 30,
    pilot: { ship: 'boss:gunboat', id: 'rustbeard', name: 'Rustbeard', color: '#b3202c', body: '#7c1c18', size: 1.5, speed: 0.9, power: 1.1, boost: 1 },
    snap: 3.2, // (his ship eases in and out of every move far more gently than a sled: it's a heavy ship)
    // how he looks (3D only, the hitbox is the sled's length above): a giant of a pilot, about 3x the others, on his
    // pirate ship (deck: its height and depth scale), standing `lift` higher than a pilot on a sled; hold: how high
    // the bolts in his hold ride (on his deck)
    // (back: how far he leans back in play, so the camera sees his face and not his hat)
    giant: { pilot: 3.35, deck: [1, 1], lift: 10, hold: 30, back: 0.3 },
    show: { cine: 5.6, rise: 1.7, phase: 1.5, ko: 1.9 }, // (his entrance, and slow motion as he goes FULL SAIL and as he sinks; rise: when his part of it starts, as EPIC's)
    words: { goal: 'Sink his ship before he sinks you!', coop: 'Sink his ship together!', guard: 'The side walls are sealed: just you and him',
      broken: 'is sunk!', board: ['His ship', 'Sunk!', 'Still afloat'] },
    hold: 3, holdWait: 7, broadside: { warn: 1.1, gap: 0.3, recoil: 1.8 },
    cannon: { first: 4, every: [5, 4.5, 4], warn: 1.1, fast: 0.75, speed: 1.35 },
    // corner: seconds to round a corner barrel onto the next wall on the U-track (x sail.corner in phase 2)
    // course (U-track): he stays docked at a wall `every` seconds (x fast in phase 2), or until scored on `hits` times
    // there, then sails for another. volley: n bolts (by difficulty) fired at your goal as he docks, after `warn`.
    // coopHp: his health x this in co-op (two players on the bottom wall)
    course: { every: [16, 14, 12], hits: 4, fast: 0.8 }, volley: { n: [3, 3, 4], warn: 1, gap: 0.14, speed: 0.7 },
    // kegs (phase 2): every `every` seconds he lobs n powder kegs onto the players' half. Each flies `fly` seconds,
    // burns `fuse` seconds, then blows: bolts within r are flung out at `kick` (or faster)
    kegs: { every: [11, 9.5, 8], n: [1, 2, 2], fly: 0.9, fuse: 2.8, r: 120, kick: 520 },
    // waves (phase 2, the storm): every `every` seconds a wave w across washes over the deck from one side to the other in
    // `cross` seconds, after `warn` seconds of foam welling up at that side. It carries bolts along (push: how hard), never a sled
    waves: { first: 11, every: [13, 11.5, 10], warn: 1.5, cross: 2.2, w: 130, push: 620 },
    // chest (the way into the Gold Vault): as he goes FULL SAIL his treasure chest tumbles off his ship onto the field
    // (flies `fly` seconds). Hit it `hits` times with your own bolts within `life` seconds (it sinks after that) and it
    // bursts open: his treasure map. Beat him as well and the Gold Vault bonus stage comes next in the cup. r: its size.
    chest: { fly: 1.1, life: [18, 16, 14], hits: 3, r: 40 },
    // guns (docked, his stage): a cannon on each of his corner pillars fires new bolts at your
    // goal. first: seconds before the first; every: reload per cannon (x fast in phase 2; the two take turns);
    // warn: aiming time (the warning line and marker on your goal); speed: the bolt's (x his shot speed); over: how many
    // bolts past the field's usual cap they may fire. `hits` bolts of yours against a cannon's pillar knock it out for
    // `out` seconds. Phase 2: CROSSFIRE, both aim at once, at two different spots, the second firing `cross` seconds after
    guns: { first: 4, every: [7, 6, 5], warn: [1.2, 1.0, 0.85], fast: 0.8, speed: 0.85, over: 2, hits: 3, out: [12, 10, 9], cross: 0.45 },
    corner: 1.0, coopHp: 2.2, sail: { speed: 1.1, corner: 0.8 }, balls: [2, 3], maxBalls: 8, phaseAt: [0.5], phaseNames: ['', 'PHASE 2: STORM AHEAD!'], seq: [[], []] },
};
// Boss attacks. warn: seconds of warning (its name pops up, plus aim lines / target marks) before it happens.
//   volley: n bolts in a fan.  aimed: one fast bolt at a marked spot on a goal.  rapid: n marked shots in a row.
//   slam: blasts nearby bolts away, then it's dazed.  charge: rams along the wall and back, then it's dazed.
//   junk: n junk blocks land in the field.  magnet: pulls bolts in, catches them and fires them back.
//   drones: two guard drones patrol in front of its legs.
const BOSS_MOVES = {
  volley3: { name: 'TRIPLE SHOT', warn: 1.0, n: 3 },
  volley5: { name: 'SCRAP STORM', warn: 1.2, n: 5 },
  aimed:   { name: 'LOCK ON', warn: 1.4 },
  rapid:   { name: 'RAPID FIRE', warn: 1.4, n: 3, gap: 0.4 },
  slam:    { name: 'GROUND POUND', warn: 1.2, daze: 3 },
  charge:  { name: 'RAM!', warn: 1.0, dur: 1.8, daze: 3 },
  junk:    { name: 'JUNK DROP', warn: 0.5, n: 3 },
  magnet:  { name: 'MAGNET', warn: 1.0, dur: 2.6 },
  drones:  { name: 'DRONES', warn: 0.8 },
  // inferno (Compactor, phase 3): its legs all rear up (the whole mouth open!) while its cannons spray a bolt every
  //   gap seconds for dur seconds. clap (King): its hands spread to the ends (the middle opens), then slam together
  //   in the middle, blasting nearby bolts away, and stay there for hold seconds (both ends open).
  inferno: { name: 'MELTDOWN INFERNO', warn: 1.4, dur: 4, gap: 0.45 },
  clap:    { name: 'ROYAL CLAP', warn: 1.3, hold: 1.4 },
  // beam (King, phases 2-3): his crown's jewel fires a laser that sweeps across the field (sweep: radians, over dur
  //   seconds; the whole fan is marked during the warning). Bolts it touches are knocked along with it and become his
  //   (speed at least `kick`).
  beam:    { name: 'CROWN BEAM', warn: 1.5, dur: 1.7, sweep: 1.7, kick: 430, w: 10 },
  // The Gauntlet King's hands (v4). Each leaves its post in front of his hoard while it's out: that's the gap to score.
  // smash: a hand rears up (warn seconds, a shadow growing on the floor where it'll land), flies there (fly), slams
  //   down (a shockwave flinging bolts within r out at kick or faster), lies there
  //   as a solid block for `down` seconds, then flies back (back). double: both hands at once, at two spots.
  // hurl: a hand reaches for a loose bolt (warn: the bolt is marked), snatches it (fly), winds up for `hold` seconds,
  //   then throws it at your goal at `speed` x his shot speed, and flies back.
  smash:   { name: 'GAUNTLET SMASH', warn: 1.1, fly: 0.35, down: 0.9, back: 0.55, r: 150, kick: 460, hand: 44 },
  double:  { name: 'DOUBLE SMASH', warn: 1.3, fly: 0.35, down: 1.1, back: 0.6, r: 150, kick: 480, hand: 44 },
  hurl:    { name: 'GRAB & HURL', warn: 0.8, fly: 0.45, hold: 0.55, back: 0.5, speed: 1.45 },
};
// The final boss's show (a stage with epic: true): a cinematic entrance before the countdown (cine seconds; the
// camera sweeps in over his castle and closes on him as he rises, at rise), slow motion when he enters a new phase
// and on the final blow (slow: the game's speed then, for phase / ko seconds), his castle darkening into a storm
// phase by phase (lightning every `strikes` seconds per phase), and fireworks over it once he falls.
const EPIC = { cine: 4.6, rise: 1.0, slow: 0.3, phase: 2.6, ko: 1.8, strikes: [0, [6, 10], [3, 6]] };
// The cup's secret bonus stage (a stage with bonus: true, the Gold Vault from Rustbeard's map): a short cinematic
// before the countdown (cine seconds): letterboxed, the camera drops in over the vault and closes on Nugget, the
// stage's name slams in at title seconds and his at keeper seconds.
const BONUS_CINE = { cine: 4.2, title: 0.9, keeper: 2.2 };
// Boss HP multiplier per difficulty (Rookie rivals deal far less damage); a boss's own hpScale overrides it.
// The gold toes are lit for VENTS.open of every VENTS.every seconds.
const VENTS = { every: 8, open: 2.4 };
// Bolt chutes in the arena corners: a chute lights up and shows its aim for this long before it fires.
const CHUTE_WARN = 1.2;
const BOSS_HP_SCALE = [0.45, 0.8, 1];
// Per difficulty: boss shot speed, and how much longer it rests between attacks.
const BOSS_PACE = { shot: [0.8, 0.92, 1], rest: [1.4, 1.15, 1] };
// Boss stage score: damage dealt, plus bonuses worth these fractions of the boss's HP.
const BOSS_SCORE = { survive: 0.15, lastHit: 0.1 };

// The secret bots stay out of sight (no rival, "???" on the select screen) until they're won.
const hiddenBot = c => !!(c.unlock && (c.unlock.vault || c.unlock.haru)) && !Save.data.unlocked.includes(c.id);
// Who may turn up as a rival or a partner: not the secret ones, and not Rustbeard before you've won him (he's a boss first).
const rosterBot = c => !hiddenBot(c) && !(c.unlock && c.unlock.diff !== undefined && !Save.data.unlocked.includes(c.id));

// How a locked bot is won, in words. Pass the save to show progress.
function unlockText(c, sd) {
  const u = c.unlock || {};
  if (u.cup !== undefined) return `Win the ${AI_LEVELS[u.cup].name} Scrap Cup`;
  if (u.boss) return `Win the ${bossName(u.boss).replace(/^the /i, '')} boss stage${u.diff ? ` on ${AI_LEVELS[u.diff].name} or harder` : ''}`;
  if (u.stages) return `Win ${u.stages} Scrap Cup stages (${Math.min(u.stages, (sd && sd.stageWins) || 0)}/${u.stages})`;
  if (u.vault) return 'A secret bot. Look for gold...';
  if (u.haru) return 'A secret princess. Win every stage of a cup, the secret one too...';
  if (u.daily) return 'Keep a 7-day daily reward streak';
  return '';
}
