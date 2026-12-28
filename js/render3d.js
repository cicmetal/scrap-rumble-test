// Real 3D view of a match (the 'Full 3D' camera), built with three.js. The game itself stays 2D: the match's
// flat floor drawing (floor, goals, hazards, trails, particles, crates) is the texture of the 3D floor, and the
// things that stand up (walls, pillars, sleds with their bots, bolts) are 3D models placed from the match every
// frame. Nothing is written over the field in play: the news goes in the screen's margins (UI.drawNoticeFeed, drawCalloutFeed).
// Without WebGL or three.js the game falls back to the flat view.

const mat3 = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2, ...o });
function box3(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
// A box's texture laid out by real size instead of stretched over each face: every face gets tiles `tile` game units
// across, so a long wall and a short one (or a huge top) show the same grain. Coordinates include the mesh's position,
// so neighbouring pieces line up. (Call after positioning it.)
function worldUV(mesh, tile) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, o = mesh.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k) + o.x, y = p.getY(k) + o.y, z = p.getZ(k) + o.z;
    const ax = Math.abs(n.getX(k)), ay = Math.abs(n.getY(k)), az = Math.abs(n.getZ(k));
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv.setXY(k, u / tile, v / tile);
  }
  uv.needsUpdate = true;
  return mesh;
}
// A box with rounded edges and corners (r: corner radius), centered like box3.
function rbox3(w, h, d, r, material) {
  const b = Math.min(r * 0.5, d / 2 - 0.2), x = w / 2 - b, y = h / 2 - b, c = Math.max(0.1, Math.min(r - b, x - 0.1, y - 0.1));
  const s = new THREE.Shape();
  s.moveTo(-x + c, -y); s.lineTo(x - c, -y); s.quadraticCurveTo(x, -y, x, -y + c);
  s.lineTo(x, y - c); s.quadraticCurveTo(x, y, x - c, y);
  s.lineTo(-x + c, y); s.quadraticCurveTo(-x, y, -x, y - c);
  s.lineTo(-x, -y + c); s.quadraticCurveTo(-x, -y, -x + c, -y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 5 });
  g.translate(0, 0, -(d - 2 * b) / 2);
  const m = new THREE.Mesh(g, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
// bolt colors per shop skin
const SKIN_3D = { nut: '#dce6f2', cog: '#c9d4e3', washer: '#a5f3fc', cap: '#e63946', battery: '#7bd88f',
  plasma: '#c77dff', minibot: '#ffc94a', gold: '#ffd700' };

// Merges geometries (already in one space) into one: the attributes they all have (position, normal, uv), indexed.
// A plain float copy of a model's geometry (position, normal, uv; the file stores them as small integers), safe to
// move with applyMatrix4: moving the integers in place would wrap and tear the mesh.
function floatGeometry(geo) {
  const out = new THREE.BufferGeometry(), NORM = { Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 };
  for (const a of ['position', 'normal', 'uv']) {
    const at = geo.attributes[a];
    if (!at) continue;
    const s = at.itemSize, arr = new Float32Array(at.count * s), d = at.normalized ? NORM[at.array.constructor.name] || 1 : 1;
    const get = [i => at.getX(i), i => at.getY(i), i => at.getZ(i), i => at.getW(i)];
    for (let i = 0; i < at.count; i++) for (let c = 0; c < s; c++) arr[i * s + c] = d > 1 ? Math.max(get[c](i) / d, -1) : get[c](i);
    out.setAttribute(a, new THREE.BufferAttribute(arr, s));
  }
  if (geo.index) out.setIndex(new THREE.BufferAttribute(geo.index.array.slice(), 1));
  return out;
}
function mergeGeometries(geos, more = []) {
  const names = ['position', 'normal', 'uv', ...more].filter(a => geos.every(g => g.attributes[a]));
  let vn = 0, inN = 0;
  for (const g of geos) { vn += g.attributes.position.count; inN += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  for (const a of names) {
    const size = geos[0].attributes[a].itemSize, arr = new Float32Array(vn * size);
    let o = 0;
    for (const g of geos) {
      const at = g.attributes[a];
      for (let i = 0; i < at.count; i++) {
        arr[o++] = at.getX(i); if (size > 1) arr[o++] = at.getY(i); if (size > 2) arr[o++] = at.getZ(i); if (size > 3) arr[o++] = at.getW(i);
      }
    }
    out.setAttribute(a, new THREE.BufferAttribute(arr, size));
  }
  const idx = vn > 65535 ? new Uint32Array(inN) : new Uint16Array(inN);
  let o = 0, base = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.getX(i) + base;
    else for (let i = 0; i < n; i++) idx[o++] = i + base;
    base += n;
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

const Render3D = {
  ok: typeof THREE !== 'undefined',
  renderer: null,
  match: null,
  // backs off with the arena's size; aimed a little past the middle so the far wall (and a boss on it) clears the HUD
  // (= CAMS[0], CLOSE UP: nearer than the old classic camera, which was y 1.32, z 1.02, looking at z -0.075, fov 40)
  camPos: { x: 0, y: 0.98 * ARENA.S, z: 0.98 * ARENA.S },
  camLook: { x: 0, y: 0, z: 0.04 * ARENA.S },
  fov: 48,

  // The cameras players can pick in a match (C, a controller's Back / View button, or the pause screen; saved as
  // Save.data.camera). p: camera position, l: where it looks (3D units, the arena's middle at 0, your goal toward +z),
  // in arena widths. fov: the lens (vertical, degrees). follow: slides sideways with your sled (that much of its
  // offset). fp: from your sled (eyes: from your pilot's eyes, measured on the model; up / back move the camera from
  // there, pitch tilts it down; hide: hide your pilot). It never turns with the pilot's head. solo: only with one
  // player at the screen (first person shows P1's view: in local co-op nobody else could see their own sled).
  CAMS: [
    // the default (= camPos / camLook / fov). Its id stays 'classic' so saved choices still find it
    { id: 'classic', name: 'CLOSE UP', p: [0, 0.98, 0.98], l: [0, 0, 0.04], fov: 48 },
    { id: 'top', name: 'TOP DOWN', p: [0, 1.95, 0.08], l: [0, 0, 0], fov: 38 },
    { id: 'follow', name: 'FOLLOW', p: [0, 0.78, 0.95], l: [0, 0, 0.05], fov: 50, follow: 0.55 },
    { id: 'fp', name: 'FIRST PERSON', fp: { eyes: true, up: 110, back: 120, pitch: 22, hide: false }, fov: 70, solo: true }, // above and behind the head
  ],
  // The camera test arena's own list (CAM_STAGE; not saved, never first person): the match cameras besides first
  // person, then new ideas to try out. track: looks (and leans) toward the bolts' average spot, by that much.
  // zoom: [near, far]: moves in while the bolts bunch up, back out as they spread. drift: sways slowly from side to
  // side (that much of the arena's width), turning a little to keep the middle in view.
  TEST_CAMS: null, // (built below, from CAMS)
  TEST_EXTRA: [
    { id: 'tele', name: 'TELEPHOTO', p: [0, 2.35, 1.8], l: [0, 0, -0.06], fov: 25 },    // far away, long lens: a flatter field
    { id: 'wide', name: 'WIDE LOW', p: [0, 0.62, 1.22], l: [0, 0, -0.12], fov: 56 },    // low behind your goal, wide lens
    { id: 'oldclassic', name: 'OLD CLASSIC', p: [0, 1.32, 1.02], l: [0, 0, -0.075], fov: 40 }, // (the default before Close Up)
    { id: 'corner', name: 'CORNER', p: [0.72, 1.28, 1.0], l: [0, 0, -0.02], fov: 42 },  // from behind your goal's right corner
    { id: 'track', name: 'BOLT TRACK', p: [0, 1.32, 1.02], l: [0, 0, -0.075], fov: 40, track: 0.3 },
    { id: 'zoom', name: 'AUTO ZOOM', p: [0, 1.32, 1.02], l: [0, 0, -0.075], fov: 40, zoom: [0.8, 1.06] },
    { id: 'drift', name: 'BROADCAST', p: [0, 1.25, 1.06], l: [0, 0, -0.06], fov: 40, drift: 0.14 },
  ],
  testCamK: 0,
  // Local players at the screen (co-op: 2-4; the title's demo has none).
  locals(m) { return m && m.net ? 1 : m ? m.players.filter(p => p.human || p.pn).length : 1; },
  // Whether this match may use a camera: first person needs exactly one local player.
  camOK(c, m) { return !c.solo || this.locals(m) === 1; },
  camTest(m) { return !!(m && m.stage && m.stage.camTest); },
  // The cameras this match can switch between, and which of them is on.
  camList(m) {
    if (!this.TEST_CAMS) this.TEST_CAMS = [...this.CAMS.filter(c => !c.fp), ...this.TEST_EXTRA];
    return this.camTest(m) ? this.TEST_CAMS : this.CAMS;
  },
  camIndex(m) {
    if (this.camTest(m)) return clamp(this.testCamK, 0, this.camList(m).length - 1);
    const k = this.CAMS.findIndex(c => c.id === Save.data.camera); return k < 0 ? 0 : k;
  },
  // The camera this match shows (the saved one, or CLASSIC when the match can't use it).
  camFor(m) { const c = this.camList(m)[this.camIndex(m)]; return this.camOK(c, m) && this.locals(m) ? c : this.CAMS[0]; },
  // Switch camera: k = a number to pick it, null = the next one this match can use (first person skipped in co-op).
  // The camera test arena's picks aren't saved.
  setCam(k, m = this.match) {
    const list = this.camList(m), n = list.length, ok = c => this.camOK(c, m);
    let j = k == null ? this.camIndex(m) : clamp(k, 0, n - 1);
    if (k == null) do j = (j + 1) % n; while (!ok(list[j]));
    if (!ok(list[j])) { UI.say('First person is for one player only'); return; }
    if (this.camTest(m)) this.testCamK = j;
    else { Save.data.camera = list[j].id; Save.write(); }
    this.camFx = null; this.camMv = null;
    UI.say(this.camTest(m) ? `Camera ${j + 1}: ${list[j].name}` : `Camera: ${list[j].name}`);
  },
  // Where the current camera puts the camera (and the lens it uses), from the wall this screen plays (m.view: online,
  // everybody sees their own goal nearest).
  camPreset(m) {
    const c = this.camAtHome(m), k = m.view || 0;
    if (!k || this.fpP) return c; // (first person rides your sled, whichever wall it's on)
    const turn = v => k === 1 ? { x: -v.z, y: v.y, z: v.x } : k === 2 ? { x: -v.x, y: v.y, z: -v.z } : { x: v.z, y: v.y, z: -v.x };
    return { p: turn(c.p), l: turn(c.l), fov: c.fov };
  },
  camAtHome(m) { // (as seen from the bottom wall)
    const c = this.camFor(m), S = ARENA.S;
    this.fpP = null; this.fpHide = null;
    if (c.fp) { // first person: from your sled, looking straight out across the arena. It rides with the sled
      // only: it never turns with your pilot's head. Out, or the match won: the normal view instead.
      const me = m.players.find(p => p.human), f = c.fp;
      if (!me || !me.alive || m.winner) return { p: { ...this.camPos }, l: { ...this.camLook }, fov: this.fov };
      this.fpP = me; if (f.hide) this.fpHide = me;
      if (f.eyes) { // at your pilot's eyes (the model's EyeMark), measured once against its sled so the head's
        // turns and bobs never move the view
        const s = this.sleds[me.i];
        if (s && s.placed && !s.eyeAt) {
          let mark = null; s.bot.traverse(o => { if (o.name === 'EyeMark') mark = o; });
          const v = mark ? mark.getWorldPosition(new THREE.Vector3()) : null, g = s.g.getWorldPosition(new THREE.Vector3());
          const { nx, ny } = SIDES[me.i], fwd = v ? (v.x - g.x) * nx + (v.z - g.z) * ny : 0;
          s.eyeAt = v && Math.abs(fwd) < 60 ? { h: v.y - g.y, fwd } : null; // (not placed yet: try again next frame)
        }
        const e = (s && s.eyeAt) || { h: 66, fwd: 10 }, d0 = CFG.paddleInset + e.fwd - (f.back || 0), h = e.h + (f.up || 0), far = 400;
        const [ex, ey] = toWorld(me.i, me.u, d0), [lx, ly] = toWorld(me.i, me.u, d0 + far);
        return { p: { x: ex - ARENA.CX, y: h, z: ey - ARENA.CY }, l: { x: lx - ARENA.CX, y: h - far * Math.tan(f.pitch * Math.PI / 180), z: ly - ARENA.CY }, fov: c.fov };
      }
      const su = f.side || 0; // (u runs along your wall)
      const [ex, ey] = toWorld(me.i, me.u + su, CFG.paddleInset - f.back);
      const [lx, ly] = toWorld(me.i, me.u + su * 0.3, S * f.ahead); // straight ahead
      return { p: { x: ex - ARENA.CX, y: f.h, z: ey - ARENA.CY }, l: { x: lx - ARENA.CX, y: f.lookH, z: ly - ARENA.CY }, fov: c.fov };
    }
    let fx = 0;
    if (c.follow && this.locals(m) === 1) { // slides with your sled (eased, so it doesn't jerk; co-op: stays centred)
      const me = m.players.find(p => p.human) || m.players[0], x = ARENA.CX + (me.u - ARENA.S / 2) * (me.i > 1 ? -1 : 1); // (to the right on this screen)
      this.camFx = (this.camFx == null ? 0 : this.camFx) + ((x - ARENA.CX) * c.follow - (this.camFx || 0)) * 0.08;
      fx = this.camFx;
    }
    const p = { x: c.p[0] * S + fx, y: c.p[1] * S, z: c.p[2] * S }, l = { x: c.l[0] * S + fx, y: c.l[1] * S, z: c.l[2] * S };
    if (c.track || c.zoom || c.drift) { // the moving test cameras, all eased so they glide rather than jerk
      const bs = (m.balls || []).filter(b => !b.dead && !b.held);
      let bx = 0, bz = 0, spread = 0.5;
      if (bs.length) {
        for (const b of bs) { bx += b.x - ARENA.CX; bz += b.y - ARENA.CY; }
        bx /= bs.length; bz /= bs.length;
        spread = bs.reduce((a, b) => Math.max(a, Math.hypot(b.x - ARENA.CX - bx, b.y - ARENA.CY - bz)), 0) / S; // (0: bunched, ~0.7: corner to corner)
      }
      const mv = this.camMv || (this.camMv = { x: 0, z: 0, k: 1 });
      mv.x += (bx - mv.x) * 0.04; mv.z += (bz - mv.z) * 0.04;
      if (c.track) { l.x += mv.x * c.track * 1.6; l.z += mv.z * c.track; p.x += mv.x * c.track * 0.6; }
      if (c.zoom) { // nearer the middle the closer the bolts are bunched
        const want = c.zoom[0] + (c.zoom[1] - c.zoom[0]) * clamp(spread / 0.55, 0, 1);
        mv.k += (want - mv.k) * 0.02;
        p.x = l.x + (p.x - l.x) * mv.k; p.y = l.y + (p.y - l.y) * mv.k; p.z = l.z + (p.z - l.z) * mv.k;
        const keep = (1 - mv.k) * 0.5 * S; // (moving in, it also slides toward your goal: your own sled stays in view)
        p.z += keep; l.z += keep;
      }
      if (c.drift) { p.x += Math.sin(m.time * 0.45) * c.drift * S; l.x += Math.sin(m.time * 0.45) * c.drift * S * 0.25; }
    }
    return { p, l, fov: c.fov };
  },

  supports(m) {
    if (!this.ok) return false;
    if (!this.renderer) this.init();
    return this.ok && !this.lost;
  },

  init() {
    try {
      const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      r.setPixelRatio(1);
      r.shadowMap.enabled = true;
      r.shadowMap.type = this.lite() ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; // (lighter graphics: the cheaper filter; set once, at start-up)
    } catch (e) { this.ok = false; return; } // no WebGL: stay on the 2D cameras
    // phones drop the WebGL context when backgrounded: draw flat until it's back, then rebuild the scene
    const el = this.renderer.domElement;
    el.addEventListener('webglcontextlost', () => { this.lost = true; });
    el.addEventListener('webglcontextrestored', () => { this.lost = false; this.match = null; });
    // the floor drawing: redrawn and uploaded as a texture every frame. Kept in plain memory (willReadFrequently), so
    // the upload doesn't have to read it back off the GPU first; 1024 px on most screens (see build)
    this.floorCanvas = document.createElement('canvas');
    this.floorCanvas.width = this.floorCanvas.height = 1024;
    this.floorCanvas.getContext('2d', { willReadFrequently: true });
    this.res = 1; // the 3D view's render scale (adapts to how fast frames come, see fitResolution)
    this.tmp = new THREE.Vector3();
    THREE.Cache.enabled = true; // (each photo downloads once, however many tilings use it)
    this.loadModels();
    // the photo surfaces most stages share, fetched behind the loading screen; each arena's own come with its world (WORLDS)
    for (const t of ['metal_plate', 'metal_plate_02', 'rusty_metal_02', 'rusty_corrugated_iron', 'rock_face_03', 'wood_planks']) this.surface(t); // (wood: Tick's)
  },

  // ---------- 3D models ----------

  // Loaded once, in the background (any extra models besides the bots go in MODELS: key -> file). The ones in a WORLDS
  // entry are an arena's own and load only when that arena is about to be played (need); the rest load at start-up.
  MODELS: { 'bot:rustbeard': 'bots/rustbeard', 'boss:compactor': 'bosses/compactor', 'boss:junkking': 'bosses/junkking', balls: 'balls', bolts: 'bolts', arena: 'arena', jungle: 'jungle', clockwood: 'clockwood', rescue: 'rescue', foundry: 'foundry', shipyard: 'shipyard', powerplant: 'powerplant', cove: 'cove', temple: 'temple', vault: 'vault', core: 'core' },

  // The jungle models' materials, by their Blender names, swapped for photo-textured ones like the other arenas'
  // surfaces: [Poly Haven surface, tint, roughness, metalness, size of one tile in game units]. The models carry no
  // UVs, so the textures are projected from the three world axes and blended by the surface's facing (triplanar).
  // Names not listed (cores, mushrooms, vines, the stump's ring-cut top...) keep their flat Blender colour.
  JUNGLE_SURFACES: {
    Bark: ['bark_brown_02', '#e6d2bc', 0.95, 0, 120], BarkDark: ['bark_brown_02', '#a8968a', 1, 0, 120],
    BarkLight: ['bark_brown_02', '#fff0dc', 0.95, 0, 120], Coco: ['bark_brown_02', '#b89070', 0.9, 0, 60],
    ABark: ['bark_brown_02', '#d8c8b4', 0.95, 0, 110], ABarkDark: ['bark_brown_02', '#9a8a7c', 1, 0, 110],
    Leaf: ['leafy_grass', '#a8f088', 0.85, 0, 260], LeafDark: ['leafy_grass', '#78d080', 0.9, 0, 260],
    LeafLight: ['leafy_grass', '#d0ff90', 0.85, 0, 260], Palm: ['leafy_grass', '#d0f890', 0.85, 0, 200],
    Fern: ['leafy_grass', '#a8f890', 0.85, 0, 160], Monstera: ['leafy_grass', '#80e0a0', 0.7, 0, 160],
    AFern: ['leafy_grass', '#a0e090', 0.85, 0, 160], ALeaf: ['leafy_grass', '#a0e090', 0.85, 0, 200],
    Moss: ['forest_leaves_02', '#c8f8a0', 1, 0, 160], AMoss: ['forest_leaves_02', '#c0e8a0', 1, 0, 160],
    Hull: ['rusty_metal_02', '#d8ecf0', 0.5, 0.2, 140], HullDark: ['rusty_metal_02', '#8a9a9c', 0.55, 0.2, 140],
    AHull: ['rusty_metal_02', '#d8e4e8', 0.5, 0.2, 90], AHullDark: ['rusty_metal_02', '#8a9698', 0.55, 0.2, 90],
    Rust: ['rusty_corrugated_iron', '#ffffff', 0.8, 0.15, 160], ARust: ['rusty_corrugated_iron', '#e0d8d0', 0.8, 0.15, 90],
    Brass: ['rusty_metal_02', '#ffd070', 0.45, 0.2, 120], ABrass: ['rusty_metal_02', '#f0c878', 0.45, 0.2, 90],
    // the Clockwork Forest's (tools/blender/clockwood.py): bark, planks, shingles, brass, autumn leaves (6th: brighter by)
    CkBark: ['bark_brown_02', '#e8c8a8', 0.95, 0, 130], CkWood: ['wood_planks', '#ffd9a4', 0.8, 0, 90, 1.15], CkWoodDark: ['weathered_planks', '#b07c50', 0.85, 0, 90], CkRoof: ['weathered_planks', '#d8683c', 0.85, 0, 70, 1.2],
    CkBrass: ['metal_plate_02', '#ffc458', 0.34, 0.75, 110, 1.15], CkBrassDark: ['metal_plate_02', '#b07a34', 0.45, 0.65, 110], CkRock: ['rock_face_03', '#cdb698', 0.95, 0, 150],
    CkAmber: ['forest_leaves_02', '#ff9a34', 1, 0, 170, 1.75], CkRust: ['forest_leaves_02', '#f0502c', 1, 0, 170, 1.7], CkGold: ['leafy_grass', '#f0d048', 1, 0, 170, 1.45], CkGreen: ['leafy_grass', '#86c058', 1, 0, 170, 1.25], CkMoss: ['leafy_grass', '#98c456', 1, 0, 150, 1.15], CkFern: ['leafy_grass', '#8cd85a', 0.85, 0, 130, 1.4],
    // Summit Rescue's (tools/blender/rescue.py): painted steel, timber, snow, frosty rock, fir boughs
    RsWhite: ['@hull', '#eef4f8', 0.6, 0, 380, 1.08], RsTeal: ['@hull', '#1fc0ae', 0.55, 0, 380, 1.15], RsRed: ['@hull', '#e23640', 0.55, 0, 380, 1.15], RsSteel: ['@hull', '#a8b6c6', 0.42, 0.2, 300], RsDark: ['@hull', '#4a5868', 0.5, 0.2, 300],
    RsWood: ['wood_planks', '#e0a06c', 0.85, 0, 90], RsWoodDark: ['weathered_planks', '#a87854', 0.9, 0, 90], RsSnow: ['snow_02', '#ffffff', 0.9, 0, 150, 1.12], RsRock: ['rock_face_03', '#aab4c6', 0.95, 0, 170], RsNeedle: ['leafy_grass', '#5fae90', 0.95, 0, 130],
    // the Frost Shelf's (tools/blender/frost.py): frost-split rock, snow, fir boughs
    Rock: ['rock_face_03', '#c4ccd8', 0.9, 0, 150], RockDark: ['rock_face_03', '#7a8290', 0.95, 0, 150],
    Snow: ['snow_02', '#ffffff', 0.85, 0, 110], Needle: ['leafy_grass', '#6aa888', 0.9, 0, 120], NeedleDark: ['leafy_grass', '#4a8a72', 0.9, 0, 120],
    // the Thunder Works' (tools/blender/powerplant.py): painted steel, copper windings, wet concrete, dark storm-washed rock
    PwSteel: ['@hull', '#a4b2ca', 0.42, 0.2, 300, 1.1], PwDark: ['@hull', '#3a4560', 0.5, 0.2, 300], PwNavy: ['@hull', '#3f64a4', 0.5, 0.05, 300, 1.15], PwCyan: ['@hull', '#36b8e4', 0.5, 0, 300, 1.2], PwYellow: ['@hull', '#ffcf40', 0.5, 0, 300, 1.25], PwCopper: ['metal_plate_02', '#ff9a50', 0.34, 0.7, 110, 1.25],
    PwStone: ['snow_02', '#8f9cb4', 0.8, 0, 150], PwRock: ['rock_face_03', '#8494b4', 0.8, 0, 170, 1.2], PwRockDark: ['rock_face_03', '#64728f', 0.85, 0, 170, 1.1],
    // the Sky Shipyard's (tools/blender/shipyard.py): planked decks, painted steel, red primer, a corrugated workshop
    SyDeck: ['weathered_planks', '#e8bc88', 0.85, 0, 110, 1.1], SyWood: ['wood_planks', '#c8946a', 0.85, 0, 90], SySteel: ['@hull', '#b4c0d0', 0.45, 0.15, 300, 1.2], SyDark: ['@hull', '#475064', 0.5, 0.2, 300], SyTeal: ['@hull', '#229aa4', 0.5, 0, 300, 1.2], SyCream: ['@hull', '#fff0d4', 0.55, 0, 300, 1.42],
    SyOrange: ['@hull', '#ff8a36', 0.5, 0, 300, 1.3], SyYellow: ['@hull', '#ffc848', 0.5, 0, 300, 1.3], SyPrimer: ['rusty_metal_02', '#e88a68', 0.75, 0.05, 120], SyRust: ['rusty_corrugated_iron', '#ffd8b0', 0.8, 0, 150, 1.5], SyBrass: ['metal_plate_02', '#ffc458', 0.34, 0.75, 110, 1.15],
    // the Bomb Foundry's (tools/blender/foundry.py): cast iron, painted steel, brass, planks (its rock is crackMat's, its lava lavaMat's)
    FdIron: ['@hull', '#5e606e', 0.45, 0.25, 260], FdIronDark: ['@hull', '#33353f', 0.5, 0.25, 260], FdRed: ['@hull', '#d8442c', 0.5, 0, 300, 1.1], FdOrange: ['@hull', '#ff7e2e', 0.5, 0, 300, 1.12], FdYellow: ['@hull', '#ffc236', 0.5, 0, 300, 1.12],
    FdBrass: ['metal_plate_02', '#ffc458', 0.34, 0.75, 110, 1.15], FdWood: ['wood_planks', '#c08a5c', 0.85, 0, 90],
    // Rustbeard's Cove's (tools/blender/cove.py): planks, cask staves, sand, warm sea-stack limestone
    Plank: ['wood_planks', '#fff2e0', 0.85, 0, 120], PlankDark: ['weathered_planks', '#e8d8c8', 0.9, 0, 120],
    Stave: ['wood_planks', '#ffe2c0', 0.85, 0, 70], CSand: ['coast_sand_01', '#fff0d0', 1, 0, 160],
    CStone: ['rock_face_03', '#f6dcb0', 0.95, 0, 160], CStoneDark: ['rock_face_03', '#c0a080', 1, 0, 140],
    // the Eclipse Temple's (tools/blender/temple.py): black dressed stone, violet paving, silver, a guardian's robe (its rock is crackMat's)
    NvStone: ['rock_face_03', '#6e6698', 0.7, 0.05, 190, 1.25], NvStoneDark: ['rock_face_03', '#484170', 0.75, 0.05, 190, 1.1], NvPave: ['rock_face_03', '#a096d0', 0.6, 0.05, 210, 1.3], NvSilver: ['metal_plate_02', '#e4e6ff', 0.25, 0.8, 120, 1.3], NvRobe: ['@hull', '#4450a8', 0.8, 0, 420, 1.15],
    // the Gold Vault's (tools/blender/vault.py): polished gold, its darker shade, the vault's steel and its darker trim
    GGold: ['metal_plate_02', '#ffcf48', 0.32, 0.85, 120], GGoldDark: ['metal_plate_02', '#d8981e', 0.4, 0.85, 120],
    GSteel: ['metal_plate', '#c8ccd8', 0.38, 0.7, 150], GSteelDark: ['metal_plate', '#6a6e7c', 0.5, 0.6, 150],
    // ...and Rustbeard's treasure cave round it: warm cave rock, planks, old iron
    VRock: ['rock_face_03', '#d8c0a4', 0.95, 0, 190], VRockDark: ['rock_face_03', '#8c7866', 1, 0, 150],
    VPlank: ['wood_planks', '#ffe2c4', 0.85, 0, 80], VPlankDark: ['weathered_planks', '#b8a090', 0.9, 0, 80],
    VIron: ['rusty_metal_02', '#a8a0a0', 0.55, 0.3, 70],
    // the power core's housing on the metal decks and in the jungle (see CORE_LOOK; the others use their arena's own)
    CoreGun: ['metal_plate', '#6e7688', 0.42, 0.5, 80], CoreGunDark: ['metal_plate', '#3c4250', 0.45, 0.5, 80],
    },

  jungleMat(src) {
    const spec = this.JUNGLE_SURFACES[src.name], cache = this.jungleMats = this.jungleMats || {};
    if (cache[src.name]) return cache[src.name];
    if (/^Ice/.test(src.name)) { // glassy ice: see-through, glossy, a cold glow in its depths
      const deep = src.name === 'IceDeep';
      const m = cache[src.name] = new THREE.MeshStandardMaterial({ name: src.name, color: deep ? '#7cc4ee' : '#cdeefc', roughness: 0.08, metalness: 0.1,
        transparent: true, opacity: deep ? 0.9 : 0.8, emissive: deep ? '#2a78b8' : '#4aa8d8', emissiveIntensity: 0.28, envMap: this.metalEnv(), envMapIntensity: 0.9 });
      m.userData.shared = true;
      return m;
    }
    if (src.name === 'FdLava') return this.lavaMat(); // (the foundry's flowing lava and cracked rock)
    if (/^NvRock/.test(src.name)) { const m = cache[src.name] = this.crackMat(['rock_face_03', src.name === 'NvRock' ? '#6a6090' : '#48406a', 150], 1, '#9a5cff', '#8a80b8'); m.name = src.name; return m; }
    if (src.name === 'NvViolet' || src.name === 'NvTeal') { const v = src.name === 'NvViolet', m = cache[src.name] = new THREE.MeshStandardMaterial({ name: src.name, color: v ? '#7d3cff' : '#24cfc4', roughness: 0.14, metalness: 0.15, emissive: v ? '#5a1ce0' : '#0a9c94', emissiveIntensity: 0.5, envMap: this.metalEnv(), envMapIntensity: 0.55, side: THREE.DoubleSide }); m.userData.shared = true; return m; } // (star crystal: updateTemple makes it flare)
    if (/^FdRock/.test(src.name)) { const m = cache[src.name] = this.crackMat(['rock_face_03', src.name === 'FdRock' ? '#8a7a80' : '#5a5058', 150]); m.name = src.name; return m; }
    if (src.name === 'FdBomb') Object.assign(src, { envMap: this.metalEnv(), envMapIntensity: 0.55, metalness: 0.35, roughness: 0.24 }), src.color.set('#2c2a36'); // (a glossy black shell)
    if (this.HOME_MATS[src.name]) return cache[src.name] = this.HOME_MATS[src.name].call(this); // (the later homes' glass and mirrors, see arenas.js)
    if (!spec) { src.side = THREE.DoubleSide; src.flatShading = false; return src; } // (fronds and leaves are single sheets)
    const [tex, tint, roughness, metalness, tile, gain = 1] = spec, s = this.surfaceOf(tex); // ('@hull', '@soft': drawn here)
    const m = cache[src.name] = new THREE.MeshStandardMaterial({ name: src.name, color: tint, roughness, metalness, side: THREE.DoubleSide,
      ...(metalness > 0.3 ? { envMap: this.metalEnv(), envMapIntensity: 1.1 } : {}) }); // (polished metal needs something to reflect)
    m.color.multiplyScalar(gain);
    m.onBeforeCompile = sh => this.triplanar(sh, s.map, s.normalMap, tile);
    m.customProgramCacheKey = () => 'triplanar';
    m.userData.shared = true; // (kept between matches, like the model)
    return m;
  },

  // Triplanar texturing for a MeshStandardMaterial (works instanced too): the colour map and the normal map are
  // sampled from the world position on the three axis planes and blended by the world normal, so models without UVs
  // get a photo surface, tile is the size of one repeat in game units.
  triplanar(sh, map, nor, tile) {
    Object.assign(sh.uniforms, { triMap: { value: map }, triNor: { value: nor }, triTile: { value: tile } });
    sh.vertexShader = 'varying vec3 vTriPos;\nvarying vec3 vTriNrm;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 triP = vec4(transformed, 1.0); vec3 triN = objectNormal;
      #ifdef USE_INSTANCING
        triP = instanceMatrix * triP; triN = mat3(instanceMatrix) * triN;
      #endif
      vTriPos = (modelMatrix * triP).xyz; vTriNrm = normalize(mat3(modelMatrix) * triN);`);
    sh.fragmentShader = 'uniform sampler2D triMap;\nuniform sampler2D triNor;\nuniform float triTile;\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
      vec3 triW = normalize(vTriNrm) * (gl_FrontFacing ? 1.0 : -1.0);
      vec3 triB = pow(abs(triW), vec3(4.0)); triB /= (triB.x + triB.y + triB.z);
      vec2 triUX = vTriPos.zy / triTile, triUY = vTriPos.xz / triTile, triUZ = vTriPos.xy / triTile;
      diffuseColor.rgb *= (texture2D(triMap, triUX) * triB.x + texture2D(triMap, triUY) * triB.y + texture2D(triMap, triUZ) * triB.z).rgb;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 nX = texture2D(triNor, triUX).xyz * 2.0 - 1.0, nY = texture2D(triNor, triUY).xyz * 2.0 - 1.0, nZ = texture2D(triNor, triUZ).xyz * 2.0 - 1.0;
        nX = vec3(nX.xy + triW.zy, abs(nX.z) * triW.x);
        nY = vec3(nY.xy + triW.xz, abs(nY.z) * triW.y);
        nZ = vec3(nZ.xy + triW.xy, abs(nZ.z) * triW.z);
        vec3 triN = normalize(nX.zyx * triB.x + nY.xzy * triB.y + nZ.xyz * triB.z);
        normal = normalize((viewMatrix * vec4(triN, 0.0)).xyz);
      }`);
  },

  // triplanar() in a model's own space instead of the world's, so the surface rides with it (a pilot on its moving
  // sled) instead of sliding over it. inv: the inverse of the model root's world matrix; rot: its world rotation.
  triplanarLocal(sh, map, nor, tile, inv, rot, gain = 1.15) {
    Object.assign(sh.uniforms, { triMap: { value: map }, triNor: { value: nor }, triTile: { value: tile }, triInv: inv, triRot: rot, triGain: { value: gain } });
    sh.vertexShader = 'uniform mat4 triInv;\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vTriPos = (triInv * modelMatrix * vec4(transformed, 1.0)).xyz;
      vTriNrm = normalize(mat3(triInv) * inverseTransformDirection(transformedNormal, viewMatrix));`); // (view space back to world, WebGL1 safe)
    sh.fragmentShader = 'uniform sampler2D triMap;\nuniform sampler2D triNor;\nuniform float triTile;\nuniform float triGain;\nuniform mat4 triRot;\nvarying vec3 vTriPos;\nvarying vec3 vTriNrm;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
      vec3 triW = normalize(vTriNrm);
      vec3 triB = pow(abs(triW), vec3(4.0)); triB /= (triB.x + triB.y + triB.z);
      vec2 triUX = vTriPos.zy / triTile, triUY = vTriPos.xz / triTile, triUZ = vTriPos.xy / triTile;
      diffuseColor.rgb *= triGain * (texture2D(triMap, triUX) * triB.x + texture2D(triMap, triUY) * triB.y + texture2D(triMap, triUZ) * triB.z).rgb;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 nX = texture2D(triNor, triUX).xyz * 2.0 - 1.0, nY = texture2D(triNor, triUY).xyz * 2.0 - 1.0, nZ = texture2D(triNor, triUZ).xyz * 2.0 - 1.0;
        nX = vec3(nX.xy + triW.zy, abs(nX.z) * triW.x);
        nY = vec3(nY.xy + triW.xz, abs(nY.z) * triW.y);
        nZ = vec3(nZ.xy + triW.xy, abs(nZ.z) * triW.z);
        vec3 triN = normalize(nX.zyx * triB.x + nY.xzy * triB.y + nZ.xyz * triB.z);
        normal = normalize((viewMatrix * vec4(mat3(triRot) * triN, 0.0)).xyz);
      }`);
  },

  // Photo surfaces on a pilot: Rusty's armour is real rusted metal (Poly Haven's Rusty Metal 02, already in the game
  // for his Scrap Cannon), pitted and mottled, matte, wrapped on in his own space (triplanarLocal). The bot's color
  // still tints it (the game sets his Body color every frame), so frozen and stunned tints keep working.
  // SLED_SURFACES: the same for a bot's own sled; a skin's has its own line, if any.
  PILOT_SURFACES: { rusty: { tex: 'rusty_metal_02', tile: 0.8, mats: /^(Body|Brass)$/, rough: 0.85, metal: 0.25 },
    rustbeard: [{ tex: 'rusty_metal_02', tile: 0.7, mats: /^(Iron|IronDark)$/, rough: 0.6, metal: 0.15, gain: 4.4 }, { tex: 'rusty_metal_02', tile: 0.5, mats: /^Rust$/, rough: 0.75, metal: 0.15, gain: 1.5 }],
    tick: { tex: 'wood_planks', tile: 0.62, mats: /^Wood/, rough: 0.65, metal: 0, gain: 2.05 } }, // (a wooden cuckoo clock: each wood's own colour tints the planks)
  SLED_SURFACES: { rusty: { tex: 'rusty_metal_02', tile: 0.7, mats: /^(Body|Hull|Plate|Accent|SIron)$/, rough: 0.8, metal: 0.2, gain: 1.9 }, // (a brighter rust: his sled's own colors are dark)
    tick: { tex: 'wood_planks', tile: 0.9, mats: /^(SMahogany|SMaple)$/, rough: 0.6, metal: 0, gain: 2.4 },
    rustbeard: [{ tex: 'weathered_planks', tile: 1.1, mats: /^(Hull|Plate|RsWood|RsWale)$/, rough: 0.8, metal: 0, gain: 3.6 }, { tex: 'rusty_metal_02', tile: 0.8, mats: /^(RsIron|RsRust)$/, rough: 0.7, metal: 0.15, gain: 4.2 }],
    rusty__viking: { tex: 'wood_planks', tile: 0.9, mats: /^VOak/, rough: 0.65, metal: 0, gain: 2.2 } }, // (the longship's oak)
  surfacePilot(pilotNode, holder, spec) {
    if (!spec) return;
    if (Array.isArray(spec)) { for (const q of spec) this.surfacePilot(pilotNode, holder, q); return; }
    const s = this.surface(spec.tex), inv = { value: new THREE.Matrix4() }, rot = { value: new THREE.Matrix4() }, done = new Set();
    const sync = () => { inv.value.copy(holder.matrixWorld).invert(); rot.value.extractRotation(holder.matrixWorld); };
    pilotNode.traverse(o => {
      if (!o.isMesh || !spec.mats.test(o.material.name)) return;
      o.onBeforeRender = sync; // (wherever it's drawn: a match, a menu's studio)
      const m = o.material;
      if (done.has(m)) return;
      done.add(m);
      m.roughness = spec.rough; m.metalness = spec.metal; m.envMapIntensity = 0.45;
      m.onBeforeCompile = sh => this.triplanarLocal(sh, s.map, s.normalMap, spec.tile, inv, rot, spec.gain);
      m.customProgramCacheKey = () => 'triLocal';
      m.needsUpdate = true;
    });
  },

  // A prop from one of the stage models (models[key]: 'clockwood', 'rescue'...), in game units; null until it's in.
  modelPiece(key, name) {
    const node = this.models[key] && this.models[key].getObjectByName(name);
    if (!node) return null;
    const o = node.clone();
    o.position.set(0, 0, 0);
    o.scale.multiplyScalar(100);
    return o;
  },

  // A piece of the arena model (the tower 'Pillar', the 'BuoyBody'), in game units, with some materials swapped for
  // the stage's own (by name). Null until the models are in: the code-built pieces stand in.
  arenaPiece(name, own = {}) {
    const node = this.models.arena && this.models.arena.getObjectByName(name);
    if (!node) return null;
    const o = node.clone();
    o.position.set(0, 0, 0);
    o.scale.multiplyScalar(100);
    own = { ...this.themeMats, ...own };
    o.traverse(n => {
      if (!n.isMesh) return;
      const k = n.material.name.replace(/[._]\d+$/, '');
      if (own[k]) n.material = own[k];
    });
    return o;
  },
  // How far the start-up download has got: { k: 0-1, done } over the models and every photo texture asked for so far
  // (done once there's nothing left to wait for). Without WebGL there's nothing to load.
  loadProgress() {
    if (!this.ok || this.lost || !this.renderer || !this.modelsAsked) return { k: 1, done: !this.ok || this.lost || (this.renderer && !THREE.GLTFLoader) };
    const mt = this.modelsTotal || 0, ta = this.texAsked || 0, td = Math.min(ta, this.texDone || 0);
    const total = mt + ta, got = mt - (this.modelsLeft || 0) + td;
    return { k: total ? got / total : 1, done: (this.modelsLeft || 0) === 0 && td >= ta };
  },
  models: {},
  sharedMaps: new Set(), // the models' textures, kept between matches (three r128 textures have no userData)

  // The bots ('bot:<id>', made in Blender: each file holds its pilot and its sled, see riderModel) come with them.
  // Once everything's in, the scene on screen is rebuilt with them and the menus' portraits are drawn.
  // Each arena's own world, by stage theme: [its models (MODELS keys), its photo surfaces]. Fetched only when that arena
  // is about to be played (need: the VS splash and the title's background match wait for it), so the start-up download
  // stays small.
  WORLDS: { storm: [['powerplant'], ['rock_face_03', 'snow_02', 'metal_plate_02']], yard: [['shipyard'], ['weathered_planks', 'wood_planks', 'rusty_metal_02', 'rusty_corrugated_iron', 'metal_plate_02']], jungle: [['clockwood'], ['leafy_grass', 'forest_leaves_02', 'rock_face_03', 'weathered_planks', 'wood_planks']], ice: [['rescue'], ['snow_02', 'rock_face_03', 'wood_planks', 'weathered_planks']], lava: [['foundry'], ['rock_face_03', 'snow_02', 'metal_plate_02', 'wood_planks']],
    pirate: [['cove', 'jungle', 'bot:rustbeard'], ['coast_sand_01', 'weathered_planks', 'wood_planks', 'rusty_metal_02']], /* (the cove's palms are the jungle's) */ space: [['temple'], ['rock_face_03', 'snow_02', 'metal_plate_02']],
    king: [['boss:junkking'], []], gold: [['vault'], []], crusher: [['boss:compactor'], []] },
  worldKeys() { return new Set(Object.values(this.WORLDS).flatMap(w => w[0])); },
  // Ask for a stage's world (models and surfaces); true once it's all in. Without 3D there's nothing to wait for.
  need(stage) {
    if (!this.ok || this.lost || !this.renderer || !THREE.GLTFLoader) return true;
    const w = this.WORLDS[stage && stage.theme], pk = this.pickupKey(stage && stage.theme);
    this.loadModel(pk, pk.replace(':', '/'));
    if (w) {
      for (const k of w[0]) this.loadModel(k, this.MODELS[k]);
      for (const t of w[1]) this.surface(t);
    }
    return [...(w ? w[0] : []), pk].every(k => this.models[k] || this.modelFailed[k]) && (this.texDone || 0) >= (this.texAsked || 0);
  },
  modelAsked: {}, modelFailed: {},
  // An arena's own power-ups (models/pickups/<theme>); the ones without any borrow the Sky Shipyard's.
  PICKUP_THEMES: ['yard', 'jungle', 'ice', 'lava', 'pirate', 'storm', 'space', 'egypt', 'neon', 'garden', 'mirror', 'scrap', 'toybox', 'gold', 'king'],
  pickupKey(theme) { return 'pickups:' + (this.PICKUP_THEMES.includes(theme) ? theme : 'yard'); },
  loadModels() {
    if (this.modelsAsked || !THREE.GLTFLoader) return;
    this.modelsAsked = true;
    for (const [k, rep] of [['fx_arc'], ['fx_hex', 1], ['fx_streaks', 1], ['fx_glow'], ['fx_spark'], ['fx_cell'], ['fx_ring']]) this.fxTex(k, !!rep); // (the effect textures, see makeCore)
    const world = this.worldKeys();
    const jobs = [...Object.entries(this.MODELS).filter(([k]) => !world.has(k)), ...CHARACTERS.map(c => ['bot:' + c.id, 'bots/' + c.id])]; // (Rustbeard comes with his cove: WORLDS)
    let left = this.modelsLeft = jobs.length;
    this.modelsTotal = jobs.length;
    const done = () => {
      this.modelsLeft = --left;
      if (left === 0) {
        this.match = null;
        // (the pictures wait for the photo surfaces some bots wear, or those would come out black: see surface)
        if ((this.texDone || 0) >= (this.texAsked || 0)) this.makePortraits(); else this.portraitsDue = true;
        for (const [b, id] of Object.entries(Save.data.design || {})) if (sledDesign(b)) this.designModel(b, id); // (the skins your bots wear, ready for a match)
      }
    };
    for (const [key, file] of jobs) this.loadModel(key, file, done);
  },
  // The one glTF loader. Models are meshopt-compressed (tools/blender/pack_models.py), so it gets the decoder.
  loader() {
    if (!this.gltfLoader) {
      this.gltfLoader = new THREE.GLTFLoader();
      if (window.MeshoptDecoder) this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    }
    return this.gltfLoader;
  },
  // One model, once: into models[key] (then done()). A world model that comes in while its arena is on screen (a very
  // slow line, the wait gave up) rebuilds the scene with it.
  loadModel(key, file, done = null) {
    if (this.modelAsked[key]) return;
    this.modelAsked[key] = true;
    const fin = () => {
      if (done) done();
      else if (this.match && this.match.stage && ((this.WORLDS[this.match.stage.theme] || [[]])[0].includes(key) || key === this.pickupKey(this.match.stage.theme))) this.match = null;
    };
    this.loader();
    {
      const loader = this.gltfLoader;
      loader.load(`assets/models/${file}.gltf.json`, gltf => { // (glTF as JSON: web hosts serve .json everywhere)
        const o = gltf.scene;
        if (key === 'bolts') this.bakeBalls(o);
        o.traverse(n => {
          n.userData.shared = true; // kept between matches (see dispose)
          if (!n.isMesh) return;
          if (key === 'bolts') return; // (ready: bakeBalls)
          n.castShadow = n.receiveShadow = true;
          if (n.material.map) { n.material.map.encoding = THREE.LinearEncoding; this.sharedMaps.add(n.material.map); } // colors as authored, like the rest of the scene
          n.material.userData.shared = true;
          // (no reflections in these scenes: a very metallic ball would look black, so balls stay half-metal)
          if (key === 'balls') n.material.metalness = Math.min(n.material.metalness, 0.45);
          if (key === 'arena') n.material.metalness = Math.min(n.material.metalness, 0.2); // (big flat faces: they'd go black)
          if (key === 'jungle' || key === 'clockwood' || key === 'rescue' || key === 'foundry' || key === 'shipyard' || key === 'powerplant' || key === 'cove' || key === 'temple' || key === 'vault' || Object.values(this.HOMES).some(h => h.model === key)) n.material = this.jungleMat(n.material); // (photo-textured, see jungleMat)
          n.material.needsUpdate = true;
        });
        const box = new THREE.Box3().setFromObject(o);
        Object.assign(o.userData, { size: box.getSize(new THREE.Vector3()), min: box.min.clone() });
        this.models[key] = o;
        if (key === 'cove') for (const [t, rx, ry] of this.COVE_GROUNDS) this.surface(t, rx, ry); // (and the cove's)
        if (key === 'boss:junkking') for (const t of ['metal_plate_02', 'rusty_metal_02', 'rusty_corrugated_iron', 'rock_face_03']) this.surface(t); // (the King's)
        fin();
      }, undefined, () => { this.modelFailed[key] = true; fin(); });
    }
  },

  // A bot from its Blender file, ready to ride: { sled, pilot, shell, engines, jets, glowMats, stripeMats, nozzleMats }.
  // The sled is built in meters (scaled up 100 here); 'Shell' stretches with the sled's length and the two 'Engine'
  // groups ride its ends (placeSled). Every material is this rider's own copy, sorted by the name it has in Blender:
  // Hull/Plate/Pearl glow with the sled's state, Energy is the bumper's light line (recolored by Wide / Short Sled),
  // Glow lights the engines (orange on boost). The pilot's 'Head' turns to watch the bolt; 'Spin_<axis>_<tenths>_'
  // parts turn by themselves; 'EyeMark' is where its headlights go.
  // A skin (SLED_DESIGNS) swaps in its own 'Sled' and 'Pilot' (loaded when first asked for: the standard ones till then).
  riderModel(p, design = p.design !== undefined ? p.design : p.human && this.match ? sledDesign(p.char.id) : null) {
    const src = this.models['bot:' + p.char.id];
    if (!src) return null;
    const dsrc = design ? this.designModel(p.char.id, design) : null, costume = dsrc && dsrc.getObjectByName('Pilot') ? dsrc.clone(true) : null; // (a full skin: its file has the bot too)
    const all = src.clone(true), base = n => n.split('.')[0];
    const own = (root, tag) => { // this rider's copy of each material
      const mats = {};
      root.traverse(o => {
        if (!o.isMesh) return;
        const k = o.material.name;
        if (!mats[k]) { mats[k] = o.material.clone(); mats[k].userData = {}; mats[k].name = base(k); }
        o.material = mats[k];
        o.castShadow = true;
      });
      return Object.values(mats);
    };
    const sledNode = dsrc ? (costume || dsrc.clone(true)).getObjectByName('Sled') : all.getObjectByName('Sled'), pilotNode = (costume || all).getObjectByName('Pilot');
    const sledMats = own(sledNode), pilotMats = own(pilotNode);
    for (const m of sledMats) if (m.metalness > 0.3) { m.envMap = this.metalEnv(); m.envMapIntensity = 1.2; } // (metal needs something to reflect, or gold and brass go dark)
    if (this.neon) for (const m of sledMats) { // in the dark arena the bumper and armor glow in the bot's color, like the old sleds
      if (m.name === 'Body') { m.emissive.set(p.char.color); m.emissiveIntensity = 0.55; }
    }
    const sled = new THREE.Group();
    sled.scale.setScalar(100);
    sled.add(sledNode);
    const shell = sledNode.getObjectByName('Shell'), engines = ['EngineL', 'EngineR'].map(n => sledNode.getObjectByName(n));
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x78e6ff, transparent: true, opacity: 0.85 });
    const jets = [];
    for (const e of engines) e.traverse(o => {
      if (!/^Jet/.test(o.name)) return;
      const geo = new THREE.ConeGeometry(0.05, 0.16, 10);
      geo.translate(0, 0.08, 0); // (the flame's base on the exhaust, pointing back)
      const j = new THREE.Mesh(geo, flameMat);
      j.rotation.x = -Math.PI / 2;
      o.add(j);
      jets.push(j);
    });
    // the pilot, seated in the cockpit
    const pilot = new THREE.Group();
    pilot.add(pilotNode);
    pilot.position.set(0, 21, -3);
    pilot.scale.setScalar(62);
    const head = pilotNode.getObjectByName('Head'), eye = pilotNode.getObjectByName('EyeMark'), spin = [];
    pilotNode.traverse(o => {
      const m = !o.isMesh && /^Spin_([xyz])_(\d+)_/.exec(o.name); // (the part, not its meshes; Blender's z is up: the game's y)
      // (a part set at an angle, like Magna's cheek fan, turns about its own axis from where it sits: q0)
      if (m) spin.push({ o, v: +m[2] / 10, axis: { x: 'x', y: 'z', z: 'y' }[m[1]], q0: o.quaternion.w < 0.9999 ? o.quaternion.clone() : null });
    });
    const lampHost = new THREE.Group(); // the headlights' anchor, in game units like the code-built bots
    if (eye) lampHost.position.copy(eye.position);
    lampHost.scale.setScalar(1 / 62);
    (eye ? eye.parent : head).add(lampHost);
    const headMat = pilotMats.find(m => m.name === 'Body');
    this.glossPilot(pilotNode, p.char.id);
    this.surfacePilot(pilotNode, pilot, this.PILOT_SURFACES[p.char.id]);
    this.surfacePilot(sledNode, sled, this.SLED_SURFACES[design ? p.char.id + '__' + design : p.char.id]);
    const face = this.faceScreen(pilotNode, p.char.id);
    const fx = this.pilotFx(pilotNode, pilot);
    if (fx) fx.glitchy = !!this.GLITCHY[p.char.id];
    // (the painted eyes sit 38 px either side of the 192 px screen's middle: the headlights' glows go on them)
    const eyeDX = face ? face.w * pilot.scale.x * 38 / 192 : null;
    pilot.userData = { head, headMat, eyeZ: 2, eyeDX, spin, lampHost, model: true, face, fx, creaky: !!this.CREAKY[p.char.id] };
    const lights = this.lightSled(sledNode, sledMats, sledLights(p.char.id, design));
    const sledFx = this.pilotFx(sledNode, sled); // (a sled's own effect markers: Volt's coils crackling, Rusty's stacks smoking)
    return { sled, pilot, shell, engines, jets, flameMat, lights, sledFx,
      glowMats: sledMats.filter(m => /^(Hull|Plate|Pearl)$/.test(m.name)),
      stripeMats: sledMats.filter(m => m.name === 'Energy'), nozzleMats: sledMats.filter(m => m.name === 'Glow') };
  },

  // ---------- sled lights (SLED_LIGHTS) ----------
  // The gems, lamps and the bumper's light line, animated in their own shaders: no extra meshes or lights, whatever
  // the sled. Each vertex knows where along the sled it is (aLight: x in metres from the middle, a random seed): a
  // small part, like a gem, has one x and seed all over, so it lights up as a whole; a long one, like the line, lets
  // the light run along it.
  LIGHT_PARTS: /^(Energy|SGem|SRuby|SSapphire|SEmerald|SVolt|SArc|SStar|SAmber|SSiren|SPink|SCyan|SLime|SCoin|SPlanet|DLantern|DBlossom|DFire)$/,
  LIGHT_GLSL: `
    uniform float uT; uniform float uStyle; uniform vec3 uHit; uniform vec3 uCol1; uniform vec3 uCol2; // uHit: x, seconds ago, strength
    float lHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
    bool lIs(float s) { return abs(uStyle - s) < 0.5; }
    vec3 lPal(float h) { return h < 0.25 ? vec3(1.0, 0.6, 0.2) : h < 0.5 ? vec3(0.3, 0.79, 0.94) : h < 0.75 ? vec3(0.48, 0.85, 0.56) : vec3(1.0, 0.82, 0.25); } // the 8-bit palette
    // how bright a light is by itself (about 0.3 .. 1.3)
    float lIdle(float x, float seed) {
      if (lIs(1.0)) return 0.45 + 0.95 * pow(0.5 + 0.5 * sin(uT * (1.4 + 1.8 * seed) + seed * 40.0), 5.0); // twinkle
      if (lIs(2.0)) return 0.6 + 0.6 * smoothstep(0.55, 1.0, sin(uT * 7.0 + x * 9.0) * sin(uT * 3.1 + seed * 20.0)); // electric
      if (lIs(3.0)) return 0.4 + 0.85 * step(0.55, lHash(floor(x * 10.0) + seed * 17.0 + floor(uT * 3.0 + seed * 3.0) * 5.3)); // pixels: blocks blink on and off
      if (lIs(11.0)) return 0.45 + 0.75 * step(0.66, fract((floor(x * 10.0) - floor(uT * 4.0)) / 3.0)); // checks
      if (lIs(12.0)) return 0.35 + 0.95 * smoothstep(0.15, 0.0, abs(mod(floor(x * 14.0 + 0.5) + floor(uT * 2.2), 2.0) - 1.0)); // marquee: every other bulb, swapping
      if (lIs(4.0)) return 0.45 + 0.75 * smoothstep(-0.3, 0.3, sin(uT * 4.0) * (x < 0.0 ? -1.0 : 1.0)); // siren
      if (lIs(5.0)) return 0.5 + 0.7 * exp(-fract(uT) * 5.0); // clock
      if (lIs(6.0)) return 0.4 + 0.8 * smoothstep(0.2, 0.9, sin(x * 16.0 - uT * 5.0)); // chase
      if (lIs(7.0)) { float g = (x - (mod(uT * 0.9, 3.4) - 1.2)) * 7.0; return 0.6 + 0.9 * exp(-g * g); } // glint
      if (lIs(8.0)) return 0.5 + 0.6 * smoothstep(0.0, 1.0, sin(abs(x) * 12.0 + uT * 4.0)); // magnet: running in to the middle
      if (lIs(9.0)) return 0.8 - 0.5 * smoothstep(0.5, 0.8, sin(uT * 1.7) * sin(uT * 13.0) * sin(uT * 5.3)); // faulty
      if (lIs(10.0)) return 0.6 + 0.3 * sin(uT * 2.3 + seed * 6.0) + 0.15 * sin(uT * 7.1 + x * 6.0); // ember
      return 0.7 + 0.3 * sin(uT * 2.0);
    }
    // the light a hit sends along the sled
    vec4 lHit(float x, float seed) { // its colour, and how much of it
      float t = uHit.y, d = abs(x - uHit.x);
      if (t > 1.2) return vec4(0.0);
      float fade = 1.0 - smoothstep(0.45, 0.75, t), front = t * 2.4, w = (d - front) / 0.13;
      float g = exp(-w * w) * fade, spot = exp(-t * 8.0 - d * d * 30.0); // a ring of light running out, and a flash where it hit
      vec3 c = mix(uCol1, uCol2, clamp(d * 1.3, 0.0, 1.0));
      if (lIs(1.0)) { g = g * 0.8 + 0.9 * (1.0 - smoothstep(0.5, 1.1, t)) * step(d, front) * pow(0.5 + 0.5 * sin(t * 14.0 + seed * 40.0), 3.0); c = mix(uCol1, uCol2, step(0.5, seed)); }
      else if (lIs(2.0)) { float n = lHash(floor(x * 16.0) + floor(t * 14.0) * 7.0); g = g + 0.8 * fade * step(d, front + 0.1) * smoothstep(0.6, 0.9, n); }
      else if (lIs(3.0)) { float cell = floor(x * 12.0) + floor(seed * 4.0) * 31.0, fr = floor(t * 12.0); // pixels: an 8-bit explosion, blocks popping on all over, dissolving
        g = 1.25 * step(lHash(cell * 1.7 + fr * 3.1), (1.0 - smoothstep(0.0, 0.75, t)) * (1.15 - d * 0.6)) * step(t, 0.8);
        c = lPal(lHash(cell * 0.37 + fr * 1.9 + 0.5)); }
      else if (lIs(11.0)) { float q = floor(d * 10.0) / 10.0; g = step(q, front) * step(front - 0.45, q) * fade; c = mod(q * 10.0 + 0.5, 2.0) < 1.0 ? uCol1 : uCol2; }
      else if (lIs(12.0)) { float k = floor(t * 9.0); g = step(t, 0.66) * (0.35 + 0.95 * mod(k + 1.0, 2.0)) * (1.0 - smoothstep(0.4, 0.7, t)) * (1.1 - d * 0.35); c = mod(floor(k * 0.5), 2.0) < 1.0 ? uCol2 : uCol1; } // every bulb flashes at once, ta-da
      else if (lIs(4.0)) { float s = step(0.0, sin(t * 16.0) * (x < 0.0 ? -1.0 : 1.0)); g = (0.35 + 0.65 * s) * (1.0 - smoothstep(0.6, 1.0, t)); c = mix(uCol1, uCol2, s); }
      else if (lIs(5.0)) { float k = fract(t / 0.3), r = (d - k * 0.9) / 0.1; g = t < 0.9 ? exp(-r * r) * (1.0 - t) : 0.0; c = mix(uCol1, uCol2, step(0.3, t) * step(t, 0.6)); } // three chimes
      else if (lIs(6.0)) { float s = smoothstep(0.0, 0.8, sin(x * 16.0 - t * 22.0)); g = s * (1.0 - smoothstep(0.5, 1.0, t)); c = mix(uCol2, uCol1, s); }
      else if (lIs(7.0)) { float r = (d - t * 3.4) / 0.07; g = 1.3 * exp(-r * r) * fade; }
      else if (lIs(8.0)) { float r = (d - max(0.0, 0.9 - t * 2.4)) / 0.12; g = exp(-r * r) * fade; c = x < 0.0 ? uCol1 : uCol2; } // pulled in to the hit
      else if (lIs(9.0)) { g = exp(-d * d * 5.0) * (1.0 - smoothstep(0.2, 0.9, t)) * (0.55 + 0.45 * sin(t * 38.0) * sin(t * 23.0)); }
      else if (lIs(10.0)) { g = 1.3 * smoothstep(0.0, 0.12, front + 0.1 - d) * exp(-t * 2.2) * exp(-d * 0.9) * (1.0 - smoothstep(0.9, 1.2, t)); c = mix(uCol1, uCol2, clamp(t * 1.8, 0.0, 1.0)); } // heat, cooling off
      return vec4(min(c * (1.0 + 0.7 * spot), vec3(1.0)), (g + spot) * uHit.z); // (brighter where it hit, in its own colour: mixing in white turned reds pink)
    }`,
  lightSled(sledNode, mats, look) {
    if (!look) return null;
    const uni = { uT: { value: 0 }, uStyle: { value: Math.max(0, SLED_LIGHT_STYLES.indexOf(look.style)) }, uHit: { value: new THREE.Vector3(0, 9, 0) },
      uCol1: { value: new THREE.Color(look.cols[0]) }, uCol2: { value: new THREE.Color(look.cols[1]) } };
    const lamp = m => this.LIGHT_PARTS.test(m.name), lit = new Set(mats.filter(m => lamp(m) || look.also && look.also.includes(m.name)));
    sledNode.updateMatrixWorld(true);
    const inv = sledNode.matrixWorld.clone().invert(), M = new THREE.Matrix4();
    sledNode.traverse(o => { if (o.isMesh && lit.has(o.material)) this.lightCoords(o.geometry, M.multiplyMatrices(inv, o.matrixWorld)); });
    const glsl = this.LIGHT_GLSL;
    for (const m of lit) {
      const own = { uLamp: { value: lamp(m) ? 1 : 0 } }; // (a lamp also plays by itself; other parts only light up on a hit)
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, uni, own);
        sh.vertexShader = 'attribute vec2 aLight;\nvarying vec2 vLight;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight;');
        sh.fragmentShader = 'varying vec2 vLight;\nuniform float uLamp;\n' + glsl + '\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance *= mix(1.0, lIdle(vLight.x, vLight.y), uLamp);
          totalEmissiveRadiance += diffuseColor.rgb * uLamp * 0.35 * max(0.0, lIdle(vLight.x, vLight.y) - 0.6);
`).replace('#include <dithering_fragment>', `#include <dithering_fragment>
          vec4 hitL = lHit(vLight.x, vLight.y); // (tinted, not just brightened: a bright part would only go white)
          gl_FragColor.rgb = mix(gl_FragColor.rgb, hitL.rgb * 1.15, clamp(hitL.a * mix(0.75, 1.0, uLamp), 0.0, 1.0));`);
      };
      m.needsUpdate = true;
    }
    const scr = mats.find(m => m.name === 'PxScreen');
    if (scr) this.pixelScreen(sledNode, scr, uni);
    return uni;
  },
  // Pixel's console sled: the screen on its cowl plays 8-bit pixel art in the sled's light uniforms: a heart beating
  // while idle; a hit flashes it, blows up a ring of pixels from the middle, then shows "+1".
  pixelScreen(sledNode, mat, uni) {
    sledNode.traverse(o => {
      if (!o.isMesh || o.material !== mat || o.geometry.attributes.aScr) return;
      const g = o.geometry, pos = g.attributes.position; g.computeBoundingBox();
      const b = g.boundingBox, out = new Float32Array(pos.count * 2);
      for (let k = 0; k < pos.count; k++) { // (0..1 across as the camera behind sees it, and bottom to top: it leans back)
        out[k * 2] = (b.max.x - pos.getX(k)) / (b.max.x - b.min.x || 1);
        out[k * 2 + 1] = (pos.getY(k) - b.min.y) / (b.max.y - b.min.y || 1);
      }
      g.setAttribute('aScr', new THREE.BufferAttribute(out, 2));
    });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = 'attribute vec2 aScr;\nvarying vec2 vScr;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvScr = aScr;');
      sh.fragmentShader = 'varying vec2 vScr;\n' + this.LIGHT_GLSL + `
        float sBit(float row, float col, float w) { return mod(floor(row / pow(2.0, w - 1.0 - col)), 2.0); }
        float sGlyph(vec2 c, vec2 at, float w, float r0, float r1, float r2, float r3, float r4) { // a w x 5 sprite, its top-left cell at 'at'
          vec2 q = c - at; if (q.x < 0.0 || q.x >= w || q.y < 0.0 || q.y >= 5.0) return 0.0;
          float y = 4.0 - floor(q.y), row = y < 0.5 ? r0 : y < 1.5 ? r1 : y < 2.5 ? r2 : y < 3.5 ? r3 : r4; return sBit(row, floor(q.x), w); }
        vec3 pixScreen(vec2 uv) {
          vec2 n = vec2(24.0, 9.0), c = floor(uv * n), f = fract(uv * n);
          vec3 bg = vec3(0.03, 0.09, 0.05), col = bg + vec3(0.0, 0.03, 0.01) * step(0.5, mod(c.y, 2.0));
          float t = uHit.y, on = 0.0;
          if (t < 1.4) {
            if (t < 0.07) col = vec3(0.9, 1.0, 0.92); // the flash
            else if (t < 0.55) { // a square ring of pixels blowing out from the middle, in the palette
              vec2 d = abs(c + 0.5 - n * 0.5); float r = max(d.x, d.y), ring = floor((t - 0.07) * 26.0);
              float h = lHash(c.x * 3.1 + c.y * 17.0 + floor(t * 14.0));
              if (abs(r - ring) < 1.2 && h > 0.25) { col = lPal(lHash(c.x + c.y * 9.0 + ring)); on = 1.0; }
              else if (r < ring - 1.0 && h > 0.93) { col = lPal(h); on = 1.0; }
            } else { // "+1", blinking
              float g = sGlyph(c, vec2(8.0, 2.0), 3.0, 0.0, 2.0, 7.0, 2.0, 0.0) + sGlyph(c, vec2(13.0, 2.0), 3.0, 2.0, 6.0, 2.0, 2.0, 7.0);
              if (g > 0.5 && mod(floor(t * 8.0), 2.0) < 1.0 || g > 0.5 && t < 0.9) { col = vec3(1.0, 0.82, 0.25); on = 1.0; }
            }
          } else { // idle: a heart beating in the middle, and three lives in the corner
            float beat = 0.5 + 0.5 * step(0.75, fract(uT * 1.2));
            float h = sGlyph(c, vec2(10.0, 2.0), 5.0, 10.0, 31.0, 31.0, 14.0, 4.0);
            if (h > 0.5) { col = mix(vec3(0.5, 0.1, 0.08), vec3(1.0, 0.25, 0.2), beat); on = 1.0; }
            for (int k = 0; k < 3; k++) if (c.y == 7.0 && c.x == 1.0 + float(k) * 2.0) { col = vec3(0.48, 0.85, 0.56); on = 1.0; }
            if (c.y == 7.0 && c.x > 16.0 && c.x < 23.0 && lHash(c.x + floor(uT * 2.0) * 7.0) > 0.4) { col = vec3(0.3, 0.79, 0.94) * 0.8; on = 1.0; }
          }
          float grid = step(0.12, f.x) * step(0.12, f.y); // (the gaps between an LCD's pixels)
          return mix(bg * 0.6, col, mix(1.0, grid, on));
        }
` + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n          gl_FragColor.rgb = pixScreen(vScr);');
    };
    mat.needsUpdate = true;
  },
  // aLight for a part's geometry (shared by everyone riding that bot, so worked out once). M: to the sled's space.
  lightCoords(geo, M) {
    if (geo.attributes.aLight) return;
    const pos = geo.attributes.position, n = pos.count, up = new Int32Array(n), at = new Map(), xs = new Float32Array(n), v = new THREE.Vector3();
    const find = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
    for (let k = 0; k < n; k++) { // (corners split for their normals are the same corner)
      v.fromBufferAttribute(pos, k);
      const key = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      xs[k] = v.applyMatrix4(M).x;
      if (at.has(key)) up[k] = at.get(key); else { at.set(key, k); up[k] = k; }
    }
    const ix = geo.index, tris = ix ? ix.count : n, id = k => ix ? ix.getX(k) : k;
    for (let k = 0; k < tris; k += 3) { const a = find(id(k)); up[find(id(k + 1))] = a; up[find(id(k + 2))] = find(a); }
    const lo = new Map(), hi = new Map();
    for (let k = 0; k < n; k++) { const r = find(k); lo.set(r, Math.min(lo.has(r) ? lo.get(r) : 9, xs[k])); hi.set(r, Math.max(hi.has(r) ? hi.get(r) : -9, xs[k])); }
    const out = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      const r = find(k), a = lo.get(r), b = hi.get(r), mid = (a + b) / 2;
      out[k * 2] = b - a < 0.2 ? mid : xs[k];
      out[k * 2 + 1] = Math.abs(Math.sin(mid * 91.7 + r * 0.37) * 43758.5) % 1;
    }
    geo.setAttribute('aLight', new THREE.BufferAttribute(out, 2));
  },
  // The light a hit throws on the floor in front of the bumper: a soft band round its curve, the same light show as
  // the sled's (unit radius, scaled to the curve; hidden until the sled hits something).
  hitGlow(uni) {
    const a0 = 2 * Math.atan(2 * CFG.sledBulge), geo = new THREE.RingGeometry(1, 1.4, 48, 1, -Math.PI / 2 - a0, 2 * a0);
    const mat = new THREE.ShaderMaterial({ uniforms: { ...uni, uR: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vP; uniform float uR; ${this.LIGHT_GLSL}
        void main() { float r = length(vP), k = 1.0 - clamp((r - 1.0) / 0.4, 0.0, 1.0), x = vP.x / r * uR;
          vec4 h = lHit(x, 0.5); gl_FragColor = vec4(h.rgb * h.a * k * k * 1.1, 1.0); }` });
    const o = new THREE.Mesh(geo, mat);
    o.rotation.x = -Math.PI / 2;
    o.position.y = 3;
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.955, 1.005, 48, 1, -Math.PI / 2 - a0 * 0.97, 1.94 * a0), mat); // (and along the bumper's top)
    rim.name = 'rim';
    o.add(rim);
    o.visible = false;
    return o;
  },

  // The menus' pictures of the bots (drawBot and UI.botOnSled use them once they exist): each Blender bot rendered
  // into 2D canvases: head (its helmet, from the front) and rider (on its sled, from the front and above), and a
  // dark copy of each for locked bots. A bot in a skin is pictured when first asked for (riderPic).
  // Done with a small renderer of its own (this.studio).
  portraits: {},
  skinPics: {},
  // A bot's menu pictures as you wear it: in its full skin, if one's equipped (and loaded), else the standard ones.
  look(id) {
    const d = typeof Save !== 'undefined' && Save.data ? sledDesign(id) : null;
    if (!fullSkin(id, d) || !this.studio || !this.designModel(id, d)) return this.portraits[id];
    const key = id + '__' + d;
    return this.skinPics[key] || (this.skinPics[key] = this.shootBot(CHARACTERS.find(c => c.id === id), d) || this.portraits[id]);
  },
  riderPics: {},
  shootBot(ch, design) { // (one bot's pictures: its head shot, and the whole of it on its sled)
    const st = this.studio, kit = this.riderModel({ char: ch, human: false }, design);
    if (!kit) return null;
    const g = new THREE.Group();
    g.add(kit.sled, kit.pilot);
    st.scene.add(g);
    g.updateMatrixWorld(true);
    // the card's head shot: framed on the face screen itself, so every bot's face comes out about the same size,
    // whatever's on its head (measuring the head also took in its hidden effects: Patch's beams, Volt's sparks)
    const hd = kit.pilot.userData.head;
    let aim = null, screen = null;
    hd.traverse(o => { if (o.isMesh && /_Face$/.test(o.name)) screen = o; }); // (named by the export; its material is the live canvas)
    if (screen) {
      const fb = new THREE.Box3().setFromObject(screen), fs = fb.getSize(new THREE.Vector3()), size = Math.max(fs.x, fs.y * 1.2) * 1.8;
      aim = { c: fb.getCenter(new THREE.Vector3()), size };
      aim.c.y -= size * 0.06; // (a little above the middle: the card's name strip covers the bottom)
    }
    const [head, headDark] = st.shot(hd, new THREE.Vector3(0, 0.15, 1), 0.92, aim);
    const [rider, riderDark] = st.shot(g, new THREE.Vector3(0.35, 0.55, 1), 0.95);
    st.scene.remove(g);
    return { head, headDark, rider, riderDark };
  },
  makePortraits() {
    const st = this.studio || (this.studio = this.makeStudio());
    if (!st) return;
    for (const ch of CHARACTERS) this.portraits[ch.id] = this.shootBot(ch, null) || this.portraits[ch.id];
    this.skinPics = {};
    // the balls (signature and skins), seen from the front and a little above (drawBolt uses them)
    for (const id of this.ballIds()) this.shootBall(id);
  },
  shootBall(id) {
    const st = this.studio, o = st && this.ballModel(id);
    if (!o) return;
    st.scene.add(o);
    o.rotation.set(0.25, -0.5, 0);
    o.updateMatrixWorld(true);
    this.ballPics[id] = st.shot(o, new THREE.Vector3(0, 0.35, 1), 0.92)[0];
    st.scene.remove(o);
  },
  ballPics: {},
  // A ball, at bolt size; null if it isn't in: a bot's own ('Ball_<bot>' in models/bolts), a costume's ('Ball_<bot>__<skin>',
  // a file of its own that comes with the skin: designModel) or a shop or trophy skin ('Ball_<id>' in models/balls).
  ballNode(id) {
    for (const k of ['bolts', 'ball:' + id, 'balls']) { const n = this.models[k] && this.models[k].getObjectByName('Ball_' + id); if (n) return n; }
    return null;
  },
  // Every ball that's in: the bots' own, the costumes' loaded so far, the shop's.
  ballIds() {
    const ids = new Set();
    for (const k in this.models) if (k === 'bolts' || k === 'balls' || k.startsWith('ball:')) this.models[k].traverse(n => { if (!n.isMesh && /^Ball_/.test(n.name)) ids.add(n.name.slice(5)); });
    return [...ids];
  },
  // The new balls (tools/blender/bolts.py) have up to nine materials each: merged into one mesh per kind of surface (glowing,
  // glass, metal, dull, shiny), the colours on the vertices, so a ball is two to four draw calls.
  bakeBalls(scene) {
    scene.updateMatrixWorld(true);
    const env = this.metalEnv(), M = this.ballMats = this.ballMats || {
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.24, roughness: 0.05, depthWrite: false, envMap: env, envMapIntensity: 0.9 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.26, envMap: env, envMapIntensity: 0.8 }),
      dull: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
      shiny: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, envMap: env, envMapIntensity: 0.25 }) };
    for (const k in M) M[k].userData.shared = true;
    const balls = []; scene.traverse(n => { if (!n.isMesh && /^Ball_/.test(n.name)) balls.push(n); });
    for (const b of balls) {
      const kinds = {}, inv = new THREE.Matrix4().copy(b.matrixWorld).invert();
      b.traverse(n => {
        if (!n.isMesh) return;
        const m = n.material, lit = m.emissive.r + m.emissive.g + m.emissive.b > 0.05, g = floatGeometry(n.geometry).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld)), c = new Float32Array(g.attributes.position.count * 3), col = m.color.clone().convertLinearToSRGB(); // (the colours as designed)
        for (let i = 0; i < c.length; i += 3) col.toArray(c, i);
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        const k = lit ? 'glow' : m.transparent ? 'glass' : m.metalness > 0.4 ? 'metal' : m.roughness > 0.55 ? 'dull' : 'shiny'; (kinds[k] = kinds[k] || []).push(g);
      });
      b.clear();
      for (const k in kinds) { const o = new THREE.Mesh(mergeGeometries(kinds[k], ['color']), M[k]); o.castShadow = o.receiveShadow = k !== 'glow' && k !== 'glass'; o.userData.shared = true; b.add(o); }
    }
  },
  ballModel(id) {
    const src = this.ballNode(id);
    if (!src) return null;
    const o = src.clone();
    o.position.set(0, 0, 0);
    o.scale.setScalar(CFG.ballRadius + 1);
    return o;
  },
  // A skin's model (SLED_DESIGNS): loaded the first time it's asked for; null until it's in. Once in, the
  // menus' pictures are drawn again (they showed the bot's own look meanwhile).
  designModel(bot, id) {
    const key = `design:${bot}__${id}`;
    if (this.models[key]) return this.models[key];
    this.designAsked = this.designAsked || {};
    if (!this.designAsked[key] && THREE.GLTFLoader) {
      this.designAsked[key] = true;
      this.loader().load(`assets/models/bots/${bot}__${id}.gltf.json`, gltf => {
        gltf.scene.traverse(n => {
          n.userData.shared = true;
          if (n.isMesh) { n.castShadow = n.receiveShadow = true; n.material.userData.shared = true; }
        });
        this.models[key] = gltf.scene;
        for (const k of Object.keys(this.riderPics)) if (k.startsWith(bot + '|')) delete this.riderPics[k];
      }, undefined, () => {});
      const ball = `${bot}__${id}`; // (and its ball; till it's in, the bot's own)
      this.loader().load(`assets/models/bolts/${ball}.gltf.json`, gltf => { this.bakeBalls(gltf.scene); this.models['ball:' + ball] = gltf.scene; this.shootBall(ball); }, undefined, () => {});
    }
    return null;
  },
  // A bot on its sled, in a skin or its own look (cached; null until the bots are in). A skin still loading: its own
  // look for now (not kept).
  // big: for a picture drawn large (the shop's preview, the VS and results screens), from a sharper 512 px studio
  // instead of the 256 px one; only the last few big ones are kept (BIG_KEEP), they're four times the memory.
  BIG_KEEP: 8,
  riderPic(id, design = null, big = false) {
    const ch = CHARACTERS.find(c => c.id === id);
    if (design && !this.designModel(id, design)) design = null;
    const key = id + '|' + (design || '') + (big ? '|big' : '');
    if (this.riderPics[key]) return this.riderPics[key];
    const st = big ? this.bigStudio || (this.studio && (this.bigStudio = this.makeStudio(512))) : this.studio;
    if (!st || !ch || !this.models['bot:' + id]) return null;
    if (big) { // (make room: the oldest big pictures go)
      const bigs = Object.keys(this.riderPics).filter(k => k.endsWith('|big'));
      for (const k of bigs.slice(0, Math.max(0, bigs.length - this.BIG_KEEP + 1))) delete this.riderPics[k];
    }
    const kit = this.riderModel({ char: ch, human: true }, design), g = new THREE.Group();
    g.add(kit.sled, kit.pilot);
    st.scene.add(g);
    g.updateMatrixWorld(true);
    const [rider, riderDark] = st.shot(g, new THREE.Vector3(0.35, 0.55, 1), 0.95);
    st.scene.remove(g);
    return (this.riderPics[key] = { rider, riderDark });
  },
  // The bot select's big picture of a bot (its pilot alone, from a little below: a hero's angle), drawn with a
  // bigger studio of its own (made the first time it's needed). The stand-in until the bot has its anime art
  // (ROBOT_ART). { pic, dark }, cached; null until the bots are in.
  wornSkin(id) { const d = sledDesign(id); return fullSkin(id, d) && this.designModel(id, d) ? d : null; }, // (the full skin it's wearing, once its model is in)
  HERO_FILL: { haru: 0.8, sprocket__steam: 0.74, volt__thunder: 0.8, pixel__ninja: 0.74, chrome__count: 0.66, magna__queen: 0.56, patch__pharaoh: 0.62, spinner__nutcracker: 0.68, tick__professor: 0.66, nova__sun: 0.62 }, // (the wide ones: how much of the picture they fill, so no corner of them fades out; Rivet's tall cap: clear of his name)
  heroPics: {},
  heroPic(id) {
    const skin = this.wornSkin(id), hk = id + (skin ? '__' + skin : '');
    if (this.heroPics[hk]) return this.heroPics[hk];
    const ch = CHARACTERS.find(c => c.id === id);
    if (!ch || !this.models['bot:' + id]) return null;
    const st = this.heroStudio || (this.heroStudio = this.makeStudio(720));
    if (!st) return null;
    const kit = this.riderModel({ char: ch, human: false }, skin), live = this.hero && this.hero.kit.pilot;
    st.scene.add(kit.pilot);
    kit.pilot.rotation.y = -0.32; // (turned a little toward the grid)
    kit.pilot.updateMatrixWorld(true);
    if (live) live.visible = false; // (the live bot shares this studio: keep it out of the picture)
    const [pic, dark] = st.shot(kit.pilot, new THREE.Vector3(-0.2, -0.05, 1), this.HERO_FILL[id + '__' + skin] || this.HERO_FILL[id] || 0.9);
    if (live) live.visible = true;
    st.scene.remove(kit.pilot);
    return (this.heroPics[hk] = { pic, dark });
  },
  // The bot select's big bot, live: the selected bot drawn every frame (30 a second at most) in the hero studio, so
  // its face blinks, glances about and smiles when you land on it, its head follows its glances (Rusty's creaks), its
  // parts turn and its effects run (Volt's arcs, Rusty's smoke, Pixel's glitches). Framed like heroPic; the picture's
  // edges fade out, so a glow near them never ends in a hard line. Null until the bots are in.
  heroLive(id, t) {
    const ch = CHARACTERS.find(c => c.id === id);
    if (!ch || !this.models['bot:' + id]) return null;
    const st = this.heroStudio || (this.heroStudio = this.makeStudio(720));
    if (!st || !st.frame) return null;
    let L = this.hero;
    const skin = this.wornSkin(id);
    if (!L || L.id !== id || L.skin !== skin) {
      if (L) this.dropHero(L, st);
      const kit = this.riderModel({ char: ch, human: false }, skin), bot = kit.pilot.userData;
      st.scene.add(kit.pilot);
      kit.pilot.rotation.y = -0.32; // (turned a little toward the grid, like heroPic)
      kit.pilot.updateMatrixWorld(true);
      st.frame(kit.pilot, new THREE.Vector3(-0.2, -0.05, 1), this.HERO_FILL[id + '__' + skin] || this.HERO_FILL[id] || 0.9);
      if (bot.fx) bot.fx.root = st.scene;
      const cv = document.createElement('canvas'); cv.width = cv.height = st.S;
      const fade = cv.getContext('2d').createRadialGradient(st.S / 2, st.S / 2, st.S * 0.44, st.S / 2, st.S / 2, st.S * 0.53);
      fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      L = this.hero = { id, skin, kit, bot, cv, g: cv.getContext('2d'), fade, at: t, drawn: -1, look: 0, lookTo: 0, nextLook: t + 1.8 };
    }
    if (t - L.drawn < 1 / 31 && L.drawn >= 0) return L.cv;
    L.drawn = t;
    const bot = L.bot, since = t - L.at;
    // a glance now and then: somewhere new every few seconds, back to the front in between
    if (t >= L.nextLook) { L.lookTo = L.lookTo ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.3); L.nextLook = t + 1.6 + Math.random() * 2.4; }
    L.look += (L.lookTo - L.look) * Math.min(1, (t - (L.lt || t)) * 6); L.lt = t;
    const p = { alive: true, ouch: 0, joy: since < 1.3 ? 1 : 0, stun: 0, freeze: 0, boostT: 0, pushT: 0, lives: 3, maxLives: 3, char: { id } };
    if (bot.face) this.paintFace(bot.face, p, t, L.look * 1.4, false);
    bot.head.rotation.y = bot.creaky ? this.creakyTurn(bot, L.lookTo, t) : L.look;
    this.spinBot(bot, t);
    if (bot.fx) this.updatePilotFx(bot.fx, t, false, p, false);
    if (bot.fx && bot.fx.jack) { bot.head.rotation.x = bot.head.rotation.z = 0; this.jackHead(bot.fx.jack); }
    if (bot.fx && bot.fx.brain) bot.head.rotation.x = bot.fx.brain.nod;
    if (bot.fx && bot.fx.valor) { bot.head.rotation.x = bot.fx.valor.nod; bot.head.rotation.z = bot.fx.valor.tilt; }
    if (bot.fx && bot.fx.hood) { bot.head.rotation.x = bot.fx.hood.nod; bot.head.rotation.z = bot.fx.hood.tilt; }
    st.r.render(st.scene, st.cam);
    const g = L.g, S = st.S;
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, S, S);
    g.drawImage(st.r.domElement, 0, 0);
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = L.fade; g.fillRect(0, 0, S, S); // (soft edges)
    g.globalCompositeOperation = 'source-over';
    return L.cv;
  },
  dropHero(L, st) { // (the last live bot leaves the studio: its own face texture and copies go, and its smoke)
    st.scene.remove(L.kit.pilot);
    const fx = L.bot.fx;
    if (fx && fx.puffs) for (const q of fx.puffs) { st.scene.remove(q.s); q.s.material.dispose(); }
    L.kit.pilot.traverse(o => {
      if (o.userData.ownGeo && o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) { if (m.userData && m.userData.ownMap && m.map) m.map.dispose(); if (m.userData && !m.userData.shared) m.dispose(); }
    });
    this.hero = null;
  },
  makeStudio(S = 256) {    let r;
    try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { return null; }
    r.setPixelRatio(1);
    r.setSize(S, S, false);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 1, 5000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4060, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 0.85), rim = new THREE.DirectionalLight(0x9fd8ff, 0.6);
    key.position.set(-1, 2, 2.5); rim.position.set(1.5, 1, -2);
    scene.add(key, rim);
    const box = new THREE.Box3(), part = new THREE.Box3(), c = new THREE.Vector3(), size = new THREE.Vector3();
    // aim (optional): { c, size }: frame on that point, size across, instead of the target's whole bounds
    const frame = (target, dir, fill, aim) => { // point the camera at target from direction dir, filling `fill` of the picture
      // (only what shows counts: a pilot's effects are hidden here, and their spare sparks wait far off-screen)
      box.makeEmpty(); target.updateMatrixWorld(true);
      target.traverseVisible(o => { if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.union(part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); } });
      box.getCenter(c);
      box.getSize(size);
      if (aim) c.copy(aim.c);
      const d = (aim ? aim.size : Math.max(size.x, size.y, size.z)) / fill / (2 * Math.tan(cam.fov * Math.PI / 360));
      cam.position.copy(c).addScaledVector(dir.clone().normalize(), d);
      cam.lookAt(c);
    };
    const shot = (target, dir, fill, aim) => { // a picture of target (and a dark copy, for a locked bot)
      frame(target, dir, fill, aim);
      r.render(scene, cam);
      const cv = document.createElement('canvas');
      cv.width = cv.height = S;
      cv.getContext('2d').drawImage(r.domElement, 0, 0);
      const dark = document.createElement('canvas'), dg = dark.getContext('2d');
      dark.width = dark.height = S;
      dg.drawImage(cv, 0, 0);
      dg.globalCompositeOperation = 'source-atop';
      dg.fillStyle = '#3a3f55';
      dg.fillRect(0, 0, S, S);
      return [cv, dark];
    };
    return { scene, shot, frame, r, cam, S };
  },

  // ---------- backdrops: where each arena is ----------

  // Every arena floats in the sky, held up by thrusters, with clouds drifting below; each stage theme has its
  // own sky. top/bottom: the sky's colors, cloud: the clouds' tint, flame: the thrusters', motes: what drifts
  // past ('snow' falls, 'embers' and 'sparks' rise, 'smoke' drifts up slowly; mote: their color).
  // The neon arena has none: it's pitch dark.
  BACKDROPS: {
    // ground 'shipyard': the Sky Shipyard, Rivet's quays in the clouds (buildShipyard), a golden early morning
    yard: { top: '#3f8fdc', mid: '#a9dcf2', bottom: '#ffdcae', cloud: '#fff6ea', flame: '#78e6ff', ground: 'shipyard' },
    // ground 'powerplant': the Thunder Works, Volt's power station under the dock (buildPowerplant), in the thick of a storm
    storm: { top: '#1c2544', mid: '#3d5484', bottom: '#7f9cc4', cloud: '#8fa6cc', flame: '#78e6ff', ground: 'powerplant' },
    // ground 'rescue': Summit Rescue, Patch's station on its peak (buildRescue), a clear morning after the snow
    ice: { top: '#4f8fd0', bottom: '#f4d8d4', cloud: '#fff6f4', flame: '#9be7ff', motes: 'snow', mote: '#ffffff', ground: 'rescue' },
    // ground 'foundry': the Bomb Foundry, Boomer's furnace in its crater (buildFoundry), a smoky, fire-lit dusk
    lava: { top: '#2a1c34', bottom: '#d0703c', cloud: '#e08a5c', flame: '#ff7a2f', motes: 'embers', mote: '#ffb347', ground: 'foundry' },
    factory: { top: '#c9925a', bottom: '#4a3a30', cloud: '#8a7a6a', flame: '#f2c230', motes: 'smoke', mote: '#6a625a' },
    // ground 'clockwood': the Clockwork Forest, Tick's island in a golden autumn haze (buildClockwood); motes: fireflies
    jungle: { top: '#6fb4c4', bottom: '#f6cf98', cloud: '#fff1da', flame: '#ffc24e', motes: 'sparks', mote: '#ffd98a', ground: 'clockwood' },
    plant: { top: '#d08a50', bottom: '#4e3626', cloud: '#9a826a', flame: '#ffa94d', motes: 'smoke', mote: '#6e6052' },
    magnet: { top: '#b06aa8', bottom: '#3a2450', cloud: '#e0a8d8', flame: '#ff5d8f', motes: 'sparks', mote: '#ff9ed0' },
    crusher: { top: '#c44a4a', bottom: '#2e1a2a', cloud: '#8a5a62', flame: '#ff3355', motes: 'embers', mote: '#ff7a7a' },
    // ground 'cove': a sandy island in a turquoise Caribbean bay, Rustbeard's galleon at anchor (buildCove)
    pirate: { top: '#2f9fe6', bottom: '#d4f2f4', cloud: '#ffffff', flame: '#ffcf4a', ground: 'cove' },
    // ground 'home': one of the later homes (HOMES in arenas.js). The Scrap Dig, Rusty's: a warm late afternoon over the desert
    egypt: { top: '#4a9ad4', mid: '#f4d8a4', bottom: '#f0a868', cloud: '#ffe8c8', flame: '#ffb347', ground: 'home' },
    // ground 'temple': the Eclipse Temple, Nova's home adrift among the stars (buildTemple)
    space: { top: '#05060f', bottom: '#0b0d1e', cloud: '#2a3050', flame: '#7fd8ff', motes: 'sparks', mote: '#b89cff', ground: 'temple' },
    night: { top: '#1c2348', bottom: '#05060f', cloud: '#262c4a', flame: '#ffe9a0', motes: 'sparks', mote: '#cfd8ff' },
    // (king: the courtyard of the Junk King's castle at dusk, castle.js)
    // (the homes outside the cup: Haru's castle garden on a spring morning, Chrome's ballroom at midnight, Magna's yard, Spinner's playroom)
    garden: { top: '#6fc0f4', mid: '#ffdcea', bottom: '#ffc2d8', cloud: '#fff4f8', flame: '#ff9ac4', ground: 'home' },
    mirror: { top: '#0a0b16', mid: '#1f2338', bottom: '#4a5272', cloud: '#7480a8', flame: '#cfe0ff', motes: 'sparks', mote: '#e8f0ff', ground: 'home' },
    scrap: { top: '#46466e', mid: '#a4627a', bottom: '#f0946a', cloud: '#e8a48c', flame: '#ff7a5a', motes: 'sparks', mote: '#ffb08a', ground: 'home' },
    toybox: { top: '#5a7ae0', mid: '#a8c4ff', bottom: '#ffe0b8', cloud: '#fff8ee', flame: '#ffc83c', ground: 'home' },
    king: { top: '#2c2160', bottom: '#d88aa0', cloud: '#a080c8', flame: '#b46cff', motes: 'sparks', mote: '#ffd700', ground: 'home' },
    // ground 'vault': Rustbeard's hidden treasure cave (buildVault): rock walls, the cave gate, the sea mouth, treasure
    gold: { top: '#0c0806', bottom: '#1c130c', cloud: '#5a4428', flame: '#ffd700', motes: 'sparks', mote: '#fff3b0', ground: 'vault' },
  },

  buildBackdrop(m) {
    const bd = this.BACKDROPS[m.stage ? m.stage.theme : 'yard'];
    this.backdrop = null;
    this.caveWinch = null; // (the Gold Vault's gate winch, set by buildVault)
    if (this.neon && this.homeOf(m)) return this.neonHome(m); // (Neon World's: Pixel's arcade machine, see arenas.js)
    if (!bd || this.neon) return;
    // the background: a gradient behind everything, and fog in its lower color so far things fade into it
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, bd.top); if (bd.mid) grad.addColorStop(0.5, bd.mid); grad.addColorStop(1, bd.bottom);
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    this.scene.background = new THREE.CanvasTexture(c);
    this.scene.fog = new THREE.Fog(bd.bottom, 1700, 3400);
    const group = new THREE.Group(); // (in the scene, not root: the vault tilts its floor, not the world around it)
    this.scene.add(group);
    this.backdrop = { bd, group, clouds: [], flames: [], motes: [], pods: [], trees: [], skyCanvas: c }; // (the final boss repaints the sky)
    if (bd.ground === 'rescue') this.buildRescue(bd, group);
    else if (bd.ground === 'shipyard') this.buildShipyard(bd, group);
    else if (bd.ground === 'powerplant') this.buildPowerplant(bd, group);
    else if (bd.ground === 'foundry') this.buildFoundry(bd, group);
    else if (bd.ground === 'cove') { if (this.models.cove) this.buildCove(bd, group); else this.buildSky(bd, group); }
    else if (bd.ground === 'temple') this.buildTemple(bd, group);
    else if (bd.ground === 'home') this['build' + this.HOMES[m.stage.theme].make](bd, group);
    else if (bd.ground === 'vault') this.buildVault(bd, group);
    else if (bd.ground === 'clockwood') this.buildClockwood(bd, group);
    else this.buildSky(bd, group);
    if (this.cinematic) this.clearCineView(group);
    if (bd.motes) this.buildMotes(bd, group);
  },

  // The title's camera swings slowly to and fro in front of the arena (radius r, height h, up to `swing` either way,
  // looking at the middle, y look), so it only ever sees what's dressed to be seen: the far side with everything on it.
  // Built for it, an arena leaves out the backdrop pieces in its way: any on its arc, and any between it and the arena
  // tall enough to cross its view (low things, undergrowth and rocks, stay). Left out for good, not hidden and shown as
  // it moves, so nothing pops in or out.
  CINE: { r: 1390, h: 750, look: -10, swing: 0.55 },
  // Whether a piece at (x, z), reaching R round it and up to height top, is in the way from anywhere on the arc.
  cineBlocks(x, z, R, top) {
    const C = this.CINE;
    for (let k = -4; k <= 4; k++) {
      const a = C.swing * k / 4, sx = Math.sin(a), sz = Math.cos(a), along = x * sx + z * sz, side = Math.abs(x * sz - z * sx); // (toward the camera, and off to its side)
      if (Math.hypot(x - sx * C.r, z - sz * C.r) < R + 330 && top > 40) return true; // (looming right at the camera)
      if (along + R < 300 || along > C.r) continue; // (beside or behind the arena, or behind the camera)
      if (side < R + 640 * (1 - along / C.r) + 60 && top > C.look + (C.h - C.look) * Math.max(0, along - R) / C.r - 30) return true;
    }
    return false;
  },
  clearCineView(group) {
    const box = new THREE.Box3();
    for (const o of [...group.children]) {
      if (o.isInstancedMesh || o.isSprite || o.isLight || o.userData.low) continue; // (low: lies flat on the ground)
      // (instanced props: left out when they're made, see instanceProps)
      box.setFromObject(o);
      if (box.isEmpty()) continue;
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, R = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      if (R > 900) continue; // (the ground, the sea, the sky: never in the way)
      if (this.cineBlocks(cx, cz, R, box.max.y)) group.remove(o);
    }
  },

  // Snow, embers, sparks or smoke drifting past the arena (sprites, recycled as they leave).
  buildMotes(bd, group) {
    const smoke = bd.motes === 'smoke', tex = smoke ? this.puffTexture() : this.haloMap();
    const n = smoke ? 14 : 70;
    for (let k = 0; k < n; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: bd.mote, transparent: true, depthWrite: false,
        opacity: smoke ? 0.4 : 0.9, blending: smoke || bd.motes === 'snow' ? THREE.NormalBlending : THREE.AdditiveBlending }));
      s.scale.setScalar(smoke ? rand(200, 340) : bd.motes === 'snow' ? rand(8, 16) : rand(10, 20));
      s.position.set(rand(-1300, 1300), rand(-500, 500), rand(-1400, 500));
      group.add(s);
      this.backdrop.motes.push({ o: s, v: smoke ? rand(15, 30) : rand(40, 90), sway: rand(0, 6) });
    }
  },

  // A soft round puff (white, tinted by its material), for clouds, snow and steam.
  puffTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    for (let k = 0; k < 7; k++) { // a few overlapping blobs make a lumpy cloud
      const x = 30 + Math.random() * 68, y = 44 + Math.random() * 40, r = 22 + Math.random() * 20;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.55)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    return new THREE.CanvasTexture(c);
  },

  // The floating arena: a tapered hull under the platform, thruster pods on its sides with flames pointing down,
  // and clouds drifting by far below.
  buildSky(bd, group) {
    const B = (ARENA.S + 32 + 70) / 2, steel = mat3('#5b6378', { metalness: 0.6, roughness: 0.4, ...this.surface('metal_plate', 4, 1) });
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(B * Math.SQRT2, B * 0.5, 230, 4, 1), steel);
    hull.rotation.y = Math.PI / 4;
    hull.position.y = -60 - 115;
    hull.castShadow = hull.receiveShadow = true;
    group.add(hull);
    this.backdrop.hull = hull;
    const dark = mat3('#2b2f3c', { metalness: 0.6, roughness: 0.35 });
    const pods = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]; // (not under the near wall: out of sight)
    for (const [sx, sz] of pods) {
      const pod = new THREE.Group(), x = sx * (B + 26), z = sz * (B + 26);
      pod.position.set(sx && sz ? x * 0.93 : x, -70, sx && sz ? z * 0.93 : z);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(30, 38, 110, 16), steel);
      body.castShadow = true;
      pod.add(body);
      const band = new THREE.Mesh(new THREE.TorusGeometry(36, 5, 8, 24), mat3(bd.flame, { emissive: bd.flame, emissiveIntensity: 0.6 }));
      band.rotation.x = Math.PI / 2;
      band.position.y = 30;
      pod.add(band);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(30, 42, 34, 16, 1, true), dark);
      nozzle.position.y = -72;
      pod.add(nozzle);
      const strut = box3(70, 14, 22, dark); // bolted to the platform
      strut.position.set(-sx * 40, 40, -sz * 40);
      strut.rotation.y = Math.atan2(sx, sz) + Math.PI / 2;
      pod.add(strut);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(30, 150, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: bd.flame, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      flame.rotation.x = Math.PI; // pointing down
      flame.position.y = -164;
      pod.add(flame);
      const halo = this.halo(bd.flame, 160);
      halo.position.y = -100;
      pod.add(halo);
      group.add(pod);
      this.backdrop.flames.push(flame);
      this.backdrop.pods.push({ g: pod, sx, sz, flame, halo, band });
    }
    const puff = this.puffTexture();
    for (let k = 0; k < 22; k++) {
      const cl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: puff, color: bd.cloud, transparent: true, depthWrite: false, fog: false }));
      cl.rotation.x = -Math.PI / 2;
      const s = rand(500, 900);
      cl.scale.set(s, s * 0.6, 1);
      cl.position.set(rand(-1600, 1600), rand(-700, -320), rand(-1500, 500));
      group.add(cl);
      this.backdrop.clouds.push({ o: cl, v: rand(20, 45) });
    }
  },

  // ---------- the home islands: each arena a floating piece of its bot's home ----------

  // The ground under an arena as a floating island: a gently rolling top out to a ragged edge, rock tapering away below.
  // Finished on every side, so it looks right from the match's camera and from the title's. o: { R: its radius, G: its
  // height, depth, seed, top: [surface, tint, tile], path: the same for the worn ground (round the platform, down the
  // paths and in patches), paths: [[x, z] ...] places a path leads to from the middle, rock: [surface, tint, tile], crack: glowing cracks in it (crackMat), full: no hole left under
  // the platform (one that hovers) }.
  // Gives { edge(a): how far out the rim is that way, y(x, z): the ground's height there }.
  island(group, o) {
    const TAU = Math.PI * 2, ph = o.seed || 0, G = o.G, wob = a => 1 + 0.045 * Math.sin(a * 3 + ph) + 0.035 * Math.sin(a * 5 + ph * 2.3) + 0.022 * Math.sin(a * 11 + ph * 0.7) + 0.012 * Math.sin(a * 23 + ph);
    const edge = a => o.R * wob(a), y = (x, z) => {
      const r = Math.hypot(x, z), a = Math.atan2(x, z), e = edge(a), out = clamp((Math.max(Math.abs(x), Math.abs(z)) - 480) / 220, 0, 1), k = r / e;
      return G + out * (10 * Math.sin(x * 0.011 + ph) * Math.cos(z * 0.013) + 6 * Math.sin(x * 0.027 + z * 0.021)) - 34 * Math.pow(clamp((k - 0.86) / 0.14, 0, 1), 2);
    };
    const grid = (rows, seg, at) => { // a closed skin of rows x seg points
      const P = new Float32Array(rows * (seg + 1) * 3), I = [];
      for (let i = 0; i < rows; i++) for (let j = 0; j <= seg; j++) { const p = at(i, (j % seg) / seg * TAU), k = (i * (seg + 1) + j) * 3; P[k] = p[0]; P[k + 1] = p[1]; P[k + 2] = p[2]; }
      for (let i = 0; i < rows - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
      const n = g.attributes.normal; // (the seam where it closes: one normal for both ends)
      for (let i = 0; i < rows; i++) { const a = i * (seg + 1), b = a + seg, v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
      return g;
    };
    const small = o.R < 500, seg = small ? 40 : 120, inner = small || o.full ? 0 : 0.36, rows = small ? 8 : 22;
    const top = new THREE.Mesh(grid(rows, seg, (i, a) => { const r = edge(a) * (inner + (1 - inner) * Math.pow(i / (rows - 1), 0.8)), x = Math.sin(a) * r, z = Math.cos(a) * r; return [x, small ? G - 0.12 * o.R * Math.pow(i / (rows - 1), 3) : y(x, z), z]; }), this.groundMat(o));
    top.receiveShadow = true; group.add(top);
    const D = o.depth || o.R * 0.8, RR = 12, lip = small ? 0.12 * o.R : 34;
    const rock = o.crack ? this.crackMat(o.rock, o.crack, o.crackColor, o.ash) : new THREE.MeshStandardMaterial({ color: o.rock[1], roughness: 0.95, metalness: 0, side: THREE.DoubleSide }), rs = this.surface(o.rock[0]);
    if (o.crack) rock.userData.shared = false; // (this island's own: it goes with it)
    else { rock.onBeforeCompile = sh => this.triplanar(sh, rs.map, rs.normalMap, o.rock[2]); rock.customProgramCacheKey = () => 'triplanar'; }
    const under = new THREE.Mesh(grid(RR, seg, (i, a) => {
      const k = i / (RR - 1), n = Math.sin(a * 7 + ph + k * 4) * 0.5 + Math.sin(a * 13 - ph * 2 + k * 9) * 0.3 + Math.sin(a * 4 + k * 13) * 0.4, r = edge(a) * (i ? Math.pow(1 - k, 0.62) * (0.97 + 0.07 * n) : 1);
      return [Math.sin(a) * r, G - lip - D * Math.pow(k, 1.15) * (1 + 0.1 * n * (1 - k)), Math.cos(a) * r];
    }), rock);
    group.add(under);
    return { edge, y };
  },
  // The island's ground: two photo surfaces blended by a ragged noise mask, each also sampled bigger and turned, so no
  // repeat shows however far you look (worn: round the platform, along the paths, in patches and at the rim).
  groundMat(o) {
    const A = this.surface(o.top[0]), B = this.surface(o.path[0]), m = new THREE.MeshStandardMaterial({ roughness: 0.97, metalness: 0 }), P = (o.paths || []).slice(0, 4);
    while (P.length < 4) P.push([0, 0]);
    const U = { gA: { value: A.map }, gAn: { value: A.normalMap }, gB: { value: B.map }, gBn: { value: B.normalMap }, gCa: { value: new THREE.Color(o.top[1]).multiplyScalar(o.top[3] || 1) }, gCb: { value: new THREE.Color(o.path[1]).multiplyScalar(o.path[3] || 1) },
      gT: { value: new THREE.Vector4(o.top[2], o.path[2], o.R, o.R < 500 ? 0 : 1) }, gP: { value: P.map(p => new THREE.Vector2(p[0], p[1])) } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vG, vGn, vGl;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vG = (modelMatrix * vec4(transformed, 1.0)).xyz; vGn = normalize(mat3(modelMatrix) * objectNormal); vGl = transformed;');
      sh.fragmentShader = `uniform sampler2D gA, gAn, gB, gBn; uniform vec3 gCa, gCb; uniform vec4 gT; uniform vec2 gP[4]; varying vec3 vG, vGn, vGl;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
        float gMask(vec2 p, vec2 l) {
          float n = gn(p / 95.0) * 0.55 + gn(p / 38.0 + 9.0) * 0.3 + gn(p / 13.0) * 0.15, w = smoothstep(0.62, 0.8, gn(p / 210.0 + 4.0)) * 0.55 + smoothstep(0.93, 1.0, length(l) / gT.z) * 0.5;
          if (gT.w > 0.5) { w += 1.0 - smoothstep(20.0, 135.0, max(abs(p.x), abs(p.y)) - 400.0);
            for (int i = 0; i < 4; i++) { vec2 e = gP[i]; float L = dot(e, e); if (L > 1.0) { float k = clamp(dot(p, e) / L, 0.0, 1.0); w += 1.0 - smoothstep(34.0, 92.0, length(p - e * k + vec2(sin(k * 9.0), cos(k * 7.0)) * 16.0)); } } }
          return smoothstep(0.38, 0.62, clamp(w, 0.0, 1.0) * 0.72 + (n - 0.5) * 0.75 + 0.02); }
        ` + sh.fragmentShader.replace('#include <map_fragment>', `
          vec2 gp = vG.xz, gq = mat2(0.8, 0.6, -0.6, 0.8) * gp; float gm = gMask(gp, vGl.xz), gv = smoothstep(0.3, 0.7, gn(gp / 160.0));
          vec3 ca = mix(texture2D(gA, gp / gT.x).rgb, texture2D(gA, gq / (gT.x * 1.73)).rgb, gv), cb = mix(texture2D(gB, gp / gT.y).rgb, texture2D(gB, gq / (gT.y * 1.6)).rgb, gv);
          diffuseColor.rgb *= mix(ca * gCa, cb * gCb, gm) * (0.8 + 0.4 * gn(gp / 330.0 + 2.0));`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 gt = mix(texture2D(gAn, gp / gT.x).xyz, texture2D(gBn, gp / gT.y).xyz, gm) * 2.0 - 1.0; normal = normalize((viewMatrix * vec4(normalize(vec3(vGn.x + gt.x * 0.8, vGn.y, vGn.z - gt.y * 0.8)), 0.0)).xyz); }`);
    };
    m.customProgramCacheKey = () => 'islandground'; return m;
  },
  // A sea of cloud under an island, drifting: soft puffs far below, and a few round its foot.
  cloudSea(group, bd, rnd, y0 = -900, y1 = -520, n = 26) {
    const puff = this.puffTexture();
    for (let k = 0; k < n; k++) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: puff, color: bd.cloud, transparent: true, opacity: 0.85, depthWrite: false, fog: false })), s = 800 + rnd() * 900;
      c.rotation.x = -Math.PI / 2; c.scale.set(s, s * 0.62, 1); c.position.set(-1800 + rnd() * 3600, y0 + (y1 - y0) * rnd(), -2300 + rnd() * 3300); group.add(c); this.backdrop.clouds.push({ o: c, v: 14 + rnd() * 24 });
    }
  },

  // ---------- the Clockwork Forest (stage 2): Tick's home ----------

  // An autumn wood on its island, grown round a giant cuckoo clock (tools/blender/clockwood.py): the clock tree behind the far
  // goal, its pendulum swinging, two cuckoo clocks on stumps in the back corners, cogs turning in the rim, lanterns, winding
  // keys. The clocks run; whenever somebody scores the cuckoos pop out (updateClockwood). Nothing tall in front.
  buildClockwood(bd, group) {
    const G = -60, rnd = this.seeded(1887), C = this.backdrop.clock = { hands: [], pends: [], birds: [], gears: [], glows: [], joy: 0, call: -9, t: null };
    this.sky.color.set('#fff0d4'); this.sky.groundColor.set('#7a5c3a'); this.sun.color.set('#ffdfae');
    Object.assign(this.scene.fog, { near: 2300, far: 5200 }); this.cloudSea(group, bd, rnd);
    const tree = [0, -775], houses = [[-655, -545], [655, -545]];
    const I = this.island(group, { R: 1010, G, depth: 760, seed: 2.1, top: ['leafy_grass', '#a9cf6c', 300, 1.2], path: ['forest_leaves_02', '#ffb27a', 230, 1.25], rock: ['rock_face_03', '#c4a888', 260], paths: [tree, ...houses] });
    if (!this.models.clockwood) return;
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), taken = [], clear = (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r), rot = () => rnd() * Math.PI * 2;
    const put = (n, x, z, s, a = rot(), y = I.y(x, z)) => { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), new THREE.Vector3(s, s, s))); taken.push([x, z, 60 * s]); };
    const own = (n, x, y, z, s = 1, a = 0) => { const o = this.modelPiece('clockwood', n); o.position.set(x, y, z); o.rotation.y = a; o.scale.multiplyScalar(s); group.add(o); return o; };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) taken.push([sx * ARENA.S / 2, sz * ARENA.S / 2, 215]); // (the corner pillars' roots)
    // the clock tree
    const T = own('CkClockTree', ...[tree[0], I.y(...tree) - 4, tree[1]]); taken.push([...tree, 250]);
    this.clockHands(C, T, 0, 2.89, 1.52, 0.6); this.clockBird(C, T, 0, 4.18, 1.3, 1.25);
    { const p = this.modelPiece('clockwood', 'CkPend'); p.scale.setScalar(0.98); p.position.set(0, 1.98, 1.62); T.add(p); C.pends.push({ o: p, w: 2.1, a: 0.24 }); }
    // the cuckoo clocks in the back corners, turned to the arena
    houses.forEach(([x, z], k) => { const h = own('CkHouse', x, I.y(x, z), z, 1.18, Math.atan2(-x, -z) * 0.72); taken.push([x, z, 130]); this.clockHands(C, h, 0, 0.91, 0.385, 0.33, k ? 2.3 : 0.7); this.clockBird(C, h, 0, 1.6, 0.22, 0.62, 0.25 + 0.25 * k); });
    // cogs turning in the island's rim, and a heap of old ones, winding keys, lanterns
    for (const [a, s, w] of [[-1.72, 1.5, 0.22], [1.66, 1.7, -0.2], [-0.62, 1.35, 0.25], [0.5, 1.5, -0.22], [2.45, 1.3, 0.2]]) { const e = I.edge(a) * 0.985, g = own('CkGear', Math.sin(a) * e, G - 88, Math.cos(a) * e, s, a); C.gears.push({ o: g, w: w / s, k: a }); }
    for (const [x, z, s, a] of [[-770, -120, 1.15, 0.9], [420, -735, 1.0, -0.4]]) { put('CkCogs', x, z, s, a); taken.push([x, z, 120]); }
    for (const [x, z, a] of [[745, -215, -0.8], [-700, 330, 0.6]]) { put('CkKey', x, z, 1, a); taken.push([x, z, 70]); }
    for (const [x, z, a] of [[-300, -610, 0.2], [300, -610, Math.PI - 0.2], [-585, 40, 0.4], [585, 60, Math.PI - 0.4]]) { put('CkLamp', x, z, 0.92, a); const l = this.halo('#ffc060', 170), k = 0.92; l.position.set(x + Math.cos(a) * 50 * k + Math.sin(a) * 16 * k, I.y(x, z) + 132 * k, z - Math.sin(a) * 50 * k + Math.cos(a) * 16 * k); group.add(l); C.glows.push(l); taken.push([x, z, 60]); }
    // the trees: well apart, tallest behind; at the sides only out near the rim; none in front
    for (const [x, z, n, s] of [[-420, -830, 'CkTreeB', 1.0], [430, -870, 'CkTreeA', 1.0], [-850, -340, 'CkTreeA', 1.0], [860, -400, 'CkTreeB', 0.95], [-880, 90, 'CkTreeC', 1.0], [885, 40, 'CkTreeA', 0.9], [-640, -745, 'CkTreeC', 1.05], [690, -730, 'CkTreeC', 1.05], [-800, 420, 'CkTreeB', 0.6], [815, 400, 'CkTreeC', 0.65]]) { put(n, x, z, s); taken.push([x, z, 95 * s]); }
    // the undergrowth, in the gaps
    const scatter = (n, r, list, a, b) => { for (let j = 0, k = 0; j < n * 12 && k < n; j++) { const q = rot(), e = I.edge(q) * 0.93, d = 500 + (e - 500) * Math.sqrt(rnd()), x = Math.sin(q) * d, z = Math.cos(q) * d, s = a + rnd() * (b - a); if (Math.max(Math.abs(x), Math.abs(z)) < 480 || !clear(x, z, r * s)) continue; put(list[Math.floor(rnd() * list.length)], x, z, s); k++; } };
    scatter(14, 60, ['CkBush', 'CkBush', 'CkRock'], 0.9, 1.5); scatter(32, 42, ['CkFern', 'CkFern', 'CkFern', 'CkShrooms'], 0.85, 1.3);
    // turf spilling over the rim, roots hanging under it
    for (let k = 0; k < 44; k++) { const a = (k + rnd() * 0.6) / 44 * Math.PI * 2, e = I.edge(a); put('CkTuft', Math.sin(a) * e * 0.985, Math.cos(a) * e * 0.985, 0.8 + rnd() * 0.55, a, G - 26); }
    for (let k = 0; k < 16; k++) { const a = (k + rnd() * 0.7) / 16 * Math.PI * 2, e = I.edge(a) * (0.93 - rnd() * 0.05); put('CkRoots', Math.sin(a) * e, Math.cos(a) * e, 1 + rnd() * 0.7, a, G - 60 - rnd() * 40); }
    this.instanceProps('clockwood', inst, group);
    // islets drifting further off, each with a tree or a clock
    for (const [x, y, z, r, n, s] of [[-1500, -230, -1050, 210, 'CkTreeA', 1.1], [1560, -120, -1250, 240, 'CkTreeB', 1.15], [-1290, -400, 200, 140, 'CkTreeC', 0.8], [-760, 60, -2050, 260, 'CkTreeB', 1.3]]) {
      const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); this.island(g, { R: r, G: 0, depth: r * 1.2, seed: x, top: ['leafy_grass', '#a9cf6c', 300, 1.2], path: ['forest_leaves_02', '#ffb27a', 230, 1.25], rock: ['rock_face_03', '#c4a888', 200] });
      const o = this.modelPiece('clockwood', n); o.scale.multiplyScalar(s); o.rotation.y = x; o.position.y = -3; g.add(o); C.gears.push({ islet: g, y, k: x });
    }
  },
  // A clock's two hands, on a face turned to the front (o: the piece it's on, in the model's metres; off: its own time).
  clockHands(C, o, x, y, z, r, off = 0) {
    const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.x = Math.PI / 2; o.add(f);
    const [m, h] = ['CkHandM', 'CkHandH'].map(n => { const q = this.modelPiece('clockwood', n); q.scale.setScalar(r); f.add(q); return q; });
    m.position.y = 0.02; C.hands.push({ m, h, off });
  },
  clockBird(C, o, x, y, z, s, late = 0) { const b = this.modelPiece('clockwood', 'CkBird'); b.scale.setScalar(s); b.position.set(x, y, z - 0.5 * s); o.add(b); C.birds.push({ o: b, z: z - 0.5 * s, y, s, late, k: 0, v: 0 }); },
  updateClockwood(m, C) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05); C.t = t;
    for (const h of C.hands.concat(this.clockTops || [])) { const a = t * 0.105 + h.off * 1.7; h.m.rotation.y = Math.PI - (a + 0.012 * Math.sin(t * Math.PI * 2)); h.h.rotation.y = Math.PI - (a / 12 + h.off + 4.4); }
    for (const p of C.pends) p.o.rotation.z = p.a * Math.sin(t * p.w);
    for (const g of C.gears) if (g.o) g.o.rotation.z = t * g.w; else g.islet.position.y = g.y + 14 * Math.sin(t * 0.35 + g.k);
    C.glows.forEach((l, k) => { l.material.opacity = 0.62 + 0.1 * Math.sin(t * 2.3 + k * 2) + 0.05 * Math.sin(t * 9 + k); });
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); if (joy > C.joy + 0.3 && t - C.call > 2.6) C.call = t; C.joy = joy;
    for (const b of C.birds) { // out with a spring and two bows, then back in
      const u = t - C.call - b.late, want = u > 0 && u < 1.9 ? 1 : 0; for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); b.v = (b.v + (want - b.k) * 190 * s) * Math.max(0, 1 - 11 * s); b.k += b.v * s; }
      b.o.visible = b.k > 0.02; b.o.position.z = b.z + b.k * 0.62 * b.s; b.o.rotation.x = want ? 0.42 * Math.max(0, Math.sin(u * 7)) : 0;
    }
  },

  // ---------- the jungle (Jungle Ruins): on the ground, not in the sky ----------

  // A repeatable random sequence (the same jungle every match).
  seeded(seed) {
    return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  },

  // A canvas texture drawn once per kind and kept (each call gets its own texture object, so its own repeat).
  canvasTex(kind, w, h, draw, rx = 1, ry = 1) {
    const cache = this.texCanvases = this.texCanvases || {};
    if (!cache[kind]) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h, this.seeded(w * 7 + h + kind.length * 131));
      cache[kind] = c;
    }
    const t = new THREE.CanvasTexture(cache[kind]);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 4;
    return t;
  },

  // A cut stump's top: growth rings.
  ringTexture() {
    return this.canvasTex('rings', 256, 256, (g, w, h, rnd) => {
      g.fillStyle = '#b48a5a'; g.fillRect(0, 0, w, h);
      for (let r = 6; r < 128; r += 5 + rnd() * 5) {
        g.strokeStyle = `rgba(90,55,25,${0.25 + rnd() * 0.3})`; g.lineWidth = 1 + rnd() * 2;
        g.beginPath(); g.ellipse(128 + (rnd() - 0.5) * 3, 128, r, r * 0.97, 0, 0, Math.PI * 2); g.stroke();
      }
      g.strokeStyle = 'rgba(60,35,15,0.6)'; g.lineWidth = 3; // a drying crack
      g.beginPath(); g.moveTo(128, 128); g.lineTo(170, 100); g.lineTo(230, 90); g.stroke();
      const gr = g.createRadialGradient(128, 128, 100, 128, 128, 128);
      gr.addColorStop(0, 'rgba(70,45,20,0)'); gr.addColorStop(1, 'rgba(70,45,20,0.8)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
  },

  // The temple platform stands in a clearing: a wide lower step under it, the jungle floor with ferns and bushes,
  // a ring of big trees (none in front, where they'd hide the near goal), a few broken columns, fireflies.
  // Static pieces put down many times (the dock's edge modules): merged into one mesh per material under parent, so
  // the 30-odd copies cost a handful of draw calls instead of a hundred or more. They must never move on their own
  // (they still move with parent). The merged geometry is this match's own; the materials stay shared.
  mergeStatic(parent, pieces) {
    for (const o of pieces) parent.add(o);
    parent.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert(), byMat = new Map();
    for (const o of pieces) {
      o.traverse(n => {
        if (!n.isMesh || !n.visible) return;
        const g = floatGeometry(n.geometry).applyMatrix4(inv.clone().multiply(n.matrixWorld));
        if (!byMat.has(n.material)) byMat.set(n.material, []);
        byMat.get(n.material).push(g);
      });
      parent.remove(o);
    }
    for (const [mt, geos] of byMat) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mt);
      for (const g of geos) g.dispose();
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.shared = true; mesh.userData.ownGeo = true; // (see dispose: its geometry goes, shared materials stay)
      parent.add(mesh);
    }
  },

  // Props put down many times (inst: name -> list of placement matrices, in game units on the ground) drawn
  // instanced: one InstancedMesh per prop part, sharing the model's geometry and materials.
  instanceProps(key, inst, group) {
    for (const [name, all] of Object.entries(inst)) {
      const src = this.models[key].getObjectByName(name);
      src.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(src.matrixWorld).invert(), S = new THREE.Matrix4().makeScale(100, 100, 100);
      let list = all;
      if (this.cinematic) { // the title's camera: the copies standing in its way are left out (see cineBlocks)
        const b = new THREE.Box3().setFromObject(src), sz = b.getSize(new THREE.Vector3()), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
        list = all.filter(m => {
          m.decompose(p, q, sc);
          const k = sc.x * 100; // (the model's metres to game units, times its scale)
          return !this.cineBlocks(p.x, p.z, Math.hypot(sz.x, sz.z) / 2 * k, p.y + sz.y * k);
        });
        if (!list.length) continue;
      }
      src.traverse(n => {
        if (!n.isMesh) return;
        const rel = inv.clone().multiply(n.matrixWorld), im = new THREE.InstancedMesh(n.geometry, n.material, list.length);
        list.forEach((m, k) => im.setMatrixAt(k, m.clone().multiply(S).multiply(rel)));
        im.frustumCulled = false; // (its bounds are the one model's, not the spread-out copies')
        im.receiveShadow = true;
        im.userData.shared = true; // (the model's geometry: kept, see dispose)
        group.add(im);
      });
    }
  },

  // ---------- Summit Rescue (stage 3): Patch's home ----------

  // A mountain rescue station on its peak above the clouds (tools/blender/rescue.py): the station behind the far goal, its
  // beacon turning; the landing pad with the rescue copter in one back corner, the snowcat ambulance in the other; a cable
  // car running off to the next peak; snowy firs, first-aid crates, a snowman medic. Whenever somebody scores it's an alarm: the
  // beacon races, red light sweeps, every lamp blinks and the copter lifts off for a look (updateRescue). Nothing tall in front.
  buildRescue(bd, group) {
    const G = -60, rnd = this.seeded(911), C = this.backdrop.rescue = { cabins: [], islets: [], reds: [], warm: [], joy: 0, call: -9, t: null, spin: 0, beam: 0, up: 0, v: 0, alarm: 0 };
    this.sky.color.set('#e4f0ff'); this.sky.groundColor.set('#8c9cc0'); this.sun.color.set('#ffe6cc');
    Object.assign(this.scene.fog, { near: 2400, far: 5600 }); this.cloudSea(group, bd, rnd);
    const top = ['snow_02', '#f2f7ff', 340, 1.12], path = ['rock_face_03', '#a8b4c8', 250, 1.05], rock = ['rock_face_03', '#a4aec2', 280], home = [0, -770], padAt = [-655, -560], catAt = [655, -520];
    const I = this.island(group, { R: 1010, G, depth: 980, seed: 4.4, top, path, rock, paths: [home, padAt, catAt] });
    if (!this.models.rescue) return;
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), taken = [], clear = (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r), rot = () => rnd() * Math.PI * 2;
    const put = (n, x, z, s, a = rot(), y = I.y(x, z)) => { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), new THREE.Vector3(s, s, s))); taken.push([x, z, 60 * s]); };
    const own = (n, x, y, z, s = 1, a = 0, to = group) => { const o = this.modelPiece('rescue', n); o.position.set(x, y, z); o.rotation.y = a; o.scale.multiplyScalar(s); to.add(o); return o; };
    const lamp = (col, size, x, y, z, list, to = group) => { const l = this.halo(col, size); l.position.set(x, y, z); to.add(l); list.push(l); return l; };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) taken.push([sx * ARENA.S / 2, sz * ARENA.S / 2, 215]);
    // the station (its beacon's glow and two sweeping beams), the pad and the copter, the snowcat
    const k = 1.18, sy = I.y(...home) - 2, S = own('RsStation', home[0], sy, home[1], k); taken.push([...home, 330]);
    const bx = home[0] + 175 * k, by = sy + 388 * k, bz = home[1] - 45 * k; C.beacon = lamp('#ff4048', 300, bx, by, bz, C.reds);
    C.sweep = new THREE.Group(); C.sweep.position.set(bx, by, bz); group.add(C.sweep);
    const cone = new THREE.ConeGeometry(95, 620, 20, 1, true); cone.translate(0, -310, 0); cone.rotateZ(Math.PI / 2);
    { const a = new Float32Array(cone.attributes.position.count * 3), p = cone.attributes.position; for (let i = 0; i < p.count; i++) { const q = Math.max(0, 1 - Math.abs(p.getX(i)) / 620); a[i * 3] = q; a[i * 3 + 1] = 0.16 * q; a[i * 3 + 2] = 0.2 * q; } cone.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    C.beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (const s of [0, Math.PI]) { const b = new THREE.Mesh(cone, C.beamMat); b.rotation.y = s; C.sweep.add(b); }
    for (const x of [-195, 45]) lamp('#ffc068', 190, x * k, sy + 86 * k, home[1] + 125 * k, C.warm); lamp('#5ff0e0', 260, -75 * k, sy + 232 * k, home[1] + 128 * k, C.warm);
    const py = I.y(...padAt); own('RsPad', padAt[0], py, padAt[1], 1.05, 0.62); taken.push([...padAt, 190]);
    C.copter = own('RsCopter', padAt[0], py + 47, padAt[1], 1.22, 0.85); C.cy = py + 47; C.rotor = own('RsRotor', 0, 1.02, 0, 0.01, 0, C.copter); lamp('#ff4048', 90, 0, 0.95, -0.3, C.reds, C.copter).scale.setScalar(0.7);
    own('RsCat', catAt[0], I.y(...catAt), catAt[1], 1.3, -0.72); taken.push([...catAt, 160]);
    for (const s of [-1, 1]) lamp('#ff4048', 130, catAt[0] + Math.cos(-0.72) * s * 33 - Math.sin(0.72) * 34, I.y(...catAt) + 180, catAt[1] + Math.sin(0.72) * s * 33 + Math.cos(0.72) * 34, C.reds);
    // the cable car: from behind the station over two pylons to the next peak
    const isl = (x, y, z, r, seed) => { const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); this.island(g, { R: r, G: 0, depth: r * 1.35, seed, top, path, rock: [rock[0], rock[1], 220] }); C.islets.push({ g, y, k: seed, still: false }); return g; };
    const far = isl(1720, 150, -1500, 260, 3.3); C.islets[0].still = true; own('RsPeak', -60, -6, -40, 1.15, 0.6, far); own('RsPylon', 60, -8, 130, 0.95, -0.9, far); own('RsFirA', 175, -8, -30, 0.7, 0, far);
    const P = [[470, I.y(470, -800) + 5, -800, 1.05], [1780, 150 - 8, -1370, 0.95]]; own('RsPylon', P[0][0], P[0][1], P[0][2], P[0][3], -0.42); taken.push([470, -800, 90]);
    const A = new THREE.Vector3(P[0][0], P[0][1] + 330 * P[0][3], P[0][2]), B2 = new THREE.Vector3(P[1][0], P[1][1] + 330 * P[1][3], P[1][2]), dir = B2.clone().sub(A), sideV = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(54), wire = mat3('#2c3644', { roughness: 0.6, metalness: 0.4 });
    for (const s of [-1, 1]) {
      const a = A.clone().addScaledVector(sideV, s), b = B2.clone().addScaledVector(sideV, s), mid = a.clone().lerp(b, 0.5); mid.y -= 90; const cv = new THREE.QuadraticBezierCurve3(a, mid, b);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 24, 2.6, 5), wire)); const c = own('RsCabin', 0, 0, 0, 0.95, Math.atan2(dir.x, dir.z)); C.cabins.push({ o: c, cv, s, u: s > 0 ? 0.2 : 0.7 });
    }
    // the rest of the yard
    for (const [n, x, z, s, a] of [['RsSnowman', 640, 175, 1.05, -1.05], ['RsKit', -665, -205, 1.15, 0.7], ['RsKit', 385, -640, 0.9, -0.2], ['RsCrystal', -720, 210, 1.15, 0.3], ['RsCrystal', 760, -190, 1.0, 2], ['RsCrystal', -790, 215, 1.0, 1]]) { put(n, x, z, s, a); taken.push([x, z, 85]); }
    for (const [x, z] of [[-300, -600], [330, -560], [-560, 60], [570, 20], [-545, 330], [560, 370]]) { put('RsPole', x, z, 0.95, 0); lamp('#5ff0e0', 90, x, I.y(x, z) + 131, z, C.warm); taken.push([x, z, 40]); }
    for (const [x, z, n, s] of [[-450, -870, 'RsFirB', 0.85], [-860, -330, 'RsFirB', 0.95], [-910, -455, 'RsFirA', 0.75], [850, -350, 'RsFirB', 1.0], [640, -760, 'RsFirA', 0.95], [-890, 60, 'RsFirA', 0.8], [895, 20, 'RsFirA', 0.9], [-815, 370, 'RsFirA', 0.62], [830, 380, 'RsFirB', 0.5], [-560, -870, 'RsFirA', 0.8]]) { put(n, x, z, s); taken.push([x, z, 100 * s]); }
    const scatter = (n, r, list, a, b) => { for (let j = 0, q = 0; j < n * 12 && q < n; j++) { const w = rot(), e = I.edge(w) * 0.92, d = 500 + (e - 500) * Math.sqrt(rnd()), x = Math.sin(w) * d, z = Math.cos(w) * d, s = a + rnd() * (b - a); if (Math.max(Math.abs(x), Math.abs(z)) < 490 || !clear(x, z, r * s)) continue; put(list[Math.floor(rnd() * list.length)], x, z, s); q++; } };
    scatter(16, 75, ['RsRocks', 'RsRocks', 'RsDrift'], 0.7, 1.35);
    for (let j = 0; j < 40; j++) { const a = (j + rnd() * 0.6) / 40 * Math.PI * 2, e = I.edge(a); put('RsLip', Math.sin(a) * e * 0.985, Math.cos(a) * e * 0.985, 0.85 + rnd() * 0.55, a, G - 30); }
    this.instanceProps('rescue', inst, group);
    for (const [x, y, z, r, q, s] of [[-1560, -160, -1150, 250, 5.1, 1.2], [-1290, -420, 220, 140, 7.7, 0], [420, 40, -2350, 330, 9.2, 1.6]]) { const g = isl(x, y, z, r, q); if (s) own('RsPeak', 0, -8, -20, s, q, g); own('RsFirA', r * 0.72, -8, r * 0.52, 0.65, 0, g); }
  },
  updateRescue(m, C) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05), ease = k => Math.min(1, dt * k); C.t = t;
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); if (joy > C.joy + 0.3 && t - C.call > 3) C.call = t; C.joy = joy;
    const u = t - C.call, on = u < 2.8; C.alarm += ((on ? 1 : 0) - C.alarm) * ease(on ? 10 : 2.5); const al = C.alarm, blink = 0.5 + 0.5 * Math.sin(t * 15);
    if (C.sweep) { C.beam += dt * (0.8 + 5.5 * al); C.sweep.rotation.y = C.beam; C.beamMat.opacity = 0.16 + 0.34 * al; }
    C.reds.forEach((l, k) => { l.material.opacity = (k ? 0.12 : 0.45) + al * (k % 2 ? blink : 1 - blink) * 0.85 + 0.12 * Math.sin(t * 2 + k) * (1 - al); }); C.warm.forEach((l, k) => { l.material.opacity = 0.5 + 0.08 * Math.sin(t * 1.7 + k * 1.9); });
    const mint = this.jungleMats && this.jungleMats.RsMint; if (mint) mint.emissiveIntensity = 1.1 + 0.5 * Math.sin(t * 2.2) + al * 2.2 * blink;
    if (C.copter) { // up on a spring while the alarm's on, leaning as it goes, then gently down
      const want = u < 2.6 ? 95 : 0; C.v = (C.v + (want - C.up) * (want ? 9 : 5) * dt) * Math.max(0, 1 - (want ? 3.4 : 3.8) * dt); C.up = Math.max(0, C.up + C.v * dt); const air = clamp(C.up / 40, 0, 1);
      C.spin += dt * (2 + 30 * Math.max(al, air)); C.rotor.rotation.y = C.spin; C.copter.position.y = C.cy + C.up + air * 5 * Math.sin(t * 3.1); C.copter.rotation.set(0.1 * air * Math.sin(t * 1.6), 0.85 + air * 0.5 * Math.sin(t * 1.1), 0.09 * air * Math.sin(t * 2.1), 'YXZ');
    }
    for (const c of C.cabins) { c.u = (c.u + dt * 0.028) % 1; const w = c.s > 0 ? c.u : 1 - c.u; c.cv.getPoint(0.04 + 0.92 * w, c.o.position); c.o.rotation.z = 0.05 * Math.sin(t * 1.3 + c.s); }
    for (const i of C.islets) if (!i.still) i.g.position.y = i.y + 14 * Math.sin(t * 0.33 + i.k);
  },

  // ---------- the Bomb Foundry (stage 4): Boomer's home ----------

  // Lava for shaders: a slow swirl from white-hot through orange to dark crust. lavaCol(p, k): k: how much crust (0-1).
  LAVA_GLSL: `uniform float lvT, lvGlow;
    float lvh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float lvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(lvh(i), lvh(i + vec2(1, 0)), f.x), mix(lvh(i + vec2(0, 1)), lvh(i + vec2(1, 1)), f.x), f.y); }
    vec3 lavaCol(vec2 p, float k) {
      vec2 w = vec2(lvn(p * 0.8 + vec2(lvT * 0.10, 3.0)), lvn(p * 0.8 + vec2(9.0, -lvT * 0.08))) + 0.5 * vec2(lvn(p * 2.1 - lvT * 0.07), lvn(p * 2.1 + 17.0)); vec2 q = p + 1.9 * w;
      float n = lvn(q) * 0.52 + lvn(q * 2.3 + 5.0) * 0.28 + lvn(q * 5.1 + 11.0) * 0.14 + lvn(q * 11.0) * 0.06, h = n + 0.5 - k + lvGlow * 0.06; // (h: how hot)
      vec3 c = mix(vec3(0.10, 0.045, 0.05), vec3(0.42, 0.07, 0.03), smoothstep(0.33, 0.42, h)); c = mix(c, vec3(0.93, 0.22, 0.03), smoothstep(0.40, 0.48, h));
      c = mix(c, vec3(1.0, 0.46, 0.08), smoothstep(0.48, 0.60, h)); return mix(c, vec3(1.0, 0.80, 0.38), smoothstep(0.62, 0.78, h)); }
    `,
  lavaU() { return this.lavaUniforms || (this.lavaUniforms = { lvT: { value: 0 }, lvGlow: { value: 0 } }); },
  // Still lava (the crucibles, the crater), in the world's plan so every pool differs; flow: a stream's (lavaStream).
  lavaMat(flow = false) {
    const key = flow ? 'lavaFlow' : 'lavaPool'; if (this[key]) return this[key];
    const m = this[key] = new THREE.MeshBasicMaterial({ fog: false, transparent: flow, side: THREE.DoubleSide }); m.name = 'FdLava'; m.userData.shared = true;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.lavaU());
      sh.vertexShader = (flow ? 'attribute vec3 lav; varying vec3 vLav;\n' : 'varying vec3 vLav;\n') + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + (flow ? 'vLav = lav;' : `vec4 lp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
        #endif
        vLav = (modelMatrix * lp).xyz;`));
      sh.fragmentShader = this.LAVA_GLSL + 'varying vec3 vLav;\n' + sh.fragmentShader.replace('#include <map_fragment>', flow ? `
          float s = abs(vLav.x), down = vLav.z, L = vLav.y; // (lav: across -1..1, how far along, how far down the fall 0..1)
          vec2 fp = vec2(vLav.x * 1.25, (L - lvT * 46.0) / mix(46.0, 120.0, step(0.001, down)));
          float streak = lvn(vec2(vLav.x * 7.0, (L - lvT * 190.0) / 150.0));
          vec3 c = mix(lavaCol(fp, 0.38 + 0.42 * smoothstep(0.45, 0.95, s)), mix(vec3(0.95, 0.27, 0.04), vec3(1.0, 0.78, 0.3), streak), smoothstep(0.0, 0.07, down));
          float edge = s + (lvn(vec2(vLav.x * 3.0, L / 24.0)) - 0.5) * 0.35;
          diffuseColor.rgb = c * (1.0 - 0.45 * down); diffuseColor.a = (1.0 - smoothstep(0.78, 0.95, edge)) * (1.0 - smoothstep(0.35, 1.0, down + (streak - 0.5) * 0.35));`
        : 'diffuseColor.rgb = lavaCol(vLav.xz / 62.0, 0.47);');
    };
    m.customProgramCacheKey = () => key; return m;
  },
  // Volcanic rock: a photo surface, ash settled on whatever faces up, and thin cracks with the glow showing through.
  // glow, ash: their colours (the foundry's fire and ash unless told).
  crackMat([tex, tint, tile, gain = 1], amount = 1, glow = '#ff5c0f', ash = '#807373') {
    const s = this.surface(tex), U = this.lavaU(), m = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }); m.color.multiplyScalar(gain);
    m.onBeforeCompile = sh => {
      this.triplanar(sh, s.map, s.normalMap, tile); Object.assign(sh.uniforms, U, { ckA: { value: amount }, ckC: { value: new THREE.Color(glow) }, ckD: { value: new THREE.Color(ash) } });
      sh.fragmentShader = `uniform float lvT, lvGlow, ckA; uniform vec3 ckC, ckD;
        float ckh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float ckn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(ckh(i), ckh(i + vec3(1, 0, 0)), f.x), mix(ckh(i + vec3(0, 1, 0)), ckh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(ckh(i + vec3(0, 0, 1)), ckh(i + vec3(1, 0, 1)), f.x), mix(ckh(i + vec3(0, 1, 1)), ckh(i + vec3(1)), f.x), f.y), f.z); }
        ` + sh.fragmentShader.replace('#include <emissivemap_fragment>', `
          { float up = triW.y; vec3 q = vTriPos / 64.0; float n1 = ckn(q), n2 = ckn(q * 3.1 + 5.0), r = abs(n1 + (n2 - 0.5) * 0.34 - 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, ckD * (0.7 + 0.5 * n2), smoothstep(0.72, 0.98, up + (n2 - 0.5) * 0.4) * 0.6);
            float where_ = smoothstep(0.5, 0.68, ckn(vTriPos / 230.0 + 3.0)) * (1.0 - smoothstep(0.55, 0.85, up)) * ckA, pulse = 0.8 + 0.25 * sin(lvT * 1.3 + vTriPos.x * 0.01) + lvGlow;
            totalEmissiveRadiance += (ckC * smoothstep(0.03, 0.008, r) + ckC * ckC * 0.5 * smoothstep(0.1, 0.0, r)) * where_ * pulse; }`);
    };
    m.customProgramCacheKey = () => 'crackrock'; m.userData.shared = true; return m;
  },
  // A lava stream across an island's top and off its edge. pts: [x, z] from its source, the last at the rim; w: its width.
  lavaStream(group, I, pts, w, drop = 760) {
    const cv = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z))), N = 44, F = 14, [lx, lz] = pts[pts.length - 1], a = Math.atan2(lx, lz), e = I.edge(a), dx = Math.sin(a), dz = Math.cos(a), C = [];
    for (let i = 0; i <= N; i++) { const p = cv.getPoint(i / N), t = cv.getTangent(i / N); C.push([p.x, I.y(p.x, p.z), p.z, t.x, t.z, 0]); }
    const y0 = I.y(lx, lz); for (let i = 1; i <= F; i++) { const k = i / F, o = e * (1.0 + 0.045 * Math.min(1, k * 5)) ; C.push([dx * o, y0 - drop * k * k * 0.35 - drop * k * 0.65 + 6, dz * o, dx, dz, k]); }
    const P = [], V = [], X = []; let L = 0;
    C.forEach(([x, y, z, tx, tz, k], i) => {
      if (i) L += Math.hypot(x - C[i - 1][0], y - C[i - 1][1], z - C[i - 1][2]); const q = Math.hypot(tx, tz) || 1, sx = tz / q, sz = -tx / q, ww = w / 2 * (1 + 0.16 * Math.sin(L * 0.017 + pts[0][0])) * (1 - 0.25 * k);
      for (let j = 0; j < 5; j++) { const u = (j - 2) / 2, up = k ? 0 : [-7, 7, 9, 7, -7][j], out = k ? (1 - u * u) * 12 : 0; P.push(x + sx * u * ww + dx * out, y + up, z + sz * u * ww + dz * out); V.push(u, L, k); }
      if (i) for (let j = 0; j < 4; j++) { const b = i * 5 + j, c = b - 5; X.push(c, b, c + 1, b, b + 1, c + 1); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('lav', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(X);
    const o = new THREE.Mesh(g, this.lavaMat(true)); o.userData.shared = o.userData.ownGeo = o.userData.low = true; o.renderOrder = 1; group.add(o); return a;
  },

  // A foundry built into a smoking volcano, on its island of black rock (tools/blender/foundry.py): the furnace, a giant riveted
  // bomb sitting in the crater behind the far goal; a crane swinging a wrecking ball in one back corner, the bomb line in the
  // other (a belt of red-hot shells, a press stamping them into bombs); two lava streams running off the rim. Whenever somebody
  // scores, fire roars out of the furnace's flue, every fuse and lamp flares and the lava glows up (updateFoundry).
  buildFoundry(bd, group) {
    const G = -60, rnd = this.seeded(4242), C = this.backdrop.foundry = { islets: [], lamps: [], fuses: [], fire: [], joy: 0, call: -9, t: null, heat: 0 };
    this.sky.color.set('#ffdcc8'); this.sky.groundColor.set('#a8502c'); this.sun.color.set('#ffd2a6'); this.backdrop.smoke = [];
    Object.assign(this.scene.fog, { near: 2300, far: 5600 }); this.cloudSea(group, bd, rnd);
    const top = ['rock_face_03', '#7a6c70', 330, 1.0], path = ['snow_02', '#94827c', 260, 0.9], rock = ['rock_face_03', '#6a5c62', 270], home = [0, -775], craneAt = [-660, -545], beltAt = [655, -535];
    const I = this.island(group, { R: 1010, G, depth: 900, seed: 6.2, top, path, rock, crack: 1, paths: [home, craneAt, beltAt] });
    if (!this.models.foundry) return;
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), taken = [], clear = (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r), rot = () => rnd() * Math.PI * 2;
    const put = (n, x, z, s, a = rot(), y = I.y(x, z)) => { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), new THREE.Vector3(s, s, s))); taken.push([x, z, 60 * s]); };
    const own = (n, x, y, z, s = 1, a = 0, to = group) => { const o = this.modelPiece('foundry', n); o.position.set(x, y, z); o.rotation.y = a; o.scale.multiplyScalar(s); to.add(o); return o; };
    const lamp = (col, size, x, y, z, list) => { const l = this.halo(col, size); l.position.set(x, y, z); group.add(l); if (list) list.push(l); return l; };
    const smoke = (x, y, z, size, color, rise, n, spread) => { for (let k = 0; k < n; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloMap(), color, transparent: true, depthWrite: false, opacity: 0 })); group.add(s); this.backdrop.smoke.push({ s, x, y, z, size: size * 1.7, rise, spread, ph: k / n, sway: rnd() * 6 }); } };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) taken.push([sx * ARENA.S / 2, sz * ARENA.S / 2, 215]);
    // the furnace in its crater, the glow of its door, its burning fuse, smoke behind it
    const k = 1.12, fy = I.y(...home) - 4; own('FdFurnace', home[0], fy, home[1], k); taken.push([...home, 340]);
    C.door = lamp('#ff8a30', 420, home[0], fy + 200 * k, home[1] + 235 * k); C.tip = [home[0] + 88 * k, fy + 477 * k, home[1] + 15 * k]; C.fuses.push(lamp('#ffd080', 200, ...C.tip));
    C.light = new THREE.PointLight('#ff7a2a', 1.4, 760, 1.6); C.light.position.set(home[0], fy + 210, home[1] + 330); group.add(C.light);
    smoke(home[0] - 40, fy + 250, home[1] - 170, 200, '#7c666a', 760, 12, 110);
    { const tex = this.haloMap(); for (let j = 0; j < 42; j++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#ff9a3a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.visible = false; group.add(s); C.fire.push({ s, ph: (j % 14) / 14, a: rot(), r: 0.4 + rnd() * 0.6, at: j < 14 ? [...C.tip, 300] : [home[0] + (j < 28 ? -1 : 1) * 205 * k, fy + 40, home[1] + 60, 330] }); } } // (the blast: out of its flue and up both sides of the crater)
    // two lava streams from the crater, round the sides and off the rim
    const mouths = [];
    for (const [pts, a] of [[[[-250, -640], [-385, -625], [-505, -430], [-660, -290], [-775, -90], [-770, 190]], -1.0], [[[250, -640], [385, -640], [500, -400], [640, -255], [760, -40], [780, 200]], 1.0]]) { const e = I.edge(a); pts.push([Math.sin(a) * e * 0.99, Math.cos(a) * e * 0.99]); mouths.push(this.lavaStream(group, I, pts, 92)); for (let j = 0; j < pts.length - 1; j++) for (const f of [0, 0.25, 0.5, 0.75, 1]) taken.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f, 62]); }
    // the crane, its arm and its ball
    const cy = I.y(...craneAt), ck = 1.08; own('FdCrane', craneAt[0], cy, craneAt[1], ck, 0.3); C.jib = own('FdJib', craneAt[0], cy + 336 * ck, craneAt[1], ck); C.ball = own('FdBall', 0, 0.12, 2.55, 0.01, 0, C.jib); taken.push([...craneAt, 150]);
    // the bomb line
    const by = I.y(...beltAt) + 4, ba = -0.72, B = C.belt = own('FdBelt', beltAt[0], by, beltAt[1], 1.02, ba); C.hammer = own('FdHammer', 0, 1.5, 0, 0.01, 0, B); C.shells = [0, 1, 2, 3, 4].map(() => ({ hot: own('FdHot', 0, 0, 0, 0.01, 0, B), cold: own('FdBomb', 0, 0, 0, 0.01, 0, B) }));
    const onBelt = (x, y, z) => { const v = new THREE.Vector3(x, y, z).multiplyScalar(102).applyAxisAngle(Y, ba); return [beltAt[0] + v.x, by + v.y, beltAt[1] + v.z]; };
    C.stamp = lamp('#ffb050', 200, ...onBelt(0, 0.95, 0.5)); C.oven = lamp('#ff8a30', 150, ...onBelt(-1.8, 1.0, 0.2)); smoke(...onBelt(-2.45, 2.55, -0.15), 52, '#8a7478', 280, 8, 30);
    for (const x of [-2.2, -1.1, 0, 1.1, 2.4]) { const q = onBelt(x, 0, 0); taken.push([q[0], q[2], 95]); }
    // the yard: chimneys, powder barrels, piles of bombs, dynamite, a cart of lava, fire baskets
    for (const [x, z, s] of [[-395, -880, 1.05], [410, -905, 0.9], [-815, -590, 0.95]]) { put('FdStack', x, z, s); taken.push([x, z, 70]); const y = I.y(x, z); lamp('#ff8a30', 90, x, y + 285 * s, z, C.lamps); smoke(x, y + 290 * s, z, 62, '#8a7478', 330, 9, 36); }
    const fuse = (x, z, s, a, h, r) => C.fuses.push(lamp('#ffd080', 60, x + Math.cos(a) * r * s, I.y(x, z) + h * s, z - Math.sin(a) * r * s));
    for (const [x, z, s, a] of [[-625, 325, 1.0, 0.4], [-705, 275, 0.9, 2.2], [650, 335, 1.0, 1.2], [335, -645, 0.85, 0.2], [935, -265, 1.0, 2.4]]) { put('FdBarrel', x, z, s, a); fuse(x, z, s, a, 106, 23); }
    for (const [n, x, z, s, a, r] of [['FdPile', -640, 40, 1.0, 0.5, 95], ['FdPile', 905, -110, 0.85, 1.2, 80], ['FdTnt', 600, 215, 1.0, -0.5, 65], ['FdCart', -560, 620, 1.0, 0.75, 110], ['FdTnt', -440, -650, 0.8, 0.4, 55]]) { put(n, x, z, s, a); taken.push([x, z, r]); }
    for (const [x, z] of [[-300, -560], [300, -560], [-545, -110], [560, 40], [-545, 470], [560, 480]]) if (clear(x, z, 0)) { put('FdLamp', x, z, 0.95, 0); lamp('#ff9a3c', 170, x, I.y(x, z) + 128, z, C.lamps); }
    for (const [x, z, s] of [[-560, -850, 1.15], [560, -905, 1.05], [-905, -205, 0.8]]) { put('FdCrag', x, z, s); taken.push([x, z, 90 * s]); }
    for (let j = 0, q = 0; j < 260 && q < 20; j++) { const w = rot(), e = I.edge(w) * 0.92, d = 500 + (e - 500) * Math.sqrt(rnd()), x = Math.sin(w) * d, z = Math.cos(w) * d, s = 0.6 + rnd() * 0.75; if (Math.max(Math.abs(x), Math.abs(z)) < 490 || !clear(x, z, 72 * s)) continue; put('FdRocks', x, z, s); q++; }
    // broken basalt round the rim (open where the lava runs off), fangs of rock under it
    for (let j = 0; j < 40; j++) { const a = (j + rnd() * 0.5) / 40 * Math.PI * 2, e = I.edge(a); if (mouths.some(q => Math.abs(Math.atan2(Math.sin(a - q), Math.cos(a - q))) < 0.125)) continue; put('FdLip', Math.sin(a) * e * 0.98, Math.cos(a) * e * 0.98, 0.85 + rnd() * 0.4, a, G - 30); }
    for (let j = 0; j < 16; j++) { const a = (j + rnd() * 0.7) / 16 * Math.PI * 2, e = I.edge(a) * (0.86 - rnd() * 0.12); put('FdRoot', Math.sin(a) * e, Math.cos(a) * e, 1.1 + rnd() * 0.7, a, G - 170 - rnd() * 90); }
    this.instanceProps('foundry', inst, group);
    // smaller volcanoes on islets further off, smoking
    for (const [x, y, z, r, s] of [[-1560, -190, -1100, 250, 1.15], [1650, -60, -1380, 280, 1.35], [-1290, -430, 230, 140, 0], [-520, 40, -2300, 320, 1.6]]) {
      const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); this.island(g, { R: r, G: 0, depth: r * 1.3, seed: x * 0.01, top, path, rock: [rock[0], rock[1], 210], crack: 1 }); C.islets.push({ g, y, k: x });
      if (s) { own('FdPeak', 0, -8, -10, s, x, g); smoke(x, y + 300 * s, z, 120 * s, '#7c666a', 560, 9, 70); } else own('FdCrag', 0, -10, 0, 0.9, 1, g);
    }
  },
  updateFoundry(m, C) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05), U = this.lavaU(); C.t = t;
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); if (joy > C.joy + 0.3 && t - C.call > 3) C.call = t; C.joy = joy;
    const u = t - C.call, on = u < 1.7; C.heat += ((on ? 1 : 0) - C.heat) * Math.min(1, dt * (on ? 14 : 2)); const h = C.heat; U.lvT.value = t; U.lvGlow.value = h;
    if (C.door) {
      const fl = 0.5 + 0.06 * Math.sin(t * 9) + 0.05 * Math.sin(t * 21); C.door.material.opacity = fl + 0.45 * h; C.door.scale.setScalar(420 * (1 + 0.55 * h)); C.light.intensity = 1.2 + 0.2 * Math.sin(t * 9) + 3 * h;
      C.lamps.forEach((l, k) => { const f = 0.6 + 0.1 * Math.sin(t * 11 + k * 2.1) + 0.08 * Math.sin(t * 23 + k); l.material.opacity = Math.min(1, f + 0.4 * h); }); C.fuses.forEach((l, k) => { const s = l.userData.s || (l.userData.s = l.scale.x); l.material.opacity = 0.75 + 0.25 * Math.sin(t * 31 + k * 4); l.scale.setScalar(s * (0.85 + 0.2 * Math.sin(t * 27 + k * 3) + h * (k ? 1.6 : 0.9))); });
      for (const f of C.fire) { // fire roaring out of the flue: up fast, swelling, yellow to red
        const e = u - f.ph * 1.5, q = e / 0.95; f.s.visible = q > 0 && q < 1; if (!f.s.visible) continue; const w = 22 + 62 * q, [fx, fy, fz, up] = f.at; f.s.position.set(fx + Math.cos(f.a + q * 2) * w * f.r, fy + up * (1 - (1 - q) * (1 - q)), fz + Math.sin(f.a + q * 2) * w * f.r); f.s.scale.setScalar(170 + 150 * Math.sin(q * 2.6)); f.s.material.color.setRGB(1, 0.62 - 0.5 * q, 0.16 - 0.15 * q); f.s.material.opacity = 0.95 * Math.min(1, q * 8) * (1 - q);
      }
      C.jib.rotation.y = -0.42 + 0.55 * Math.sin(t * 0.21); C.ball.rotation.set(0.09 * Math.sin(t * 1.9) + 0.22 * h * Math.sin(t * 2.4), 0, 0.13 * Math.sin(t * 1.9 + 0.6));
      // the line: a step along the belt, a stop, the press comes down on the shell in the middle
      const T = t / 1.5, n = Math.floor(T), f = T - n, go = clamp(f / 0.52, 0, 1), s = go * go * (3 - 2 * go), down = clamp((f - 0.6) / 0.07, 0, 1) * (1 - clamp((f - 0.78) / 0.17, 0, 1)); C.hammer.position.y = 1.5 - 0.27 * down * down;
      const hit = f > 0.66; C.stamp.material.opacity = f > 0.66 ? Math.max(0, 1 - (f - 0.66) / 0.2) : 0; C.oven.material.opacity = 0.55 + 0.1 * Math.sin(t * 13);
      C.shells.forEach((o, j) => { const slot = (j + n) % 5, x = slot - 1 + s, cold = x > 2.001 || (x === 2 && hit), px = -1.9 + x * 0.95, fall = Math.max(0, x - 4); for (const q of [o.hot, o.cold]) { q.position.set(px - fall * 0.3, 0.72 - fall * fall * 0.45, 0); q.rotation.z = -fall * 1.4; } o.hot.visible = !cold && x > -0.6; o.cold.visible = cold; });
    }
    for (const i of C.islets) i.g.position.y = i.y + 12 * Math.sin(t * 0.33 + i.k);
  },

  // ---------- the Sky Shipyard (stage 1): Rivet's home ----------

  // Quays afloat in the clouds round the dock (tools/blender/shipyard.py), which hovers on its own thrusters so it can sag: a
  // half-built airship on the far one, half its frame still bare, under a gantry crane carrying panels of its skin, welders at work on its bare ribs; the workshop on
  // the left quay; an engine on its test stand, plates, cable drums and a great propeller on the right. A little yard airship
  // makes its rounds behind. Whenever somebody scores, the airship blows its whistle: steam bursts from its pipe, its propellers
  // spin up, sparks shower from every weld and the lamps flare (updateShipyard).
  buildShipyard(bd, group) {
    this.buildSky(bd, group); for (const f of this.backdrop.flames.map(f => f.material).concat(this.jets.map(j => j.outer.material))) { f.blending = THREE.NormalBlending; f.color.set('#58ccff'); } // (light added to these bright clouds would vanish)
    if (!this.models.shipyard) return;
    const G = -60, rnd = this.seeded(1907), C = this.backdrop.yard = { lamps: [], welds: [], sparks: [], steam: [], props: [], bobs: [], joy: 0, call: -9, t: null, heat: 0, spin: 0 };
    this.sky.color.set('#e2edff'); this.sky.groundColor.set('#c49a78'); this.sun.color.set('#ffe2b4'); this.backdrop.smoke = [];
    Object.assign(this.scene.fog, { near: 2300, far: 5600 }); this.cloudSea(group, bd, rnd);
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), put = (n, x, z, s = 1, a = 0, y = G) => { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), new THREE.Vector3(s, s, s))); };
    const own = (n, x, y, z, s = 1, a = 0, to = group) => { const o = this.modelPiece('shipyard', n); o.position.set(x, y, z); o.rotation.y = a; o.scale.multiplyScalar(s); to.add(o); return o; };
    const plain = o => { o.traverse(n => { if (n.isMesh && n.material.onBeforeCompile && this.JUNGLE_SURFACES[n.material.name]) n.material = this.plainMat(n.material); }); return o; }; // (things that move: no world-fixed surface sliding over them)
    const lamp = (col, size, x, y, z, list) => { const l = this.halo(col, size); l.position.set(x, y, z); group.add(l); if (list) list.push(l); return l; };
    const jet = (x, z) => { const f = new THREE.Mesh(this.yardJet || (this.yardJet = new THREE.ConeGeometry(27, 190, 16, 1, true).rotateX(Math.PI).translate(0, -95, 0)), this.backdrop.jetMat || (this.backdrop.jetMat = new THREE.MeshBasicMaterial({ color: '#58ccff', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, fog: false }))); f.userData.low = true; f.position.set(x, G - 172, z); group.add(f); this.backdrop.flames.push(f); lamp('#78e6ff', 130, x, G - 180, z); };
    const quay = (n, x, z, pods) => { own(n, x, G, z).userData.low = true; for (const [a, b] of pods) jet(x + a, z + b); };
    // the far quay: the airship, its gantry
    const Q = [0, -925]; quay('SyQuayBack', ...Q, [-440, 0, 440].flatMap(x => [[x, -130], [x, 130]]));
    own('SyAirship', Q[0], G, Q[1]); for (const s of [-1, 1]) C.props.push({ o: plain(own('SyProp', Q[0] - 74, G + 86, Q[1] + s * 142, 0.55)), w: 1.2 * s, big: 1 });
    own('SyGantry', Q[0], G, Q[1]); C.trolley = plain(own('SyTrolley', 0, G, Q[1])); C.plate = plain(own('SyPlate', 0, G + 392, Q[1])); for (const s of [-1, 1]) lamp('#ffb050', 110, Q[0] + s * 500, G + 512, Q[1], C.lamps);
    C.funnel = [Q[0] - 2, G + 112, Q[1] + 95]; const puff = this.haloMap();
    const cloud = this.smokeTex || (this.smokeTex = this.puffTexture()); for (let j = 0; j < 26; j++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloud, color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, rotation: rnd() * 6.28 })); s.visible = false; group.add(s); C.steam.push({ s, ph: j / 26, a: rnd() * 6.28, r: rnd() }); }
    // welders on the bare half: a flickering blue-white point, sparks falling from it
    for (const [x, y, z] of [[-330, 205, 84], [-215, 128, 90], [-105, 252, 112], [-10, 152, 116]]) { const w = { p: [Q[0] + x, G + y, Q[1] + z], ph: rnd() * 9, l: lamp('#bfe6ff', 150, Q[0] + x, G + y, Q[1] + z) }; w.l.material.fog = false; C.welds.push(w); }
    for (let j = 0; j < 40; j++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: j % 3 ? '#ffc860' : '#fff2c8', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.visible = false; s.scale.setScalar(11 + rnd() * 9); group.add(s); C.sparks.push({ s, w: C.welds[j % 4], ph: rnd(), life: 0.5 + rnd() * 0.4, vx: (rnd() - 0.5) * 190, vz: rnd() * 130, vy: 40 + rnd() * 130 }); }
    // the left quay: the workshop, its lamp and smoke, tanks, an anchor, rivets
    const L = [-855, -60], R = [855, -60], side = [[-130, -230], [130, -230], [-130, 230], [130, 230]]; quay('SyQuaySide', ...L, side); quay('SyQuaySide', ...R, side);
    own('SyShop', L[0] - 20, G, L[1] - 165, 1.02, 0.75).userData.low = true; // (off to the side: it never hides the arena from the title's camera)
    lamp('#ffb050', 200, L[0] + 38, G + 62, L[1] - 78, C.lamps);
    { const a = 0.75, x = 97, z = -61; const cx = L[0] - 20 + x * Math.cos(a) + z * Math.sin(a), cz = L[1] - 165 - x * Math.sin(a) + z * Math.cos(a); for (let k = 0; k < 9; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: '#fff4ea', transparent: true, depthWrite: false, opacity: 0 })); group.add(s); this.backdrop.smoke.push({ s, x: cx, y: G + 312, z: cz, size: 95, rise: 340, spread: 40, ph: k / 9, sway: rnd() * 6 }); } }
    put('SyTanks', L[0] + 150, L[1] + 60, 1, 1.2); put('SyRivets', L[0] + 60, L[1] + 130, 1.05, 0.5); put('SyAnchor', L[0] - 95, L[1] + 190, 1.05, 0.6); put('SyDrum', L[0] - 130, L[1] + 40, 0.9, 1.1);
    // the right quay: the engine on its stand, a great propeller, plates, drums
    own('SyFanUnit', R[0] - 30, G, R[1] - 200, 1.15, 0.3); C.fan = plain(own('SyFan', R[0] - 30, G + 118, R[1] - 200, 1.15)); C.glow = lamp('#78e6ff', 260, R[0] - 30, G + 120, R[1] - 200);
    put('SyPlates', R[0] - 105, R[1] - 25, 1.05, 1.45); put('SyScrew', R[0] + 60, R[1] + 95, 1.0, 0.4); put('SyDrum', R[0] - 120, R[1] + 170, 1, 0.5); put('SyDrum', R[0] - 25, R[1] + 235, 0.85, 1.4); put('SyRivets', R[0] + 130, R[1] + 215, 0.95, 1.1);
    for (const [x, z, a, s] of [[L[0] + 165, L[1] - 60, 1.3, 1.1], [L[0] + 165, L[1] + 285, 1.0, 1.1], [R[0] - 165, R[1] - 90, -1.3, 1.1], [R[0] - 165, R[1] + 285, -1.0, 1.1], [-470, Q[1] + 185, 0.2, 1.1], [470, Q[1] + 185, -0.2, 1.1]]) { put('SyLampPost', x, z, s, a); lamp('#ffd890', 120, x + Math.sin(a) * 44 * s, G + 155 * s, z + Math.cos(a) * 44 * s, C.lamps); }
    this.instanceProps('shipyard', inst, group);
    // marker buoys on their balloons, bobbing in the gaps; the little airship on its rounds
    for (const [x, y, z, s] of [[-590, 30, -640, 1], [590, 10, -640, 1], [-700, -130, 470, 0.9], [735, -150, 455, 0.9], [-1180, 60, -760, 1.3], [1230, 20, -700, 1.3]]) C.bobs.push({ o: plain(own('SyBuoy', x, y, z, s, x)), y, k: x });
    C.tugs = [[1450, 300, -1750, 560, 0.075, 1.25, 0], [900, 90, -2500, 300, 0.05, 1.9, 2.6]].map(([rx, y, z, rz, w, s, ph]) => { const o = plain(own('SyTug', 0, y, z, s)), p = plain(own('SyProp', -0.95, 0.2, 0, 0.0035, 0, o)); C.props.push({ o: p, w: 9 }); return { o, rx, y, z, rz, w, ph }; });
  },
  // A model material's flat twin (its colour without the photo surface), for things that move.
  plainMat(src) {
    const P = this.plainMats = this.plainMats || {}; if (P[src.name]) return P[src.name];
    const m = P[src.name] = new THREE.MeshStandardMaterial({ name: src.name, color: src.color, roughness: src.roughness, metalness: Math.min(src.metalness, 0.3), side: THREE.DoubleSide }); m.userData.shared = true; return m;
  },
  updateShipyard(m, C) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05); C.t = t;
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); if (joy > C.joy + 0.3 && t - C.call > 3) C.call = t; C.joy = joy;
    const u = t - C.call, on = u < 1.9; C.heat += ((on ? 1 : 0) - C.heat) * Math.min(1, dt * (on ? 9 : 1.6)); const h = C.heat; C.spin += dt * (1 + 13 * h);
    for (const p of C.props) p.o.rotation.x = p.big ? C.spin * p.w : t * p.w;
    C.fan.rotation.y += dt * (6 + 6 * h); C.glow.material.opacity = 0.5 + 0.12 * Math.sin(t * 17) + 0.4 * h; C.lamps.forEach((l, k) => { l.material.opacity = Math.min(1, 0.5 + 0.05 * Math.sin(t * 2 + k * 2) + 0.5 * h); });
    // the crane: along its beam and back, stopping at each end, the plate swaying behind it
    const q = Math.sin(t * 0.22), x = 330 * Math.sign(q) * Math.min(1, Math.abs(q) * 1.25), v = Math.abs(q) < 0.8 ? Math.cos(t * 0.22) : 0; C.trolley.position.x = C.plate.position.x = x; C.sway = (C.sway || 0) + (v * 0.1 - (C.sway || 0)) * Math.min(1, dt * 2); C.plate.rotation.set(0, 0.25 * Math.sin(t * 0.5), -C.sway + 0.025 * Math.sin(t * 1.7), 'ZXY');
    for (const w of C.welds) { const cyc = (t * 0.31 + w.ph) % 1.6, lit = on || cyc < 0.75; w.on = lit; w.l.material.opacity = lit ? 0.45 + 0.55 * Math.abs(Math.sin(t * 47 + w.ph * 9) * Math.sin(t * 29 + w.ph)) : 0; }
    for (const s of C.sparks) { const f = (t / s.life + s.ph) % 1; if (f < (s.f || 0)) s.go = s.w.on; s.f = f; s.s.visible = !!s.go; if (!s.go) continue; const T = f * s.life, k = on ? 1.5 : 1; s.s.position.set(s.w.p[0] + s.vx * T * k, s.w.p[1] + s.vy * T * k - 420 * T * T, s.w.p[2] + s.vz * T * k); s.s.material.opacity = 1 - f; }
    for (const s of C.steam) { const e = u - s.ph * 1.3, f = e / 1.5; s.s.visible = f > 0 && f < 1; if (!s.s.visible) continue; const w = 12 + 90 * f; s.s.position.set(C.funnel[0] + Math.cos(s.a) * w * s.r - 60 * f, C.funnel[1] + 260 * (1 - (1 - f) * (1 - f)), C.funnel[2] + 60 * f + Math.sin(s.a) * w * s.r); s.s.scale.setScalar(110 + 270 * f); s.s.material.opacity = Math.min(1, f * 8) * Math.min(1, (1 - f) * 1.6); }
    for (const b of C.bobs) { b.o.position.y = b.y + 16 * Math.sin(t * 0.8 + b.k); b.o.rotation.z = 0.06 * Math.sin(t * 0.9 + b.k * 2); }
    for (const g of C.tugs) { const a = t * g.w + g.ph; g.o.position.set(Math.cos(a) * g.rx, g.y + 18 * Math.sin(t * 0.6 + g.ph), g.z + Math.sin(a) * g.rz); g.o.rotation.y = -Math.atan2(Math.cos(a) * g.rz, -Math.sin(a) * g.rx); }
  },

  // ---------- the Thunder Works (stage 6): Volt's home ----------

  // A tesla power station on a storm-lashed rock (tools/blender/powerplant.py), the dock hovering above it on its thrusters: the
  // great coil behind the far goal, the control room and the generator in the back corners, small coils round the yard, a
  // transformer, pylons, giant batteries and the great knife switch; glowing cables run from under the dock to each. Arcs jump
  // from coil to coil, rain falls, the clouds flash. The great coil crackles while lightning gathers over a thruster and throws
  // the bolt; whenever somebody scores the switch slams shut and every coil fires (updatePowerplant).
  buildPowerplant(bd, group) {
    this.buildSky(bd, group);
    const G = -330, rnd = this.seeded(3107), C = this.backdrop.plant = { arcs: [], glows: [], clouds: [], islets: [], joy: 0, call: -9, t: null, heat: 0, spin: 0, lever: 0, lv: 0, fl: 0, next: 2 };
    this.sky.color.set('#cfe0ff'); this.sky.groundColor.set('#46587c'); this.sun.color.set('#c8dcff');
    Object.assign(this.scene.fog, { near: 2300, far: 5400 }); this.cloudSea(group, bd, rnd, -1150, -760);
    const home = [0, -770], hallAt = [-665, -560], genAt = [665, -545], swAt = [-735, 150], batAt = [735, 170], top = ['rock_face_03', '#7f90b0', 320, 1.35], path = ['snow_02', '#7f8eaa', 260, 1.15], rock = ['rock_face_03', '#64728e', 270];
    const I = this.island(group, { R: 1010, G, depth: 820, seed: 1.3, full: true, top, path, rock, paths: [home, hallAt, genAt, swAt] });
    // storm clouds round it, lit from inside when lightning flickers in them
    const puff = this.puffTexture();
    for (let j = 0; j < 9; j++) { const a = -2.55 + j * 0.245 + rnd() * 0.1, d = 2100 + rnd() * 900, cx = Math.cos(a) * d, cz = Math.sin(a) * d, cy = -240 + rnd() * 900, P = []; for (let k = 0; k < 5; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: '#59688a', transparent: true, opacity: 0.8, depthWrite: false, fog: false, rotation: rnd() * 6.28 })), z = 620 + rnd() * 620; s.scale.set(z * 1.5, z, 1); s.position.set(cx + (rnd() - 0.5) * 760, cy + (rnd() - 0.5) * 220, cz + (rnd() - 0.5) * 200); group.add(s); P.push(s); } C.clouds.push({ P, f: 0, n: 2 + rnd() * 6 }); }
    // rain: streaks falling all round
    { const n = 420, P = new Float32Array(n * 6); C.drops = []; for (let k = 0; k < n; k++) C.drops.push([(rnd() - 0.5) * 2600, rnd() * 1500, -1500 + rnd() * 2500, 900 + rnd() * 500]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); C.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#c4dcff', transparent: true, opacity: 0.34, depthWrite: false, fog: false })); C.rain.frustumCulled = false; C.rain.userData.low = true; group.add(C.rain); }
    if (!this.models.powerplant) return;
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), taken = [[0, 0, 470]], clear = (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r), rot = () => rnd() * Math.PI * 2, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const put = (n, x, z, s, a = rot(), y = I.y(x, z)) => { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), V(s, s, s))); taken.push([x, z, 60 * s]); };
    const own = (n, x, y, z, s = 1, a = 0, to = group) => { const o = this.modelPiece('powerplant', n); o.position.set(x, y, z); o.rotation.y = a; o.scale.multiplyScalar(s); to.add(o); return o; };
    const lamp = (col, size, x, y, z, list) => { const l = this.halo(col, size); l.position.set(x, y, z); group.add(l); if (list) list.push(l); return l; };
    // the great coil, the control room, the generator, the switch
    const cy = I.y(...home), k0 = 1.0; own('PwCoil', home[0], cy, home[1], k0); taken.push([...home, 300]); C.top = V(home[0], cy + 640 * k0, home[1]); C.big = lamp('#8fe8ff', 420, home[0], cy + 660, home[1]);
    own('PwHall', hallAt[0], I.y(...hallAt), hallAt[1], 1.12, 0.62); taken.push([...hallAt, 250]); lamp('#ffc060', 260, hallAt[0] + 60, I.y(...hallAt) + 130, hallAt[1] + 170, C.glows);
    own('PwGen', genAt[0], I.y(...genAt), genAt[1], 1.12, -0.6); C.rotor = own('PwRotor', 0, 1.35, 1.24, 0.01, 0, group.children[group.children.length - 1]); taken.push([...genAt, 230]);
    own('PwSwitch', swAt[0], I.y(...swAt), swAt[1], 1.15, 0.95); C.arm = own('PwLever', 0, 0.55, 0.32, 0.01, 0, group.children[group.children.length - 1]); taken.push([...swAt, 120]); { const a = 0.95; C.jaw = V(swAt[0] + Math.sin(a) * 45, I.y(...swAt) + 205, swAt[1] + Math.cos(a) * 45); C.spark = lamp('#bff2ff', 230, C.jaw.x, C.jaw.y, C.jaw.z); }
    // small coils round the yard
    const S = [[-395, -820, 1.0], [400, -845, 1.0], [-860, -215, 0.95], [870, -185, 0.95], [-505, 560, 0.72], [560, 545, 0.72]]; C.tips = S.map(([x, z, s]) => { put('PwCoilS', x, z, s, x); taken.push([x, z, 110 * s]); const y = I.y(x, z) + 284 * s; lamp('#8fe8ff', 170 * s, x, y + 14, z, C.glows); return V(x, y, z); });
    // the grid: a transformer, pylons with their lines, batteries, crates
    put('PwTrafo', -885, 30, 1.05, 1.3); taken.push([-885, 30, 110]);
    const masts = [[-560, -905, 1.12, 0.5], [610, -870, 1.12, -0.55]]; for (const [x, z, s, a] of masts) { put('PwPylon', x, z, s, a); taken.push([x, z, 90]); lamp('#ff5040', 70, x, I.y(x, z) + 412 * s, z, C.glows); }
    for (const [dx, dz, s] of [[0, 0, 1.15], [85, -95, 1.0], [100, 55, 0.9]]) { const x = batAt[0] + dx, z = batAt[1] + dz; put('PwBattery', x, z, s, -1.1 + dx * 0.002); taken.push([x, z, 75]); lamp('#7fe8ff', 110, x - 58 * s, I.y(x, z) + 104 * s, z + 24 * s, C.glows); }
    put('PwCrates', 700, -120, 1.0, -0.6); taken.push([700, -120, 90]); put('PwCrates', -640, 380, 0.95, 0.8); taken.push([-640, 380, 90]);
    for (const [x, z] of [[-250, -560], [250, -560], [-545, -230], [560, -230], [-565, 440], [600, 330]]) { put('PwLampP', x, z, 1.1, 0); lamp('#8fe8ff', 130, x, I.y(x, z) + 147, z, C.glows); }
    // cables: from under the dock to everything that drinks from it, light running along them
    const cable = pts => { const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => V(x, I.y(x, z) + 9, z))), o = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 13, 7), this.cableMat(c.getLength())); o.userData.low = true; group.add(o); for (let q = 0; q <= 1; q += 0.12) { const p = c.getPoint(q); taken.push([p.x, p.z, 26]); } };
    for (const P of [[[-60, -200], [-90, -420], [-60, -560]], [[60, -200], [90, -420], [60, -560]], [[-200, -150], [-420, -300], [-545, -420]], [[200, -150], [430, -290], [560, -400]], [[-250, 40], [-470, 60], [-660, 120]], [[250, 60], [480, 60], [660, 150]]]) cable(P);
    for (const [x, z, s] of [[-870, -650, 1.0], [905, -480, 0.95], [-905, 330, 0.8], [890, 430, 0.7], [-160, -965, 0.9]]) if (clear(x, z, 40)) { put('PwSpire', x, z, s); taken.push([x, z, 80 * s]); }
    for (let j = 0, q = 0; j < 260 && q < 22; j++) { const w = rot(), d = I.edge(w) * (0.5 + 0.42 * Math.sqrt(rnd())), x = Math.sin(w) * d, z = Math.cos(w) * d, s = 0.6 + rnd() * 0.75; if (!clear(x, z, 72 * s)) continue; put('PwRocks', x, z, s); q++; }
    for (let j = 0; j < 40; j++) { const a = (j + rnd() * 0.5) / 40 * Math.PI * 2, e = I.edge(a); put('PwLip', Math.sin(a) * e * 0.98, Math.cos(a) * e * 0.98, 0.9 + rnd() * 0.45, a, G - 34); }
    this.instanceProps('powerplant', inst, group);
    // islets with more of the grid, the lines strung out to them
    const line = (a, b, sag = 90) => { const m = a.clone().lerp(b, 0.5); m.y -= sag; const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, m, b), 20, 2.4, 4), this.wireMat || (this.wireMat = Object.assign(mat3('#1c2434', { roughness: 0.7 }), { userData: { shared: true } }))); o.userData.low = true; group.add(o); };
    const arm = (x, y, z, s, a) => [-1, 0, 1].map(k => V(x + Math.cos(a) * 90 * s * k, y + (k ? 308 : 402) * s, z - Math.sin(a) * 90 * s * k));
    for (const [x, y, z, r, n, s, m] of [[-1520, -250, -1420, 240, 'PwPylon', 1.15, 0], [1580, -190, -1500, 260, 'PwPylon', 1.2, 1], [-1300, -640, 260, 150, 'PwSpire', 0.9], [120, 60, -2500, 330, 'PwCoilS', 2.1]]) {
      const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); this.island(g, { R: r, G: 0, depth: r * 1.3, seed: x * 0.01, top, path, rock: [rock[0], rock[1], 210] }); const a = m === 0 ? 0.7 : -0.7; own(n, 0, -8, 0, s, a, g);
      if (m != null) { const [mx, mz, ms, ma] = masts[m], A = arm(mx, I.y(mx, mz), mz, ms, ma), B = arm(x, y - 8, z, s, a); A.forEach((p, k) => line(p, B[k])); } else { C.islets.push({ g, y, k: x }); if (n === 'PwCoilS') { C.far = V(x, y + 284 * s, z); lamp('#8fe8ff', 420, x, C.far.y, z, C.glows); } }
    }
    // the arcs: one pool, thrown between the coils' tips (updatePowerplant)
    const am = this.fxMat('fx_arc', '#c8f4ff', 1); am.fog = false; for (let j = 0; j < 8; j++) C.arcs.push({ ...this.makeArc(group, V(0, 0, 0), V(1, 0, 0), 70, am), until: -1, k: 0 });
    C.striker = { ...this.makeArc(group, V(0, 0, 0), V(1, 0, 0), 120, am), until: -1 }; C.sky = { ...this.makeArc(group, V(0, 0, 0), V(1, 0, 0), 150, am), until: -1 };
  },
  // A cable's skin: dark rubber with pulses of light running along it (L: its length), faster while the coils fire.
  cableMat(L) {
    const U = this.cableU || (this.cableU = { cbT: { value: 0 }, cbH: { value: 0 } }), m = new THREE.MeshStandardMaterial({ color: '#28324a', roughness: 0.6, metalness: 0.1, defines: { USE_UV: '' } });
    m.onBeforeCompile = sh => { Object.assign(sh.uniforms, U, { cbL: { value: L } }); sh.vertexShader = 'varying vec2 vCb;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vCb = uv;');
      sh.fragmentShader = 'uniform float cbT, cbH, cbL; varying vec2 vCb;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `{ float d = vCb.x * cbL, p = fract(d / 210.0 - cbT), band = step(0.86, fract(d / 62.0)); totalEmissiveRadiance += vec3(0.25, 0.85, 1.0) * (smoothstep(0.72, 0.97, p) * (1.0 - smoothstep(0.97, 1.0, p)) * (1.2 + cbH) + 0.1); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.72, 0.2), band * 0.8); }`); };
    m.customProgramCacheKey = () => 'cable'; return m;
  },
  updatePowerplant(m, C) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05), st = m.storm; C.t = t;
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); if (joy > C.joy + 0.3 && t - C.call > 3) C.call = t; C.joy = joy;
    const u = t - C.call, on = u > 0.18 && u < 1.9, charge = st && st.strikes.find(z => z.engine != null && z.t > 0), hit = st && st.strikes.find(z => z.engine != null && z.t <= 0);
    C.heat += ((on ? 1 : charge ? 0.7 : 0) - C.heat) * Math.min(1, dt * (on || charge ? 9 : 2)); const h = C.heat;
    if (this.cableU) { this.cableU.cbH.value = h * 1.6; C.run = (C.run || 0) + dt * (0.55 + 1.7 * h); this.cableU.cbT.value = C.run; }
    if (C.rain) { const P = C.rain.geometry.attributes.position.array, w = 0.16; C.drops.forEach((d, k) => { d[1] -= d[3] * dt; if (d[1] < -500) d[1] += 1500; const i = k * 6; P[i] = d[0] + (900 - d[1]) * w; P[i + 1] = d[1]; P[i + 2] = d[2]; P[i + 3] = P[i] - 40 * w; P[i + 4] = d[1] + 40; P[i + 5] = d[2]; }); C.rain.geometry.attributes.position.needsUpdate = true; }
    const flash = st ? clamp(st.flash * 6, 0, 1) : 0; for (const c of C.clouds) { if ((c.n -= dt) <= 0) { c.n = 2.5 + Math.random() * 7; c.f = 1; } c.f = Math.max(0, c.f - dt * 2.6); const f = Math.max(flash, c.f * (0.55 + 0.45 * Math.sin(t * 60)), 0); c.P.forEach((s, k) => { const q = f * (k === 2 ? 1 : 0.55); s.material.color.setRGB(0.3 + 0.55 * q, 0.36 + 0.58 * q, 0.5 + 0.5 * q); }); }
    if (!C.rotor) return;
    C.spin += dt * (2.4 + 9 * h); C.rotor.rotation.z = C.spin; const cam = this.camera.position;
    C.glows.forEach((l, k) => { l.material.opacity = Math.min(1, 0.45 + 0.08 * Math.sin(t * 2.6 + k * 2) + 0.5 * h * (0.7 + 0.3 * Math.sin(t * 40 + k * 3))); }); C.big.material.opacity = Math.min(1, 0.5 + 0.1 * Math.sin(t * 9) + 0.5 * h); C.big.scale.setScalar(420 * (1 + 0.5 * h + 0.06 * Math.sin(t * 33) * h));
    // the switch: thrown shut on a spring, sparks at its jaws, then eased open again
    const want = u >= 0 && u < 2.1 ? 1 : 0; for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); C.lv = (C.lv + (want - C.lever) * (want ? 420 : 40) * s) * Math.max(0, 1 - (want ? 14 : 9) * s); C.lever += C.lv * s; if (C.lever > 1) { C.lever = 1; C.lv *= -0.25; } } C.arm.rotation.x = 1.25 * (1 - C.lever); C.spark.material.opacity = u > 0.05 && u < 0.6 ? (1 - u / 0.6) * (0.6 + 0.4 * Math.sin(t * 70)) : 0;
    // arcs: a lazy one now and then, a storm of them while the coils fire
    if (h > 0.3) C.next = Math.min(C.next, 0.05);
    if ((C.next -= dt) <= 0) {
      C.next = h > 0.3 ? 0.05 + Math.random() * 0.08 : 0.5 + Math.random() * 1.1; const a = C.arcs.find(a => a.until < t);
      if (a) { const T = C.tips, i = Math.floor(Math.random() * T.length), big = Math.random() < (h > 0.3 ? 0.65 : 0.4), sky = big && Math.random() < 0.3; a.A.copy(big ? C.top : T[i]); if (sky) a.B.set(C.top.x + rand(-420, 420), C.top.y + rand(120, 420), C.top.z - rand(0, 300)); else if (big) a.B.copy(T[i < 4 ? i : i % 4]); else a.B.copy(T[i]).add(this.arcV || (this.arcV = new THREE.Vector3())).add({ x: rand(-110, 110), y: rand(-70, 90), z: rand(-60, 110) }); a.w = big ? 120 : 60; a.until = t + 0.12 + Math.random() * 0.2; }
    }
    for (const a of C.arcs) { a.mesh.visible = a.until > t; if (a.mesh.visible) { a.frame(Math.floor(t * 24) % 8); a.face(cam); a.mesh.matrix.scale(this.arcS || (this.arcS = new THREE.Vector3(1, 1.6, 1))); } }
    // the great coil throws the bolt that hits a thruster
    const K = C.striker; if (hit && K.hit !== hit) { K.hit = hit; K.until = t + 0.28; K.A.copy(C.top); K.B.set(hit.x - ARENA.CX, 120, hit.y - ARENA.CY); } K.mesh.visible = K.until > t; if (K.mesh.visible) { K.frame(Math.floor(t * 26) % 8); K.face(cam); }
    // ...and the storm's own strikes on the floor come down out of the clouds
    const Z = C.sky, z = st && st.strikes.find(q => q.engine == null && q.t <= 0); if (z && Z.hit !== z) { Z.hit = z; Z.until = t + 0.3; Z.B.set(z.x - ARENA.CX, 0, z.y - ARENA.CY); Z.A.set(Z.B.x + rand(-160, 160), 760, Z.B.z - rand(60, 260)); } Z.mesh.visible = Z.until > t; if (Z.mesh.visible) { Z.frame(Math.floor(t * 26) % 8); Z.face(cam); }
    for (const i of C.islets) i.g.position.y = i.y + 14 * Math.sin(t * 0.33 + i.k);
  },

  // ---------- the cove (Rustbeard's Cove): a sandy island in a Caribbean bay ----------

  COVE_GROUNDS: [['coast_sand_01', 1 / 260, 1 / 260], ['weathered_planks', 1, 1], ['wood_planks', 1, 1]],
  // the island's shoreline: its radius at angle a. A small island, just a beach ring round the platform (wide enough
  // for its corner barrels), with two little sandy spits running out behind it (back-left for the shack, back-right
  // for palms and a cannon); open sea all round. (a: from +x toward +z, the near side; the back is -z, a = -pi/2)
  coveShore(a) {
    const lobe = (c, w, h) => h * Math.exp(-(angDiff(a, c) ** 2) / w);
    const sq = 610 / Math.pow(Math.abs(Math.cos(a)) ** 4 + Math.abs(Math.sin(a)) ** 4, 1 / 4); // (a rounded square hugging the platform)
    return sq + 30 * Math.sin(a * 3 + 1) + 18 * Math.sin(a * 7 + 2) + 10 * Math.sin(a * 13) + lobe(-2.3, 0.1, 620) + lobe(-0.8, 0.06, 420);
  },

  // The platform stands on a sandy island in a turquoise bay: shallows fading to deep blue, foam on the shore, glints
  // drifting over the water; palms, a beach shack, barrels, a treasure chest, a cannon and a rowboat on the sand; an
  // old wreck on the shoals, sea stacks and Rustbeard's galleon at anchor across the bay, little palm islets far out.
  buildCove(bd, group) {
    this.sky.color.set('#f4fbff'); this.sky.groundColor.set('#d8c8a0');
    this.sun.color.set('#fff4dc');
    this.scene.fog.near = 3000; this.scene.fog.far = 8000;
    this.camera.far = 8500; this.camera.updateProjectionMatrix();
    const G = -60, rnd = this.seeded(5151), full = ARENA.S + 32, F = 6000;
    // the sea: one big texture (the shallows round the island's shape, the deep beyond), a sheen of glints on top
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(F * 2, F * 2), mat3('#ffffff', { map: this.seaTexture(F), roughness: 0.25, metalness: 0.1,
      envMap: this.metalEnv(), envMapIntensity: 0.4 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = G - 6;
    sea.receiveShadow = true;
    group.add(sea);
    const glints = this.canvasTex('glints', 512, 512, (g, w, h, r) => {
      g.clearRect(0, 0, w, h);
      for (let k = 0; k < 260; k++) { // little bright wave crests
        const x = r() * w, y = r() * h, l = 6 + r() * 22;
        g.strokeStyle = `rgba(255,255,255,${0.25 + r() * 0.5})`; g.lineWidth = 1 + r() * 1.5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 3, x + l, y); g.stroke();
      }
    }, 18, 18);
    const sheen = new THREE.Mesh(new THREE.PlaneGeometry(F * 2, F * 2), new THREE.MeshBasicMaterial({ map: glints, transparent: true, opacity: 0.4,
      depthWrite: false, blending: THREE.AdditiveBlending }));
    sheen.rotation.x = -Math.PI / 2;
    sheen.position.y = G - 4;
    sheen.renderOrder = 1;
    group.add(sheen);
    this.backdrop.glints = glints;
    // the island: sand (a darker wet band round its edge) a little above the water
    const shape = n => {
      const s = new THREE.Shape();
      for (let k = 0; k <= n; k++) {
        const a = k / n * Math.PI * 2, r = this.coveShore(a); // (the shape's y is the world's -z once laid flat)
        k ? s.lineTo(Math.cos(a) * r, -Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, -Math.sin(a) * r);
      }
      return s;
    };
    const island = new THREE.Mesh(new THREE.ShapeGeometry(shape(160), 2), mat3('#f4e2bc', { roughness: 1, metalness: 0, side: THREE.DoubleSide, // (mirrored: its faces wind the other way)
      ...this.surface('coast_sand_01', 1 / 260, 1 / 260) }));
    island.rotation.x = -Math.PI / 2;
    island.position.y = G - 0.5;
    island.receiveShadow = true;
    group.add(island);
    const wet = shape(160), inner = new THREE.Path(); // (a band just inside the shore)
    for (let k = 0; k <= 160; k++) {
      const a = -k / 160 * Math.PI * 2, r = this.coveShore(a) - 60;
      k ? inner.lineTo(Math.cos(a) * r, -Math.sin(a) * r) : inner.moveTo(Math.cos(a) * r, -Math.sin(a) * r);
    }
    wet.holes.push(inner);
    const band = new THREE.Mesh(new THREE.ShapeGeometry(wet, 2), new THREE.MeshBasicMaterial({ color: '#7a6040', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    band.rotation.x = -Math.PI / 2;
    band.position.y = G;
    band.renderOrder = 1;
    group.add(band);
    // the platform's foot: a planked deck stepping down to the sand
    const step = box3(full + 190, 26, full + 190, mat3('#c8a888', { roughness: 0.9, metalness: 0, ...this.surface('weathered_planks', 1, 1) }));
    step.position.y = G + 13;
    worldUV(step, 140); // (tiles by real size: not squashed down its short sides)
    group.add(step);
    this.coveProps(group, G, rnd);
  },

  // The bay: deep blue far out, shading through blue-green to turquoise shallows round the island (and the shoals
  // under the wreck), sandy bottom showing through near the shore, a white line of foam at the water's edge.
  // size: half the sea's width (the texture spans 2 x size, centred on the platform).
  seaTexture(size) {
    return this.canvasTex('sea', 1024, 1024, (g, w, h, rnd) => {
      const k = w / (size * 2), img = g.createImageData(w, h), d = img.data;
      const deep = [10, 70, 140], mid = [18, 140, 190], shallow = [70, 215, 210], sand = [200, 225, 190];
      // (the shoreline from a table of angles: worked out for each of the million pixels it froze the VS screen)
      const N = 4096, shore = new Float32Array(N + 2), half = N / 2; for (let n = 0; n < N + 2; n++) shore[n] = this.coveShore((n - half) / half * Math.PI);
      const sinX = Float32Array.from({ length: w }, (_, x) => Math.sin((x / k - size) * 0.004));
      for (let y = 0; y < h; y++) for (let x = 0, wz = y / k - size, sinY = Math.sin(wz * 0.005); x < w; x++) {
        const wx = x / k - size, f = (Math.atan2(wz, wx) / Math.PI + 1) * half, n = Math.floor(f), dist = Math.sqrt(wx * wx + wz * wz) - (shore[n] + (shore[n + 1] - shore[n]) * (f - n));
        const shoal = Math.sqrt((wx + 1700) ** 2 + (wz + 900) ** 2) - 420; // (the wreck's shoal)
        const e = Math.min(dist, shoal + 260) + 60 * sinX[x] * sinY;
        const [A, B, t] = e < 60 ? [sand, shallow, Math.max(0, e) / 60] : e < 450 ? [shallow, mid, (e - 60) / 390] : [mid, deep, Math.min(1, (e - 450) / 1600)];
        const i = (y * w + x) * 4;
        d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t; d[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      for (let n = 0; n < 900; n++) { // ripples: soft light and dark streaks across the water
        const x = rnd() * w, y = rnd() * h, l = 8 + rnd() * 30;
        g.strokeStyle = rnd() < 0.5 ? `rgba(255,255,255,${0.05 + rnd() * 0.08})` : `rgba(0,30,60,${0.05 + rnd() * 0.06})`;
        g.lineWidth = 1 + rnd() * 2;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 2, x + l, y); g.stroke();
      }
      g.lineJoin = 'round';
      for (const [off, lw, a] of [[18, 10, 0.35], [8, 5, 0.75], [40, 3, 0.25]]) { // the foam lines along the shore
        g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = lw;
        g.beginPath();
        for (let n = 0; n <= 240; n++) {
          const an = n / 240 * Math.PI * 2, r = (this.coveShore(an) + off + 6 * Math.sin(an * 37)) * k;
          n ? g.lineTo(w / 2 + Math.cos(an) * r, h / 2 + Math.sin(an) * r) : g.moveTo(w / 2 + Math.cos(an) * r, h / 2 + Math.sin(an) * r);
        }
        g.stroke();
      }
    });
  },

  // The cove dressed with the Blender props (tools/blender/cove.py; the palms are the jungle's), each claiming its
  // patch of ground; nothing tall in front, where it would hide the near goal.
  coveProps(group, G, rnd) {
    const inst = { cove: {}, jungle: {} }, Y = new THREE.Vector3(0, 1, 0);
    const put = (key, name, x, z, s, rot = rnd() * Math.PI * 2, y = G) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, rot), new THREE.Vector3(s, s, s));
      (inst[key][name] = inst[key][name] || []).push(m);
    };
    const own = (key, name, x, z, s, rot = rnd() * Math.PI * 2, y = G) => {
      const o = this.modelPiece(key, name);
      if (!o) return null; // (its model isn't in, on a very slow line: the scene is rebuilt once it is)
      o.position.set(x, y, z); o.rotation.y = rot; o.scale.multiplyScalar(s);
      group.add(o);
      return o;
    };
    const taken = [], clear = (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r);
    const claim = (x, z, r) => { if (!clear(x, z, r)) return false; taken.push([x, z, r]); return true; };
    const front = (x, z) => z > 230 && Math.abs(x) < 1000;
    const onSand = (x, z, m = 120) => Math.hypot(x, z) < this.coveShore(Math.atan2(z, x)) - m;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) taken.push([sx * ARENA.S / 2, sz * ARENA.S / 2, 280]); // (the pillars)
    taken.push([0, 0, 560]); // (the platform)
    const face = (x, z) => Math.atan2(-x, -z);
    // Rustbeard's galleon at anchor across the bay, broadside on; the wreck on its shoal; sea stacks
    put('cove', 'CShip', 1150, -3300, 0.85, 0.35, G + 60);
    taken.push([1150, -3300, 900]);
    own('cove', 'CWreck', -1700, -900, 1.4, 0.9, G - 10);
    taken.push([-1700, -900, 500]);
    for (const [x, z, s, n] of [[-2600, -2300, 1.6, 'CRock'], [2400, -2000, 1.3, 'CRock2'], [-3600, -800, 1.1, 'CRock2'], [3300, -900, 1.5, 'CRock'], [1500, -3800, 1.8, 'CRock'], [-1300, -3600, 1.2, 'CRock2']])
      if (claim(x, z, 260 * s)) put('cove', n, x, z, s, undefined, G - 20);
    // little palm islets on the horizon
    for (const [x, z, n] of [[-4200, -3600, 3], [4400, -3300, 4], [-300, -5200, 5], [5200, -800, 2]]) {
      const islet = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat3('#efd9a8', { roughness: 1, metalness: 0, ...this.surface('coast_sand_01', 1 / 260, 1 / 260) }));
      islet.scale.set(180 + n * 60, 26, 140 + n * 40); islet.position.set(x, G - 8, z);
      group.add(islet);
      for (let j = 0; j < n; j++) put('jungle', 'JPalm', x + (rnd() - 0.5) * n * 60, z + (rnd() - 0.5) * n * 40, 0.9 + rnd() * 0.4);
    }
    // on the island: the beach shack out on the back-left spit, a cannon on the back-right one, a chest and barrels
    // tucked by the platform's back corners; his rowboat afloat off the right shore
    const at = (a, f) => [Math.cos(a) * this.coveShore(a) * f, Math.sin(a) * this.coveShore(a) * f];
    for (const [name, [x, z], s, r] of [['CHut', at(-2.42, 0.88), 1.0, 170], ['CCannon', at(-0.7, 0.9), 1.0, 90],
      ['CBarrels', at(-2.12, 0.8), 0.85, 85], ['CChest', at(-0.95, 0.82), 0.8, 75]])
      if (onSand(x, z, 40) && claim(x, z, r)) put('cove', name, x, z, s, name === 'CCannon' ? face(x, z) + Math.PI : face(x, z) + rnd() * 0.6 - 0.3);
    if (claim(1000, 120, 200)) put('cove', 'CBoat', 1000, 120, 1.0, 0.4, G - 12); // (afloat: a little lower, in the water)
    // palms: clumps on the two spits and a few at the platform's back corners, leaning out over the water
    const palm = (x, z, s) => {
      if (!onSand(x, z, 50) || front(x, z) || !claim(x, z, 70 * s)) return;
      const rr = Math.hypot(x, z), lean = Math.atan2(x, z) - Math.PI / 2; // (the trunk curves toward +x in the model: turned to lean outward)
      const o = own('jungle', 'JPalm', x, z, s, -lean); if (o) this.backdrop.trees.push({ o, a: Math.atan2(x, z), r: rr });
    };
    for (let j = 0; j < 60; j++) {
      const a = [-2.1, -2.3, -2.55, -0.62, -0.85, -1.0][Math.floor(rnd() * 6)] + (rnd() - 0.5) * 0.3, sh = this.coveShore(a);
      const rr = 690 + rnd() * Math.max(0, sh - 740), s = 0.85 + rnd() * 0.4;
      palm(Math.cos(a) * rr, Math.sin(a) * rr, s);
    }
    for (const key of ['cove', 'jungle']) this.instanceProps(key, inst[key], group);
  },

  // ---------- the Gold Vault (Nugget's lair) ----------

  // Rustbeard's hidden treasure cave (the Gold Vault, Nugget's lair): the arena stands on the wet sand floor of a sea
  // cave. Rugged rock walls lean in round it; behind Nugget's wall the cave gate, a rock arch with an iron portcullis
  // and the winch that works it; in the back-left the sea mouth, daylight and a lagoon with Rustbeard's rowboat; torches
  // flicker everywhere and his loot lies about: heaps of coins, chests, gold bars, rum barrels, his flag
  // (tools/blender/vault.py).
  buildVault(bd, group) {
    this.sky.color.set('#ffe0b0'); this.sky.groundColor.set('#4a3018'); this.sky.intensity = 0.8;
    this.sun.color.set('#ffd8a0'); this.sun.intensity = 0.85;
    this.scene.fog.color.set('#1c130c'); this.scene.fog.near = 1500; this.scene.fog.far = 4200;
    this.camera.far = 6000; this.camera.updateProjectionMatrix();
    const G = -60, rnd = this.seeded(7777), S = ARENA.S;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), mat3('#6e5e4c', { roughness: 0.95, metalness: 0, ...this.surface('coast_sand_01', 34, 34) }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = G - 2; floor.receiveShadow = true;
    group.add(floor);
    // the lagoon: sea water come in through the mouth, dark green-blue, glinting (the mouth's daylight on it)
    const LX = -1080, LZ = -560;
    const lagoon = new THREE.Mesh(new THREE.CircleGeometry(1, 40), mat3('#1d5a62', { roughness: 0.15, metalness: 0.2, envMap: this.metalEnv(), envMapIntensity: 0.5 }));
    lagoon.rotation.x = -Math.PI / 2; lagoon.scale.set(420, 300, 1); lagoon.rotation.z = 0.5; lagoon.position.set(LX, G + 1, LZ);
    group.add(lagoon);
    const glints = this.canvasTex('glints', 512, 512, (g, w, h, r) => {
      g.clearRect(0, 0, w, h);
      for (let k = 0; k < 260; k++) {
        const x = r() * w, y = r() * h, l = 6 + r() * 22;
        g.strokeStyle = `rgba(255,255,255,${0.25 + r() * 0.5})`; g.lineWidth = 1 + r() * 1.5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 3, x + l, y); g.stroke();
      }
    }, 3, 3);
    const sheen = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ map: glints, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    sheen.rotation.copy(lagoon.rotation); sheen.scale.copy(lagoon.scale); sheen.position.set(LX, G + 2, LZ); sheen.renderOrder = 1;
    group.add(sheen);
    this.backdrop.glints = glints;
    const shore = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 40), new THREE.MeshBasicMaterial({ color: '#2a1c10', transparent: true, opacity: 0.45, depthWrite: false }));
    shore.rotation.copy(lagoon.rotation); shore.scale.copy(lagoon.scale); shore.position.set(LX, G + 1.5, LZ);
    group.add(shore);
    if (!this.models.vault) return;
    const put = (name, x, z, s = 1, ry = 0, y = G) => {
      const o = this.modelPiece('vault', name);
      if (!o) return null;
      o.position.set(x, y, z); o.rotation.y = ry; o.scale.multiplyScalar(s);
      group.add(o);
      return o;
    };
    const face = (x, z) => Math.atan2(-x, -z); // (a prop's front, +z, turned toward the middle)
    const fires = this.backdrop.torches = [];
    const fire = (x, y, z, size) => { const h = this.halo('#ffb050', size); h.position.set(x, y, z); h.material.opacity = 0.8; group.add(h); fires.push({ h, size }); };
    // the walls: round the back and down both sides on an oval, leaning in over the floor; the sea mouth in the back-left
    const RX = 1500, RZ = 1000, n = 11;
    for (let k = 0; k < n; k++) {
      const a = Math.PI - 0.6 + (Math.PI + 1.2) * k / (n - 1), x = Math.cos(a) * RX, z = Math.sin(a) * RZ;
      if (k === 3) { // the mouth: daylight beyond it, the lagoon running out through it
        put('GMouth', x, z, 0.85, face(x, z));
        const out = new THREE.Vector3(x, 0, z).normalize();
        const sea = this.canvasTex('cavesea', 256, 256, (g, w, h) => {
          const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
          sky.addColorStop(0, '#7fc8f0'); sky.addColorStop(1, '#e8f6ff');
          g.fillStyle = sky; g.fillRect(0, 0, w, h * 0.62);
          const water = g.createLinearGradient(0, h * 0.62, 0, h);
          water.addColorStop(0, '#2a8ab8'); water.addColorStop(1, '#1d5a62');
          g.fillStyle = water; g.fillRect(0, h * 0.62, w, h);
          g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(0, h * 0.62 - 1, w, 2);
        });
        const view = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1000), new THREE.MeshBasicMaterial({ map: sea, fog: false }));
        view.position.set(x + out.x * 500, G + 300, z + out.z * 500); view.rotation.y = face(x, z);
        group.add(view);
        const channel = new THREE.Mesh(new THREE.PlaneGeometry(520, 900), lagoon.material);
        channel.rotation.x = -Math.PI / 2; channel.rotation.z = -face(x, z); channel.position.set(x - out.x * 0, G + 1, z);
        group.add(channel);
        const shaft = new THREE.Mesh(new THREE.PlaneGeometry(520, 900), new THREE.MeshBasicMaterial({ map: this.haloMap(), color: '#cfe8ff', transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        shaft.position.set(x - out.x * 260, G + 280, z - out.z * 260); shaft.rotation.set(0.9, face(x, z), 0, 'YXZ');
        group.add(shaft);
        continue;
      }
      put(k % 2 ? 'GCaveWall' : 'GCaveWall2', x, z, 1.2, face(x, z));
    }
    // the cave gate behind Nugget's wall, its winch beside it (turned by animateVault as the gate works)
    const gz = -S / 2 - 240;
    put('GGate', 0, gz, 1);
    const winch = put('GWinch', 450, gz, 1);
    if (winch) this.caveWinch = winch;
    for (const sx of [-1, 1]) fire(sx * 275, G + 275, gz + 100, 150);
    // standing torches, and what's left of the loot: the lab has moved in (Nugget's: buildSecretLab in arenas.js)
    for (const [x, z] of [[-1150, 180], [1180, 220], [-960, -900], [1010, -930]]) {
      put('GTorch', x, z, 1.1, rnd() * 6);
      fire(x, G + 248, z, 170);
    }
    for (const [name, x, z, s] of [['GPile', 1250, -420, 1.5], ['GPile', -1250, -50, 1.3], ['GChest', 1150, 520, 1.2], ['GBars', -1300, 450, 1.3], ['GBag', -1050, 330, 1.4],
      ['GBag', 1300, 400, 1.3], ['GBarrels', -1150, 700, 1.1], ['GStal', -1320, -500, 1.3], ['GStal', 1350, -620, 1.5], ['GStal', -280, -1050, 1.1], ['GStal', 1380, 760, 1.2]])
      put(name, x, z, s, name === 'GChest' ? face(x, z) : rnd() * 6);
    put('GBoat', LX + 120, LZ + 40, 1.3, 2.2, G - 8);
    for (const [x, z] of [[LX + 120 + Math.cos(2.2) * 175, LZ + 40 - Math.sin(2.2) * 175]]) fire(x, G + 82, z, 90); // (its lantern)
    if (this.homeOf(this.match)) this.buildSecretLab(bd, group);
  },

  // The Gold Vault's working parts (match.keeper): the portcullis that slams down across Nugget's goal while the cave
  // gate is shut, the ship's-wheel of fortune in the middle (it spins and stops on the prize), and the four treasure
  // piles beside the side walls that shake before an avalanche.
  buildVaultParts(m) {
    const V = m.keeper, S = ARENA.S, root = this.root;
    this.vaultParts = null;
    if (!V || !this.models.vault) return;
    const P = this.vaultParts = { shutters: [], piles: [], wheel: { a: 0, from: 0, to: 0, spinning: false } };
    const len = S - 2 * CFG.corner, n = 5;
    for (let k = 0; k < n; k++) {
      const o = this.modelPiece('vault', 'GShutter');
      o.scale.x *= len / n / 100;
      this.placeOnSide(o, V.p.i, CFG.corner + (k + 0.5) * len / n, -10);
      root.add(o);
      P.shutters.push(o);
    }
    const jack = this.modelPiece('vault', 'GFortune');
    jack.position.set(V.jack.x - ARENA.CX, 0, V.jack.y - ARENA.CY);
    root.add(jack);
    P.jack = jack;
    const helm = this.modelPiece('vault', 'GHelm');
    jack.add(helm); helm.scale.divideScalar(100); helm.position.set(0, 0.7, -0.06); // (inside the stand: its own units)
    P.helm = helm;
    for (let k = 0; k < 4; k++) { // beside the side walls, opposite where each avalanche spills (match.updateKeeper)
      const side = k < 2 ? 1 : 3, u = k % 2 ? S * 0.68 : S * 0.32, [x, y] = toWorld(side, u, -150);
      const o = this.modelPiece('vault', 'GPile');
      o.position.set(x - ARENA.CX, 0, y - ARENA.CY); o.rotation.y = k * 1.7; o.scale.multiplyScalar(0.9);
      root.add(o);
      P.piles.push({ o, x: o.position.x, z: o.position.z });
    }
  },

  // Each frame: the portcullis drops and lifts with the gate, the winch turns while it works, the wheel of fortune
  // spins down onto its prize (wedge k sits at the top when the wheel's turned k x 45 degrees: see vault.py helm), the
  // stand shakes as it's hit, a pile about to collapse shakes, the torches flicker.
  animateVault(m) {
    const P = this.vaultParts, V = m.keeper, t = m.time;
    if (!P || !V) return;
    const D = V.door, dt = 1 / 60; // the portcullis: hangs up in the arch, rattles down a little in the warning, then drops
    if (D.state === 'shut') P.drop = Math.max(0, (P.drop === undefined ? 150 : P.drop) - 1100 * dt); // (slams)
    else if (D.state === 'warn') P.drop = 150 - 34 * (1 - D.t / KEEPER.door.warn) + Math.sin(t * 70) * 3;
    else P.drop = Math.min(150, (P.drop === undefined ? 150 : P.drop) + 260 * dt);
    for (const o of P.shutters) { o.position.y = P.drop; o.visible = P.drop < 149; }
    if (this.caveWinch) {
      const moving = V.door.state === 'warn' || V.door.state === 'opening';
      this.caveWinch.rotation.y += moving ? (V.door.state === 'warn' ? 0.09 : -0.07) : 0;
    }
    const J = V.jack, W = P.wheel, JK = KEEPER.jackpot;
    if (J.state === 'spin') {
      if (!W.spinning) { // a new spin: from where it is, round 3 turns and more, onto one of the prize's two wedges
        W.spinning = true; W.from = W.a;
        const i = Math.max(0, JK.prizes.indexOf(J.next)), q = Math.PI / 4 * i;
        W.to = W.from + Math.PI * 6 + ((q - W.from) % Math.PI + Math.PI) % Math.PI;
      }
      const f = 1 - Math.max(0, J.t) / JK.spin;
      W.a = W.from + (W.to - W.from) * (1 - Math.pow(1 - f, 3));
    } else if (W.spinning) { W.spinning = false; W.a = W.to; }
    P.helm.rotation.z = W.a;
    P.jack.position.y = J.flash > 0 ? Math.sin(t * 60) * 1.5 : 0;
    P.piles.forEach((pl, i) => {
      const s = V.aval.pile[i] > 0 ? 6 : 0;
      pl.o.position.x = pl.x + (s ? Math.sin(t * 50 + i) * s : 0);
      pl.o.position.z = pl.z + (s ? Math.cos(t * 43 + i) * s : 0);
    });
  },

  // ---------- the final boss's show (a stage with epic: true, see EPIC) ----------

  // The camera: during his entrance (Match.cine) it flies in over the castle gate, sweeps round onto him and closes in
  // on his face as he rises and roars, then settles into the play view; when he enters a new phase it pushes in on
  // him through the slow motion; when he falls it leans in to watch him go down, then backs off for the victory.
  epicCam(m, cp, cl) {
    const B = m.boss, V = (x, y, z) => ({ x, y, z }), sm = k => k * k * (3 - 2 * k);
    const mix = (a, b, k) => V(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    const kx = B.x - ARENA.CX, kz = ARENA.T - 22 - ARENA.CY;
    const v5 = this.bossParts && this.bossParts.v5, face = v5 ? { p: V(kx, 262, kz + 440), l: V(kx, 128, kz + 40) } : { p: V(kx, 330, kz + 470), l: V(kx, 250, kz + 40) };
    if (m.cine > 0) {
      const keys = v5 ? [[0, V(0, 130, 2560), V(0, 230, -900)], [1.15, V(390, 330, 330), V(0, 165, kz)], [2.0, V(180, 300, 180), V(0, 170, kz)], [2.7, face.p, face.l]] // (in through the gate, close by the time his parts fly in)
        : [[0, V(0, 950, 2800), V(0, 300, -1000)], [1.5, V(520, 420, 760), V(0, 200, kz)], [2.7, face.p, face.l]];
      const t = m.cineT;
      let i = 0;
      while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
      const [t0, p0, l0] = keys[i], [t1, p1, l1] = keys[i + 1], k = sm(clamp((t - t0) / (t1 - t0), 0, 1));
      const settle = sm(1 - clamp(m.cine / 1.1, 0, 1)); // (the last second: down into the play view)
      return { p: mix(mix(p0, p1, k), cp, settle), l: mix(mix(l0, l1, k), cl, settle) };
    }
    if (B.hp > 0 && m.slowT > 0 && m.phaseFx) {
      const k = Math.sin(Math.PI * (1 - m.slowT / EPIC.phase)) * 0.55;
      return { p: mix(cp, face.p, k), l: mix(cl, face.l, k) };
    }
    if (B.hp <= 0) {
      const d = B.dieT || 0, k = sm(clamp(d / 0.7, 0, 1)) * (1 - sm(clamp((d - 3.2) / 1.2, 0, 1))) * 0.6;
      if (k > 0) return { p: mix(cp, V(kx + 220, 460, kz + 700), k), l: mix(cl, V(kx * 0.5, 120, kz + 120), k) };
    }
    return null;
  },

  // The secret bonus stage's intro (BONUS_CINE): the camera starts high over the vault, swings down past its side
  // and closes on Nugget at his wall, then settles into the play view over the last second.
  bonusCam(m, cp, cl) {
    const V = (x, y, z) => ({ x, y, z }), sm = k => k * k * (3 - 2 * k);
    const mix = (a, b, k) => V(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    const nug = m.players.find(p => p.char.id === VAULT_STAGE.rival), [x, y] = nug ? toWorld(nug.i, nug.u, CFG.paddleInset) : [ARENA.CX, ARENA.T];
    const nx = x - ARENA.CX, nz = y - ARENA.CY;
    const keys = [[0, V(0, 1300, 1500), V(0, 0, -150)], [1.6, V(-560, 420, 260), V(nx, 60, nz)], [2.9, V(nx + 60, 190, nz + 300), V(nx, 70, nz)]];
    const t = m.cineT;
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [t0, p0, l0] = keys[i], [t1, p1, l1] = keys[i + 1], k = sm(clamp((t - t0) / (t1 - t0), 0, 1));
    const settle = sm(1 - clamp(m.cine / 1.1, 0, 1));
    return { p: mix(mix(p0, p1, k), cp, settle), l: mix(mix(l0, l1, k), cl, settle) };
  },

  // Every frame of the final boss's stage: his castle darkens into a storm phase by phase (dusk, then a violet night
  // with lightning, then blood red, lightning hitting the towers), his Crown Beam fires from his crown, and when he
  // falls his crown is knocked flying, gold sprays from his hoard, the storm clears and fireworks go up over the castle.
  epicShow(m, B, P) {
    const bd = this.backdrop && this.backdrop.bd, dt = 1 / 60, ds = m.slowT > 0 ? dt * EPIC.slow : dt;
    const E = P.epic = P.epic || { level: 0, drawn: -1, flash: 0, strikeT: 4, bolt: 0, fw: [], fwT: 0, v: new THREE.Vector3() };
    // the storm: 0 dusk, 1 violet night, 2 blood red (and clearing back to dusk once he's beaten)
    const want = B.hp > 0 ? B.phase - 1 : 0;
    E.level += clamp(want - E.level, -dt * (B.hp > 0 ? 0.6 : 0.25), dt * 0.6);
    if (Math.abs(E.level - E.drawn) > 0.004) { E.drawn = E.level; this.epicAtmosphere(E.level); }
    // lightning on the towers (and at once whenever he enters a new phase)
    if (bd && bd.towers && bd.towers.length) {
      const range = EPIC.strikes[Math.min(2, B.phase - 1)];
      if (m.phaseFx && E.phaseFx !== m.phaseFx) { E.phaseFx = m.phaseFx; E.strikeT = 0; }
      if (B.hp > 0 && range && m.countdown <= 0 && (E.strikeT -= dt) <= 0) {
        E.strikeT = rand(range[0], range[1]);
        this.epicStrike(E, pick(bd.towers));
      }
    }
    if (E.segs) {
      E.bolt = Math.max(0, E.bolt - dt);
      const on = E.bolt > 0 && (E.bolt > 0.16 || Math.random() < 0.6);
      E.segs.forEach(s => { s.visible = on; });
      E.burst.visible = on;
    }
    E.flash = Math.max(0, E.flash - dt * 3.5);
    if (this.sky) this.sky.intensity = E.hemi + E.flash * 1.6;
    // the Crown Beam, fired from the jewel on the front of his crown down to where it hits the field
    const mv = B.move, beam = B.hp > 0 && mv && mv.key === 'beam';
    if (!E.beam) {
      const core = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 1, 10), this.glow('#fff0f6'));
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 1, 14), new THREE.MeshBasicMaterial({ color: '#ff2d55', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
      const jewel = this.halo('#ff2d55', 120), hit = this.halo('#ff5d80', 220);
      [core, outer, jewel, hit].forEach(o => { o.visible = false; this.root.add(o); });
      E.beam = { core, outer, jewel, hit };
    }
    const bm = E.beam;
    bm.core.visible = bm.outer.visible = bm.hit.visible = false;
    bm.jewel.visible = !!beam && !!P.crown && P.crown.parent === P.head;
    if (bm.jewel.visible) {
      const warn = mv.t < mv.def.warn, a = mv.a != null ? mv.a : mv.a0;
      const [ox, oy] = B.beamOrigin(), L = B.beamLen(a), ex = ox + Math.cos(a) * L, ey = oy + Math.sin(a) * L;
      P.head.rotation.y = clamp(Math.atan2(ex - B.x, ey - B.bottom), -0.6, 0.6); // (he glares along it)
      P.g.updateMatrixWorld(true);
      const o = P.beamAt ? P.beamAt.getWorldPosition(E.v) : P.crown.localToWorld(E.v.set(0, -0.06, 0.6)), s = warn ? 50 + (mv.t / mv.def.warn) * 110 + Math.sin(m.time * 40) * 12 : 150;
      bm.jewel.position.copy(o); bm.jewel.scale.set(s, s, 1);
      if (!warn) {
        const end = new THREE.Vector3(ex - ARENA.CX, 3, ey - ARENA.CY);
        this.limb(bm.core, o, end); this.limb(bm.outer, o, end);
        bm.outer.scale.x = bm.outer.scale.z = 1 + Math.sin(m.time * 50) * 0.15;
        bm.core.visible = bm.outer.visible = bm.hit.visible = true;
        bm.hit.position.copy(end).setY(20);
        const hs = 200 + Math.sin(m.time * 37) * 40; bm.hit.scale.set(hs, hs, 1);
      }
    }
    // beaten: his crown is knocked off and tumbles onto the field, gold sprays from his hoard
    if (B.hp <= 0) {
      if (P.crown && !E.crownFly) {
        P.g.updateMatrixWorld(true);
        this.root.attach(P.crown);
        E.crownFly = { v: new THREE.Vector3(rand(-60, 60), 560, 190), /* (it lands near the middle of the field) */ spin: new THREE.Vector3(rand(-7, 7), rand(-3, 3), rand(-7, 7)), n: 0 };
        const glow = E.crownGlow = this.halo('#ffd700', 160);
        this.root.add(glow);
      }
      const cf = E.crownFly;
      if (cf && cf.n < 4) {
        const c = P.crown;
        cf.v.y -= 980 * ds;
        c.position.addScaledVector(cf.v, ds);
        c.rotation.x += cf.spin.x * ds; c.rotation.y += cf.spin.y * ds; c.rotation.z += cf.spin.z * ds;
        if (c.position.y < 16 && cf.v.y < 0) { // a bounce, ringing on the floor
          c.position.y = 16;
          cf.v.y *= -0.42; cf.v.x *= 0.6; cf.v.z *= 0.6; cf.spin.multiplyScalar(0.45);
          m.burst(c.position.x + ARENA.CX, c.position.z + ARENA.CY, '#ffd700', 16, 220);
          Sound.wall(500);
          if (++cf.n >= 4) c.rotation.set(0, c.rotation.y, 0); // (it comes to rest upright)
        }
      }
      // once the winner has driven out to take its bow, the crown hops up onto its head: the new king
      const wi = m.winner ? m.players.indexOf(m.winner) : -1, ws = wi >= 0 && this.sleds && this.sleds[wi], head = ws && ws.bot && ws.bot.userData.head;
      if (cf && cf.n >= 4 && head && m.victoryT >= Match.VICTORY_ARRIVE) {
        const c = P.crown;
        if (!E.crowned) {
          E.crowned = { t: 0, from: c.position.clone(), s0: c.scale.x, r0: c.rotation.y };
          m.title('ALL HAIL THE NEW KING!', '#ffd700', 4, 34, -150);
        }
        const cr = E.crowned, k = Math.min(1, (cr.t += dt) / 0.9), e = k * k * (3 - 2 * k);
        const top = head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, P.v5 ? 66 : 38, 0)); // (sitting on its head; the scrap crown is measured from its lower rim)
        c.position.copy(cr.from).lerp(top, e).add(new THREE.Vector3(0, Math.sin(Math.PI * k) * 170, 0));
        c.scale.setScalar(cr.s0 * (1 - e * (P.v5 ? 0.36 : 0.42)));
        c.rotation.set(0, cr.r0 + e * Math.PI * 4, 0);
        if (k >= 1 && !cr.on) {
          cr.on = true;
          m.burst(c.position.x + ARENA.CX, c.position.z + ARENA.CY, '#ffd700', 40, 320);
          Sound.power();
        }
      }
      if (E.crownGlow) { E.crownGlow.position.copy(P.crown.position); const g = 160 + Math.sin(m.time * 6) * 20; E.crownGlow.scale.set(g, g, 1); }
      if ((B.dieT || 0) < 2.6) m.burst(B.x + rand(-110, 110), B.front - 6, pick(['#ffd700', '#ffcc33', '#fff2a0']), 2, 360);
      // fireworks over the castle
      if (B.dieT > 1.2 && (E.fwT -= dt) <= 0) { E.fwT = rand(0.22, 0.5); this.epicFirework(E); }
    }
    for (const f of E.fw) {
      if (!f.on) continue;
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) { f.on = false; f.sprites.forEach(s => { s.visible = false; }); continue; }
      f.sprites.forEach((s, n) => {
        const v = f.v[n];
        v.y -= 110 * dt; v.multiplyScalar(0.986);
        s.position.addScaledVector(v, dt);
        s.material.opacity = Math.pow(1 - k, 1.4) * (Math.random() < 0.15 ? 0.4 : 1);
        const sc = 46 * (1 - k * 0.5); s.scale.set(sc, sc, 1);
      });
    }
  },

  // The storm's look at `level` (0 dusk, 1 violet night, 2 blood red): sky, fog, light, every fire and window.
  epicAtmosphere(level) {
    const bd = this.backdrop, i = Math.min(1, Math.floor(level)), f = level - i;
    const col = arr => new THREE.Color(arr[i]).lerp(new THREE.Color(arr[i + 1]), f), num = arr => arr[i] + (arr[i + 1] - arr[i]) * f;
    const top = col(['#2c2160', '#100a2a', '#1e0408']), bot = col(['#d88aa0', '#4e3282', '#a01828']);
    if (bd && bd.skyCanvas) {
      const g = bd.skyCanvas.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#' + top.getHexString()); grad.addColorStop(1, '#' + bot.getHexString());
      g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
      if (this.scene.background && this.scene.background.isTexture) this.scene.background.needsUpdate = true;
    }
    if (this.scene.fog) this.scene.fog.color.copy(col(['#c88aa8', '#3e2a66', '#6a1420']));
    const E = this.bossParts && this.bossParts.epic;
    if (E) E.hemi = num([0.9, 0.62, 0.6]);
    if (this.sky) this.sky.color.copy(col(['#d8ccff', '#9a8ae0', '#ffb4a8']));
    if (this.sun) { this.sun.color.copy(col(['#ffd8c0', '#b8a8ff', '#ff8a7a'])); this.sun.intensity = num([0.75, 0.5, 0.5]); }
    const fire = col(['#ffa040', '#c050ff', '#ff3030']), win = col(['#ffcf6a', '#d080ff', '#ff4040']);
    if (bd && bd.bd.sunGlow) { bd.bd.sunGlow.material.color.copy(col(['#ffb07a', '#7a50ff', '#ff3a2a'])); bd.bd.sunGlow.material.opacity = num([0.55, 0.2, 0.4]); }
    if (bd) for (const mo of bd.motes) mo.o.material.color.copy(col(['#ffd700', '#d8a0ff', '#ff5030']));
    if (bd && bd.home && bd.home.tint) bd.home.tint(level, fire, win); // (the scrap castle: castle.js)
  },

  // A lightning strike on a castle tower's roof: a jagged bolt from high above, a flash over everything, thunder.
  epicStrike(E, at) {
    const group = this.backdrop.group;
    if (!E.segs) {
      E.segs = Array.from({ length: 9 }, () => {
        const s = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 1, 6), this.glow('#f0e8ff'));
        s.material.fog = false; s.visible = false; group.add(s); return s;
      });
      E.burst = this.halo('#d8c8ff', 900); E.burst.material.fog = false; E.burst.visible = false; group.add(E.burst);
    }
    const n = E.segs.length, top = at.clone().add(new THREE.Vector3(rand(-300, 300), 2200, rand(-300, 300)));
    const pts = Array.from({ length: n + 1 }, (_, j) => j === n ? at : top.clone().lerp(at, j / n).add(new THREE.Vector3(rand(-90, 90), 0, rand(-90, 90))));
    E.segs.forEach((s, j) => this.limb(s, pts[j], pts[j + 1]));
    E.burst.position.copy(at);
    E.bolt = 0.28;
    E.flash = 1;
    Sound.play('ko', 0.35, 0.5); // (thunder: the big blast, slowed right down)
  },

  // A firework bursting in the sky over the castle: a ball of sparks in one of his (or the winner's) colors.
  epicFirework(E) {
    let f = E.fw.find(q => !q.on);
    if (!f) {
      if (E.fw.length >= 8) return;
      f = { sprites: [], v: [] };
      for (let k = 0; k < 28; k++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloMap(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
        this.backdrop.group.add(s); f.sprites.push(s); f.v.push(new THREE.Vector3());
      }
      E.fw.push(f);
    }
    // (every other one high over the castle, where the camera looks while he falls; the rest low over the arena, in
    // the play view)
    E.fwN = (E.fwN || 0) + 1;
    const high = E.fwN % 2, c = pick(['#ffd700', '#b46cff', '#ff4fa0', '#5ee8ff', '#7dff8a', '#ffffff', '#ff8a3a']);
    const at = high ? new THREE.Vector3(rand(-1300, 1300), rand(700, 1100), rand(-1500, -600)) : new THREE.Vector3(rand(-420, 420), rand(260, 420), rand(-380, 180));
    Object.assign(f, { on: true, age: 0, life: rand(1.5, 2.1) });
    f.sprites.forEach((s, k) => {
      s.visible = true; s.position.copy(at); s.material.color.set(k % 5 ? c : '#ffffff');
      const u = rand(-1, 1), a = rand(0, Math.PI * 2), r = Math.sqrt(1 - u * u), sp = rand(260, 380) * (high ? 1 : 0.55);
      f.v[k].set(r * Math.cos(a) * sp, u * sp, r * Math.sin(a) * sp);
    });
    if (Math.random() < 0.5) Sound.play('ko', 0.12, 1.7); // (a far-off pop)
  },

  // ---------- the Eclipse Temple (stage 7): Nova's home ----------

  // The stars all round, a dark planet eclipsing its sun, and on an island of black rock an ancient temple (tools/blender/
  // temple.py): behind the far goal a great broken ring gate with a portal turning in it, hooded guardians either side; an
  // orrery and the shrine of the eclipse in the back corners; columns, obelisks and paving stones afloat, crystals, cold fire;
  // scrying bowls full of the same void for corner pillars. Whenever somebody scores, or the black hole goes supernova, the
  // portal surges: the crystals flare, the orrery spins up and everything that floats lifts (updateTemple).
  buildTemple(bd, group) {
    this.sky.color.set('#c4c0f0'); this.sky.groundColor.set('#4a3c80'); this.sun.color.set('#e4dcff');
    this.scene.background = new THREE.Color('#04030c'); Object.assign(this.scene.fog, { near: 5200, far: 14000 }); this.scene.fog.color.set('#0b0820'); this.camera.far = 16000; this.camera.updateProjectionMatrix();
    const G = -60, rnd = this.seeded(5150), C = this.backdrop.temple = { floats: [], glows: [], fires: [], shards: [], rays: [], islets: [], joy: 0, call: -9, t: null, heat: 0, spin: 0, st: '' };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(12000, 64, 32), new THREE.MeshBasicMaterial({ map: this.starTexture(), side: THREE.BackSide, fog: false, depthWrite: false })); dome.renderOrder = -1; dome.rotation.y = 2.2; group.add(dome);
    // the eclipse: a black planet, its sun's crown of light round it, thin rings catching the light
    const P = new THREE.Vector3(1500, -2050, -6300), big = (col, s, o) => { const h = this.halo(col, s); h.material.fog = false; h.material.opacity = o; h.position.copy(P).add(new THREE.Vector3(0, 0, -300)); group.add(h); return h; };
    const crown = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.coronaTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); crown.scale.set(7200, 7200, 1); crown.position.copy(P).add(new THREE.Vector3(0, 0, -300)); group.add(crown); C.crown = [big('#5a30e0', 9000, 0.4), crown];
    const planet = new THREE.Mesh(new THREE.SphereGeometry(1350, 64, 40), new THREE.MeshBasicMaterial({ color: '#06040e', fog: false })); planet.position.copy(P); group.add(planet);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2200, 3500, 160, 1), new THREE.MeshBasicMaterial({ map: this.ringTexture(), color: '#a48cff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, fog: false })); ring.scale.setScalar(0.86); ring.position.copy(P); ring.rotation.set(-Math.PI / 2 + 0.5, 0.3, 0); group.add(ring);
    const home = [0, -780], orAt = [665, -545], shAt = [-665, -540], top = ['rock_face_03', '#564e7c', 330, 1.25], path = ['snow_02', '#70669e', 240, 1.05], rock = ['rock_face_03', '#4c4470', 270];
    const I = this.island(group, { R: 1010, G, depth: 900, seed: 3.7, top, path, rock, crack: 1, crackColor: '#9a5cff', ash: '#8a80b8', paths: [home, orAt, shAt] });
    if (!this.models.temple) return;
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), taken = [], clear = (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r), rot = () => rnd() * Math.PI * 2, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const put = (n, x, z, s, a = rot(), y = I.y(x, z)) => { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), V(s, s, s))); taken.push([x, z, 60 * s]); };
    const own = (n, x, y, z, s = 1, a = 0, to = group) => { const o = this.modelPiece('temple', n); o.position.set(x, y, z); o.rotation.y = a; o.scale.multiplyScalar(s); to.add(o); return o; };
    const lamp = (col, size, x, y, z, list) => { const l = this.halo(col, size); l.position.set(x, y, z); group.add(l); if (list) list.push(l); return l; };
    const seen = (n, x, z, s) => { if (!this.cinematic) return true; const q = new THREE.Box3().setFromObject(this.models.temple.getObjectByName(n)).getSize(V(0, 0, 0)); return !this.cineBlocks(x, z, Math.hypot(q.x, q.z) * 50 * s, I.y(x, z) + q.y * 100 * s); }; // (left out of the title's view, see instanceProps: no glow without its prop)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) taken.push([sx * ARENA.S / 2, sz * ARENA.S / 2, 215]);
    // the gate: its portal, the light it throws, its broken stones hanging where they came apart
    const gy = I.y(...home), k = 0.94; own('NvGate', home[0], gy, home[1], k); taken.push([...home, 310]); C.at = V(home[0], gy + 275 * k, home[1] + 5);
    C.portal = this.templeVoid(178 * k); C.portal.position.copy(C.at); group.add(C.portal); C.halo = lamp('#a070ff', 620, C.at.x, C.at.y, C.at.z + 40);
    C.light = new THREE.PointLight('#a070ff', 1.3, 800, 1.6); C.light.position.set(C.at.x, C.at.y - 40, C.at.z + 190); group.add(C.light);
    [1, 2, 3].forEach((q, j) => { const a = 2 * Math.PI * (q + 0.5) / 18, o = own('NvShard' + j, 0, 0, 0, k); C.shards.push({ o, a, r: 212 * k, k: j }); });
    for (let j = 0; j < 14; j++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloMap(), color: j % 3 ? '#a878ff' : '#6ff0e4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.visible = false; group.add(s); C.rays.push({ s, a: j / 14 * 6.283, ph: (j * 5 % 14) / 14 }); }
    for (const s of [-1, 1]) { const x = s * 385, z = -690; own('NvStatue', x, I.y(x, z), z, 0.98, -s * 0.35); taken.push([x, z, 85]); lamp('#6ff0e4', 130, x + 37 * Math.cos(s * 0.35), I.y(x, z) + 318, z + 58, C.glows); }
    // the orrery and the shrine
    const oy = I.y(...orAt); own('NvOrrery', orAt[0], oy, orAt[1], 1.08, 0); taken.push([...orAt, 180]); C.orbs = ['A', 'B', 'C'].map(q => own('NvOrb' + q, orAt[0], oy + 232, orAt[1], 1.08)); C.star = lamp('#e4d4ff', 260, orAt[0], oy + 232, orAt[1], C.glows);
    const sy = I.y(...shAt), sa = 0.72; own('NvShrine', shAt[0], sy, shAt[1], 1.08, sa); taken.push([...shAt, 200]); const pool = C.pool = this.templeVoid(103 * 1.08); pool.rotation.x = -Math.PI / 2; pool.position.set(shAt[0] + Math.sin(sa) * 146, sy + 14, shAt[1] + Math.cos(sa) * 146); group.add(pool); lamp('#a070ff', 420, shAt[0], sy + 220, shAt[1] - 30, C.glows);
    // columns, braziers, crystals, obelisks hanging in the air
    for (const [n, x, z, s] of [['NvColumn', -870, -200, 1.0], ['NvStump', -745, 25, 1.0], ['NvColumn', 885, -215, 1.0], ['NvStump', 750, 40, 1.05], ['NvStump', -640, 425, 0.8], ['NvStump', 655, 455, 0.75]]) { put(n, x, z, s, 0.4 + x * 0.01); taken.push([x, z, 80 * s]); }
    for (const [x, z] of [[-250, -545], [250, -545], [-565, -190], [565, -180], [-560, 200], [565, 210]]) { put('NvBrazier', x, z, 1, 0); taken.push([x, z, 50]); if (seen('NvBrazier', x, z, 1)) lamp('#a868ff', 170, x, I.y(x, z) + 122, z, C.fires); }
    for (const [x, z, s] of [[-885, -430, 1.15], [905, -430, 1.0], [-420, -880, 1.0], [430, -880, 0.9], [-845, 250, 0.85], [860, 270, 0.8]]) { put('NvCrystals', x, z, s); taken.push([x, z, 90 * s]); if (seen('NvCrystals', x, z, s)) lamp('#9a5cff', 230 * s, x, I.y(x, z) + 55 * s, z, C.glows); }
    const float = (n, x, y, z, s, a, lift = 1) => { const o = own(n, x, y, z, s, a); o.userData.low = z > 0; C.floats.push({ o, y, a, k: C.floats.length, lift }); return o; };
    for (const [x, y, z, s] of [[-560, 70, -880, 0.95], [560, 90, -885, 1.05], [-1010, 60, -640, 1.15], [1030, 40, -610, 1.1]]) float('NvObelisk', x, y, z, s, x, 1.5);
    // paving stones torn loose, a broken path of them out to the next islet
    for (let j = 0; j < 7; j++) float('NvSlab', 905 + j * 125, -70 + j * 8 + (j % 2) * 26, -760 - j * 105, 0.95 - (j % 3) * 0.1, -0.7 + rnd() * 0.5);
    for (const [x, y, z, s] of [[-1080, -110, -150, 0.8], [-1150, -40, 40, 0.6], [1110, -120, 60, 0.75], [-960, -190, 560, 0.7], [1010, -200, 470, 0.65]]) float('NvSlab', x, y, z, s, rot());
    for (let j = 0, q = 0; j < 260 && q < 24; j++) { const w = rot(), e = I.edge(w) * 0.92, d = 500 + (e - 500) * Math.sqrt(rnd()), x = Math.sin(w) * d, z = Math.cos(w) * d, s = 0.6 + rnd() * 0.7; if (Math.max(Math.abs(x), Math.abs(z)) < 490 || !clear(x, z, 70 * s)) continue; put(q % 3 ? 'NvRocks' : 'NvCrystalS', x, z, s); q++; }
    for (let j = 0; j < 40; j++) { const a = (j + rnd() * 0.5) / 40 * Math.PI * 2, e = I.edge(a); put('NvLip', Math.sin(a) * e * 0.98, Math.cos(a) * e * 0.98, 0.9 + rnd() * 0.45, a, G - 32); }
    for (let j = 0; j < 14; j++) { const a = (j + rnd() * 0.7) / 14 * Math.PI * 2, e = I.edge(a) * (0.84 - rnd() * 0.14); put('NvRoot', Math.sin(a) * e, Math.cos(a) * e, 1.1 + rnd() * 0.8, a, G - 190 - rnd() * 90); }
    this.instanceProps('temple', inst, group);
    for (const [x, y, z, r, n, s] of [[1800, 10, -1620, 260, 'NvColumn', 1.3], [-1560, -190, -1300, 240, 'NvCrystals', 1.6], [-1330, -470, 210, 140, 'NvStump', 0.9], [-420, -60, -2500, 300, 'NvObelisk', 1.8]]) { const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); this.island(g, { R: r, G: 0, depth: r * 1.35, seed: x * 0.01, top, path, rock: [rock[0], rock[1], 210], crack: 1, crackColor: '#9a5cff', ash: '#8a80b8' }); own(n, 0, n === 'NvObelisk' ? 130 : -8, 0, s, x, g); C.islets.push({ g, y, k: x }); }
  },
  // An eclipsed sun's crown: bright at the dark disc's edge (0.375 of the way out), fading, with uneven streamers.
  coronaTexture() {
    return this.canvasTex('corona', 512, 512, (g, w, h, rnd) => {
      const c = w / 2, gr = g.createRadialGradient(c, c, c * 0.34, c, c, c);
      for (const [k, col] of [[0, 'rgba(255,250,255,1)'], [0.07, 'rgba(255,240,255,1)'], [0.13, 'rgba(206,170,255,0.75)'], [0.3, 'rgba(140,90,250,0.32)'], [0.62, 'rgba(90,50,220,0.09)'], [1, 'rgba(70,40,200,0)']]) gr.addColorStop(k, col);
      g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 60; k++) { const a = rnd() * 6.283, L = c * (0.5 + rnd() * rnd() * 0.45), b = 0.012 + rnd() * 0.035, s = g.createRadialGradient(c, c, c * 0.36, c, c, L); s.addColorStop(0, 'rgba(214,186,255,0.22)'); s.addColorStop(1, 'rgba(150,110,255,0)'); g.fillStyle = s; g.beginPath(); g.moveTo(c + Math.cos(a - b * 2) * c * 0.36, c + Math.sin(a - b * 2) * c * 0.36); g.lineTo(c + Math.cos(a) * L, c + Math.sin(a) * L); g.lineTo(c + Math.cos(a + b * 2) * c * 0.36, c + Math.sin(a + b * 2) * c * 0.36); g.fill(); }
    });
  },
  // The void in the temple's gate and bowls: a galaxy turning in the dark, violet and teal arms, stars drifting, a bright rim.
  templeVoid(r) {
    const U = this.templeVoidU || (this.templeVoidU = { vdT: { value: 0 }, vdH: { value: 0 } }), m = this.templeVoidMat || (this.templeVoidMat = new THREE.ShaderMaterial({ uniforms: U, side: THREE.DoubleSide, vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `
      uniform float vdT, vdH; varying vec2 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float r = length(vP), tw = 3.4 * log(r + 0.12) + vdT * 0.55; mat2 R = mat2(cos(tw), -sin(tw), sin(tw), cos(tw)); vec2 q = R * vP;
        float arm = 0.5 + 0.5 * cos(atan(q.y, q.x) * 2.0), c = n(q * 4.0 + 7.0) * 0.6 + n(q * 9.0) * 0.4, a = smoothstep(0.35, 1.05, arm * 0.75 + c * 0.55);
        vec3 col = mix(vec3(0.03, 0.015, 0.09), mix(vec3(0.42, 0.16, 0.95), vec3(0.16, 0.8, 0.78), smoothstep(0.35, 0.75, n(q * 2.2 + 3.0))), a * (0.75 + 0.5 * vdH));
        col += vec3(0.95, 0.85, 1.0) * (exp(-r * r * (26.0 - 16.0 * vdH)) * (0.75 + 0.6 * vdH) + pow(a, 5.0) * 0.45);
        vec2 s = R * vP * 15.0, g = floor(s); float st = step(0.86, h(g)) * smoothstep(0.32, 0.0, length(fract(s) - 0.5)) * (0.6 + 0.4 * sin(vdT * 4.0 + h(g + 3.0) * 40.0)); col += st;
        col += vec3(0.62, 0.36, 1.0) * smoothstep(0.86, 1.0, r) * (0.9 + 0.8 * vdH); gl_FragColor = vec4(col, 1.0); }` })); m.userData.shared = true;
    const o = new THREE.Mesh(new THREE.CircleGeometry(r, 48), m); o.userData.low = true; return o;
  },
  updateTemple(m, C) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05), well = m.sky && m.sky.find(h => h.eaten), U = this.templeVoidU; C.t = t;
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); let call = joy > C.joy + 0.3 && t - C.call > 3; C.joy = joy;
    if (well) { if (C.st === 'critical' && well.state === 'gone') call = true; C.st = well.state; } if (call) C.call = t;
    const u = t - C.call, on = u < 1.8, crit = well && well.state === 'critical'; C.heat += ((on ? 1 : crit ? 0.6 : 0) - C.heat) * Math.min(1, dt * (on ? 9 : 2)); const h = C.heat; C.spin += dt * (0.5 + 3.2 * h); if (U) { U.vdT.value = C.spin * 1.6; U.vdH.value = h; }
    C.crown.forEach((q, k) => { q.material.opacity = [0.4, 1][k] * (0.92 + 0.08 * Math.sin(t * 0.7 + k)); }); if (!C.portal) return;
    C.halo.material.opacity = 0.42 + 0.06 * Math.sin(t * 2.1) + 0.5 * h; C.halo.scale.setScalar(620 * (1 + 0.4 * h)); C.light.intensity = 1.2 + 0.15 * Math.sin(t * 2.1) + 2.6 * h;
    C.glows.forEach((l, k) => { l.material.opacity = Math.min(1, 0.42 + 0.08 * Math.sin(t * 1.6 + k * 1.7) + 0.5 * h); }); C.fires.forEach((l, k) => { l.material.opacity = Math.min(1, 0.6 + 0.12 * Math.sin(t * 11 + k * 2) + 0.07 * Math.sin(t * 23 + k) + 0.3 * h); });
    const M = this.jungleMats || {}; for (const q of ['NvViolet', 'NvTeal']) if (M[q]) M[q].emissiveIntensity = 0.5 + 0.12 * Math.sin(t * 1.6) + 1.0 * h;
    C.orbs.forEach((o, k) => { const w = C.spin * [1.3, -0.9, 0.6][k]; o.rotation.set([0.9, -0.5, 0.25][k] + 0.25 * Math.sin(C.spin * 0.4 + k), w, [0.2, 0.5, -0.3][k], 'ZXY'); });
    for (const s of C.shards) { const r = s.r * (1.13 + 0.05 * s.k + 0.03 * Math.sin(t * 0.9 + s.k * 2) + 0.12 * h); s.o.position.set(C.at.x + Math.cos(s.a) * r, C.at.y + Math.sin(s.a) * r, C.at.z - 5); s.o.rotation.set(0.12 * Math.sin(t * 0.7 + s.k * 2), 0.14 * Math.sin(t * 0.6 + s.k), 0.07 * Math.sin(t * 0.8 + s.k * 3)); }
    for (const f of C.floats) { f.o.position.y = f.y + 13 * Math.sin(t * 0.6 + f.k * 1.9) + 46 * f.lift * h; f.o.rotation.set(0.05 * Math.sin(t * 0.5 + f.k), f.a + t * 0.05 * (f.lift > 1 ? 3 : 1), 0.05 * Math.sin(t * 0.43 + f.k * 2)); }
    for (const q of C.rays) { const f = (u - q.ph * 1.1) / 0.8; q.s.visible = f > 0 && f < 1; if (!q.s.visible) continue; const a = q.a + f * 2.4, r = 60 + 330 * f; q.s.position.set(C.at.x + Math.cos(a) * r, C.at.y + Math.sin(a) * r, C.at.z + 30 + 140 * f); q.s.scale.setScalar(90 + 120 * Math.sin(Math.PI * f)); q.s.material.opacity = Math.sin(Math.PI * f); }
    for (const i of C.islets) i.g.position.y = i.y + 14 * Math.sin(t * 0.3 + i.k);
  },

  // The night sky: deep blue-black, a nebula's band of violet, teal and magenta clouds sweeping round with dark dust
  // lanes, thousands of stars (thickest in the band), a few bright ones with a glow and spikes. Equirectangular.
  starTexture() {
    const t = this.canvasTex('stars', 2048, 1024, (g, w, h, rnd) => {
      const band = x => h * 0.52 + Math.sin(x / w * Math.PI * 2 + 0.6) * h * 0.16;
      // the clouds: worked out point by point (stacked gradients leave a fine grid in the dark), small and then stretched smooth;
      // the noise repeats across the width, so there's no seam where the sky closes
      const sw = 512, sh = 256, small = document.createElement('canvas'), sg = small.getContext('2d'); small.width = sw; small.height = sh;
      const T = new Float32Array(64 * 64).map(() => rnd()), N = (x, y, p) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = u * u * (3 - 2 * u), q = v * v * (3 - 2 * v), at = (m, n) => T[((n % 64 + 64) % 64) * 64 + ((m % p) + p) % p]; return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - q) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * q; };
      const fbm = (x, y, o) => N(x * 8 + o, y * 4 + o, 8) * 0.5 + N(x * 16 + o, y * 8 + o * 3, 16) * 0.27 + N(x * 32 + o, y * 16 + o * 5, 32) * 0.15 + N(x * 64 + o, y * 32 + o * 7, 64) * 0.08, img = sg.createImageData(sw, sh), cols = [[110, 60, 210], [40, 130, 205], [200, 60, 165]];
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        const u = x / sw, v = y / sh, d = (v - 0.52 - Math.sin(u * Math.PI * 2 + 0.6) * 0.16 + (fbm(u, v, 40) - 0.5) * 0.12) / 0.17, core = Math.exp(-d * d), c = fbm(u, v, 3), dust = clamp((fbm(u, v, 21) - 0.5) * 5, 0, 1) * Math.exp(-d * d * 5), k = core * clamp((c - 0.28) * 2.1, 0, 1) * (1 - dust * 0.8) + 0.05 * c;
        const m1 = clamp((fbm(u, v, 11) - 0.4) * 5, 0, 1), m2 = clamp((fbm(u, v, 31) - 0.52) * 6, 0, 1), i = (y * sw + x) * 4; for (let q = 0; q < 3; q++) { const w1 = cols[0][q] * (1 - m1) + cols[1][q] * m1; img.data[i + q] = [4, 5, 12][q] + (w1 * (1 - m2) + cols[2][q] * m2) * k * 0.95 + rnd() - 0.5; } img.data[i + 3] = 255;
      }
      sg.putImageData(img, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, w, h);
      for (let k = 0; k < 4200; k++) {
        const x = rnd() * w, y = k % 2 ? band(x) + (rnd() - 0.5) * h * 0.3 : rnd() * h, s = 0.5 + rnd() * rnd() * 1.8;
        const tint = rnd(), c = tint < 0.15 ? '255,220,180' : tint < 0.35 ? '190,215,255' : '255,255,255';
        g.fillStyle = `rgba(${c},${0.35 + rnd() * 0.65})`;
        g.fillRect(x, y, s, s);
      }
      for (let k = 0; k < 70; k++) { // bright stars: a soft glow and four little spikes
        const x = rnd() * w, y = rnd() * h, r = 4 + rnd() * 9;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.25, 'rgba(200,225,255,0.4)'); gr.addColorStop(1, 'rgba(200,225,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(220,235,255,0.5)'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(x - r * 1.8, y); g.lineTo(x + r * 1.8, y); g.moveTo(x, y - r * 1.8); g.lineTo(x, y + r * 1.8); g.stroke();
      }
    });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  },

  // The planet's rings, drawn as circles (RingGeometry maps the texture flat across its square): faint inner rings,
  // bright broad ones, a dark gap, a thin outer ring.
  ringTexture() {
    const t = this.canvasTex('ring', 1024, 1024, (g, w, h, rnd) => {
      g.clearRect(0, 0, w, h);
      const R = w / 2, inner = 2200 / 3500 * R;
      for (let r = inner; r < R; r += 1) {
        const f = (r - inner) / (R - inner);
        let a = 0.18 + 0.4 * Math.sin(f * Math.PI) + (rnd() - 0.5) * 0.18;
        if (f > 0.62 && f < 0.68) a *= 0.12; // the gap
        if (f > 0.9 && f < 0.93) a *= 0.3;
        const c = f < 0.4 ? '230,205,170' : f < 0.7 ? '245,225,190' : '200,180,150';
        g.strokeStyle = `rgba(${c},${Math.max(0, Math.min(0.85, a))})`; g.lineWidth = 1.5;
        g.beginPath(); g.arc(R, R, r, 0, Math.PI * 2); g.stroke();
      }
    });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  },

  // Lights Out, each frame: the lamp, its beam, the sky light and the sun follow the match's light level; when it
  // dies the bots' headlights come on and the bolts glow faintly so they can still be followed.
  lightArena(m) {
    const lit = m.light();
    this.overhead.intensity = 2.2 * lit;
    this.beamMat.opacity = 0.07 * lit;
    this.sky.intensity = 0.06 + 0.4 * lit;
    this.sun.intensity = 0.2 * lit;
    for (const h of this.headlights) { h.lamp.intensity = 2.6 * (1 - lit); for (const o of h.halos) o.visible = lit < 0.5; }
    for (const o of this.bolts) { o.mat.emissive.set('#cfe0ff'); o.mat.emissiveIntensity = 0.7 * (1 - lit); }
  },

  // Each frame: clouds drift, thruster flames flicker, and snow falls (embers, sparks and smoke rise), swaying.
  animateBackdrop(m) {
    const bd = this.backdrop;
    if (!bd) return;
    const t = m.time, dt = 1 / 60, falls = bd.bd.motes === 'snow';
    for (const c of bd.clouds) if ((c.o.position.x += c.v * dt) > 1800) c.o.position.x = -1800;
    bd.flames.forEach((f, k) => { f.scale.set(1, 0.85 + Math.sin(t * 30 + k * 2) * 0.15, 1); });
    if (bd.clock) this.updateClockwood(m, bd.clock);
    if (bd.rescue) this.updateRescue(m, bd.rescue);
    if (bd.foundry) this.updateFoundry(m, bd.foundry);
    if (bd.yard) this.updateShipyard(m, bd.yard);
    if (bd.plant) this.updatePowerplant(m, bd.plant);
    if (bd.temple) this.updateTemple(m, bd.temple);
    if (bd.home) this[bd.home.update](m, bd.home);
    if (bd.glints) bd.glints.offset.set(t * 0.012, Math.sin(t * 0.25) * 0.02); // (the cove's waves drift by)
    if (bd.sand) for (const p of bd.sand) { // the desert: veils of sand stream past on the wind, fading in and out
      p.x += p.v * dt;
      if (p.x > 2200) p.x = -2200;
      p.s.position.set(p.x, p.y + Math.sin(t * 0.7 + p.ph) * 8, p.z);
      p.s.material.opacity = 0.32 * Math.min(1, (2200 - Math.abs(p.x)) / 600) * (0.6 + 0.4 * Math.sin(t * 0.4 + p.ph));
    }
    if (bd.torches) bd.torches.forEach((f, k) => { // the treasure cave's torches flicker
      const fl = 0.78 + Math.sin(t * 11 + k * 2.1) * 0.12 + Math.sin(t * 23 + k) * 0.08;
      f.h.material.opacity = fl; f.h.scale.set(f.size * fl, f.size * (fl + 0.1), 1);
    });
    if (bd.beacons) for (const [k, b] of bd.beacons.entries()) b.material.opacity = Math.sin(t * 2.4 + k * 1.7) > 0.55 ? 1 : 0.12;
    for (const mo of bd.motes) {
      const p = mo.o.position;
      p.y += (falls ? -1 : 1) * mo.v * dt;
      p.x += Math.sin(t * 0.8 + mo.sway) * 12 * dt;
      if (p.y > 500) p.y = -500; else if (p.y < -500) p.y = 500;
    }
    if (bd.smoke) for (const p of bd.smoke) { // smoke billows up, spreading and thinning as it climbs
      const f = (t * 0.06 * (1 + p.size / 900) + p.ph) % 1, drift = f * f;
      p.s.position.set(p.x + Math.sin(t * 0.3 + p.sway) * p.spread * f + drift * p.rise * 0.35, p.y + f * p.rise, p.z + Math.cos(t * 0.2 + p.sway) * p.spread * 0.5 * f);
      p.s.scale.setScalar(p.size * (0.5 + f * 1.6));
      p.s.material.opacity = 0.85 * Math.sin(Math.PI * Math.min(1, f * 1.15)) * (1 - f * 0.4);
    }
  },

  // The 3D view's resolution: the canvas's, capped at about 2560x1440 worth of pixels, and scaled down (to 60% at
  // most) while frames are coming too slowly (frameMs: the last frame's real time, from main.js), back up when they
  // are quick again. The picture is stretched to fit, so a slow GPU trades a little sharpness for a smooth game.
  // A phone or small tablet (a touch screen whose short side is under 900 CSS px): its 3D view draws fewer pixels
  // (PHONE_PX at most, and down to 50% while slow) and softer, smaller shadows. Their screens are small and their
  // GPUs weak, so the difference barely shows and the frame rate holds.
  PHONE_PX: 1280 * 720, SAVER_PX: 1024 * 576,
  isPhone() {
    if (this.phoneFlag === undefined) {
      const touch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
      this.phoneFlag = touch && Math.min(screen.width, screen.height) < 900;
    }
    return this.phoneFlag;
  },
  // The Graphics setting (Save.data.gfx; Settings and the pause screen): Auto (a phone draws lighter, see isPhone),
  // High (full, even on a phone), Low (the phone's lighter drawing anywhere) or Battery Saver (lighter still, and 30
  // frames a second: about half the work, so a phone runs cooler and its battery lasts longer).
  GFX: [['auto', 'Auto'], ['high', 'High'], ['low', 'Low'], ['saver', 'Battery Saver']],
  gfx() { return Save.data.gfx || 'auto'; },
  gfxName() { return (this.GFX.find(g => g[0] === this.gfx()) || this.GFX[0])[1]; },
  lite() { const g = this.gfx(); return g === 'low' || g === 'saver' || (g === 'auto' && this.isPhone()); },
  // Frames a second to draw at (0: every screen refresh). Battery Saver: 30. Auto on a phone: 30 outside a running
  // match too (menus, the pause screen: nothing there needs 60).
  fpsCap(playing) {
    const g = this.gfx();
    return g === 'saver' || (g === 'auto' && this.isPhone() && !playing) ? 30 : 0;
  },
  nextGfx() {
    const k = this.GFX.findIndex(g => g[0] === this.gfx());
    Save.data.gfx = this.GFX[(k + 1) % this.GFX.length][0];
    Save.write();
    this.res = 1; this.fms = 0; // (start the resolution over at the new setting)
    this.match = null; // (rebuilt next frame: shadow size)
  },
  fitResolution(canvas) {
    const goal = this.frameGoal || 1000 / 60, ms = this.frameMs * (1000 / 60) / goal, lite = this.lite(), floor = lite ? 0.5 : 0.6;
    if (ms > 0 && ms < 100) this.fms = this.fms ? this.fms * 0.93 + ms * 0.07 : ms;
    this.resT = (this.resT || 0) + Math.min(0.1, (ms || 16) / 1000);
    if (this.resT > 1 && this.fms) {
      this.resT = 0;
      // (below about 45 fps: lower it; back at a steady 60 fps, or better, raise it again)
      if (this.fms > 22 && this.res > floor) this.res = Math.max(floor, this.res - 0.1);
      else if (this.fms < 17.6 && this.res < 1) this.res = Math.min(1, this.res + 0.05);
    }
    const px = this.gfx() === 'saver' ? this.SAVER_PX : lite ? this.PHONE_PX : 2560 * 1440;
    const cap = Math.min(1, Math.sqrt(px / (canvas.width * canvas.height))), k = Math.min(this.res, cap);
    return [Math.max(1, Math.round(canvas.width * k)), Math.max(1, Math.round(canvas.height * k))];
  },

  draw(ctx, canvas, m) {
    if (this.match !== m) this.build(m);
    while (this.warm) this.warmStep(1000); // (play's starting: the rest at once)
    const r = this.renderer, [rw, rh] = this.fitResolution(canvas);
    if (r.domElement.width !== rw || r.domElement.height !== rh) r.setSize(rw, rh, false);
    const ex = SCREEN.ex, aspect = (W + 2 * ex) / H; // wide screens see more to the sides, same view in the middle
    if (this.camera.aspect !== aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.paintFloor(m);
    this.update(m);
    r.render(this.scene, this.camera);
    ctx.drawImage(r.domElement, -ex, 0, W + 2 * ex, H);
    if (this.cinematic) return; // (the title's match: just the picture)
    m.fpBar = this.fpP; // (first person: your bar can't float over your own head)
    if (!(m.cine > 0)) m.drawHealthBars(ctx, (x, y, h) => this.toScreen(x, y, h));
    m.drawOverlay(ctx, (x, y) => this.toScreen(x, y, 40), false); // pop-ups: the pillar displays, or the HUD's feed (UI.drawCalloutFeed)
    m.drawDuel(ctx);
    m.drawCountdown(ctx);
  },

  // Arena point (at height h) -> screen point.
  toScreen(x, y, h = 0) {
    const v = this.tmp.set(x - ARENA.CX, h, y - ARENA.CY).applyMatrix4(this.root.matrixWorld).project(this.camera);
    return [(v.x + 1) / 2 * (W + 2 * SCREEN.ex) - SCREEN.ex, (1 - v.y) / 2 * H];
  },

  // The match's flat floor drawing, onto the floor texture.
  paintFloor(m) {
    const c = this.floorCanvas, fx = c.getContext('2d'), k = c.width / (ARENA.S + 32);
    fx.setTransform(1, 0, 0, 1, 0, 0);
    fx.clearRect(0, 0, c.width, c.height);
    fx.setTransform(k, 0, 0, k, -(ARENA.L - 16) * k, -(ARENA.T - 16) * k);
    m.litFloor = true; // a floor that headlights can light up (the neon arena's is drawn black otherwise)
    m.draw(fx, 'floor');
    m.litFloor = false;
    this.floorTex.needsUpdate = true;
  },

  // ---------- building the scene for a match ----------

  // slowly: get everything ready a bit at a time afterwards (warmStep), instead of in one go.
  build(m, slowly = false) {
    this.dispose();
    this.match = m;
    this.warm = null;
    const { S, CX, CY } = ARENA, rim = 16, full = S + rim * 2, th = m.theme;
    const scene = this.scene = new THREE.Scene();
    const root = this.root = new THREE.Group(); // everything on the arena; the vault floor tilts it
    scene.add(root);
    // the neon arena is pitch dark: the only light comes from the neon, the bots' headlights and the glowing bolts
    const neon = this.neon = !!(m.stage && m.stage.neon);
    this.leds = [];
    this.goalGlows = [];
    this.sky = new THREE.HemisphereLight(0xe8eeff, 0x303048, neon ? 0 : 0.9);
    scene.add(this.sky);
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, neon ? 0 : 0.65);
    sun.position.set(-260, 760, 420);
    sun.castShadow = !neon && !(m.stage && m.stage.blackout); // (Lights Out's lamp casts the shadows: one shadow pass, not two)
    const sm = this.gfx() === 'saver' ? 512 : this.lite() ? 1024 : 2048; // (lighter graphics: a lighter shadow pass)
    sun.shadow.mapSize.set(sm, sm);
    const reach = ARENA.S * 0.88;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 50, far: 2400 });
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(this.fov, W / H, 10, 5000);

    // the floor wears the match's own flat drawing; a platform under it (sharper on very tall screens)
    const fs = typeof canvas !== 'undefined' && canvas.height > 1300 ? 1280 : 1024;
    if (this.floorCanvas.width !== fs) {
      this.floorCanvas = document.createElement('canvas');
      this.floorCanvas.width = this.floorCanvas.height = fs;
      this.floorCanvas.getContext('2d', { willReadFrequently: true });
    }
    this.floorTex = new THREE.CanvasTexture(this.floorCanvas);
    this.floorTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    // the theme's floor art comes with a bump map (seams, rivets, cracks catch the light); ice and marble are glossier.
    // (the neon floor stays matte: glossier, the bots' headlights glared off it as a big white blob)
    const tid = m.stage ? m.stage.theme : 'yard', art = typeof Floors !== 'undefined' && Floors.get(tid);
    const floorMat = new THREE.MeshStandardMaterial({ map: this.floorTex, metalness: 0,
      roughness: neon ? 0.85 : { ice: 0.35, king: 0.4, gold: 0.5, storm: 0.55, mirror: 0.28, toybox: 0.7 }[tid] || 0.85 });
    if (art) { floorMat.bumpMap = new THREE.CanvasTexture(art.bump); floorMat.bumpScale = 1.6; }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(full, full), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);
    // the Blender pieces' metal takes on a little of the theme's color (icy blue, basalt red, royal purple, gold...)
    const tint = (hex, amt) => '#' + new THREE.Color(hex).lerp(new THREE.Color(th.rim), amt).getHexString();
    this.themeMats = neon ? {} : {
      Body: mat3(tint('#b4bccf', 0.4), { metalness: 0.2, roughness: 0.5 }),
      Steel: mat3(tint('#737b94', 0.35), { metalness: 0.2, roughness: 0.45 }),
    };
    // the platform's edge: Blender deck modules round it (a corner block at the end of each side), lit in the accent
    const edgeAccent = mat3(th.accent, { emissive: th.accent, emissiveIntensity: 0.6 });
    const jungle = this.jungle = tid === 'jungle'; // (stone, wood and tree stumps instead of the metal pieces)
    const frost = this.frost = tid === 'ice' && !!this.models.rescue; // (frost-split rock and snowy rock pillars)
    const foundry = tid === 'lava' && !!this.models.foundry; // (cast iron, and crucibles brim-full of lava for pillars)
    const cove = tid === 'pirate' && !!this.models.cove; // (a ship's planking, and giant casks for pillars)
    const space = tid === 'space' && !!this.models.temple; // (the Eclipse Temple: black stone, scrying bowls for pillars)
    const home = this.homeOf(m); // (one of the later homes, see arenas.js)
    const vaultArt = tid === 'gold' && !!this.models.vault; // (the Gold Vault: steel and gold, towers of gold coins for pillars)
    const rocky = frost || foundry || cove || space || home || vaultArt;
    const edged = !neon && !jungle && !rocky && !!this.arenaPiece('EdgeSeg');
    if (edged) { // (36 identical modules round the dock: merged, see mergeStatic)
      const pieces = [];
      for (let i = 0; i < 4; i++) {
        for (let k = 0; k < 8; k++) pieces.push(this.placeOnSide(this.arenaPiece('EdgeSeg', { Accent: edgeAccent }), i, -rim + 48 + k * 96, -rim));
        pieces.push(this.placeOnSide(this.arenaPiece('EdgeCorner', { Accent: edgeAccent }), i, S + rim, -rim));
      }
      this.mergeStatic(root, pieces);
    }
    // (the stone, rock and plank arenas: textures laid out by real size, see worldUV; tile: game units per tile)
    const tile = home ? home.tile : jungle ? 150 : frost || vaultArt ? 150 : foundry ? 300 : cove ? 140 : space ? 300 : 0;
    const base = box3(edged ? full : full + 70, 60, edged ? full : full + 70, neon ? mat3(th.rim, { roughness: 0.85 })
      : jungle ? mat3('#c89a6c', { roughness: 0.9, metalness: 0, ...this.surface('weathered_planks', 1, 1) })
      : frost ? mat3('#c4ccd8', { roughness: 0.9, metalness: 0, ...this.surface('rock_face_03', 1, 1) })
      : foundry ? mat3('#565864', { roughness: 0.5, metalness: 0.2, ...this.hullSurface() })
      : cove ? mat3('#d8c0a8', { roughness: 0.9, metalness: 0, ...this.surface('weathered_planks', 1, 1) })
      : space ? mat3('#6e6698', { roughness: 0.75, metalness: 0.05, ...this.surface('rock_face_03', 1, 1) })
      : home ? this.homeMat(home.base)
      : vaultArt ? mat3('#6a6e7c', { roughness: 0.5, metalness: 0.6, envMap: this.metalEnv(), envMapIntensity: 1, ...this.surface('metal_plate', 1, 1) })
      : mat3(new THREE.Color(th.rim).lerp(new THREE.Color('#ffffff'), 0.62), { roughness: 0.8, ...this.surface('rusty_corrugated_iron', 12, 1) }));
    base.position.y = -30.5;
    if (tile) worldUV(base, tile);
    root.add(base);
    if (space) { // the temple's platform: a strip of light inlaid along each side
      const bw = full + 70, glow = this.glow(th.accent);
      for (const [x, z, w, d] of [[0, bw / 2 + 1, bw, 2], [0, -bw / 2 - 1, bw, 2], [bw / 2 + 1, 0, 2, bw], [-bw / 2 - 1, 0, 2, bw]]) {
        const s = box3(w, 4, d, glow); s.castShadow = false; s.position.set(x, -22, z); root.add(s);
      }
    }

    // hazard-striped walls at both ends of each side (the goal between them is open), a plate that seals the
    // goal of a bot that's out (plain wall for the vault's empty sides), and a glowing barrier for Force Field / Junk Wall.
    // Neon: dark walls with a neon strip along their top edge, and a glowing line and posts in each bot's color at its goal.
    const stripeMat = neon ? mat3('#000000', { metalness: 0, roughness: 0.35 })
      : jungle ? mat3('#f0c896', { roughness: 0.85, metalness: 0, ...this.surface('wood_planks', 1, 1) })
      : frost ? mat3('#eef6fa', { roughness: 0.5, metalness: 0.05, ...this.hullSurface() })
      : foundry ? mat3('#e2542e', { roughness: 0.5, metalness: 0.05, ...this.hullSurface() })
      : cove ? mat3('#f0dcc4', { roughness: 0.85, metalness: 0, ...this.surface('wood_planks', 1, 1) })
      : space ? mat3('#a8a0dc', { roughness: 0.65, metalness: 0.05, ...this.surface('rock_face_03', 1, 1) })
      : home ? this.homeMat(home.wall)
      : vaultArt ? mat3('#d8a830', { roughness: 0.35, metalness: 0.8, envMap: this.metalEnv(), envMapIntensity: 1.1, ...this.surface('metal_plate_02', 1, 1) })
      : new THREE.MeshStandardMaterial({ map: this.stripeTexture(), roughness: 0.7, normalMap: this.surface('metal_plate', 1, 1).normalMap });
    if (tile) stripeMat.userData.tile = tile; // (addWall lays its walls' textures out by size)
    this.blockers = [];
    this.shields = [];
    this.cores = []; this.wreck = null; this.wreckT = null; // (the wrecks' smoke: a fresh pool each match)
    // one set per wall (k): its owner, or a stand-in for a wall nobody rides (player 2's own wall in co-op vs Rustbeard)
    const uTrack = m.boss && m.boss.track;
    // (the neon arena's strips and bands share one material, so Neon World can recolor and dim them all: SkyNeon)
    this.neonAccent = neon ? this.glow(th.accent) : null;
    for (let k = 0; k < 4; k++) {
      const p = m.wallOwner(k) || { ...m.players[k], i: k, absent: true };
      // (each stops short of the goal's edge, inside its corner pillar: run on to the edge, its end poked out of the
      // pillar's side as a little block)
      const tuck = 22;
      for (const [u0, u1] of [[-rim, CFG.corner - tuck], [S - CFG.corner + tuck, S + rim]]) {
        this.addWall(p.i, u0, u1, -rim, 0, 40, stripeMat);
        if (neon || space || (home && home.strip)) this.addWall(p.i, u0, u1, -4, 0, 3, neon ? this.neonAccent : this.glow(th.accent), 40).castShadow = false; // (a light strip on top)
      }
      if (neon) {
        const gm = this.glow(p.char.color), parts = [this.addWall(p.i, CFG.corner, S - CFG.corner, -3, 2, 2, gm, 0.2)];
        // (the posts stand just clear of the corner pillars, not half sunk into their sides)
        for (const [a, b] of [[CFG.corner + 4, CFG.corner + 10], [S - CFG.corner - 10, S - CFG.corner - 4]]) parts.push(this.addWall(p.i, a, b, -rim, 0, 46, gm));
        parts.forEach(o => { o.castShadow = false; });
        this.goalGlows.push({ p, mat: gm, parts });
      }
      if (!p.absent && edged) { // the Blender gate: 8 hazard shutters across the goal (shown once its bot is out)
        const gate = new THREE.Group(), gl = (S - 2 * CFG.corner) / 8;
        for (let k = 0; k < 8; k++) gate.add(this.placeOnSide(this.arenaPiece('Gate', { Accent: edgeAccent }), p.i, CFG.corner + gl * (k + 0.5), 0));
        root.add(gate);
        this.blockers.push(gate);
      } else if (uTrack && k > 0) // Rustbeard's walls: a plank wall that rises to seal the goal while he's docked elsewhere
        this.blockers.push(this.addWall(p.i, CFG.corner, S - CFG.corner, -rim, 6, 40, stripeMat));
      else
      this.blockers.push(this.addWall(p.i, CFG.corner, S - CFG.corner, -rim, 0, p.absent ? 40 : 26,
        p.absent && home && home.boss ? stripeMat : p.absent || neon ? mat3(th.rim) : jungle || rocky ? mat3('#8e9a94', { metalness: 0.35, roughness: 0.75, ...this.surface('metal_plate', 6, 0.4) }) : mat3('#d0d4e0',{ metalness: 0.5, roughness: 0.5, ...this.surface('metal_plate', 6, 0.4) })));
      const bl = this.blockers[this.blockers.length - 1];
      bl.userData.y0 = bl.position.y; // (blockers rise out of the floor and sink back into it: see update)
      const shield = this.addWall(p.i, CFG.corner, S - CFG.corner, 0, 8, 34, new THREE.MeshStandardMaterial({
        color: POWERUPS.shield.color, emissive: POWERUPS.shield.color, emissiveIntensity: 0.7, transparent: true, opacity: 0.5 }));
      shield.castShadow = false;
      this.shields.push(shield);
      // its power core: the battery behind the goal that holds the bot's lives (not on a boss's walls)
      const bossWall = m.boss && (m.boss.track ? k > 0 : k === 2);
      this.cores[k] = !p.absent && !p.sitOut && !bossWall && !m.vault ? this.makeCore(p) : null;
    }

    // the corner pillars, each with a chute (or the vault's hole) facing the middle at floor level
    const pillarMat = neon ? mat3('#000000', { metalness: 0, roughness: 0.35 })
      : mat3('#9aa0b5', { metalness: 0.45, roughness: 0.55, ...this.surface('rusty_metal_02', 5, 0.7) });
    const bandMat = neon ? this.neonAccent : mat3(th.accent, { emissive: th.accent, emissiveIntensity: 0.25 });
    this.mouths = [];
    this.clockTops = []; // (the Clockwork Forest's: the hands on its corner clocks)
    this.jets = [];
    const towerAccent = mat3(th.accent, { emissive: th.accent, emissiveIntensity: 0.55 });
    for (const pl of m.pillars) {
      const g = new THREE.Group();
      g.position.set(pl.x - CX, 0, pl.y - CY);
      root.add(g);
      const a = Math.atan2(-pl.sy, -pl.sx), color = m.vault ? '#ffd700' : th.accent;
      // the Blender tower (not in the neon arena: that one's pitch black with its own LEDs), its chute turned to the middle
      // (Sky Dock: its corner thrusters instead, each with its own glow so a failing one can sputter, and a flame below)
      const jet = !neon && m.stage && m.stage.towers === 'thrusters', jetGlow = jet && this.glow('#78e6ff');
      const tower = neon ? home && this.modelPiece(home.model, home.pillar) : jet ? this.arenaPiece('ThrusterM', { Accent: towerAccent, Glow: jetGlow })
        : jungle ? this.modelPiece('clockwood', 'CkPillar')
        : frost ? this.modelPiece('rescue', 'RsPillar') : foundry ? this.modelPiece('foundry', 'FdPillar') : cove ? this.modelPiece('cove', 'CPillar')
        : space ? this.modelPiece('temple', 'NvPillar') : home ? this.modelPiece(home.model, home.pillar) : vaultArt ? this.modelPiece('vault', 'GPillar')
        : this.arenaPiece('Pillar', { Accent: towerAccent });
      if (tower) { tower.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)); g.add(tower); }
      if (tower && space) { const v = this.templeVoid(85); v.rotation.x = -Math.PI / 2; v.rotation.z = this.mouths.length * 1.7; v.position.y = 99; g.add(v); } // (the void in its bowl)
      if (tower && jungle) { // its top is a clock face: working hands on it, told from the player's side
        const f = new THREE.Group(); f.position.y = 112; g.add(f); const hs = ['CkHandM', 'CkHandH'].map(n => { const q = this.modelPiece('clockwood', n); q.scale.multiplyScalar(0.72); f.add(q); return q; }); hs[0].position.y = 1.4;
        this.clockTops.push({ m: hs[0], h: hs[1], off: 0.6 + this.mouths.length * 1.9 });
      }
      if (tower && jet) this.jets.push({ ...this.addFlame(g, tower.rotation.y, jetGlow, this.jets.length), fan: tower.getObjectByName('JetFan') });
      if (!tower) { // (a plain column, only where there's no tower model: one made and never added would never be freed)
        const col = new THREE.Mesh(new THREE.CylinderGeometry(CFG.pillar, CFG.pillar + 4, 96, 64), pillarMat);
        col.position.y = 48;
        col.castShadow = col.receiveShadow = true;
        g.add(col);
      }
      if (!tower) for (const [y, r] of [[5, CFG.pillar + 4], [92, CFG.pillar]]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(r, 4, 8, 48), bandMat);
        band.rotation.x = Math.PI / 2;
        band.position.y = y;
        g.add(band);
      }
      if (neon && !tower) { // LED rings that light up in a chase, and LED strips running up the column
        for (let k = 0; k < 4; k++) {
          const led = new THREE.Mesh(new THREE.TorusGeometry(CFG.pillar + 1.5, 2, 6, 48), this.glow(th.accent));
          led.rotation.x = Math.PI / 2;
          led.position.y = 22 + k * 18;
          g.add(led);
          this.leds.push({ mat: led.material, k, base: th.accent });
        }
        for (let k = 0; k < 12; k++) {
          const a = k * Math.PI / 6, strip = new THREE.Mesh(new THREE.BoxGeometry(3, 70, 3), this.glow('#ff2fd6'));
          strip.position.set(Math.cos(a) * (CFG.pillar + 1.5), 52, Math.sin(a) * (CFG.pillar + 1.5));
          g.add(strip);
          this.leds.push({ mat: strip.material, k: k + 10, base: '#ff2fd6' });
        }
      }
      if (this.tallScreen(m, pl)) { // a broadcast mast on the far pillars: the bot's big screen sits on top (buildDisplays)
        const mastMat = mat3('#3a4054', { metalness: 0.6, roughness: 0.35 });
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(9, 13, 50, 16), mastMat);
        mast.position.y = 118; g.add(mast);
        for (const y of [100, 138]) { const r = new THREE.Mesh(new THREE.TorusGeometry(12, 3, 6, 20), bandMat); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); }
      }
      const mouth = new THREE.Group(), mr = CFG.pillar + (tower ? 9 : 2); // (in front of the tower's chute gate)
      mouth.position.set(Math.cos(a) * mr, 22, Math.sin(a) * mr);
      mouth.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)); // its +z faces the middle
      g.add(mouth);
      mouth.add(new THREE.Mesh(new THREE.CircleGeometry(18, 28), new THREE.MeshBasicMaterial({ color: 0x07080f })));
      const ringMat = mat3(color, { emissive: color, emissiveIntensity: 0.2, metalness: 0.5 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(20, 3.5, 8, 32), ringMat);
      mouth.add(ring);
      const mo = { pl, ring, ringMat };
      if (neon) { mo.halo = this.halo(color, 90); mo.halo.position.z = 4; mouth.add(mo.halo); }
      if (m.vault) { // the sign floating over the pillar: bolts that hole still needs
        mo.signCanvas = document.createElement('canvas');
        mo.signCanvas.width = 128; mo.signCanvas.height = 112;
        mo.signTex = new THREE.CanvasTexture(mo.signCanvas);
        mo.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: mo.signTex }));
        mo.sign.scale.set(80, 70, 1);
        mo.sign.position.set(Math.cos(a) * 20, 150, Math.sin(a) * 20);
        g.add(mo.sign);
      }
      this.mouths.push(mo);
    }

    this.buildHazards(m);
    this.buildVaultParts(m);
    this.buildBackdrop(m);
    // Sky Dock sags when a thruster dies: its hull and side pods tip with the deck (they hang from root, not the sky)
    if (this.jets.length && this.backdrop) for (const o of [this.backdrop.hull, ...this.backdrop.pods.map(p => p.g)]) root.add(o);
    // Lights Out: one big lamp high over the arena, with a faint beam of light down to it (see lightArena)
    this.blackout = !!(m.stage && m.stage.blackout);
    this.headlights = [];
    if (this.blackout) {
      const lamp = this.overhead = new THREE.SpotLight(0xfff1c4, 2.2, 2200, 0.62, 0.45, 1);
      lamp.position.set(0, 1000, 120);
      lamp.target.position.set(0, 0, 0);
      lamp.castShadow = true;
      lamp.shadow.mapSize.set(1024, 1024);
      root.add(lamp, lamp.target);
      this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const beam = new THREE.Mesh(new THREE.ConeGeometry(440, 1000, 40, 1, true), this.beamMat);
      beam.position.set(0, 500, 60);
      root.add(beam);
    }
    m.gates3d = this.cores.map(c => !!c); // (walls with a 3D gate: the floor doesn't paint their goal band, see Match.drawArena)
    this.sleds = m.players.map(p => this.makeSled(p));
    this.buildDisplays(m);
    this.bolts = [];
    this.prewarm(m, slowly);
  },

  // Everything that stands in the field: buoys or beacons, cargo pods, bolt printers, the rotor, lava pools, the
  // stage's sky hazards (js/sky.js), and pools for debris pods (dropped by bosses) and power-up crates, which come
  // and go.
  buildHazards(m) {
    // the bumpers: hover buoys bobbing over the floor, or on Lights Out beacon pylons with a lamp on top (lit when
    // the arena's lamp dies). mt flashes when a bolt kicks off it.
    const beacon = !!(m.stage && m.stage.blackout), hull = mat3('#3a4054', { metalness: 0.65, roughness: 0.3 });
    this.buoys = m.bumpers.map(bp => {
      const g = new THREE.Group(), body = new THREE.Group(), mt = mat3('#5d6680', { metalness: 0.6, roughness: 0.3, emissive: '#000000' });
      const glowMat = new THREE.MeshBasicMaterial({ color: beacon ? '#ffe9a0' : m.theme.accent });
      if (beacon) { // a hexagonal pylon, a glowing band, a lamp on top
        const post = new THREE.Mesh(new THREE.CylinderGeometry(bp.r * 0.8, bp.r, 46, 6), mt);
        post.position.y = 23;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(bp.r * 0.92, bp.r * 0.92, 4, 6), glowMat);
        band.position.y = 30;
        const lampMat = new THREE.MeshBasicMaterial({ color: '#4a4636' });
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(8, 14, 10), lampMat);
        lamp.position.y = 52;
        const halo = this.halo('#ffe9a0', 120);
        halo.position.y = 52;
        post.castShadow = true;
        body.add(post, band, lamp, halo);
        g.add(body);
        this.root.add(g);
        return { g, body, mt, bp, lampMat, halo };
      }
      const hm = this.homeOf(m), relic = this.jungle ? this.modelPiece('clockwood', 'CkBell') : hm && hm.bumper && this.modelPiece(hm.model, hm.bumper);
      if (relic) { // the Clockwork Forest's: an alarm clock's bell (radius ~27); the later homes' own (HOMES)
        relic.scale.multiplyScalar(bp.r / 27);
        relic.rotation.y = (bp.x - ARENA.CX) * 0.002;
        body.add(relic);
        g.add(body);
        this.root.add(g);
        return { g, body, mt, bp };
      }
      if (this.jungle) { // a mossy boulder with a carved glyph glowing faintly on top
        mt.color.set('#8d8a78'); mt.metalness = 0; mt.roughness = 0.95; mt.flatShading = true;
        const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(bp.r * 1.08, 1), mt);
        const pos = rock.geometry.attributes.position;
        for (let k = 0; k < pos.count; k++) { // lumpy (the same lumps on every corner of a shared vertex)
          const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k), n = 1 + 0.12 * Math.sin(x * 0.4 + z * 0.3) * Math.cos(y * 0.5);
          pos.setXYZ(k, x * n, y * n * 0.78, z * n);
        }
        rock.geometry.computeVertexNormals();
        rock.position.y = bp.r * 0.6;
        rock.rotation.y = bp.x * 0.01;
        rock.castShadow = rock.receiveShadow = true;
        const moss = new THREE.Mesh(new THREE.SphereGeometry(bp.r * 0.95, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3),
          mat3('#5f8f34', { roughness: 1, metalness: 0, flatShading: true }));
        moss.position.y = bp.r * 0.72;
        moss.scale.y = 0.8;
        const glyph = new THREE.Mesh(new THREE.RingGeometry(5, 8, 16), glowMat);
        glyph.rotation.x = -Math.PI / 2;
        glyph.position.y = bp.r * 1.5;
        body.add(rock, moss, glyph);
        g.add(body);
        this.root.add(g);
        return { g, body, mt, bp };
      }
      // a buoy: a rounded hull with a glowing ring, a little mast with a light, thrusters glowing underneath
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(bp.r, bp.r * 0.6, 14, 24), hull);
      lower.position.y = 0;
      const upper = new THREE.Mesh(new THREE.SphereGeometry(bp.r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), mt);
      upper.scale.y = 0.55;
      upper.position.y = 7;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(bp.r + 1, 2.6, 8, 28), glowMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 6;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 16, 6), hull);
      mast.position.y = 20;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 8), glowMat);
      tip.position.y = 29;
      const jet = new THREE.Mesh(new THREE.CircleGeometry(bp.r * 0.5, 20), new THREE.MeshBasicMaterial({ color: '#78e6ff' }));
      jet.rotation.x = Math.PI / 2;
      jet.position.y = -7.2;
      for (const o of [lower, upper]) o.castShadow = true;
      const model = this.arenaPiece('BuoyBody', { Body: mt, Glow: glowMat }); // the Blender buoy, when it's loaded
      if (model) { mt.color.set('#b4bccf'); mt.metalness = 0.2; body.add(model, jet); jet.position.y = -12; } else
      body.add(lower, upper, ring, mast, tip, jet);
      const glow = this.halo('#78e6ff', bp.r * 3); // (its thrusters' glow on the floor)
      glow.position.y = 1;
      g.add(body, glow);
      this.root.add(g);
      return { g, body, mt, bp, buoy: true };
    });
    this.junk = [];
    this.crates = []; this.crateT = null;

    // lava: each pool glows and lights up whatever passes near it
    this.lavaLights = m.lava.map(pool => {
      const R0 = pool.r0 || pool.r;
      const glow = new THREE.Mesh(new THREE.CircleGeometry(R0 * 1.15, 32), this.glow('#ff7a2f'));
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(pool.x - ARENA.CX, 0.6, pool.y - ARENA.CY);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R0 * 1.2, 5, 8, 32), mat3('#3a2622', { roughness: 0.9 }));
      rim.rotation.x = Math.PI / 2;
      rim.position.set(pool.x - ARENA.CX, 2, pool.y - ARENA.CY);
      const light = new THREE.PointLight('#ff7a2f', 1.2, 230);
      light.position.set(pool.x - ARENA.CX, 30, pool.y - ARENA.CY);
      this.root.add(glow, rim, light);
      return { light, glow, rim, pool, k: pool.x + pool.y };
    });
    // rotor deck: the sweeper arm is a two-bladed rotor on a turbine hub, its tips lit (turned in placeHazards)
    this.armMesh = null;
    if (m.arm) {
      const g = new THREE.Group(), A = m.arm, bladeMat = mat3('#dfe4ee', { metalness: 0.4, roughness: 0.35 });
      const blades = this.armBlades = new THREE.Group(); // (scaled out along x as the rotor unfolds)
      g.add(blades);
      for (const s of [-1, 1]) {
        const blade = rbox3(A.len - 14, 10, A.th * 2, 4, bladeMat);
        blade.position.set(s * (A.len / 2 + 7), 18, 0);
        blade.rotation.x = s * 0.18; // (a little pitch, like a real blade)
        blade.castShadow = true;
        const tip = box3(10, 11, A.th * 2 + 1, new THREE.MeshBasicMaterial({ color: s > 0 ? '#ff3355' : '#7CFC9A' }));
        tip.position.set(s * (A.len - 4), 18, 0);
        blades.add(blade, tip);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(18, 24, 34, 20), mat3('#3a4054', { metalness: 0.65, roughness: 0.3 }));
      hub.position.y = 17;
      const cowl = new THREE.Mesh(new THREE.SphereGeometry(16, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat3('#8a93a8', { metalness: 0.8, roughness: 0.2 }));
      cowl.position.y = 34;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 6, 12), this.glow('#ffcc33'));
      cap.position.y = 50;
      hub.castShadow = true;
      g.add(hub, cowl, cap);
      this.root.add(g);
      this.armMesh = g;
    }
    // storm: the twister, an open spinning funnel (shown while one crosses the field)
    const twMat = new THREE.MeshBasicMaterial({ color: 0xdce9f5, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
    this.twisterMesh = new THREE.Mesh(new THREE.CylinderGeometry(70, 14, 190, 24, 6, true), twMat);
    this.twisterMesh.visible = false;
    this.root.add(this.twisterMesh);
    // conveyor belts: low hazard-yellow rails along both edges of each belt
    if (m.belts) {
      const railMat = mat3('#f2c230', { metalness: 0.4, roughness: 0.5 });
      for (const s of [-1, 1]) {
        for (const vertical of [false, true]) {
          const rail = box3(vertical ? 6 : ARENA.S, 7, vertical ? ARENA.S : 6, railMat);
          rail.position.set(vertical ? s * 37 : 0, 3.5, vertical ? 0 : s * 37);
          this.root.add(rail);
        }
      }
    }
    // sky foundry: white cargo pods with glowing seams riding the belts (they sink below the floor into their
    // hatches), and bolt printers between the belts: a hex base, an emitter, a ring that glows before they fire
    const cs = FACTORY.crate * 2, podMat = mat3('#dfe4ee', { metalness: 0.35, roughness: 0.35 }), seamMat = new THREE.MeshBasicMaterial({ color: '#78e6ff' });
    this.crateMeshes = m.crates.map(() => {
      const g = new THREE.Group(), body = rbox3(cs, 32, cs, 9, podMat);
      body.position.y = 17;
      g.add(body);
      for (const y of [9, 25]) { const seam = box3(cs + 1, 2.2, cs + 1, seamMat); seam.castShadow = false; seam.position.y = y; g.add(seam); }
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(6, 7, 4, 12), mat3('#3a4054', { metalness: 0.6 }));
      cap.position.y = 35;
      const light = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffcc33' }));
      light.position.y = 38.5;
      g.add(cap, light);
      this.root.add(g);
      return g;
    });
    this.hopperMeshes = m.hoppers.map(h => {
      const g = new THREE.Group(), ringMat = mat3('#ffa94d', { emissive: '#ffa94d', emissiveIntensity: 0, metalness: 0.4 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(h.r + 2, h.r + 5, 10, 6), mat3('#3a4054', { metalness: 0.6, roughness: 0.35 }));
      base.position.y = 5;
      const emitter = new THREE.Mesh(new THREE.CylinderGeometry(h.r * 0.45, h.r * 0.6, 26, 12), mat3('#8a93a8', { metalness: 0.75, roughness: 0.25 }));
      emitter.position.y = 22;
      const lens = new THREE.Mesh(new THREE.SphereGeometry(h.r * 0.42, 14, 10), ringMat);
      lens.position.y = 37;
      for (const o of [base, emitter]) o.castShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(h.r + 2, 3, 8, 28), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 11;
      g.add(base, emitter, lens, ring);
      g.position.set(h.x - ARENA.CX, 0, h.y - ARENA.CY);
      this.root.add(g);
      return { g, ringMat, h };
    });
    // storm: jagged lightning bolts from the sky, and a light that flashes with each strike
    this.zapBolts = [];
    this.chargeGlow = null; // (the Thunder Works' crackle on a thruster about to be struck, made by placeWeather)
    if (m.storm) {
      this.stormLight = new THREE.PointLight('#e8fbff', 0, 700);
      this.root.add(this.stormLight);
    }
    this.skyParts = m.sky.map(h => h.build3d(this)); // the stage's signature hazards (js/sky.js)
    this.bossParts = null;
    if (m.boss) this.buildBoss(m.boss);
  },

  // Things that only turn up mid-match (power-up crates, extra bolts, junk pods, the bolts' skins) would each compile
  // their shaders and upload their textures the first time they appear: a stutter in the middle of play. So one of
  // each is made now, while the scene is built (under the VS screen), compiled and uploaded, then hidden: the crates,
  // bolts and pods wait in their pools to be used, the skins stay hidden (keeping their shaders alive).
  prewarm(m, slowly) {
    const r = this.renderer, made = [];
    for (const type of m.powerupTypes()) { const cr = this.makeCrate(type); this.crates.push(cr); made.push(cr.g); }
    for (let k = 0; k < 2; k++) { const o = this.makeBolt(); this.bolts.push(o); made.push(o.g); o.ghost.visible = o.mag.visible = true; made.push(o.ghost, o.mag); }
    if (m.boss) { const j = this.makeJunk(); this.junk.push(j); made.push(j); }
    if (m.boss && m.boss.def.kegs && this.bossParts) { const k = this.makeKeg(); (this.bossParts.kegs = this.bossParts.kegs || []).push(k); made.push(k.g); } // (Rustbeard's)
    const skins = new THREE.Group();
    for (const id of this.ballIds()) skins.add(this.ballModel(id));
    skins.position.y = -400; // (out of sight under the deck)
    this.root.add(skins);
    made.push(skins);
    // (one render with them all showing compiles their shaders and uploads their textures: this three.js can't
    // compile ahead of a first render; they sit out of sight, under the deck or at the arena's middle for a frame)
    // (only what's in the camera's view gets compiled: culling is off for them for this one render. Everything else
    // the scene keeps hidden until it's needed, effects that switch on mid-match, is shown for it too.)
    for (const o of made) o.visible = true;
    for (const o of made) if (o !== skins && o.parent === this.root) o.position.set(0, -300, 0); // (a bolt's ring and glow stay put on it)
    const hidden = [], culled = [];
    this.scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const done = () => {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      for (const o of made) o.visible = false;
      this.keepShaders();
    };
    if (!slowly) { r.render(this.scene, this.camera); done(); return; }
    // a few things at a time, picked by layer: a camera that sees only layer WARM, the lights in it from the start
    // (a shader depends on them)
    const cam = this.camera.clone(), L = this.WARM, list = [];
    cam.layers.set(L);
    this.scene.traverse(o => { if (o.isLight) o.layers.enable(L); else if (o.material) list.push(o); });
    this.warm = { list, cam, done, at: 0, n: 6 };
  },
  WARM: 20,
  // The next bit of a slow build, about ms long (one shader can take longer): call it each frame under the VS screen
  // until it says true. Compiling an arena's 60 or so shaders in one go froze the screen for a second or two on slower PCs.
  warmStep(ms = 10) {
    const w = this.warm; if (!w) return true;
    const t0 = performance.now(), L = this.WARM;
    while (w.at < w.list.length) {
      const some = w.list.slice(w.at, w.at + w.n), t = performance.now();
      for (const o of some) o.layers.enable(L);
      this.renderer.render(this.scene, w.cam);
      for (const o of some) o.layers.disable(L);
      w.at += some.length;
      const d = performance.now() - t; w.n = d > ms * 0.6 ? Math.max(1, w.n >> 1) : Math.min(200, w.n * 2);
      if (performance.now() - t0 > ms * 0.6) return false;
    }
    this.warm = null; w.done();
    return true;
  },
  // three.js throws a shader away with the last material that used it, so every arena compiled them all again. Kept,
  // the next arena only compiles what it alone has.
  keepShaders() { for (const p of this.renderer.info.programs) if (!p.kept) { p.kept = true; p.usedTimes++; } },

  // ---------- pillar displays ----------

  // The pillars are screens. Each bot has the pillar next to its side (you bottom-left, left bot top-left, top bot
  // top-right, right bot bottom-right). Its flat top is a display (name, lives, ability, boost, running power-ups;
  // what it just used or picked up flashes there instead of a pop-up over the field), and a ring of LEDs in the
  // bot's color wraps around its side as a health meter. (Not in the vault: its pillars show the holes' counts.)
  // Stages with towers: 'screens' put a broadcast mast on the two far pillars, with a big upright screen on top.
  tallScreen(m, pl) { return !!(this.pillarScreens && m.stage && /^(screens|thrusters)$/.test(m.stage.towers) && pl.sy < 0 && !m.vault); },

  // A thruster's exhaust under the dock: an outer flame cone, a hot white-blue core and a glow at the nozzle, all
  // additive, out of the nozzle the Blender thruster angles out and down past the dock's corner (its throat and axis
  // are in arena.py's thruster()). rotY: the thruster's turn. k: its index (the match's pillar order).
  // animateJets makes them roar, sputter and die.
  addFlame(g, rotY, glowMat, k) {
    const add = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const turn = new THREE.Group(), flame = new THREE.Group();
    turn.rotation.y = rotY;
    g.add(turn);
    flame.position.set(0, -20.5, -198.8);
    flame.rotation.x = Math.PI / 3; // (its -y down the nozzle's axis)
    turn.add(flame);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(46, 280, 24, 1, true), add('#3aa8ff', 0.55));
    const core = new THREE.Mesh(new THREE.ConeGeometry(28, 170, 20, 1, true), add('#e8fbff', 0.8));
    for (const [c, h] of [[outer, 280], [core, 170]]) { c.rotation.x = Math.PI; c.position.y = -h / 2; flame.add(c); }
    const glow = this.halo('#78e6ff', 220);
    glow.position.y = -15;
    flame.add(glow);
    // dark smoke puffs that billow up out of it while it's failing (recycled; the game camera sees these best)
    const smoke = [], tex = this.smokeTex || (this.smokeTex = this.puffTexture());
    for (let n = 0; n < 14; n++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#3b3f4a', transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false;
      g.add(s);
      smoke.push({ s, age: 9, life: 1 });
    }
    return { k, flame, outer, core, glow, glowMat, power: 1, smoke, puffT: 0 };
  },

  // The thrusters' flames follow how hard each is firing (Match.jetPower), with a flicker; a dead one goes dark.
  animateJets(m) {
    const t = m.time, dt = Math.min(0.1, Math.max(0, t - (this.jetsT === undefined ? t : this.jetsT))); // (real time: any refresh rate)
    this.jetsT = t;
    for (const J of this.jets) {
      const want = m.jetPower ? m.jetPower(J.k) : 1;
      J.power += (want - J.power) * 0.35;
      const p = J.power, fl = 1 + Math.sin(t * 31 + J.k * 2) * 0.06 + Math.sin(t * 53 + J.k) * 0.04;
      J.flame.visible = p > 0.03;
      J.flame.scale.set(0.6 + p * 0.4, p * fl, 0.6 + p * 0.4);
      J.outer.material.opacity = 0.55 * p;
      J.core.material.opacity = 0.8 * p;
      J.glow.material.opacity = p;
      J.glowMat.color.setRGB(0.47 * p + 0.06, 0.9 * p + 0.06, 1 * p + 0.08); // its vents and nozzle throat dim with it
      const pl = m.pillars[J.k];
      // the intake fan: it spools down slowly when its thruster dies and back up when it catches (kept under a
      // fifth of a blade's gap per frame, or it strobes and seems to spin backwards)
      J.spin = (J.spin === undefined ? 1 : J.spin) + (want - (J.spin === undefined ? 1 : J.spin)) * Math.min(1, dt * 1.2);
      if (J.fan) J.fan.rotation.y += dt * 5.5 * J.spin;
      if (want < 0.95 && (J.puffT -= dt) <= 0) { // a new puff, pouring out of its vents on the arena side
        const P = J.smoke.find(q => q.age >= q.life);
        if (P) {
          const side = Math.random() < 0.5 ? 1 : -1, a = Math.atan2(-pl.sy, -pl.sx) + side * 0.75; // (the vents flank the chute)
          P.age = 0; P.life = rand(1.2, 1.8); P.vx = Math.cos(a) * 60; P.vz = Math.sin(a) * 60;
          P.s.position.set(Math.cos(a) * 120, 35, Math.sin(a) * 120);
          P.s.material.color.set(want > 0.5 ? '#5a5f6c' : '#24262e');
        }
        J.puffT = rand(0.07, 0.13);
      }
      for (const P of J.smoke) {
        P.age += dt;
        const f = P.age / P.life;
        P.s.visible = f < 1;
        if (f >= 1) continue;
        P.s.position.x += P.vx * dt; P.s.position.z += P.vz * dt; P.s.position.y += 90 * dt;
        P.s.scale.setScalar(80 + f * 170);
        P.s.material.opacity = Math.min(1, f * 5) * (1 - f);
      }
    }
    // the hull's pods on that corner's side (the ones in view from the game camera) sputter and die with it
    const bd = this.backdrop;
    if (bd) for (const P of bd.pods) { // (runs after animateBackdrop's flicker: squashes the flame by the power)
      let p = 1;
      for (const J of this.jets) { const pl = m.pillars[J.k]; if (P.sx === pl.sx && (P.sz === pl.sy || P.sz === 0)) p = Math.min(p, J.power); }
      P.flame.visible = p > 0.03;
      P.flame.scale.y *= p;
      P.flame.material.opacity = 0.75 * p;
      P.halo.material.opacity = p;
      P.band.material.emissiveIntensity = 0.6 * p;
    }
  },

  // The players' screens and LED health rings on the corner pillars: off for now (they need a better home; the
  // health bars over the sleds show the lives meanwhile). Flip pillarScreens back on to bring them back.
  pillarScreens: false,

  buildDisplays(m) {
    this.displays = [];
    if (m.vault || !this.pillarScreens) return;
    const corner = [[-1, 1], [-1, -1], [1, -1], [1, 1]], R = CFG.pillar, n = 28;
    m.players.forEach((p, i) => {
      const [sx, sy] = corner[i], pl = m.pillars.find(q => q.sx === sx && q.sy === sy);
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 200;
      const tex = new THREE.CanvasTexture(canvas);
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const px = pl.x - ARENA.CX, pz = pl.y - ARENA.CY;
      if (this.tallScreen(m, pl)) { // a big upright screen in a frame on top of the mast, turned to face the camera
        const g = new THREE.Group();
        g.position.set(px, 186, pz);
        g.rotation.order = 'YXZ';
        g.rotation.y = Math.atan2(this.camPos.x - px, this.camPos.z - pz);
        g.rotation.x = -0.62; // (tipped back to face the camera above)
        const frameMat = mat3('#262b3c', { metalness: 0.6, roughness: 0.4 });
        const frame = new THREE.Mesh(new THREE.BoxGeometry(230, 150, 14), frameMat);
        frame.position.z = -8; g.add(frame);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(238, 158, 6), this.glow(p.char.color));
        rim.position.z = -14; g.add(rim);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(218, 136), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
        g.add(screen);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(6, 12, 8), this.glow('#ff4d5e')); // (a red light on top)
        beacon.position.set(0, 82, -10); g.add(beacon);
        this.root.add(g);
      } else {
        // the top screen reads upright from the camera: flat on the near pillars, tilted up toward the camera like a
        // console monitor on the far ones (seen at a shallower angle, they'd be too small to read lying flat)
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(190, 119), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
        const tilt = sy < 0 ? 0.75 : 0;
        screen.rotation.x = -Math.PI / 2 + tilt;
        screen.position.set(px, 99 + 59.5 * Math.sin(tilt), pz); // (just over the tower's top deck)
        this.root.add(screen);
      }
      // the LED health ring around its side (lit segments = lives left)
      const leds = Array.from({ length: n }, (_, k) => {
        const a = k / n * Math.PI * 2, mt = new THREE.MeshBasicMaterial({ color: p.char.color });
        const led = new THREE.Mesh(new THREE.BoxGeometry(R * 2 * Math.PI / n - 5, 16, 3), mt);
        led.position.set(pl.x - ARENA.CX + Math.cos(a) * (R + 1.5), 66, pl.y - ARENA.CY + Math.sin(a) * (R + 1.5));
        led.rotation.y = -a + Math.PI / 2;
        this.root.add(led);
        return mt;
      });
      this.displays.push({ p, canvas, tex, leds, n: i });
    });
  },

  // The LED health ring: lit in the bot's color for the lives it has left, flashing white when it's scored on.
  paintLeds(d, m) {
    const p = d.p, lit = p.alive ? Math.ceil(d.leds.length * p.lives / (p.maxLives || m.maxLives)) : 0;
    const flash = p.lifeFlash > 0 && Math.floor(p.lifeFlash * 16) % 2;
    d.leds.forEach((mt, k) => {
      mt.color.set(flash ? '#ffffff' : m.teams ? TEAMS[p.team].color : p.char.color);
      if (k >= lit) mt.color.multiplyScalar(0.12);
    });
  },

  paintDisplay(d, m) {
    const p = d.p, g = d.canvas.getContext('2d'), co = m.callouts.find(c => c.p === p);
    g.clearRect(0, 0, 320, 200);
    g.fillStyle = 'rgba(12,15,35,0.9)';
    roundRect(g, 5, 5, 310, 190, 22); g.fill();
    g.lineWidth = 7;
    g.strokeStyle = co ? co.color : p.lifeFlash > 0 && Math.floor(p.lifeFlash * 16) % 2 ? '#ffffff' : p.char.color;
    g.stroke();
    g.globalAlpha = p.alive || co ? 1 : 0.55;
    // its portrait: the robot's own face screen, live (it grins when it scores, winces when it's hit), else its icon
    const sled = this.sleds && this.sleds[d.n], face = sled && sled.bot.userData.face;
    let nx = 76;
    if (face) {
      g.save(); roundRect(g, 14, 14, 104, 56, 10); g.clip();
      g.drawImage(face.canvas, 14, 14, 104, 56); g.restore();
      g.lineWidth = 3; g.strokeStyle = p.char.color; roundRect(g, 14, 14, 104, 56, 10); g.stroke();
      nx = 128;
    } else drawBot(g, 40, 46, 22, p.char.color, 40, 160, p.char.id);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = 'bold 30px system-ui, sans-serif';
    g.fillStyle = p.ctrl ? '#ffcc33' : '#ffffff';
    g.fillText(m.tag(p), nx, 42, (m.boss ? 124 : 224) - (nx - 76)); // (room for DMG in boss fights)
    if (m.boss && !p.sitOut) { // boss fights: damage dealt, top right
      g.textAlign = 'right';
      g.font = 'bold 22px system-ui, sans-serif';
      g.fillStyle = m.boss.def.color;
      g.fillText(`DMG ${p.dmg}`, 296, 42);
      g.textAlign = 'left';
    }
    if (co) { // what it just used or picked up
      const age = co.max - co.life, pop = 1 + Math.max(0, 0.2 - age) * 2;
      g.save();
      g.translate(160, 132);
      g.scale(pop, pop);
      if (co.kind === 'power') drawPowerIcon(g, co.key, -118, 0, 26); else drawAbilityBadge(g, co.key, -118, 0, 30);
      g.fillStyle = co.color;
      g.font = 'bold 28px system-ui, sans-serif';
      g.fillText(co.title, -76, -18, 220);
      g.fillStyle = '#ffffff';
      g.font = '19px system-ui, sans-serif';
      g.fillText(co.info, -76, 18, 220);
      g.restore();
      return;
    }
    if (p.sitOut || !p.alive) {
      g.font = 'bold 32px system-ui, sans-serif';
      g.fillStyle = '#ffffff';
      g.fillText(p.sitOut ? 'SITS OUT' : 'SCRAPPED', 22, 112);
      g.font = '20px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillText(p.sitOut ? `${m.boss && m.boss.solo ? 'A one-on-one boss fight' : 'The boss has the top wall'}  ·  +${CUP.sitOutPoints} pts` : m.boss ? '' : `Finished ${ordinal(p.place)}`, 22, 150, 280);
      return;
    }
    // lives
    const max = p.maxLives || m.maxLives, hf = p.lives / max;
    g.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(g, 20, 78, 222, 24, 12); g.fill();
    g.fillStyle = m.teams ? TEAMS[p.team].color : hf > 0.3 ? '#ff5d73' : '#ff2e4d'; // 2v2: the team's shared lives
    if (p.lives > 0) { roundRect(g, 20, 78, Math.max(24, 222 * hf), 24, 12); g.fill(); }
    g.font = 'bold 30px system-ui, sans-serif';
    g.fillStyle = '#ffffff';
    g.fillText(p.lives, 254, 91);
    // ability (its name once charged) and boost
    const ab = p.ability, af = p.armed ? 1 : 1 - p.abilityCd / ab.cd, ready = p.abilityCd <= 0 && !p.armed;
    drawAbilityBadge(g, p.char.ability, 34, 126, 15);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(g, 56, 115, 186, 22, 11); g.fill();
    g.globalAlpha = ready ? 0.65 + Math.sin(m.time * 8) * 0.35 : 0.6;
    g.fillStyle = ab.color;
    roundRect(g, 56, 115, Math.max(22, 186 * af), 22, 11); g.fill();
    g.globalAlpha = 1;
    if (ready || p.armed) {
      g.font = 'bold 15px system-ui, sans-serif';
      g.fillStyle = '#10142e';
      g.fillText(p.armed ? 'ARMED' : ab.name.toUpperCase(), 66, 127);
    }
    const full = CFG.boostCooldown / p.char.boost;
    g.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(g, 20, 146, 222, 12, 6); g.fill();
    g.fillStyle = p.boostCd <= 0 ? '#ffb347' : '#8a6a40';
    roundRect(g, 20, 146, Math.max(12, 222 * (1 - p.boostCd / full)), 12, 6); g.fill();
    // power-ups it has running
    let x = 20;
    for (const key of ['magnet', 'grow', 'turbo', 'shield']) {
      if (!(p[key] > 0)) continue;
      g.fillStyle = '#1c2133';
      roundRect(g, x, 164, 68, 24, 8); g.fill();
      g.strokeStyle = POWERUPS[key].color;
      g.lineWidth = 3;
      g.stroke();
      drawPowerIcon(g, key, x + 14, 176, 10);
      g.font = 'bold 17px system-ui, sans-serif';
      g.fillStyle = '#ffffff';
      g.fillText(`${Math.ceil(p[key])}s`, x + 30, 177);
      x += 74;
    }
  },

  // ---------- the boss: a big robot standing on the far wall ----------

  // A walking war machine with its back to the top wall: a raised hull over its glowing furnace mouth (its goal),
  // a row of jointed legs whose heavy feet stand in front of the mouth, shoulder cannons outside the legs, an
  // upper body and an angry head (crowned for the king).
  buildBoss(B) {
    if (B.sled) { // Captain Rustbeard rides a sled like the bots: theirs, with his own (bigger) pilot on it
      const sled = this.makeSled(B.p), gi = B.def.giant || { pilot: 1.45, deck: [1, 1], lift: 0 };
      sled.bot.scale.multiplyScalar(gi.pilot); // (Bowser-sized next to the others)
      if (sled.kit) sled.kit.sled.scale.set(100, 100 * gi.deck[0], 100 * gi.deck[1]);
      sled.lift = gi.lift;
      this.bossParts = { sled };
      return;
    }
    const src = this.models['boss:' + (B.def.guard === 'hands' ? 'junkking' : 'compactor')];
    if (src && src.getObjectByName('Part_Throne')) { this.buildScrapKing(B, src); return; } // (the Junk King: junkking.js)
    if (src) { this.buildBossModel(B, src); return; }
    if (B.def.guard === 'hands') { this.buildKing(B); return; }
    const d = B.def, W2 = d.w, depth = 2 * d.h + 22, span = B.span, fh = d.footH, hw = W2 * 0.42;
    const g = new THREE.Group(), parts = { g, depth };
    this.root.add(g);
    const steel = mat3('#3b4055', { metalness: 0.55, roughness: 0.4 }), dark = mat3('#23252e', { metalness: 0.6, roughness: 0.35 });
    parts.torsoMat = mat3('#566078', { metalness: 0.45, roughness: 0.4 });
    parts.colors = ['#566078', '#74384a'];
    parts.mouthColor = '#ff7a1a';
    const accent = mat3(d.color, { metalness: 0.4, roughness: 0.35, emissive: d.color, emissiveIntensity: 0.25 });
    const chrome = mat3('#c9d4e3', { metalness: 0.85, roughness: 0.2 }), stripes = new THREE.MeshStandardMaterial({ map: this.stripeTexture(), roughness: 0.6 });
    // the hull: an armoured six-sided drum lying along the wall, raised on its legs; under its front, the furnace
    // mouth glows between two solid side skirts
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(depth * 0.5, depth * 0.5, W2 * 2, 6), parts.torsoMat);
    hull.rotation.z = Math.PI / 2;
    hull.position.set(0, 96, depth / 2);
    hull.castShadow = hull.receiveShadow = true;
    g.add(hull);
    for (const s of [-1, 1]) { // end caps in its color
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(depth * 0.42, depth * 0.42, 8, 6), accent);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(s * (W2 + 2), 96, depth / 2);
      g.add(cap);
    }
    const lip = box3(W2 * 2 - 10, 12, 4, stripes);
    lip.position.set(0, 50, depth - 4);
    g.add(lip);
    for (const s of [-1, 1]) {
      const skirt = box3(W2 - span, 46, depth * 0.8, steel);
      skirt.position.set(s * (span + (W2 - span) / 2), 23, depth * 0.55);
      g.add(skirt);
    }
    parts.mouthMat = new THREE.MeshStandardMaterial({ color: '#ff7a1a', emissive: '#ff7a1a', emissiveIntensity: 1 });
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(span * 2, 46, 10), parts.mouthMat);
    mouth.position.set(0, 23, depth - 16);
    g.add(mouth);
    for (let x = -span + 10; x < span - 4; x += 16) { // furnace grate
      const bar = box3(3, 46, 3, dark);
      bar.position.set(x, 23, depth - 10);
      g.add(bar);
    }
    // on top: armour plates with hazard edges, a glowing power core, and two exhaust stacks
    for (const s of [-1, 1]) {
      const plate = box3(W2 * 0.7, 10, depth * 0.62, steel);
      plate.position.set(s * W2 * 0.5, 150, depth * 0.5);
      plate.rotation.z = -s * 0.12;
      g.add(plate);
      const edge = box3(W2 * 0.7, 4, 6, stripes);
      edge.position.set(s * W2 * 0.5, 152, depth * 0.81);
      edge.rotation.z = -s * 0.12;
      g.add(edge);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(11, 14, 70, 12), dark);
      stack.position.set(s * W2 * 0.78, 175, depth * 0.2);
      stack.castShadow = true;
      g.add(stack);
      const tip = new THREE.Mesh(new THREE.TorusGeometry(11, 3, 6, 16), accent);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(s * W2 * 0.78, 210, depth * 0.2);
      g.add(tip);
    }
    parts.coreMat = new THREE.MeshStandardMaterial({ color: d.color, emissive: d.color, emissiveIntensity: 1 });
    parts.core = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 8, 6), parts.coreMat);
    parts.core.position.set(0, 152, depth * 0.75);
    g.add(parts.core);
    // the upper body and armoured shoulders, each with a triple-barrel cannon just outside the legs
    const chest = box3(W2 * 0.9, 56, depth * 0.55, parts.torsoMat);
    chest.position.set(0, 168, depth * 0.36);
    g.add(chest);
    parts.muzzles = [];
    parts.guns = [];
    for (const s of [-1, 1]) {
      const cx = s * (W2 - 16);
      const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(30, 38, 44, 8), steel);
      shoulder.position.set(s * (W2 - 14), 158, depth * 0.48);
      shoulder.rotation.z = s * 0.35;
      shoulder.castShadow = true;
      g.add(shoulder);
      for (let k = 0; k < 3; k++) { // spikes on the shoulder
        const spike = new THREE.Mesh(new THREE.ConeGeometry(6, 26, 6), chrome);
        spike.position.set(s * (W2 - 4 + k * 4), 186 - k * 4, depth * (0.3 + k * 0.18));
        spike.rotation.z = -s * 0.6;
        g.add(spike);
      }
      const arm = box3(16, 1, 16, dark);
      this.limb(arm, new THREE.Vector3(s * (W2 - 14), 140, depth * 0.55), new THREE.Vector3(cx, 44, depth - 6));
      g.add(arm);
      const pod = box3(34, 36, 44, steel);
      pod.position.set(cx, 34, depth - 8);
      g.add(pod);
      const band = box3(36, 6, 46, accent);
      band.position.set(cx, 48, depth - 8);
      g.add(band);
      const gun = new THREE.Group(); // spins up while charging a shot
      gun.position.set(cx, 26, depth + 6);
      g.add(gun);
      for (let k = 0; k < 3; k++) {
        const a = k * Math.PI * 2 / 3, bar = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 34, 10), dark);
        bar.rotation.x = Math.PI / 2;
        bar.position.set(Math.cos(a) * 7, Math.sin(a) * 7, 0);
        gun.add(bar);
      }
      const mz = mat3('#11131a', { emissive: d.color, emissiveIntensity: 0 });
      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(10, 2.5, 6, 16), mz);
      muzzle.position.z = 17;
      gun.add(muzzle);
      parts.muzzles.push(mz);
      parts.guns.push(gun);
    }
    // the legs: a thick thigh from the hull, a big knee joint up front, a shin with a chrome piston, and a heavy
    // clawed foot with a hazard (or gold) toe
    const toeTex = this.stripeTexture();
    parts.legs = B.legs.map(l => {
      const thigh = box3(22, 1, 22, steel), stripe = box3(24, 1, 8, accent);
      const shin = box3(15, 1, 15, dark), piston = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1, 8), chrome);
      const knee = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 28, 14), accent);
      knee.rotation.z = Math.PI / 2;
      [thigh, stripe, shin, piston, knee].forEach(o => { o.castShadow = true; g.add(o); });
      const footMat = mat3('#4a5068', { metalness: 0.5, roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0 });
      const foot = new THREE.Group();
      g.add(foot);
      const fw = 2 * (l.hw - 3);
      foot.add(box3(fw, 26, fh - 6, footMat));
      const ankle = box3(fw * 0.5, 14, fh * 0.5, dark);
      ankle.position.y = 18;
      foot.add(ankle);
      for (const cx of [-fw * 0.32, 0, fw * 0.32]) { // claws
        const claw = new THREE.Mesh(new THREE.ConeGeometry(5, 16, 6), chrome);
        claw.rotation.x = Math.PI / 2;
        claw.position.set(cx, -6, fh / 2 + 6);
        foot.add(claw);
      }
      const toeMat = new THREE.MeshStandardMaterial({ map: toeTex, roughness: 0.6, emissive: '#ffd700', emissiveIntensity: 0 });
      const toe = box3(fw + 2, 10, 4, toeMat);
      toe.position.set(0, 2, fh / 2 - 2);
      foot.add(toe);
      return { l, thigh, stripe, shin, piston, knee, foot, footMat, toeMat, toeTex, outer: l.k === 0 || l.k === B.legs.length - 1 };
    });
    // the head, with an angry visor (dizzy and yellow while dazed), and a crown for the king
    const head = parts.head = new THREE.Group();
    head.position.set(0, 226, depth * 0.45);
    g.add(head);
    head.add(box3(hw * 2 + 20, 56, 64, mat3('#4a5068', { metalness: 0.4 })));
    const visor = box3(hw * 2, 24, 3, mat3('#10142e', { roughness: 0.2, metalness: 0.4 }));
    visor.position.z = 32;
    head.add(visor);
    const jaw = box3(hw * 1.6, 14, 50, dark);
    jaw.position.set(0, -32, 6);
    head.add(jaw);
    parts.eyeMat = this.glow(d.color);
    parts.eyes = [-1, 1].map(s => {
      const e = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.62, 9, 2), parts.eyeMat);
      e.position.set(s * hw * 0.5, 0, 34);
      e.rotation.z = s * 0.28;
      head.add(e);
      return e;
    });
    if (d.drones) {
      const gold = mat3('#ffd700', { metalness: 0.8, roughness: 0.25, emissive: '#ffd700', emissiveIntensity: 0.2 });
      for (let k = -2; k <= 2; k++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(7, k % 2 ? 22 : 32, 8), gold);
        spike.position.set(k * 15, 40 + (k % 2 ? 0 : 5), 0);
        head.add(spike);
      }
    } else for (const s of [-1, 1]) { // the Compactor's horns
      const horn = new THREE.Mesh(new THREE.ConeGeometry(9, 44, 8), mat3('#c9d4e3', { metalness: 0.85, roughness: 0.2 }));
      horn.position.set(s * (hw + 12), 26, 0);
      horn.rotation.z = -s * 0.7;
      head.add(horn);
    }
    parts.stars = Array.from({ length: 4 }, () => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 6), this.glow('#ffe066'));
      g.add(s);
      return s;
    });
    parts.drones = [];
    this.bossParts = parts;
  },

  // The Junk King: a crowned giant sitting on a throne of scrap against the wall, its glowing gold hoard (its goal)
  // at its feet, guarded by two huge armoured hands on long jointed arms that sweep back and forth across it.
  // Brass mortars on both sides of the throne fire its bolts.
  buildKing(B) {
    const d = B.def, W2 = d.w, depth = 2 * d.h + 22, span = B.span, fh = d.footH;
    const g = new THREE.Group(), parts = { g, depth, colors: ['#4a2f6e', '#7a2f5c'], mouthColor: '#ffcc33', hands: [] };
    this.root.add(g);
    const gold = mat3('#ffd700', { metalness: 0.85, roughness: 0.25, emissive: '#ffb000', emissiveIntensity: 0.15 });
    const dark = mat3('#23252e', { metalness: 0.6, roughness: 0.35 });
    parts.torsoMat = mat3('#4a2f6e', { metalness: 0.35, roughness: 0.45 });
    // the throne: a heap of scrap along the wall (crates, tires, barrels) under a tall back trimmed in gold
    const junk = ['#8a5a3a', '#5b6378', '#6b4f7a', '#7a6a4a', '#3b4055'].map(c => mat3(c, { roughness: 0.8 }));
    const tire = mat3('#1c1d22', { roughness: 0.9 });
    for (let k = 0; k < 24; k++) {
      const kind = k % 3, mt = junk[k % junk.length];
      const o = kind === 0 ? box3(26 + hash(k) * 30, 20 + hash(k + 9) * 26, 24 + hash(k + 4) * 20, mt)
        : kind === 1 ? new THREE.Mesh(new THREE.TorusGeometry(16, 7, 8, 18), tire)
        : new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 34, 12), mt);
      o.position.set((hash(k + 3) * 2 - 1) * (W2 + 16), 12 + hash(k + 31) * 110, hash(k + 77) * depth * 0.4);
      o.rotation.set(hash(k + 5) * 3, hash(k + 6) * 3, hash(k + 7) * 3);
      o.castShadow = true;
      g.add(o);
    }
    const back = box3(W2 * 1.5, 240, 18, mat3('#2e1f45', { roughness: 0.5 }));
    back.position.set(0, 120, 12);
    g.add(back);
    for (const s of [-1, 1]) {
      const post = box3(14, 260, 22, gold);
      post.position.set(s * W2 * 0.75, 130, 12);
      g.add(post);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(14, 14, 10), gold);
      orb.position.set(s * W2 * 0.75, 268, 12);
      g.add(orb);
    }
    // the hoard at its feet: its goal. Gold glow, a pile of coins, and purple plinths on each side
    parts.mouthMat = new THREE.MeshStandardMaterial({ color: '#ffcc33', emissive: '#ffcc33', emissiveIntensity: 1 });
    const hoard = new THREE.Mesh(new THREE.BoxGeometry(span * 2, 40, 14), parts.mouthMat);
    hoard.position.set(0, 20, depth - 18);
    g.add(hoard);
    for (let k = 0; k < 18; k++) {
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 3, 14), gold);
      coin.position.set((hash(k + 40) * 2 - 1) * (span - 10), 42 + hash(k + 41) * 10, depth - 30 + hash(k + 42) * 20);
      coin.rotation.set(hash(k + 43) * 1.2, 0, hash(k + 44) * 1.2);
      g.add(coin);
    }
    for (const s of [-1, 1]) {
      const plinth = box3(W2 - span, 54, depth * 0.7, parts.torsoMat);
      plinth.position.set(s * (span + (W2 - span) / 2), 27, depth * 0.6);
      g.add(plinth);
    }
    // the king, sitting: lap, a round barrel chest with a gold belt and a glowing gem, a cape, gold shoulders
    const lap = box3(W2 * 1.1, 46, depth * 0.5, parts.torsoMat);
    lap.position.set(0, 74, depth * 0.45);
    g.add(lap);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(62, 24, 18), parts.torsoMat);
    chest.scale.set(1.2, 0.95, 0.85);
    chest.position.set(0, 140, depth * 0.4);
    chest.castShadow = true;
    g.add(chest);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(62, 6, 8, 32), gold);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.2, 0.85, 1);
    belt.position.set(0, 108, depth * 0.4);
    g.add(belt);
    parts.coreMat = new THREE.MeshStandardMaterial({ color: d.color, emissive: d.color, emissiveIntensity: 1 });
    parts.core = new THREE.Mesh(new THREE.OctahedronGeometry(18), parts.coreMat);
    parts.core.position.set(0, 148, depth * 0.4 + 52);
    g.add(parts.core);
    const cape = box3(W2 * 1.4, 170, 5, mat3('#7a1f3a', { roughness: 0.7 }));
    cape.position.set(0, 120, depth * 0.1 + 24);
    g.add(cape);
    for (const s of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12), gold);
      pad.scale.set(1.2, 0.8, 1);
      pad.position.set(s * 78, 170, depth * 0.4);
      g.add(pad);
    }
    // the head: a dark helm with glowing eyes, a cable beard and a big jewelled crown
    const head = parts.head = new THREE.Group();
    head.position.set(0, 228, depth * 0.42);
    g.add(head);
    head.add(box3(74, 58, 60, mat3('#3a2a55', { metalness: 0.4 })));
    const visor = box3(60, 20, 3, mat3('#10142e', { roughness: 0.2, metalness: 0.4 }));
    visor.position.set(0, 4, 31);
    head.add(visor);
    parts.eyeMat = this.glow(d.color);
    parts.eyes = [-1, 1].map(s => {
      const e = new THREE.Mesh(new THREE.BoxGeometry(20, 8, 2), parts.eyeMat);
      e.position.set(s * 15, 4, 33);
      e.rotation.z = s * 0.28;
      head.add(e);
      return e;
    });
    for (let k = -3; k <= 3; k++) { // the beard: hanging cables
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 30 + (3 - Math.abs(k)) * 8, 6), dark);
      cable.position.set(k * 8, -40 - (3 - Math.abs(k)) * 4, 26);
      head.add(cable);
    }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(40, 42, 18, 24, 1, true), gold);
    band.position.y = 38;
    head.add(band);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, spike = new THREE.Mesh(new THREE.ConeGeometry(7, k % 2 ? 26 : 38, 6), gold);
      spike.position.set(Math.cos(a) * 40, 58 + (k % 2 ? 0 : 6), Math.sin(a) * 40);
      head.add(spike);
      if (k % 2) continue;
      const gem = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 8), this.glow(['#ff3355', '#4cc9f0', '#7bd88f', '#ffcc33'][k / 2]));
      gem.position.set(Math.cos(a) * 43, 38, Math.sin(a) * 43);
      head.add(gem);
    }
    // brass mortars on each side of the throne, outside the hands' reach
    parts.muzzles = [];
    parts.guns = [];
    for (const s of [-1, 1]) {
      const cx = s * (W2 - 16);
      const pod = box3(36, 40, 44, gold);
      pod.position.set(cx, 34, depth - 10);
      g.add(pod);
      const gun = new THREE.Group();
      gun.position.set(cx, 26, depth + 6);
      g.add(gun);
      for (let k = 0; k < 3; k++) {
        const a = k * Math.PI * 2 / 3, bar = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 34, 10), dark);
        bar.rotation.x = Math.PI / 2;
        bar.position.set(Math.cos(a) * 7, Math.sin(a) * 7, 0);
        gun.add(bar);
      }
      const mz = mat3('#11131a', { emissive: d.color, emissiveIntensity: 0 });
      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(10, 3, 6, 16), mz);
      muzzle.position.z = 17;
      gun.add(muzzle);
      parts.muzzles.push(mz);
      parts.guns.push(gun);
    }
    // the hands: an armoured glove (palm, four fingers with gold rings, a thumb, a gold cuff) on a long arm
    for (const l of B.legs) {
      const side = l.k ? 1 : -1, fw = 2 * (l.hw - 3);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 1, 12), parts.torsoMat);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(12, 13, 1, 12), mat3('#3a2a55', { metalness: 0.5 }));
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(17, 14, 10), gold);
      [upper, fore, elbow].forEach(o => { o.castShadow = true; g.add(o); });
      const handMat = mat3('#5a3d85', { metalness: 0.55, roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0 });
      const ringMat = mat3('#b08d2a', { metalness: 0.8, roughness: 0.3, emissive: '#ffd700', emissiveIntensity: 0 });
      const hand = new THREE.Group();
      g.add(hand);
      hand.add(box3(fw, 24, fh - 8, handMat));
      for (let f = 0; f < 4; f++) {
        const x = (f - 1.5) * fw / 4.2, finger = box3(fw / 5, 16, 26, handMat);
        finger.position.set(x, -2, fh / 2 + 6);
        hand.add(finger);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(fw / 9, 2.5, 6, 14), ringMat);
        ring.position.set(x, -2, fh / 2 + 2);
        hand.add(ring);
      }
      const thumb = box3(12, 14, 22, handMat);
      thumb.position.set(-side * (fw / 2 + 4), 0, fh / 2 - 6);
      thumb.rotation.y = -side * 0.5;
      hand.add(thumb);
      const cuff = box3(fw * 0.7, 20, 12, gold);
      cuff.position.set(0, 8, -fh / 2 + 2);
      hand.add(cuff);
      parts.hands.push({ l, side, upper, fore, elbow, hand, handMat, ringMat });
    }
    parts.stars = Array.from({ length: 4 }, () => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 6), this.glow('#ffe066'));
      g.add(s);
      return s;
    });
    parts.drones = [];
    this.bossParts = parts;
  },

  // The bosses from their Blender files ('boss:<id>', built in meters, scaled up 100 here): 'Body' stands still,
  // 'Core' spins, 'Head' turns (its 'EyeL'/'EyeR' tilt, and spin while dazed), and the one 'Foot' (Compactor) or
  // 'Hand' (King) is cloned per leg or hand. Materials by name: Torso (tinted by its mood), Mouth (its goal's glow),
  // Core, Eye, and each foot's or hand's own Foot/Toe or Hand/Ring. The limbs and cannons are still made here, since
  // they stretch and spin every frame (placeBoss).
  buildBossModel(B, src) {
    const d = B.def, king = d.guard === 'hands', W2 = d.w, depth = 2 * d.h + 22;
    const g = new THREE.Group(), parts = { g, depth };
    this.root.add(g);
    parts.torsoMat = mat3(king ? '#4a2f6e' : '#566078', { metalness: 0.45, roughness: 0.38 });
    parts.colors = king ? ['#4a2f6e', '#7a2f5c'] : ['#566078', '#74384a'];
    parts.mouthColor = king ? '#ffcc33' : '#ff7a1a';
    parts.mouthMat = new THREE.MeshStandardMaterial({ color: parts.mouthColor, emissive: parts.mouthColor, emissiveIntensity: 1 });
    parts.coreMat = new THREE.MeshStandardMaterial({ color: d.color, emissive: d.color, emissiveIntensity: 1 });
    parts.eyeMat = this.glow(d.color);
    // exhaust heat (Compactor) / throne braziers (King): flicker, roar in its last phase, the flames change color by phase
    parts.heatMat = new THREE.MeshStandardMaterial({ color: king ? '#ffb347' : '#ff9a3a', emissive: king ? '#ff8a1a' : '#ff6a1a', emissiveIntensity: 1 });
    if (king) parts.flameColors = ['#ff8a1a', '#ff4fa0', '#b46cff'];
    const shared = { Torso: parts.torsoMat, Mouth: parts.mouthMat, Core: parts.coreMat, Eye: parts.eyeMat, Heat: parts.heatMat, Flame: parts.heatMat };
    // the King (v3, tools/blender/kingdom.py): photo surfaces on his armour, the throne's iron and the scrap, pinned to
    // him (so they don't slide as he sways), polished gold, and velvet seen from both sides
    if (king && src.getObjectByName('ArmUpper')) {
      parts.v3 = true;
      parts.triOff = { value: new THREE.Vector3() };
      const photo = (m, tex, tile) => {
        const s = this.surface(tex);
        m.onBeforeCompile = sh => {
          this.triplanar(sh, s.map, s.normalMap, tile);
          sh.uniforms.triOff = parts.triOff;
          sh.vertexShader = 'uniform vec3 triOff;\n' + sh.vertexShader.replace('vTriPos = (modelMatrix * triP).xyz;', 'vTriPos = (modelMatrix * triP).xyz - triOff;');
        };
        m.customProgramCacheKey = () => 'triplanarBoss';
        return m;
      };
      parts.torsoMat = photo(mat3('#7e58c0', { metalness: 0.3, roughness: 0.4, envMap: this.metalEnv(), envMapIntensity: 0.35 }), 'metal_plate_02', 80);
      parts.colors = ['#7e58c0', '#c0407e'];
      shared.Torso = parts.torsoMat;
      shared.Iron = photo(mat3('#4a4458', { metalness: 0.35, roughness: 0.45, envMap: this.metalEnv(), envMapIntensity: 0.35 }), 'metal_plate_02', 60);
      shared.Junk = photo(mat3('#a898b8', { metalness: 0.3, roughness: 0.75 }), 'rusty_corrugated_iron', 80);
      shared.Gold = mat3('#f2c050', { metalness: 0.95, roughness: 0.3, envMap: this.metalEnv(), envMapIntensity: 1, emissive: '#ff9a00', emissiveIntensity: 0.05 });
      shared.Velvet = mat3('#b01e48', { metalness: 0, roughness: 0.65, side: THREE.DoubleSide });
      shared.Fur = mat3('#fbf6ec', { metalness: 0, roughness: 0.95 });
      parts.flameColors = ['#ff8a1a', '#c050ff', '#ff3030']; // (his braziers burn like his castle's fires, see epicAtmosphere)
    }
    // the Compactor's red trim and warning beacons flash while it winds up an attack
    if (!king) shared.Accent = parts.accentMat = mat3(d.color, { metalness: 0.35, roughness: 0.35, emissive: d.color, emissiveIntensity: 0.5 });
    const piece = (name, own = {}) => {
      const o = src.getObjectByName(name).clone();
      o.position.multiplyScalar(100);
      o.scale.multiplyScalar(100);
      o.traverse(n => {
        if (!n.isMesh) return;
        const k = n.material.name.replace(/[._]\d+$/, '');
        n.material = own[k] || shared[k] || n.material;
      });
      g.add(o);
      return o;
    };
    piece('Body');
    parts.core = piece('Core');
    parts.head = piece('Head');
    parts.eyes = ['EyeL', 'EyeR'].map(n => parts.head.getObjectByName(n));
    parts.crown = parts.head.getObjectByName('Crown'); // (v3: knocked off when he falls, see epicShow)
    // the cannons (Compactor) or mortars (King): three barrels that spin up before a shot
    const dark = mat3('#23252e', { metalness: 0.6, roughness: 0.35 });
    parts.muzzles = [];
    parts.guns = [];
    for (const s of [-1, 1]) {
      const gun = new THREE.Group();
      gun.position.set(s * (W2 - 16), 26, depth + 6);
      g.add(gun);
      for (let k = 0; k < 3; k++) {
        const a = k * Math.PI * 2 / 3, bar = new THREE.Mesh(new THREE.CylinderGeometry(king ? 5 : 4.5, king ? 5 : 4.5, 34, 10), dark);
        bar.rotation.x = Math.PI / 2;
        bar.position.set(Math.cos(a) * 7, Math.sin(a) * 7, 0);
        gun.add(bar);
      }
      const mz = mat3('#11131a', { emissive: d.color, emissiveIntensity: 0 });
      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(10, king ? 3 : 2.5, 6, 16), mz);
      muzzle.position.z = 17;
      gun.add(muzzle);
      parts.muzzles.push(mz);
      parts.guns.push(gun);
    }
    const gold = mat3('#ffd700', { metalness: 0.85, roughness: 0.25, emissive: '#ffb000', emissiveIntensity: 0.15 });
    if (king) {
      // (under its tiered pauldrons; v3: the Blender arms, stretched joint to joint, and a bigger elbow)
      Object.assign(parts, parts.v3 ? { shoulderX: 128, shoulderY: 168, shoulderZ: 40, starY: 305 } : { shoulderX: 96, shoulderY: 186 }); // (v4: lower, a squatter king)
      parts.hands = B.legs.map(l => {
        const side = l.k ? 1 : -1;
        const upper = parts.v3 ? piece('ArmUpper') : new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 1, 12), parts.torsoMat);
        const fore = parts.v3 ? piece('ArmFore') : new THREE.Mesh(new THREE.CylinderGeometry(12, 13, 1, 12), mat3('#3a2a55', { metalness: 0.5 }));
        if (parts.v3) upper.userData.unit = fore.userData.unit = 100; // (1 m long models: x100 across)
        const elbow = new THREE.Mesh(new THREE.SphereGeometry(parts.v3 ? 22 : 17, 18, 12), parts.v3 ? shared.Gold : gold);
        [upper, fore, elbow].forEach(o => { o.traverse(n => { n.castShadow = true; }); g.add(o); });
        const handMat = mat3('#5a3d85', { metalness: 0.55, roughness: 0.32, emissive: '#ffffff', emissiveIntensity: 0 });
        const ringMat = mat3('#b08d2a', { metalness: 0.85, roughness: 0.25, emissive: '#ffd700', emissiveIntensity: 0 });
        const hand = piece('Hand', { Hand: handMat, Ring: ringMat });
        // (modelled as the right hand, thumb toward the middle; placeHands mirrors it for the left arm)
        return { l, side, upper, fore, elbow, hand, handMat, ringMat, flipX: hand.scale.x };
      });
    } else {
      // the legs: a thick thigh with a glowing band, a big knee joint, a shin with a chrome piston, the Blender boot
      const steel = mat3('#3b4055', { metalness: 0.6, roughness: 0.38 }), chrome = mat3('#c9d4e3', { metalness: 0.9, roughness: 0.18 });
      const accent = parts.accentMat;
      parts.legs = B.legs.map(l => {
        const thigh = new THREE.Mesh(new THREE.CylinderGeometry(12, 13, 1, 12), steel), stripe = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 13.5, 1, 12), accent);
        const shin = new THREE.Mesh(new THREE.CylinderGeometry(8, 9, 1, 12), dark), piston = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1, 8), chrome);
        const knee = new THREE.Mesh(new THREE.SphereGeometry(15, 16, 12), accent);
        [thigh, stripe, shin, piston, knee].forEach(o => { o.castShadow = true; g.add(o); });
        const footMat = mat3('#4a5068', { metalness: 0.5, roughness: 0.38, emissive: '#ffffff', emissiveIntensity: 0 });
        const toeMat = mat3('#2b2f40', { metalness: 0.5, roughness: 0.4, emissive: '#ffd700', emissiveIntensity: 0 });
        const foot = piece('Foot', { Foot: footMat, Toe: toeMat });
        return { l, thigh, stripe, shin, piston, knee, foot, footMat, toeMat, toeTex: null, outer: l.k === 0 || l.k === B.legs.length - 1 };
      });
    }
    parts.stars = Array.from({ length: 4 }, () => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 6), this.glow('#ffe066'));
      g.add(s);
      return s;
    });
    parts.drones = [];
    this.bossParts = parts;
  },

  // The king's arms reach from its shoulders, elbows out, to its hands sweeping across the hoard.
  placeHands(B, P, gold) {
    const depth = P.depth, fh = B.def.footH, sh = new THREE.Vector3(), el = new THREE.Vector3(), wr = new THREE.Vector3();
    // the hands sweep past each other, so the left arm always takes the hand further left (no crossed arms),
    // and that hand is mirrored to match its arm (thumb toward the middle)
    // (v4: a hand out on an attack flies to its spot on the field, B.handPos, raised by l.h, its arm stretching after it)
    const at = l => { const [hx, hy2] = B.handPos ? B.handPos(l) : [B.x + l.off, 0]; return hx - B.x; };
    const order = [...P.hands].sort((a, b) => at(a.l) - at(b.l));
    P.hands.forEach((arm, i) => {
      const o = order[i], l = o.l, s = i ? 1 : -1, out = l.out > 0 || l.h > 0;
      const [wx, wy] = out ? B.handPos(l) : [0, 0];
      const lx = out ? wx - B.x : l.off, hy = 14 + l.lift * 90 + (l.h || 0) * 150, hz = out ? depth + (wy - B.bottom) : depth + fh / 2 - l.lift * 20;
      o.hand.scale.x = s * (o.flipX || o.side);
      sh.set(s * (P.shoulderX || 82), P.shoulderY || 162, P.shoulderZ || depth * 0.42);
      wr.set(lx, hy + 14, hz - fh / 2 + 2);
      el.set((sh.x + wr.x) / 2 + s * 70, Math.max(sh.y, wr.y) * 0.5 + 48, (sh.z + wr.z) / 2 + 6);
      this.limb(arm.upper, sh, el);
      this.limb(arm.fore, el, wr);
      arm.elbow.position.copy(el);
      o.hand.position.set(lx + s * 14, hy, hz); // (the model reaches further toward its thumb: shifted out, it's centred on its hand, and two meeting in a clap, tilted, just touch)
      o.hand.rotation.z = clamp(-l.v * 0.0005, -0.25, 0.25); // leans into the sweep
      o.hand.rotation.x = l.reach && l.reach.kind === 'hurl' && l.reach.st === 'hold' ? -0.6 : 0; // (curled round its catch)
      o.handMat.emissiveIntensity = B.flash > 0 ? 0.3 : 0;
      o.ringMat.color.set(gold ? '#ffd700' : '#b08d2a');
      o.ringMat.emissiveIntensity = gold ? 0.8 : 0;
    });
  },

  // Stretch a unit-height cylinder from point a to point b.
  limb(mesh, a, b) {
    const dir = b.clone().sub(a);
    const u = mesh.userData.unit || 1; // (a model 1 m long: stretched to fit, and x100 across)
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.scale.set(u, dir.length(), u);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  },

  // Rustbeard has no face screen: his moods play on his one glowing eye (and its halo) and his head.
  //   calm: a slow smouldering pulse | focus (cannon aiming, broadside): a wide, blazing glare, head down
  //   joy (he scored, or swallowed a bolt): a cackle, head bobbing back, eye squinted bright
  //   ouch (scored on): head snaps back and shakes, the eye flickers white and shrinks
  //   dizzy (recoil stun): the head lolls, the eye sputters | out: the eye dies, the head droops
  captainFace(m, B, s) {
    const bot = s.bot.userData, head = bot.head, p = B.p, t = m.time;
    if (!s.cf || s.cf.head !== head) { // (looked up once per head: the stand-in bot, before the models are in, has no eye)
      const find = n => { let o = null; head.traverse(q => { if (q.isMesh && q.material.name === n) o = q; }); return o; };
      const eye = find('RedEye'), halo = find('RedHalo');
      s.cf = eye ? { head, eye, halo, eyeS: eye.scale.clone(), haloS: halo && halo.scale.clone(), red: eye.material.color.clone(), white: new THREE.Color('#ffffff') }
        : { head, none: true };
    }
    const f = s.cf;
    if (f.none) return;
    const mood = B.hp <= 0 || !p.alive ? 'out' : p.ouch > 0 ? 'ouch' : p.joy > 0 ? 'joy' : p.stun > 0 ? 'dizzy'
      : B.broad || (B.cannon && B.cannon.aim) ? 'focus' : 'calm';
    let rx = 0, rz = 0, sx = 1, sy = 1, glow = 1 + Math.sin(t * 2.5) * 0.25, white = false, halo = 1;
    if (mood === 'focus') { rx = 0.14; sx = 1.12; sy = 1.15; glow = 2.4 + Math.sin(t * 18) * 0.5; halo = 1.05; }
    else if (mood === 'joy') { const k = Math.abs(Math.sin(t * 15)); rx = -0.16 - k * 0.16; rz = Math.sin(t * 7.5) * 0.08; sx = 1.1; sy = 0.45; glow = 2.6; halo = 1; }
    else if (mood === 'ouch') { const k = p.ouch / 1.1; rx = -0.38 * k; rz = Math.sin(t * 55) * 0.14 * k; sx = sy = 0.6; white = Math.sin(t * 45) > 0; glow = 3; halo = 0.7; }
    else if (mood === 'dizzy') { rz = Math.sin(t * 5) * 0.22; rx = 0.08 + Math.sin(t * 2.5) * 0.06; sy = 0.7; glow = Math.random() < 0.3 ? 0.15 : 1; halo = 0.6; }
    else if (mood === 'out') { rx = 0.4; sx = sy = 0.8; glow = Math.random() < 0.08 ? 0.8 : 0.05; halo = 0.3; }
    head.rotation.x = rx;
    head.rotation.z = rz;
    f.eye.scale.set(f.eyeS.x * sx, f.eyeS.y * sy, f.eyeS.z);
    f.eye.material.color.copy(white ? f.white : f.red);
    f.eye.material.emissive.set(white ? '#ffffff' : '#ff0301');
    f.eye.material.emissiveIntensity = glow;
    if (f.halo) {
      f.halo.scale.set(f.haloS.x * sx * halo, f.haloS.y * Math.max(sy, 0.6) * halo, f.haloS.z);
      f.halo.material.emissiveIntensity = glow * 0.8;
    }
  },

  // Rustbeard's ship is alive: it rides a slow swell (rolling and pitching a little, bobbing), leans into its way as
  // it sails along the wall, kicks back when its guns fire (B.kick) and shudders when he's scored on. Beaten, it
  // goes down properly: blasts along its length as it lists over and slides under, then one last explosion.
  // His powder kegs fly out in an arc, spinning, and sit on the deck with a spark on their fuse until they blow.
  captainShip(m, B, P) {
    const s = P.sled, kit = s.kit, p = B.p, t = m.time, hull = kit ? kit.sled : null;
    if (B.hp > 0) {
      const lean = clamp((p.mv || 0) / 900, -1, 1) * 0.07, hit = p.ouch > 0 ? Math.sin(t * 55) * 0.06 * Math.min(1, p.ouch) : 0;
      const roll = Math.sin(t * 1.7) * 0.035 - B.kick * 0.16 + hit, pitch = Math.sin(t * 1.1 + 1) * 0.02 - lean, bob = Math.sin(t * 2.1) * 2;
      if (hull) { hull.rotation.x = roll; hull.rotation.z = pitch; hull.position.y = bob; }
      s.bot.rotation.x = roll * 0.8; s.bot.rotation.z = pitch;
      s.bot.position.y += bob;
    } else if (p.koAt != null) {
      const k = clamp((m.winner ? m.victoryT : t - p.koAt) / 3.4, 0, 1), e = k * k; // (the match clock stops for the victory)
      s.g.visible = k < 1;
      s.g.position.y = -e * 330;
      if (hull) { hull.rotation.x = -e * 0.7; hull.rotation.z = e * 0.45; }
      s.bot.rotation.x = -e * 0.5; s.bot.rotation.z = e * 0.45;
      if (k < 1 && Math.random() < 0.22) { // blasts along the ship as she goes down
        const [x, y] = B.spot(CFG.paddleInset + rand(-10, 50)), sd = SIDES[p.i], o = rand(-110, 110);
        m.burst(x + sd.tx * o, y + sd.ty * o, pick(['#ff9f43', '#ffe066', '#ffffff', '#5a5a66']), 16, 320);
        if (Math.random() < 0.3) { m.shake = Math.max(m.shake, 8); Sound.wall(900); }
      }
      if (k >= 1 && !B.blown) { // she's gone
        B.blown = true;
        const [x, y] = B.spot(CFG.paddleInset + 30);
        for (let n = 0; n < 6; n++) m.burst(x + rand(-90, 90), y + rand(-40, 40), pick([B.def.color, '#ffffff', '#ffcc33', '#ff7a1a']), 40, 480);
        m.rings.push({ x, y, r: 20, max: 520, color: '#ffffff' });
        m.shake = Math.max(m.shake, 20);
        Sound.ko();
      }
    }
    // the pillar cannons: one on top of each of his corner pillars, turning to aim, kicking back
    // as it fires; their shots in flight as iron balls
    if (B.guns && B.guns.length) {
      if (!P.guns3) {
        const top = this.pillarTop();
        P.guns3 = B.guns.map(g => { const o = this.makePillarGun(); o.g.position.set(g.x - ARENA.CX, top, g.y - ARENA.CY); o.g.scale.setScalar(1.9); this.root.add(o.g); return o; });
        P.shots3 = [];
      }
      B.guns.forEach((g, k) => {
        const o = P.guns3[k], dx = Math.cos(g.yaw), dz = Math.sin(g.yaw);
        o.g.rotation.y = Math.atan2(dx, dz);
        o.barrel.position.z = 14 - g.kick * 9;
        o.droop = (o.droop || 0) + ((g.out > 0 ? 1 : 0) - (o.droop || 0)) * 0.14; // (knocked out: the barrel sags, smoking, till it's mended)
        o.barrel.rotation.x = Math.PI / 2 + 0.14 - g.kick * 0.2 + o.droop * 0.25; // (tipped down at the floor, jumping up as it fires)
        o.g.rotation.z = o.droop * 0.5 * g.side; // (its cart heeled over, a wheel in the air)
        o.g.position.y = this.pillarTop() + o.droop * 9;
        o.glow.visible = !!g.aim && Math.sin(t * 24) > -0.2;
        o.g.visible = B.hp > 0 || (p.koAt != null && t - p.koAt < 1.5);
      });
      while (P.shots3.length < B.shots.length) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(13, 14, 10), mat3('#1e2026', { metalness: 0.7, roughness: 0.35 }));
        s.castShadow = true;
        this.root.add(s);
        P.shots3.push(s);
      }
      P.shots3.forEach((s, k) => {
        const sh = B.shots[k];
        s.visible = !!sh;
        if (sh) s.position.set(sh.x - ARENA.CX, 22 + Math.max(0, 60 - sh.t * 260), sh.y - ARENA.CY); // (down off the pillar, then skimming the floor)
      });
    }
    // his treasure chest: tumbles off the deck in an arc, sits on the floor shaking a little at each hit, and either
    // bursts open (lid flung back, a gold glow) or sinks through the floor when its time runs out
    const c = B.chest, cd = B.def.chest;
    if (cd) {
      if (!P.chest) P.chest = this.makeChest();
      const o = P.chest;
      o.g.visible = !!c;
      if (c) {
        const f = Math.min(1, c.t / cd.fly), up = c.landed ? 0 : Math.sin(f * Math.PI) * 220 + 50 * (1 - f);
        const rattle = c.landed && !c.open && !c.sink ? Math.sin(t * 40) * 0.05 * Math.max(0, 1 - (t - (o.hitT || -9)) * 3) : 0;
        if (c.hits !== o.hits) { o.hits = c.hits; o.hitT = t; }
        o.g.position.set(c.x - ARENA.CX, up - (c.sink ? c.sink * 60 : 0), c.y - ARENA.CY);
        o.g.rotation.set(c.landed ? rattle : f * 6.3, c.landed ? 0.35 : f * 2, c.landed ? rattle : 0);
        o.lid.rotation.x = c.open ? -Math.min(1.9, c.open * 7) : 0;
        o.glow.visible = !!c.open;
        if (c.open) { o.glow.material.opacity = Math.max(0, 1 - c.open / 2.5); o.glow.scale.set(160 * (1 + c.open * 0.6), 160 * (1 + c.open * 0.6), 1); }
        o.halo.material.opacity = c.landed && !c.open && !c.sink ? 0.35 + 0.25 * Math.sin(t * 5) : 0;
      }
    }
    // the powder kegs: a little pool of barrels, shown for the ones in play
    const kd = B.def.kegs;
    if (!kd) return;
    P.kegs = P.kegs || [];
    while (P.kegs.length < B.kegs.length) P.kegs.push(this.makeKeg());
    P.kegs.forEach((o, k) => {
      const g = B.hp > 0 ? B.kegs[k] : null;
      o.g.visible = !!g && g.t >= 0;
      if (!o.g.visible) return;
      const f = Math.min(1, g.t / kd.fly), up = g.landed ? 0 : Math.sin(f * Math.PI) * 190, hot = g.landed ? clamp((g.t - kd.fly) / kd.fuse, 0, 1) : 0;
      o.g.position.set(g.x - ARENA.CX, 17 + up + (g.landed ? 0 : 40 * (1 - f)), g.y - ARENA.CY);
      o.g.rotation.set(g.landed ? 0 : f * 9, 0, g.landed ? 0 : f * 5);
      const on = Math.sin(t * (10 + hot * 40)) > 0;
      o.spark.material.color.set(on ? '#ffffff' : '#ff7a1a');
      o.spark.scale.setScalar(1 + hot * 0.8 + (on ? 0.3 : 0));
      o.halo.material.opacity = 0.5 + hot * 0.5;
    });
  },

  // How high the corner pillars' decks are (the cove's casks: a ray straight down the middle of the model, which
  // misses the lantern pole and the rope coil on top; measured once the model's in; a plain column's 96).
  pillarTop() {
    if (this.pillarTopH != null) return this.pillarTopH;
    const o = this.models.cove && this.modelPiece('cove', 'CPillar');
    if (!o) return 96;
    o.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(new THREE.Vector3(0, 1000, 0), new THREE.Vector3(0, -1, 0)), hit = rc.intersectObject(o, true)[0];
    return (this.pillarTopH = hit ? hit.point.y : 96);
  },
  // A pillar cannon: an iron barrel (pointing along +z) with a muzzle ring on a wooden carriage with two wheels, and
  // a red glow at the muzzle while it aims.
  makePillarGun() {
    const g = new THREE.Group(), iron = mat3('#23252b', { metalness: 0.75, roughness: 0.35 });
    const wood = mat3('#7a4a26', { roughness: 0.8, ...this.surface('wood_planks', 1.5, 0.6) });
    const cart = new THREE.Mesh(new THREE.BoxGeometry(30, 12, 34), wood);
    cart.position.y = 10;
    g.add(cart);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 4, 14), wood);
      w.rotation.z = Math.PI / 2; w.position.set(sx * 17, 7, sz * 11);
      g.add(w);
    }
    const barrel = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 9, 46, 16), iron);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(7.2, 2, 8, 16), iron);
    ring.position.y = 23; ring.rotation.x = Math.PI / 2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 8), iron);
    knob.position.y = -24;
    barrel.add(tube, ring, knob);
    barrel.position.set(0, 24, 14);
    barrel.rotation.x = Math.PI / 2;
    tube.castShadow = cart.castShadow = true;
    const glow = this.halo('#ff3355', 40);
    glow.position.set(0, 26, 40);
    g.add(barrel, glow);
    return { g, barrel, glow };
  },

  // Rustbeard's treasure chest (see captainShip): a planked box with iron bands, a rounded lid on a hinge at the
  // back, a gold lock plate, a soft gold halo on the floor while it can be hit, and a glow that bursts out as it opens.
  makeChest() {
    const g = new THREE.Group(), wood = mat3('#8a5a30', { roughness: 0.8, ...this.surface('wood_planks', 1.2, 0.6) });
    const iron = mat3('#2a2620', { metalness: 0.7, roughness: 0.4 }), gold = mat3('#ffcc33', { metalness: 0.9, roughness: 0.25, emissive: '#6a4a00' });
    const W = 84, D = 56, Hb = 40;
    const box = new THREE.Mesh(new THREE.BoxGeometry(W, Hb, D), wood);
    box.position.y = Hb / 2;
    box.castShadow = true;
    g.add(box);
    for (const x of [-W / 2 + 7, W / 2 - 7]) { const band = new THREE.Mesh(new THREE.BoxGeometry(5, Hb + 1, D + 1.5), iron); band.position.set(x, Hb / 2, 0); g.add(band); }
    // the lid pivots on the back top edge
    const lid = new THREE.Group();
    lid.position.set(0, Hb, -D / 2);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 18, 1, false, 0, Math.PI), wood);
    top.rotation.set(0, 0, Math.PI / 2);
    top.rotation.order = 'ZYX';
    top.position.set(0, 0, D / 2);
    top.castShadow = true;
    lid.add(top);
    for (const x of [-W / 2 + 7, W / 2 - 7]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 + 0.8, D / 2 + 0.8, 5, 18, 1, false, 0, Math.PI), iron);
      band.rotation.set(0, 0, Math.PI / 2); band.rotation.order = 'ZYX'; band.position.set(x, 0, D / 2); lid.add(band);
    }
    g.add(lid);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(14, 16, 4), gold);
    lock.position.set(0, Hb - 4, D / 2 + 1);
    g.add(lock);
    const glow = this.halo('#ffd700', 160);
    glow.position.set(0, Hb + 10, 0);
    glow.visible = false;
    const halo = this.halo('#ffd700', 120);
    halo.position.set(0, 4, 0);
    g.add(glow, halo);
    g.visible = false;
    this.root.add(g);
    return { g, lid, glow, halo };
  },

  // One of Rustbeard's powder kegs: a hooped barrel with a fuse and its spark (a pool, see captainShip).
  makeKeg() {
    const g = new THREE.Group(), wood = mat3('#8a5a30', { roughness: 0.8, ...this.surface('wood_planks', 3, 0.6) }), iron = mat3('#1e2026', { metalness: 0.7, roughness: 0.4 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 34, 14), wood);
    const belly = new THREE.Mesh(new THREE.CylinderGeometry(17.5, 17.5, 14, 14), wood);
    body.castShadow = belly.castShadow = true;
    g.add(body, belly);
    for (const y of [-11, 11]) { const h = new THREE.Mesh(new THREE.CylinderGeometry(16.6, 16.6, 3, 14), iron); h.position.y = y; g.add(h); }
    const spark = new THREE.Mesh(new THREE.SphereGeometry(4.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb030 }));
    spark.position.set(0, 22, 0);
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 8, 6), iron);
    fuse.position.set(0, 19, 0);
    const halo = this.halo('#ffb030', 46);
    halo.position.set(0, 24, 0);
    g.add(fuse, spark, halo);
    g.visible = false;
    this.root.add(g);
    return { g, spark, halo };
  },

  placeBoss(m) {
    const B = m.boss, P = this.bossParts;
    if (!B || !P) return;
    if (B.sled) { // (sinks away like a scrapped bot once beaten); his bumper turns gold now and then
      this.placeSled(m, B.p, P.sled);
      if (B.transit && B.hp > 0) { // rounding a corner barrel: placeSled put it on its wall, so swing it round the arc
        const tp = B.transitPos();
        P.sled.g.position.x = tp.x - ARENA.CX;
        P.sled.g.position.z = tp.y - ARENA.CY;
        P.sled.g.rotation.y = tp.yaw;
        P.sled.pushRing.visible = false;
      }
      this.captainFace(m, B, P.sled);
      this.captainShip(m, B, P);
      this.furnaceCaptain(m, B, P); // (rustbeard.js)
      const gold = B.hp > 0 && B.ventsOpen(), kit = P.sled.kit;
      if (gold) {
        P.sled.stripeMat.color.set('#ffd700');
        if (kit) for (const s of kit.stripeMats) { s.color.set('#ffd700'); s.emissive.set('#ffb000'); }
      }
      return;
    }
    const d = B.def, t = m.time, mv = B.move, warn = mv && mv.t < mv.def.warn, depth = P.depth, fh = d.footH;
    if (B.hp <= 0) { // destroyed: chain blasts as it sinks and keels over, eyes flickering, then one last explosion
      P.drones.forEach(o => { o.g.visible = false; });
      B.dieT += 1 / 60;
      const k = clamp(B.dieT / 2.4, 0, 1);
      P.g.visible = k < 1 || !!P.v5; // (the King of Scrap falls apart instead: junkking.js, scrapEnd; his throne stays)
      if (k >= 1) {
        if (!B.blown) {
          B.blown = true;
          for (let n = 0; n < 8; n++) m.burst(B.x + rand(-d.w, d.w), B.y + rand(-40, 40), pick([d.color, '#ffffff', '#ffcc33', '#ff7a1a']), 50, 520);
          m.rings.push({ x: B.x, y: B.front, r: 20, max: 600, color: d.color });
          m.shake = Math.max(m.shake, 24);
          Sound.ko();
        }
        return;
      }
      if (!P.v5) { P.g.position.set(B.x - ARENA.CX + rand(-3, 3) * (1 - k), -k * k * 90, ARENA.T - 22 - ARENA.CY); P.g.rotation.x = k * k * 0.35; }
      P.eyeMat.color.set(Math.random() < 0.5 ? '#111111' : d.color);
      P.torsoMat.color.set('#3a3d4a');
      if (P.heatMat) P.heatMat.emissiveIntensity = Math.random() * 2;
      if (Math.random() < 0.25) {
        m.burst(B.x + rand(-d.w, d.w), B.y + rand(-30, 30), pick([d.color, '#ffffff', '#ffcc33', '#ff7a1a']), 14, 260);
        if (Math.random() < 0.3) Sound.wall();
      }
      return;
    }
    P.g.visible = true;
    let x = B.x;
    if (warn && (mv.key === 'slam' || mv.key === 'charge' || mv.key === 'inferno')) x += rand(-2.5, 2.5); // shakes before a pound, a ram or a meltdown
    // its entrance (the countdown): it rises into place, then roars (Boss.introTick)
    const rise = m.countdown > 0 && !P.v5 ? clamp(B.introT / 1.4, 0, 1) : 1;
    P.g.position.set(x - ARENA.CX, -((1 - rise) ** 2) * 120, ARENA.T - 22 - ARENA.CY);
    if (P.triOff) P.triOff.value.copy(P.g.position); // (his photo surfaces ride with him)
    const angry = warn || B.phase > 1;
    P.torsoMat.color.set(B.flash > 0 ? '#ffffff' : B.daze > 0 ? '#6b6f88' : angry ? P.colors[1] : P.colors[0]);
    const charging = warn && /volley|aimed|rapid/.test(mv.key);
    for (const mz of P.muzzles) mz.emissiveIntensity = charging ? 0.8 + Math.sin(t * 30) * 0.4 : 0.1;
    for (const gun of P.guns) gun.rotation.z += charging ? 0.5 : 0.03; // the barrels spin up before a shot
    P.coreMat.emissiveIntensity = (B.flash > 0 ? 2 : 0.6) + Math.sin(t * (angry ? 9 : 4)) * 0.3;
    P.core.rotation.y = t * 1.5;
    const pulse = 0.5 + Math.sin(t * 7) * 0.5;
    P.mouthMat.color.set(B.daze > 0 ? '#ffe066' : P.mouthColor);
    P.mouthMat.emissive.set(B.daze > 0 ? '#ffe066' : P.mouthColor);
    P.mouthMat.emissiveIntensity = 0.7 + pulse * 0.5;
    if (mv && mv.key === 'inferno' && !warn) { // meltdown: the furnace roars white-hot red
      P.mouthMat.color.set('#ff3b1a');
      P.mouthMat.emissive.set('#ff3b1a');
      P.mouthMat.emissiveIntensity = 1.8 + pulse;
    }
    if (P.heatMat) {
      const fierce = B.phase >= 3 || (mv && mv.key === 'inferno');
      if (P.flameColors) { const c = P.flameColors[B.phase - 1] || P.flameColors[0]; P.heatMat.color.set(c); P.heatMat.emissive.set(c); }
      P.heatMat.emissiveIntensity = (fierce ? 1.6 : 0.8) + Math.random() * 0.5;
    }
    if (P.accentMat) P.accentMat.emissiveIntensity = warn ? (t % 0.25 < 0.125 ? 2.2 : 0.2) : 0.5;
    // legs: a lifting foot rises and tucks back, its knee rising with it
    const gold = B.ventsOpen(), a = new THREE.Vector3(), k = new THREE.Vector3(), f = new THREE.Vector3();
    if (P.hands) this.placeHands(B, P, gold);
    else for (const o of P.legs) {
      const l = o.l, shake = l.state === 'warn' ? rand(-2.5, 2.5) : 0, fx = l.off + shake;
      const fy = 14 + l.lift * 90, fz = depth + fh / 2 - l.lift * 26;
      a.set(l.off * 0.8, 92, depth - 12);
      k.set(l.off * 0.95, Math.max(92, fy) + 36 + l.lift * 14, depth + fh + 12 - l.lift * 8);
      f.set(fx, fy + 12, fz);
      this.limb(o.thigh, a, k);
      this.limb(o.stripe, a.clone().lerp(k, 0.35), a.clone().lerp(k, 0.55));
      this.limb(o.shin, k, f);
      this.limb(o.piston, k.clone().add(new THREE.Vector3(0, -4, 12)), f.clone().add(new THREE.Vector3(0, 4, 10)));
      o.knee.position.copy(k);
      o.foot.position.set(fx, fy, fz);
      o.footMat.emissiveIntensity = l.state === 'warn' && t % 0.2 < 0.1 ? 0.6 : 0;
      const g2 = o.outer && gold;
      o.toeMat.map = g2 ? null : o.toeTex;
      o.toeMat.color.set(g2 ? '#ffd700' : o.toeTex ? '#ffffff' : '#2b2f40');
      o.toeMat.emissiveIntensity = g2 ? 0.7 : 0;
      o.toeMat.needsUpdate = true;
    }
    // the head watches the closest bolt; dazed, its eyes spin
    const [lx, ly] = B.look;
    P.head.rotation.y = clamp(Math.atan2(lx - B.x, ly - B.bottom), -0.5, 0.5);
    P.eyeMat.color.set(B.daze > 0 ? '#ffe066' : d.color);
    if (rise < 1) P.eyeMat.color.set(rise > 0.85 || Math.random() < rise * 0.4 ? d.color : '#111111'); // powering up
    P.eyes.forEach((e, n) => { e.rotation.z = B.daze > 0 ? t * 10 * (n ? 1 : -1) : (n ? 1 : -1) * 0.28; });
    P.stars.forEach((s, n) => {
      s.visible = B.daze > 0;
      const an = t * 4 + n * Math.PI / 2;
      s.position.set(Math.cos(an) * 70, (P.starY || 276) + Math.sin(an * 2) * 6, depth * 0.45 + Math.sin(an) * 40);
    });
    if (B.hp / B.maxHp < 0.35 && Math.random() < 0.15) m.burst(B.x + rand(-d.w, d.w), B.bottom - rand(0, 40), '#ffcc33', 3, 120);
    // guard drones: little bots under spinning rotors, patrolling in front of its legs
    while (P.drones.length < B.drones.length) {
      const g = new THREE.Group(), bot = this.makeBot(d.color), rotor = box3(44, 2, 5, mat3('#c9d4e3', { metalness: 0.6 }));
      rotor.position.y = 64;
      g.add(bot, rotor);
      this.root.add(g);
      P.drones.push({ g, bot, rotor });
    }
    P.drones.forEach((o, n) => {
      const dr = B.drones[n];
      o.g.visible = !!dr && dr.hp > 0;
      if (!o.g.visible) return;
      o.g.position.set(dr.x - ARENA.CX, 18 + Math.sin(t * 4 + n) * 4, dr.y - ARENA.CY);
      o.rotor.rotation.y = t * 25;
      o.bot.userData.headMat.color.set(dr.flash > 0 ? '#ffffff' : dr.hp < d.droneHp ? '#8a5ab8' : d.color);
    });
  },

  // Lava glows, and storm lightning strikes come down from the sky.
  placeWeather(m) {
    const t = m.time;
    const s = m.storm; // (the lava's glow is set with its pools, see placeHazards)
    if (!s) return;
    this.sky.intensity = 0.9 + s.flash * 3;
    const hits = s.strikes.filter(z => z.t <= 0);
    this.stormLight.intensity = hits.length ? 2 : 0;
    if (hits.length) this.stormLight.position.set(hits[0].x - ARENA.CX, 120, hits[0].y - ARENA.CY);
    while (this.zapBolts.length < hits.length) {
      const segs = Array.from({ length: 6 }, () => {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1, 6), this.glow('#e8fbff'));
        this.root.add(seg);
        return seg;
      });
      this.zapBolts.push(segs);
    }
    this.zapBolts.forEach((segs, k) => {
      const z = hits[k];
      segs.forEach((seg, n) => {
        seg.visible = !!z && !(this.backdrop && this.backdrop.plant && this.backdrop.plant.striker); // (the Thunder Works draws its own: updatePowerplant)
        if (!seg.visible) return;
        // a jagged line from high above down to the strike (fixed per strike, so it doesn't jitter); a strike on a
        // Thunder Works thruster is a thicker bolt, coming down from higher, onto the top of its tower
        const eng = z.engine != null, top = eng ? 900 : 600, end = eng ? 105 : 0;
        const p = j => j === 6 ? new THREE.Vector3(z.x - ARENA.CX, end, z.y - ARENA.CY)
          : new THREE.Vector3(z.x - ARENA.CX + (hash(z.x + j) - 0.5) * (eng ? 110 : 60), top - j * (top - end) / 6, z.y - ARENA.CY + (hash(z.y + j) - 0.5) * (eng ? 110 : 60));
        const a = p(n), b = p(n + 1), dir = b.clone().sub(a);
        seg.position.copy(a).add(b).multiplyScalar(0.5);
        seg.scale.set(eng ? 2.6 : 1, dir.length(), eng ? 2.6 : 1);
        seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      });
    });
    // the Thunder Works: while lightning gathers over a thruster, an electric glow crackles on top of its tower
    const charge = s.strikes.find(z => z.engine != null && z.t > 0);
    if (!this.chargeGlow) { this.chargeGlow = this.halo('#9be7ff', 260); this.root.add(this.chargeGlow); }
    this.chargeGlow.visible = !!charge && Math.sin(t * 40) * Math.sin(t * 17) > -0.2;
    if (charge) {
      const k = 1 - charge.t / THUNDER.warn;
      this.chargeGlow.position.set(charge.x - ARENA.CX, 140, charge.y - ARENA.CY);
      const sz = 260 * (0.5 + k * 0.9);
      this.chargeGlow.scale.set(sz, sz, 1);
      if (!hits.length) { this.stormLight.intensity = 0.4 + k * 1.2 * Math.abs(Math.sin(t * 31)); this.stormLight.position.set(charge.x - ARENA.CX, 180, charge.y - ARENA.CY); }
    }
  },

  // A debris pod, for the blocks a boss drops: a dark armored box with a red warning band and light.
  makeJunk() {
    const g = new THREE.Group();
    const body = rbox3(52, 40, 52, 8, mat3('#3a4054', { metalness: 0.65, roughness: 0.35 }));
    const band = box3(53, 5, 53, new THREE.MeshBasicMaterial({ color: '#ff3355' }));
    band.castShadow = false;
    band.position.y = 6;
    const light = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff3355' }));
    light.position.y = 22;
    g.add(body, band, light);
    this.root.add(g);
    return g;
  },

  // A power-up (models/pickups/<theme>, tools/blender/pickups.py): the power as something out of this arena's world
  // (Pw_<theme>_<power>: three acorns, a wind-up key...), its main part in the power's colour (PuMain), hovering over a
  // stand made for the arena (Pk_<theme>), a glow under it. No label: its first turn in a match gets a card in the margin (Match.tip).
  makeCrate(type) {
    const m = this.match, key = this.pickupKey(m && m.stage && m.stage.theme), theme = key.split(':')[1], def = POWERUPS[type], g = new THREE.Group(), icon = new THREE.Group(), stand = new THREE.Group();
    const pw = this.modelPiece(key, `Pw_${theme}_${type}`), pk = this.modelPiece(key, 'Pk_' + theme), P = this.PICKUP;
    if (pw) {
      const col = { charge: '#4a63f0', multi: '#2fbf5c', grow: '#2f86f5', turbo: '#0fa3e6' }[type] || def.color; // (deeper than the menus' colours, which the light would wash out)
      const env = this.metalEnv(), cache = this.powerMats || (this.powerMats = {}), neon = theme === 'neon', lit = new Set();
      const own = (k, c, o) => cache[k] || ((cache[k] = mat3(c, { envMap: env, envMapIntensity: 0.7, side: THREE.DoubleSide, ...o })).userData.shared = true, cache[k]);
      pw.traverse(o => {
        if (!o.isMesh) return;
        const k = o.material.name.replace(/[._]\d+$/, '');
        o.material = k === 'PuMain' ? (neon ? own(type + ':neon', new THREE.Color(col).multiplyScalar(0.55), { roughness: 0.5, envMapIntensity: 0.2, emissive: col, emissiveIntensity: 0.6 }) : own(type, col, { roughness: 0.3, metalness: 0.1, emissive: col, emissiveIntensity: 0.3 }))
          : k === 'PuDark' ? own(k, '#141a30', { roughness: 0.5 }) : k === 'PkFlame' ? own(k, '#ffe27a', { emissive: '#ffc02e', emissiveIntensity: 0.7 })
          : k === 'PkGlass' ? own(k, '#cfeeff', { roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false }) : this.jungleMat(o.material);
        o.castShadow = false; // (or it'd darken its own stand)
      });
      this.rideSurface(pw); // (the photo surfaces move with it; small things, so the dark ones a bit brighter than the arena's own, the metals less mirror-like)
      pw.traverse(o => { const q = o.isMesh && o.material; if (!q || q.userData.shared || !this.JUNGLE_SURFACES[q.name] || lit.has(q)) return; lit.add(q); q.metalness = Math.min(q.metalness, 0.45); const up = neon ? 0 : clamp(1.1 - (q.color.r + q.color.g + q.color.b) * 0.42, theme === 'jungle' ? 0.8 : 0, 1); q.color.multiplyScalar(1 + 0.6 * up); q.emissive.copy(q.color).multiplyScalar(0.2 * up); });
      pw.scale.multiplyScalar(P.size * (type === 'multi' ? 1.12 : 1)); icon.add(pw); // (three small things: a bit bigger)
    } else icon.add(box3(24, 24, 24, this.glow(def.color))); // (the model isn't in yet)
    if (pk) { pk.traverse(o => { if (o.isMesh) o.material = this.jungleMat(o.material); }); pk.scale.multiplyScalar(P.stand); stand.add(pk); }
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(122, 122), this.fxMat('fx_glow', def.color, 0.55)); pool.rotation.x = -Math.PI / 2; pool.position.y = 1; pool.castShadow = false; pool.renderOrder = 2;
    const halo = this.halo(def.color, 70); halo.material.opacity = 0.22; icon.add(halo); halo.position.z = -8;
    g.add(stand, pool, icon);
    this.root.add(g);
    return { g, icon, stand, pool, halo, type };
  },
  PICKUP: { size: 0.94, stand: 0.94, h: 44, lean: -0.62 }, // (the power's and its stand's size; how high it floats; leaning back to face the camera)
  // Each frame: they drop in and settle, the power sways over its stand, and flickers before it goes. Taken, the power flies
  // to the sled that got it while the stand sinks away (its callout says whose).
  placeCrates(m) {
    const { CX, CY } = ARENA, P = this.PICKUP, t = m.time, dt = clamp(t - (this.crateT == null ? t : this.crateT), 0, 0.1); this.crateT = t;
    for (const cr of this.crates) cr.used = false;
    for (const pu of m.powerups) {
      let cr = this.crates.find(c => c.pu === pu) || this.crates.find(c => !c.pu && !c.fly && c.type === pu.type);
      if (!cr) { cr = this.makeCrate(pu.type); this.crates.push(cr); }
      cr.pu = pu; cr.used = true; cr.at = pu;
      const k = Math.min(1, pu.t / 0.45), drop = 1 - k * k, bump = pu.t > 0.45 && pu.t < 0.8 ? Math.sin((pu.t - 0.45) / 0.35 * Math.PI) * 0.12 : 0, late = pu.life < 2 ? pu.life / 2 : 1;
      cr.g.visible = true; cr.g.position.set(pu.x - CX, 0, pu.y - CY);
      cr.stand.position.y = drop * 190; cr.stand.scale.set(1 + bump, 1 - bump, 1 + bump); cr.stand.visible = true;
      cr.icon.position.set(0, P.h + drop * 230 + Math.sin(pu.t * 3) * 3, 0); cr.icon.rotation.set(P.lean, Math.sin(pu.t * 1.7) * 0.5, 0);
      cr.icon.scale.setScalar(1 + 0.04 * Math.sin(pu.t * 5) + bump); cr.icon.visible = late === 1 || Math.floor(pu.life * 8) % 2 === 1;
      cr.pool.material.opacity = 0.55 * k * late * (0.85 + 0.15 * Math.sin(pu.t * 4));
    }
    for (const cr of this.crates) {
      if (cr.used) continue;
      if (cr.pu) { // just gone: taken (it flies to its sled) or timed out
        const c = m.callouts.find(q => q.kind === 'power' && q.key === cr.type && q.max - q.life < 0.35), n = c ? m.players.indexOf(c.p) : -1;
        cr.pu = null; cr.fly = { t: 0, to: n >= 0 && c.p.alive ? n : -1 };
      }
      const F = cr.fly; if (!F) { cr.g.visible = false; continue; }
      F.t += dt; const k = Math.min(1, F.t / 0.55), s = F.to >= 0 && this.sleds && this.sleds[F.to], e = k * k * (3 - 2 * k);
      cr.stand.position.y = -30 * k; cr.stand.scale.setScalar(1 - 0.5 * k); cr.pool.material.opacity = 0.5 * (1 - k); cr.icon.visible = !!s;
      if (s) { cr.icon.position.set((s.g.position.x - cr.g.position.x) * e, P.h + Math.sin(Math.PI * k) * 70, (s.g.position.z - cr.g.position.z) * e); cr.icon.rotation.y += dt * 14; cr.icon.scale.setScalar(1.15 - 0.6 * e); }
      if (k >= 1) { cr.fly = null; cr.g.visible = false; }
    }
  },

  // A box along side i covering u0..u1 along the side and d0..d1 out from the goal line, h tall.
  // Puts a model piece made with x along a side and z outward at (u, d) on side i (mirrored where the side runs the
  // other way round, so its outward face always faces out).
  placeOnSide(o, i, u, d) {
    const [x, y] = toWorld(i, u, d), [ax, ay] = toWorld(i, u + 1, d), [ox, oy] = toWorld(i, u, d - 1);
    const th = Math.atan2(-(ay - y), ax - x);
    o.position.set(x - ARENA.CX, 0, y - ARENA.CY);
    o.rotation.y = th;
    if (Math.sin(th) * (ox - x) + Math.cos(th) * (oy - y) < 0) o.scale.z *= -1;
    return o;
  },

  // A bot's power core (see battery, in config.js): the arcane battery from Blender (models/core, tools/blender/
  // power_core.py) built into the deck's edge behind its goal: a glass window half sunk into the deck between flush
  // rails, copper coils, a low reactor block with the bot's band, runes and a vent fan lying flat, a crystal in claws
  // at the other end, short tesla prongs on both. Its housing and trim take the arena's own materials (CORE_LOOK).
  // Its effects use the textures rendered in Blender (assets/fx, tools/blender/fx_textures.py):
  //  - one glowing cell per life, each with a soft glow over it, a wave of brightness running along them and the top
  //    cell (the charge's edge) pulsing; light from the charge spills onto the deck round it; sparks drift inside
  //  - the goal in front of it is its gate (see makeGate): a hex energy field on the floor flowing into it and a
  //    shimmering curtain along the goal line, in the bot's color, wired to the battery by a tesla conductor at each
  //    end of the goal mouth
  //  - lightning (a flipbook): the prongs and conductors crackle now and then; a life lost brings a lightning strike
  //    down on the battery (animateStrike), the gate ripples, a spray of sparks, lightning along the battery, the
  //    cells flash and the fan kicks
  //  - low: the cells flicker and the light on the deck strobes red; scrapped: it all goes dark, the fan winds down
  CORE: { d: -10, x0: -114, x1: 114, cy: 9.8, cellH: 3.6, cellW: 12, motes: 10, sparks: 26, emblem: [-133, 15] }, // (x0..x1: the tray; cy: its floor)
  // each arena's look for it, from the arena's own palette: [body, caps] (JUNGLE_SURFACES names, photo-textured: on
  // the metal decks dark gunmetal like the towers, elsewhere the arena's stone, rock, planks, hull or gold, the caps a
  // darker shade). Its trim (lip, rings, rivets, nub) is lit in the arena's accent color, like the deck's edges.
  CORE_LOOK: { jungle: ['CkWood', 'CkWoodDark'], ice: ['RsWhite', 'RsSteel'], lava: ['FdIron', 'FdBrass'], pirate: ['Plank', 'PlankDark'],
    space: ['NvSilver', 'NvStoneDark'], gold: ['GGold', 'GGoldDark'] },
  CORE_METAL: ['CoreGun', 'CoreGunDark'], // (every other arena)
  // The effect textures (white on black, drawn additively and tinted): loaded once, kept between matches.
  fxTex(name, repeat = false) {
    const cache = this.fxCache = this.fxCache || {};
    if (!cache[name]) {
      const tx = cache[name] = new THREE.TextureLoader().load(`assets/fx/${name}.png`);
      tx.encoding = THREE.LinearEncoding;
      if (repeat) tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
      this.sharedMaps.add(tx);
    }
    return cache[name];
  },
  // An additive effect material (tint: its color; vc: shaded by the mesh's vertex colors).
  fxMat(name, tint, opacity = 1, vc = false, repeat = false) {
    return new THREE.MeshBasicMaterial({ map: this.fxTex(name, repeat), color: tint, transparent: true, opacity, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, vertexColors: vc });
  },
  makeCore(p) {
    const C = this.CORE, o = this.modelPiece('core', 'PowerCore');
    if (!o) return null; // (still loading: the battery over the sled shows the lives)
    const g = this.placeOnSide(new THREE.Group(), p.i, ARENA.S / 2, C.d);
    g.add(o);
    const env = this.metalEnv(), metal = (c, r, i = 1) => mat3(c, { metalness: 0.85, roughness: r, envMap: env, envMapIntensity: i });
    const m = this.match, tid = m && m.stage ? m.stage.theme : 'yard', look = this.CORE_LOOK[tid] || this.CORE_METAL;
    const accent = new THREE.Color(m ? m.theme.accent : '#9aa3bd');
    const neon = tid === 'neon';
    const runeMat = this.glow('#4ade80');
    const glassMat = new THREE.MeshStandardMaterial({ color: '#d8f0ff', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.2, envMap: env, depthWrite: false });
    const mats = { Housing: neon ? mat3('#0d0f1a', { metalness: 0.2, roughness: 0.35 }) : this.jungleMat({ name: look[0] }),
      Cap: neon ? mat3('#07080e', { metalness: 0.2, roughness: 0.35 }) : this.jungleMat({ name: look[1] }),
      Trim: neon ? this.neonAccent || this.glow('#ff2fd6') : mat3(accent, { metalness: 0.6, roughness: 0.3, envMap: env, envMapIntensity: 0.9, emissive: accent, emissiveIntensity: 0.3 }),
      Mark: mat3('#eef2fa', { metalness: 0.1, roughness: 0.4, emissive: accent, emissiveIntensity: 0.15 }),
      Dark: mat3('#1c2029', { metalness: 0.4, roughness: 0.6 }),
      Copper: metal('#b86a3a', 0.35, 0.9), Glass: glassMat, Rune: runeMat, Glow: runeMat,
      Band: mat3(p.char.color, { metalness: 0.3, roughness: 0.4, emissive: p.char.color, emissiveIntensity: 0.25 }) };
    o.traverse(n => {
      if (!n.isMesh) return;
      const k = n.material.name.replace(/[._]\d+$/, '');
      if (mats[k]) n.material = mats[k];
      // (the clone's materials are this match's own, so dispose frees them; its geometry stays with the model)
      if (k === 'Glass') n.castShadow = false;
    });
    this.root.add(g);
    g.updateMatrixWorld(true);
    const at = name => { const n = o.getObjectByName(name); return n ? g.worldToLocal(n.getWorldPosition(new THREE.Vector3())) : null; };
    const loc = (u, d, y) => { const [x, z] = toWorld(p.i, u, d); return g.worldToLocal(new THREE.Vector3(x - ARENA.CX, y, z - ARENA.CY)); };
    const flat = mesh => { mesh.rotation.x = -Math.PI / 2; mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = 2; return mesh; };
    // the cells: one chunky rounded block per life standing in the tray, with gaps between (cartoon, clear to count),
    // and a soft glow over each (both colored per instance)
    const n = battery(p).n, span = C.x1 - C.x0, step = span / n, cw = Math.max(1.6, step * (n > 20 ? 0.7 : 0.78));
    const rr = Math.min(1.4, cw / 2 - 0.3), sh = new THREE.Shape(), hw = cw / 2 - 0.6, hd = C.cellW / 2 - 0.6; // (a rounded rectangle)
    sh.moveTo(-hw + rr, -hd); sh.lineTo(hw - rr, -hd); sh.quadraticCurveTo(hw, -hd, hw, -hd + rr); sh.lineTo(hw, hd - rr);
    sh.quadraticCurveTo(hw, hd, hw - rr, hd); sh.lineTo(-hw + rr, hd); sh.quadraticCurveTo(-hw, hd, -hw, hd - rr);
    sh.lineTo(-hw, -hd + rr); sh.quadraticCurveTo(-hw, -hd, -hw + rr, -hd);
    const cellGeo = new THREE.ExtrudeGeometry(sh, { depth: C.cellH - 1.2, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelSegments: 2, curveSegments: 3 });
    cellGeo.rotateX(-Math.PI / 2); cellGeo.translate(0, 0.6, 0); // (standing up out of the tray's floor)
    const cells = new THREE.InstancedMesh(cellGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), n);
    const glowGeo = new THREE.PlaneGeometry(step * 1.5, 18); glowGeo.rotateX(-Math.PI / 2);
    const glows = new THREE.InstancedMesh(glowGeo, this.fxMat('fx_cell', '#ffffff', 0.5), n);
    glows.castShadow = false; glows.renderOrder = 3;
    const m4 = new THREE.Matrix4(), off = new THREE.Color('#262b38');
    for (let c = 0; c < n; c++) {
      const x = C.x0 + step * (c + 0.5);
      m4.makeTranslation(x, C.cy, 0); cells.setMatrixAt(c, m4); cells.setColorAt(c, off);
      m4.makeTranslation(x, C.cy + C.cellH + 0.4, 0); glows.setMatrixAt(c, m4); glows.setColorAt(c, new THREE.Color(0, 0, 0));
    }
    g.add(cells, glows);
    // the charge's light on the deck round it (a soft pool, stretched to the lit cells)
    const pool = flat(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.fxMat('fx_glow', '#4ade80', 0.3)));
    pool.position.y = 0.6; pool.scale.set(span, 56, 1);
    g.add(pool);
    // the emblem's glow (the lightning bolt on the bot's cap)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fxTex('fx_glow'), color: '#4ade80', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.position.set(C.emblem[0], C.emblem[1], 0); halo.scale.set(22, 22, 1);
    g.add(halo);
    // sparks drifting through the lit cells, and a spray of them when it's hit (two point clouds, spark texture)
    const pts = (k, size) => {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(k * 3), 3));
      const mt = new THREE.PointsMaterial({ size, map: this.fxTex('fx_spark'), color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const pp = new THREE.Points(geo, mt); pp.frustumCulled = false; g.add(pp); return pp;
    };
    const motes = [], spray = [];
    for (let k = 0; k < C.motes; k++) motes.push({ x: C.x0 + Math.random() * span, a: Math.random() * 6.3, r: rand(1, 4), v: rand(14, 40) });
    for (let k = 0; k < C.sparks; k++) spray.push({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    const moteP = pts(C.motes, 6), sprayP = pts(C.sparks, 9);
    // the lightning: flipbook bolts. The prongs' pairs crackle, the big one runs the battery's length on a hit
    const arcMat = this.fxMat('fx_arc', '#ffffff', 1);
    const mid = (a, b) => { const A = at(a), B = at(b); return A && B ? A.clone().add(B).multiplyScalar(0.5) : null; };
    const tipL = mid('JetArcL0', 'JetArcL1'), tipR = mid('JetArcR0', 'JetArcR1');
    const arcs = [];
    const arc = (A, B, wide, kind) => { if (A && B) arcs.push({ ...this.makeArc(g, A, B, wide, arcMat), kind, on: 0, t: 0 }); };
    arc(at('JetArcL0'), at('JetArcL1'), 9, 'prong'); arc(at('JetArcR0'), at('JetArcR1'), 9, 'prong');
    arc(tipL, tipR, 22, 'big');
    // the goal is wired to it: a tesla conductor at each end of the goal mouth (in the core's trim), arcing into the
    // nearer end of the battery now and then, and both at once when a bolt gets in
    const posts = [];
    for (const u of [CFG.corner + 12, ARENA.S - CFG.corner - 12]) {
      const at0 = loc(u, -5, 0), post = new THREE.Group();
      post.position.copy(at0);
      const part = (geo, mt, y) => { const q = new THREE.Mesh(geo, mt); q.position.y = y; q.castShadow = true; post.add(q); return q; };
      part(new THREE.CylinderGeometry(3, 3.6, 2.4, 16), mats.Dark, 1.2);
      part(new THREE.CylinderGeometry(0.9, 0.9, 12, 10), mats.Trim, 8);
      for (let k = 0; k < 3; k++) part(new THREE.TorusGeometry(1.7, 0.55, 6, 14), mats.Copper, 4.5 + k * 1.9).rotation.x = Math.PI / 2;
      part(new THREE.SphereGeometry(2.2, 14, 10), mats.Trim, 14.6);
      posts.push(post);
      const tip = at0.clone(); tip.y = 14.6;
      const near = tipL && tipR ? (Math.abs(tipL.x - tip.x) < Math.abs(tipR.x - tip.x) ? tipL : tipR) : null;
      arc(tip, near && near.clone(), 14, 'feed');
    }
    this.mergeStatic(g, posts); // (both posts: one mesh per material, three draw calls instead of twelve)
    for (const q of posts) q.traverse(k => { if (k.geometry) k.geometry.dispose(); }); // (the parts, now merged)
    const gate = this.makeGate(p, g, loc);
    return { p, g, n, cells, glows, strike: this.coreStrike(p, g, n, step, loc), pool, halo, motes, moteP, spray, sprayP, arcs, arcMat, gate, loc, lastHit: p.hit ? p.hit.t : -1,
      fan: o.getObjectByName('Spin_fan'), runeMat, glassMat, spin: 0, color: new THREE.Color(), tmp: new THREE.Color(), cam: new THREE.Vector3() };
  },

  // A life lost (nothing's written over the field, so this is how you see it): lightning comes down on the battery, in from
  // behind it so it never crosses the field, onto the cell that goes dark; a flash, a small jolt. A repaired cell lights up white first.
  STRIKE: { life: 0.45, top: 330, out: 230, w: 11, n: 11, forks: [[4, 5, 1], [7, 4, -1]] }, // (forks: [where on the bolt, points, which way])
  coreStrike(p, g, n, step, loc) {
    const K = this.STRIKE, back = Math.sign(loc(ARENA.S / 2, -30, 0).z - loc(ARENA.S / 2, 0, 0).z) || 1; // (away from the arena, in g's space)
    // ribbons turned to the camera, six points across: a white core in electric blue, fading out at the edges
    const lines = [K.n, ...K.forks.map(f => f[1])], total = lines.reduce((a, q) => a + q, 0), geo = new THREE.BufferGeometry(), col = [], idx = [];
    let at = 0;
    for (const q of lines) {
      for (let k = 0; k < q; k++) {
        col.push(0.3, 0.65, 1, 0, 0.35, 0.75, 1, 0.9, 1, 1, 1, 1, 1, 1, 1, 1, 0.35, 0.75, 1, 0.9, 0.3, 0.65, 1, 0);
        if (k < q - 1) for (let j = 0; j < 5; j++) { const a = (at + k) * 6 + j; idx.push(a, a + 1, a + 6, a + 1, a + 7, a + 6); }
      }
      at += q;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 18), 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); geo.setIndex(idx);
    const bolt = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    bolt.visible = bolt.castShadow = bolt.receiveShadow = false; bolt.frustumCulled = false; bolt.renderOrder = 6;
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fxTex('fx_glow'), color: '#bfe6ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); flash.visible = false; flash.renderOrder = 6;
    g.add(bolt, flash);
    return { bolt, flash, back, step, lines: lines.map(q => Array.from({ length: q }, () => new THREE.Vector3())), lit: null, t: 0, next: 0, big: 1, heal: 0, from: 0, jolt: 0,
      at: new THREE.Vector3(), top: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };
  },
  // Its path, new every few frames: jagged, straightest near the battery, two forks running off it.
  shapeStrike(D, cam) {
    const K = this.STRIKE, main = D.lines[0], n = K.n - 1, { a, b, c } = D;
    main.forEach((q, k) => { const f = k / n, j = k === n || !k ? 0 : 26 * (1 - f * 0.6); q.copy(D.top).lerp(D.at, f); q.x += rand(-j, j); q.y += rand(-j, j) * 0.4; q.z += rand(-j, j) * 0.5; });
    K.forks.forEach(([from, len, way], i) => D.lines[i + 1].forEach((q, k) => { q.copy(main[from]); q.x += way * k * rand(9, 17); q.y -= k * rand(12, 20); q.z += D.back * k * rand(2, 9); }));
    const pos = D.bolt.geometry.attributes.position; let v = 0;
    D.lines.forEach((L, i) => L.forEach((q, k) => {
      a.copy(L[Math.min(k + 1, L.length - 1)]).sub(L[Math.max(k - 1, 0)]); b.copy(cam).sub(q); c.crossVectors(a, b).normalize();
      const w = K.w * D.big * (i ? 0.55 * (1 - k / (L.length - 0.5)) : 1 - 0.25 * k / n);
      for (const o of [-1, -0.36, -0.2, 0.2, 0.36, 1]) pos.setXYZ(v++, q.x + c.x * w * o, q.y + c.y * w * o, q.z + c.z * w * o);
    }));
    pos.needsUpdate = true;
  },
  animateStrike(c, b, t, dt) {
    const C = this.CORE, K = this.STRIKE, D = c.strike, lit = c.p.alive ? b.lit : 0, x = k => C.x0 + D.step * (k + 0.5);
    if (D.lit == null) D.lit = lit; // (joined midway)
    if (lit < D.lit) {
      D.t = K.life; D.next = 0; D.jolt = 1; D.big = D.lit - lit > 1 ? 1.35 : 1; D.heal = 0;
      D.at.set(x(c.p.alive ? lit : (D.lit - 1) / 2), C.cy + C.cellH, 0); D.top.set(D.at.x + rand(-70, 70), K.top, D.back * K.out);
    } else if (lit > D.lit) { D.heal = 0.5; D.from = D.lit; }
    D.lit = lit;
    if (D.heal > 0) { D.heal -= dt; for (let k = D.from; k < lit; k++) c.cells.setColorAt(k, c.tmp.copy(c.color).lerp(this.coreWhite, clamp(D.heal * 2.4, 0, 1))); }
    const on = D.t > 0; D.bolt.visible = D.flash.visible = on;
    if (on) {
      D.t -= dt; const f = clamp(1 - D.t / K.life, 0, 1);
      if (D.t <= D.next || !D.next) { D.next = D.t - 0.07; this.shapeStrike(D, c.g.worldToLocal(c.cam.copy(this.camera.position))); }
      D.bolt.material.opacity = f < 0.3 ? 1 : (1 - f) / 0.7 * (0.65 + 0.35 * Math.sin(D.t * 90)); // (it flickers out)
      const z = (70 + 80 * Math.min(1, f * 5)) * D.big; D.flash.position.copy(D.at); D.flash.scale.set(z, z, 1); D.flash.material.opacity = (1 - f) * (1 - f);
    }
    // the block jumps a little in its seat
    D.jolt = Math.max(0, D.jolt - dt * 4); const j = D.jolt * D.jolt; if (!c.rest) c.rest = c.g.position.clone();
    c.g.position.set(c.rest.x + j * 1.2 * Math.sin(t * 71), c.rest.y, c.rest.z + j * 1.2 * Math.cos(t * 63));
  },

  // A goal's gate, in its power core's group g (loc(u, d, y): a point on the wall in g's space): in the bot's color, a
  // hex energy field on the floor in front of the goal line, fading out into the arena and flowing toward the core,
  // a shimmering curtain of rising streaks standing along the line, a bright soft line at its foot, and a ripple
  // (a glow growing along the line) where a bolt breaks through. All additive, shaded by vertex colors to fade.
  GATE: { depth: 56, curtain: 26 },
  makeGate(p, g, loc) {
    const G = this.GATE, u0 = CFG.corner, u1 = ARENA.S - CFG.corner, glen = u1 - u0;
    const quad = (pa, pb, pc, pd, ca, cb, ua, ub) => { // a quad from four corners (a b: its near edge), colors per edge, uv ranges
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([...pa.toArray(), ...pb.toArray(), ...pc.toArray(), ...pd.toArray()], 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute([ca, ca, ca, ca, ca, ca, cb, cb, cb, cb, cb, cb], 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, ua, 0, 0, ub, ua, ub], 2));
      geo.setIndex([0, 1, 2, 1, 3, 2]);
      return geo;
    };
    const tint = new THREE.Color(p.char.color);
    // the field on the floor: bright at the goal line, gone 46 units out
    const fieldMat = this.fxMat('fx_hex', tint, 0.5, true, true);
    const field = new THREE.Mesh(quad(loc(u0, 0, 0.7), loc(u1, 0, 0.7), loc(u0, G.depth, 0.7), loc(u1, G.depth, 0.7), 1, 0, glen / 64, G.depth / 64), fieldMat);
    // the curtain standing along the line: bright at its foot, gone at the top
    const curtMat = this.fxMat('fx_streaks', tint, 0.75, true, true);
    const curtain = new THREE.Mesh(quad(loc(u0, 1, 0), loc(u1, 1, 0), loc(u0, 1, G.curtain), loc(u1, 1, G.curtain), 1, 0, glen / 60, 1), curtMat);
    // the line at its foot: the glow texture stretched along the goal
    const lineMat = this.fxMat('fx_glow', tint, 0.9);
    const line = new THREE.Mesh(quad(loc(u0, -9, 0.9), loc(u1, -9, 0.9), loc(u0, 11, 0.9), loc(u1, 11, 0.9), 1, 1, 1, 1), lineMat);
    const ripple = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fxTex('fx_glow'), color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    ripple.visible = false;
    for (const o of [field, curtain, line]) { o.castShadow = o.receiveShadow = false; o.renderOrder = 2; o.frustumCulled = false; }
    g.add(field, curtain, line, ripple);
    return { field, curtain, line, ripple, fieldMat, curtMat, lineMat, rip: 0, tint };
  },

  // Each frame: the gates, the cells, their glow and light, the sparks, the fan, the runes and crystal, and the
  // lightning. dt: the match's own time step (0 while paused).
  animateCores(m, dt) {
    const C = this.CORE, t = m.time, black = this.coreBlack = this.coreBlack || new THREE.Color(0, 0, 0);
    const off = this.coreOff = this.coreOff || new THREE.Color('#1a1f2e'), white = this.coreWhite = this.coreWhite || new THREE.Color('#ffffff');
    const red = this.coreRed = this.coreRed || new THREE.Color('#ff3b4e');
    // the gates' textures are shared: the field flows toward the goals, the curtains' streaks rise
    if (this.fxCache) {
      if (this.fxCache.fx_hex) this.fxCache.fx_hex.offset.y = (this.fxCache.fx_hex.offset.y - dt * 0.35) % 1;
      if (this.fxCache.fx_streaks) this.fxCache.fx_streaks.offset.y = (this.fxCache.fx_streaks.offset.y - dt * 0.6) % 1;
    }
    for (const c of this.cores) {
      if (!c) continue;
      const p = c.p, live = p.alive && p.lives > 0, b = battery(p), f = p.lives / p.maxLives, low = live && f <= 0.25;
      const hit = p.lifeFlash > 0, blink = hit && Math.floor(t * 20) % 2, col = c.tmp;
      c.color.set(live ? batteryColor(f) : '#2a2f3c');
      // the cells: lit up to the charge left, a wave of brightness running toward the crystal, the top one pulsing;
      // low, they flicker. Each has a glow over it in the same color (black: no glow)
      for (let k = 0; k < c.n; k++) {
        if (!live || k >= b.lit) { c.cells.setColorAt(k, off); c.glows.setColorAt(k, black); continue; }
        const edge = k === b.lit - 1 ? 1.1 + 0.2 * Math.sin(t * 7) : 1, wave = 0.82 + 0.18 * Math.sin(t * 5 - k * 0.55);
        const flick = low && Math.random() < 0.08 ? 0.3 : 1;
        col.copy(blink ? white : c.color).multiplyScalar(Math.min(1.2, wave * flick * edge));
        c.cells.setColorAt(k, col);
        c.glows.setColorAt(k, col.multiplyScalar(0.55));
      }
      this.animateStrike(c, b, t, dt);
      c.cells.instanceColor.needsUpdate = true; c.glows.instanceColor.needsUpdate = true;
      // the light on the deck: over the lit cells, breathing; low, it strobes red; a hit flashes it
      const span = C.x1 - C.x0, len = span * (live ? b.lit / b.n : 0);
      c.pool.visible = len > 1;
      c.pool.scale.x = len + 60; c.pool.position.x = C.x0 + len / 2;
      const strobe = low && Math.floor(t * 3) % 2;
      c.pool.material.color.copy(strobe ? red : blink ? white : c.color);
      c.pool.material.opacity = (hit ? 0.55 : 0.22) + 0.06 * Math.sin(t * 2.5);
      // runes, crystal and its glow breathe in the charge's color (dim grey once it's dead)
      c.runeMat.color.copy(blink ? white : c.color).multiplyScalar(live ? 0.8 + 0.2 * Math.sin(t * 3) : 0.5);
      c.halo.visible = live;
      c.halo.material.color.copy(c.color); c.halo.material.opacity = 0.4 + 0.2 * Math.sin(t * 3.3) + (hit ? 0.4 : 0);
      c.glassMat.opacity = blink ? 0.5 : live ? 0.2 : 0.12;
      // sparks drifting through the lit part of the tube, spiralling round its axis (faster just after a hit)
      const lit = C.x0 + len, mp = c.moteP.geometry.attributes.position;
      c.moteP.visible = live && b.lit > 0;
      c.moteP.material.color.copy(c.color).lerp(white, 0.5);
      for (let k = 0; k < c.motes.length; k++) {
        const s = c.motes[k];
        s.x += s.v * dt * (hit ? 4 : 1); s.a += dt * 2;
        if (s.x > lit) s.x = C.x0 + Math.random() * 6;
        mp.setXYZ(k, s.x, C.cy + C.cellH + 1.5 + Math.abs(Math.sin(s.a * 1.7)) * 3, Math.sin(s.a) * s.r);
      }
      mp.needsUpdate = true;
      // the fan: humming along while alive, a kick when hit, winding down once it's dead
      c.spin += ((live ? (hit ? 30 : low ? 5 : 12) : 0) - c.spin) * Math.min(1, dt * (live ? 3 : 0.8));
      if (c.fan) c.fan.rotation.y += c.spin * dt; // (it lies flat on the reactor block)
      // a bolt in the goal: the gate ripples where it crossed the line, a spray of sparks there and where the lightning
      // struck (animateStrike), and the battery's own arcs fire
      const fresh = p.hit && p.hit.t !== c.lastHit;
      if (fresh) {
        c.lastHit = p.hit.t;
        for (const a of c.arcs) a.on = a.kind === 'big' ? 0.4 : 0.55;
        const R = c.gate.ripple; R.position.copy(c.loc(p.hit.u, 2, 3)); c.gate.rip = 1;
        for (let k = 0; k < c.spray.length; k++) { // sparks fly up off the line, and some out of the battery
          const s = c.spray[k], P = c.strike.t > 0 && k % 2 ? c.strike.at : R.position;
          Object.assign(s, { x: P.x + rand(-4, 4), y: P.y + 1, z: P.z, vx: rand(-70, 70), vy: rand(40, 120), vz: rand(-50, 50), life: rand(0.35, 0.7) });
        }
      }
      const sp = c.sprayP.geometry.attributes.position;
      let anyS = false;
      for (let k = 0; k < c.spray.length; k++) {
        const s = c.spray[k];
        if (s.life > 0) { s.life -= dt; s.vy -= 260 * dt; s.x += s.vx * dt; s.y = Math.max(0.5, s.y + s.vy * dt); s.z += s.vz * dt; anyS = true; }
        sp.setXYZ(k, s.x, s.life > 0 ? s.y : -99, s.z);
      }
      sp.needsUpdate = true; c.sprayP.visible = anyS;
      c.sprayP.material.color.copy(c.color).lerp(white, 0.6);
      // the gate: shown while its bot's in; brighter with a hit, its ripple growing out along the line
      const G = c.gate, open = p.alive;
      G.field.visible = G.curtain.visible = G.line.visible = open;
      const pulse = 0.85 + 0.15 * Math.sin(t * 2.2);
      G.fieldMat.opacity = (0.7 + (hit ? 0.3 : 0)) * pulse * (low ? 0.75 + 0.25 * Math.sin(t * 9) : 1);
      G.curtMat.opacity = Math.min(1, (0.9 + (hit ? 0.3 : 0)) * pulse);
      G.lineMat.opacity = 1;
      G.fieldMat.color.copy(blink ? white : G.tint); G.curtMat.color.copy(blink ? white : G.tint); G.lineMat.color.copy(blink ? white : G.tint);
      if (G.rip > 0) {
        G.rip = Math.max(0, G.rip - dt * 2);
        const k = 1 - G.rip;
        G.ripple.visible = G.rip > 0; G.ripple.scale.set(50 + k * 260, 40 + k * 60, 1);
        G.ripple.material.opacity = Math.min(1, G.rip * 1.5); G.ripple.material.color.copy(G.tint).lerp(white, 0.4);
      }
      // the lightning: the prongs and the goal's conductors crackle now and then (more often when low)
      c.cam.copy(this.camera.position); c.g.worldToLocal(c.cam);
      c.arcMat.color.copy(c.color).lerp(white, 0.55);
      for (const a of c.arcs) {
        const rate = a.kind === 'prong' ? (low ? 2.2 : 0.35) : a.kind === 'feed' ? (low ? 1.4 : 0.45) : 0;
        if (live && rate && a.on <= 0 && dt > 0 && Math.random() < dt * rate) a.on = rand(0.12, 0.3);
        a.on = live || a.kind === 'big' ? a.on - dt : 0;
        const on = a.on > 0;
        a.mesh.visible = on;
        if (!on) continue;
        if ((a.t -= dt) <= 0) { a.t = 0.05; a.frame(Math.floor(Math.random() * 8)); } // (a new bolt every few frames)
        a.face(c.cam);
      }
    }
  },

  // A lightning bolt in group g from A to B, wide across: a quad showing one of fx_arc's 8 frames (frame(k)),
  // stretched from A to B and turned about that line to face the camera (face(cam), cam in g's space). mat: shared by a core's bolts (one color).
  makeArc(g, A, B, wide, mat) {
    const geo = new THREE.PlaneGeometry(1, 1), uv = geo.attributes.uv;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.visible = false; mesh.castShadow = false; mesh.renderOrder = 4;
    g.add(mesh);
    const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), mid = new THREE.Vector3();
    const frame = k => { // (PlaneGeometry's uvs: top row v = 1; frame k is the k-th band from the image's top)
      const v1 = 1 - k / 8, v0 = 1 - (k + 1) / 8;
      uv.setXY(0, 0, v1); uv.setXY(1, 1, v1); uv.setXY(2, 0, v0); uv.setXY(3, 1, v0); uv.needsUpdate = true;
    };
    const face = cam => {
      x.copy(B).sub(A); const len = x.length() || 1; x.divideScalar(len);
      mid.copy(A).add(B).multiplyScalar(0.5);
      z.copy(cam).sub(mid); z.addScaledVector(x, -z.dot(x)).normalize();
      y.crossVectors(z, x);
      mesh.matrix.makeBasis(x.multiplyScalar(len), y.multiplyScalar(wide), z).setPosition(mid);
      mesh.matrixWorldNeedsUpdate = true;
    };
    frame(0);
    return { mesh, A, B, frame, face };
  },

  addWall(i, u0, u1, d0, d1, h, material, y0 = 0) {
    const s = SIDES[i], [x, y] = toWorld(i, (u0 + u1) / 2, (d0 + d1) / 2), len = u1 - u0, across = d1 - d0;
    const mesh = box3(s.tx ? len : across, h, s.tx ? across : len, material);
    mesh.position.set(x - ARENA.CX, y0 + h / 2, y - ARENA.CY);
    if (!Array.isArray(material) && material.userData.tile) worldUV(mesh, material.userData.tile);
    this.root.add(mesh);
    return mesh;
  },

  // Unlit, full-bright material for neon and LEDs.
  glow(color) { return new THREE.MeshBasicMaterial({ color }); },

  // A soft round glow (white in the middle, fading out), shared by halos and the sleds' under-glow.
  dotMap() { // a solid round dot, its edge soft (for colored points that must show on bright backgrounds)
    if (!this.dotTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(235,235,235,1)'); gr.addColorStop(1, 'rgba(200,200,200,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 32, 32);
      this.dotTex = new THREE.CanvasTexture(c);
    }
    return this.dotTex;
  },

  haloMap() {
    if (!this.haloTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      this.haloTex = new THREE.CanvasTexture(c);
    }
    return this.haloTex;
  },

  // A soft additive halo sprite, for things that glow in the dark.
  halo(color, size) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloMap(), color, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.set(size, size, 1);
    return s;
  },

  // The top of a sled's deck: grey metal with a racing stripe in the bot's color; panel seams and rivets on top.
  // Mapped so the canvas's top edge is the sled's front (see makeSled).
  sledDeckTexture(color, L, D) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 112;
    const g = c.getContext('2d');
    g.setTransform(c.width / L, 0, 0, c.height / D, c.width / 2, c.height / 2); // sled units, (0, 0) in the middle
    const sh = g.createLinearGradient(0, -D / 2, 0, D / 2);
    sh.addColorStop(0, '#6b7389'); sh.addColorStop(1, '#4b5266');
    g.fillStyle = sh;
    g.fillRect(-L / 2, -D / 2, L, D);
    // racing stripe: a band in the bot's color with white pinstripes
    g.fillStyle = color;
    g.fillRect(-L / 2, -D * 0.17, L, D * 0.34);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (const s of [-1, 1]) g.fillRect(-L / 2, s * D * 0.24 - 0.6, L, 1.2);
    g.fillStyle = 'rgba(0,0,0,0.28)'; // panel seams
    for (const x of [-L / 6, L / 6]) g.fillRect(x - 0.5, -D / 2, 1, D);
    g.fillStyle = 'rgba(220,230,245,0.55)'; // rivets
    for (const x of [-L / 2 + 5, -L / 6 - 4, -L / 6 + 4, L / 6 - 4, L / 6 + 4, L / 2 - 5]) {
      for (const y of [-D / 2 + 3.5, D / 2 - 3.5]) { g.beginPath(); g.arc(x, y, 1.1, 0, Math.PI * 2); g.fill(); }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = false;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  },

  // The top of a sled's nose (the half-moon in front of the deck, L wide and bh deep): steel grating with two
  // chevrons in the bot's color pointing forward. The canvas's top edge is the front tip, as for the deck.
  sledNoseTexture(color, L, bh) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.setTransform(c.width / L, 0, 0, c.height / bh, c.width / 2, 0); // sled units: x from the middle, y back from the tip
    g.fillStyle = '#4f566b';
    g.fillRect(-L / 2, 0, L, bh);
    g.fillStyle = 'rgba(0,0,0,0.25)'; // grating
    for (let x = -L / 2 + 3; x < L / 2; x += 6) g.fillRect(x, 0, 1.6, bh);
    for (const [y, a] of [[bh * 0.22, 1], [bh * 0.52, 0.55]]) { // chevrons, the front one brighter
      g.globalAlpha = a;
      g.fillStyle = '#1b1e29';
      g.beginPath(); g.moveTo(0, y - 3); g.lineTo(26, y + 13); g.lineTo(26, y + 21); g.lineTo(0, y + 5); g.lineTo(-26, y + 21); g.lineTo(-26, y + 13); g.closePath(); g.fill();
      g.fillStyle = color;
      g.beginPath(); g.moveTo(0, y - 1); g.lineTo(24, y + 13); g.lineTo(24, y + 19); g.lineTo(0, y + 6); g.lineTo(-24, y + 19); g.lineTo(-24, y + 13); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = false;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  },

  // A CC0 surface from assets/tex (Poly Haven, 1k JPGs): its color and normal maps, repeated rx × ry times.
  // Spread into a material's options: mat3(tint, { ...this.surface('metal_plate', 2, 1) }). (The browser caches the files.)
  // Each texture is loaded once and kept (shared) between matches, so a new match doesn't start on black surfaces.
  surface(name, rx = 1, ry = 1) {
    const L = this.texLoader = this.texLoader || new THREE.TextureLoader(), cache = this.surfaces = this.surfaces || {};
    const load = kind => {
      const key = `${name}_${kind}|${rx}|${ry}`;
      if (cache[key]) return cache[key];
      this.texAsked = (this.texAsked || 0) + 1; // (the loading screen waits for these, see loadProgress)
      const fin = () => {
        this.texDone = (this.texDone || 0) + 1;
        if (this.portraitsDue && this.texDone >= this.texAsked) { this.portraitsDue = false; this.makePortraits(); }
      };
      const t = cache[key] = L.load(`assets/tex/${name}_${kind}_1k.jpg`, fin, undefined, fin);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = 4;
      this.sharedMaps.add(t);
      return t;
    };
    return { map: load('diff'), normalMap: load('nor_gl') };
  },

  // Clean spacecraft hull plating, drawn here (the photo metals are all rusty): light grey panels of a few sizes,
  // grooved seams, rivet rows, faint brushed grain, scuffs and the odd decal, and a normal map made from its heights
  // so the seams and rivets catch the light. Tiles both ways. { map, normalMap }, like surface().
  // the station's plating: Poly Haven's Metal Plate 02 (its colour map turned light cool grey); null for the plating
  // drawn below instead (crisper panels and rivet rows, a more stylised look)
  HULL_PHOTO: 'metal_plate_02',
  hullSurface() {
    if (this.HULL_PHOTO) return this.surface(this.HULL_PHOTO, 1, 1); // (a photo plating instead, when set)
    if (this.hullSurf) return this.hullSurf;
    const N = 1024, rnd = this.seeded(4242), mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return [c, c.getContext('2d')]; };
    const [cc, g] = mk(), [hc, h] = mk();
    g.fillStyle = '#c9cfd8'; g.fillRect(0, 0, N, N);
    h.fillStyle = '#808080'; h.fillRect(0, 0, N, N);
    const panel = (x, y, w, ht) => {
      const v = (rnd() - 0.5) * 18;
      g.fillStyle = `rgb(${200 + v},${206 + v},${215 + v})`; g.fillRect(x + 3, y + 3, w - 6, ht - 6);
      for (let k = 0; k < 40; k++) { // brushed grain
        const yy = y + 4 + rnd() * (ht - 8);
        g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '60,66,80'},${0.03 + rnd() * 0.04})`; g.fillRect(x + 4, yy, w - 8, 1);
      }
      for (const [c, col, lw] of [[g, 'rgba(40,46,58,0.75)', 3], [h, '#2a2a2a', 4]]) { c.strokeStyle = col; c.lineWidth = lw; c.strokeRect(x + 1.5, y + 1.5, w - 3, ht - 3); }
      for (const [c, col] of [[g, 'rgba(255,255,255,0.28)'], [h, '#a8a8a8']]) { c.fillStyle = col; c.fillRect(x + 4, y + 4, w - 8, 2); c.fillRect(x + 4, y + 4, 2, ht - 8); }
      const step = 22, rv = (rx, ry) => { // rivets along the panel's edges
        g.fillStyle = 'rgba(60,66,80,0.55)'; g.beginPath(); g.arc(rx + 0.6, ry + 0.6, 2.6, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(rx, ry, 2.2, 0, 7); g.fill();
        h.fillStyle = '#e0e0e0'; h.beginPath(); h.arc(rx, ry, 2.6, 0, 7); h.fill();
      };
      for (let xx = x + 12; xx < x + w - 8; xx += step) { rv(xx, y + 10); rv(xx, y + ht - 10); }
      for (let yy = y + 12 + step; yy < y + ht - 8 - step; yy += step) { rv(x + 10, yy); rv(x + w - 10, yy); }
      if (rnd() < 0.18) { // a decal: a small hazard stripe block or a stencilled number
        if (rnd() < 0.5) {
          g.save(); g.beginPath(); g.rect(x + 18, y + ht - 30, 60, 12); g.clip();
          g.fillStyle = 'rgba(30,30,34,0.7)'; g.fillRect(x + 18, y + ht - 30, 60, 12);
          g.fillStyle = 'rgba(232,184,40,0.8)'; for (let s = -12; s < 70; s += 14) { g.beginPath(); g.moveTo(x + 18 + s, y + ht - 18); g.lineTo(x + 25 + s, y + ht - 18); g.lineTo(x + 37 + s, y + ht - 30); g.lineTo(x + 30 + s, y + ht - 30); g.fill(); }
          g.restore();
        } else { g.font = 'bold 22px system-ui, sans-serif'; g.fillStyle = 'rgba(50,60,80,0.35)'; g.fillText(String(Math.floor(rnd() * 90 + 10)), x + 18, y + 40); }
      }
    };
    // a grid of panels, some merged into big ones (it repeats seamlessly: the edges are panel seams)
    const cell = 128, n = N / cell, taken = new Set();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (taken.has(i + ',' + j)) continue;
      if (i % 2 === 0 && j % 2 === 0 && rnd() < 0.35) { // a big panel over 2 x 2 cells
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) taken.add((i + a) + ',' + (j + b));
        panel(i * cell, j * cell, cell * 2, cell * 2);
      } else panel(i * cell, j * cell, cell, cell);
    }
    for (let k = 0; k < 60; k++) { // scuffs and grime
      const x = rnd() * N, y = rnd() * N, r = 10 + rnd() * 50, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(70,74,84,${0.05 + rnd() * 0.08})`); gr.addColorStop(1, 'rgba(70,74,84,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // the normal map, from the height canvas (a simple slope filter, wrapping round the edges)
    const hd = h.getImageData(0, 0, N, N).data, nc = document.createElement('canvas'); nc.width = nc.height = N;
    const ng = nc.getContext('2d'), img = ng.createImageData(N, N), nd = img.data, H = (x, y) => hd[(((y + N) % N) * N + ((x + N) % N)) * 4] / 255;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * 3, dy = (H(x, y - 1) - H(x, y + 1)) * 3, l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
      nd[i] = (dx / l * 0.5 + 0.5) * 255; nd[i + 1] = (dy / l * 0.5 + 0.5) * 255; nd[i + 2] = (1 / l * 0.5 + 0.5) * 255; nd[i + 3] = 255;
    }
    ng.putImageData(img, 0, 0);
    const tex = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; this.sharedMaps.add(t); return t; };
    return (this.hullSurf = { map: tex(cc), normalMap: tex(nc) });
  },

  stripeTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#f2c230';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#1c1c24';
    g.lineWidth = 11;
    for (let k = -64; k < 128; k += 32) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    return t;
  },

  // A hover sled with its bot riding it. Built along x, the bot facing +z (into the arena); y is up.
  // Seen from above it's a half-moon: a flat deck with a racing stripe on top, a dark nose curving out in front, and
  // the bumper (what bolts bounce off: the arc from Match.sledArc) as a thick band in the bot's color around the
  // nose. Engine pods sit on both ends, the bot stands on a seat holding a handlebar, tail lights face the goal, and
  // a soft glow under it shows it hovering (in its team's color in 2v2).
  // The flat parts are shapes in the floor plane extruded upward (rotation.x = -PI/2, so a shape's y is -z).
  // Built for the base length; placeSled stretches the deck and the nose and bumper with the sled (the bulge grows
  // with the length), and moves the pods, which keep their size.
  makeSled(p) {
    const g = new THREE.Group();
    this.root.add(g);
    const L = CFG.paddleLen, front = CFG.paddleThick / 2, back = 16, D = front + back; // deck: z from -back to front
    const bh = L * CFG.sledBulge, R = (L * L / 4 + bh * bh) / (2 * bh), cy = R - bh, a0 = Math.asin(L / 2 / R);
    const flat = (shape, depth, mats, y, z = 0, bevel = 0) => {
      const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
        bevelSegments: 2, curveSegments: 8 });
      const mesh = new THREE.Mesh(geo, mats);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    const steel = mat3('#3b4055', { metalness: 0.6, roughness: 0.35 });
    const hullMat = mat3('#4b5266', { metalness: 0.5, roughness: 0.4, normalMap: this.surface('metal_plate', 1, 0.3).normalMap }); // the deck's and nose's sides

    // the deck, its top painted
    const deckShape = new THREE.Shape(), x0 = -L / 2, x1 = L / 2, y0 = -front, y1 = back, r = 7;
    deckShape.moveTo(x0 + r, y0); deckShape.lineTo(x1 - r, y0); deckShape.quadraticCurveTo(x1, y0, x1, y0 + r);
    deckShape.lineTo(x1, y1 - r); deckShape.quadraticCurveTo(x1, y1, x1 - r, y1);
    deckShape.lineTo(x0 + r, y1); deckShape.quadraticCurveTo(x0, y1, x0, y1 - r);
    deckShape.lineTo(x0, y0 + r); deckShape.quadraticCurveTo(x0, y0, x0 + r, y0);
    const deckTex = this.sledDeckTexture(p.char.color, L, D);
    deckTex.repeat.set(1 / L, 1 / D); // the caps' UVs are the shape's own coordinates
    deckTex.offset.set(0.5, front / D);
    const deckMat = mat3('#ffffff', { map: deckTex, metalness: 0.3, roughness: 0.45 });
    const hull = flat(deckShape, 8, [deckMat, hullMat], 7.5, 0, 1.5); // y 6 to 17

    // the nose: the half-moon between the deck's front edge and the arc
    const arc = (rad, from, to, n = 24) => { // points on the bumper's circle (center (0, cy) in shape coordinates)
      const pts = [];
      for (let k = 0; k <= n; k++) { const a = from + (to - from) * k / n; pts.push([rad * Math.sin(a), cy - rad * Math.cos(a)]); }
      return pts;
    };
    const noseShape = new THREE.Shape();
    noseShape.moveTo(-L / 2, 0);
    for (const [x, y] of arc(R - 3, -a0, a0)) noseShape.lineTo(x, y); // (tucked inside the bumper, so their sides don't fight)
    noseShape.lineTo(L / 2, 0);
    const noseTex = this.sledNoseTexture(p.char.color, L, bh);
    noseTex.repeat.set(1 / L, 1 / bh);
    noseTex.offset.set(0.5, 1);
    const nose = flat(noseShape, 9, [mat3('#ffffff', { map: noseTex, metalness: 0.45, roughness: 0.45 }), hullMat], 6, front);

    // the bumper: a band of even thickness around the nose. Its top is stripeMat (recolored by Wide / Short Sled)
    const stripeMat = mat3(p.char.color, { emissive: p.char.color, emissiveIntensity: this.neon ? 1 : 0.2, metalness: 0.3, roughness: 0.35 });
    const bumperMat = mat3(p.char.color, { metalness: 0.35, roughness: 0.4, emissive: p.char.color, emissiveIntensity: this.neon ? 0.6 : 0.08 });
    const bandShape = new THREE.Shape(), outer = arc(R, -a0, a0), inner = arc(R - 6, a0, -a0);
    bandShape.moveTo(...outer[0]);
    for (const pt of [...outer.slice(1), ...inner]) bandShape.lineTo(...pt);
    const bumper = flat(bandShape, 15, [stripeMat, bumperMat], 5, front);

    // engine pods on both ends (placeSled moves them out with the sled's length): a body, a ring in the bot's
    // color, a fin, and a glowing nozzle facing out
    const nozzleMat = new THREE.MeshBasicMaterial({ color: 0x78e6ff });
    const pods = [-1, 1].map(s => {
      const pod = new THREE.Group();
      pod.position.set(s * L / 2, 12, -3);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 22, 14), steel);
      body.rotation.z = Math.PI / 2;
      body.position.x = s * 3;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 8.8, 4, 14), bumperMat);
      ring.rotation.z = Math.PI / 2;
      ring.position.x = s * -4;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.5, 2, 14), nozzleMat);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.x = s * 14.5;
      const fin = box3(12, 9, 2.4, stripeMat);
      fin.position.set(s * 4, 10, -2);
      fin.rotation.z = s * -0.25;
      for (const m of [body, ring]) m.castShadow = true;
      pod.add(body, ring, nozzle, fin);
      g.add(pod);
      return pod;
    });
    const jets = [-1, 1].map(s => { // jet flames out of the nozzles
      const j = new THREE.Mesh(new THREE.ConeGeometry(5.5, 16, 10), new THREE.MeshBasicMaterial({ color: 0x78e6ff, transparent: true, opacity: 0.85 }));
      j.rotation.z = -s * Math.PI / 2;
      j.position.set(0, 12, -3);
      g.add(j);
      return j;
    });

    // the seat the bot stands on, and a handlebar for its hands (about (±20, 21, 7) in sled space)
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(8, 10, 7, 16), steel);
    seat.position.set(0, 20.5, -5);
    seat.castShadow = true;
    g.add(seat);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 7, 8), steel);
      post.position.set(s * 23, 20.5, 8);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 8, 10), bumperMat);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(s * 20, 23.5, 8);
      g.add(post, grip);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 48, 8), steel);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 23.5, 8);
    g.add(bar);

    // tail lights and a dark grille on the back (your own sled shows you its back), as part of the deck so they
    // stretch with it (deck-local: x along the sled, y toward the back, z up)
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff4d5e });
    for (const s of [-1, 1]) { const tl = new THREE.Mesh(new THREE.BoxGeometry(16, 1, 3.5), tailMat); tl.position.set(s * (L / 2 - 20), back + 1.6, 4); hull.add(tl); }
    const grille = new THREE.Mesh(new THREE.BoxGeometry(34, 1, 5), steel);
    grille.position.set(0, back + 1.4, 4);
    hull.add(grille);
    // glowing hover pads under the deck
    for (const s of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 1.2, 14), nozzleMat);
      pad.rotation.x = Math.PI / 2;
      pad.position.set(s * L / 4, back / 2 - 6, -2);
      hull.add(pad);
    }

    // the bot's own Blender-made sled and pilot, once loaded: they replace everything above (kept hidden, so
    // placeSled can go on updating it all the same)
    const kit = this.riderModel(p);
    if (kit) { for (const o of g.children) o.visible = false; g.add(kit.sled); }
    const hitGlow = kit && kit.lights ? this.hitGlow(kit.lights) : null;
    if (hitGlow) {
      g.add(hitGlow);
      // how high this sled's bumper is (some are lower): looking down on it at a few spots along its curve
      // (unstretched: CFG.paddleLen long; g is still at the origin here)
      const bl = CFG.paddleLen, bh = bl * CFG.sledBulge, br = (bl * bl / 4 + bh * bh) / (2 * bh), bz = CFG.paddleThick / 2 + bh - br;
      const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), tops = [];
      g.updateMatrixWorld(true);
      for (const x of [-48, -38, -28, -18, 18, 28, 38, 48]) {
        ray.set(new THREE.Vector3(x, 200, bz + Math.sqrt(br * br - x * x) * 0.975), down);
        const hit = ray.intersectObject(kit.shell, true)[0];
        if (hit) tops.push(hit.point.y);
      }
      tops.sort((a, b) => a - b);
      hitGlow.userData.top = (tops.length ? clamp(tops[tops.length >> 1], 12, 34) : 28) + 1 - hitGlow.position.y;
    }

    // the push wave: a bright arc on the floor sweeping out from the curve (scaled to its reach as it goes)
    const pushMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    const pushRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40, 1, -Math.PI / 2 - 0.9, 1.8), pushMat);
    pushRing.rotation.x = -Math.PI / 2;
    pushRing.position.y = 4;
    g.add(pushRing);
    // the hover glow on the floor under it: cyan, or the team's color (and brighter) in 2v2
    const team = !!this.match.teams;
    const glowMat = new THREE.MeshBasicMaterial({ map: this.haloMap(), color: team ? TEAMS[p.team].color : '#78e6ff', transparent: true,
      opacity: team ? 0.95 : 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
    const teamPlate = new THREE.Mesh(team ? new THREE.PlaneGeometry(L + 130, 170) : new THREE.PlaneGeometry(L + 50, 90), glowMat);
    teamPlate.rotation.x = -Math.PI / 2;
    teamPlate.position.set(0, 1.2, 0);
    g.add(teamPlate);

    const bot = kit ? kit.pilot : this.makeBot(p.char.color, p.char.id);
    if (!kit) { bot.position.set(0, 24, -5); bot.scale.setScalar(1.45); }
    g.add(bot);
    if (this.neon) { // its eyes are headlights: the only light in the arena
      const head = bot.userData.lampHost || bot.userData.head, lamp = new THREE.SpotLight(0xd8f8ff, 2.6, 700, 0.5, 0.5, 1);
      const ez = bot.userData.eyeZ;
      lamp.position.set(0, 2, ez - 2);
      lamp.target.position.set(0, -40, 220);
      head.add(lamp, lamp.target);
      // a soft glow on each eye (a screen face's painted eyes: smaller, so the face still reads through it)
      const ed = bot.userData.eyeDX, hs = ed ? 11 : 26;
      for (const s of [-1, 1]) { const h = this.halo('#9ff3ff', hs); h.position.set(s * (ed || 6.5), 2, ez); head.add(h); }
      // nothing lights the sled from behind: it glows in the bot's color (s.base), its bumper's top brightest
      const hm = bot.userData.headMat; // a faint glow in its own color so it reads in the dark
      hm.emissive.set(p.char.color);
      hm.emissiveIntensity = 0.3;
    }
    if (this.blackout) { // Lights Out: headlights that come on when the lamp dies (see lightArena)
      const head = bot.userData.lampHost || bot.userData.head, ez = bot.userData.eyeZ, lamp = new THREE.SpotLight(0xd8f8ff, 0, 700, 0.5, 0.5, 1);
      lamp.position.set(0, 2, ez - 2);
      lamp.target.position.set(0, -40, 220);
      head.add(lamp, lamp.target);
      const ed = bot.userData.eyeDX, hs = ed ? 11 : 26;
      const halos = [-1, 1].map(s => { const h = this.halo('#9ff3ff', hs); h.position.set(s * (ed || 6.5), 2, ez); h.visible = false; head.add(h); return h; });
      this.headlights.push({ lamp, halos });
    }
    // Chrome's Mirror Sled: a see-through hologram of the deck, nose and bumper, placed on its own
    const holoMat = new THREE.MeshBasicMaterial({ color: ABILITIES.mirror.color, transparent: true, opacity: 0.45, depthWrite: false });
    const mirror = new THREE.Group();
    const [mHull, mNose, mBump] = [hull, nose, bumper].map(src => {
      const h = new THREE.Mesh(src.geometry, holoMat);
      h.rotation.copy(src.rotation);
      h.position.copy(src.position);
      mirror.add(h);
      return h;
    });
    let mShell = null;
    if (kit) { // (the Blender sled's hologram is its shell)
      for (const h of mirror.children) h.visible = false;
      const holo = new THREE.Group();
      holo.scale.setScalar(100);
      mShell = kit.shell.clone(true);
      mShell.traverse(o => { if (o.isMesh) o.material = holoMat; });
      holo.add(mShell);
      mirror.add(holo);
    }
    mirror.visible = false;
    this.root.add(mirror);
    // Rusty's Scrap Turret: a rusty block with a dome and a stubby barrel, just in front of the goal line
    const ab = ABILITIES.turret, turretMat = mat3('#c9906c', { metalness: 0.5, roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0,
      ...this.surface('rusty_metal_02', 1, 0.5) });
    const turret = new THREE.Group(), tBase = box3(ab.w, 18, 16, turretMat);
    tBase.position.y = 9;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(11, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat3(ab.color, { metalness: 0.4 }));
    dome.position.y = 18;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 18, 8), mat3('#23252e', { metalness: 0.6 }));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 24, 10);
    const head = new THREE.Group(); // (the dome and barrel turn to aim each shot: see placeSled)
    head.add(dome, barrel);
    head.name = 'head';
    turret.add(tBase, head);
    turret.visible = false;
    this.root.add(turret);
    return { g, hull, hullMat, deckMat, stripeMat, jets, pods, nozzleMat, bot, nose, bumper, pushRing, pushMat, mirror, mHull, mNose, mBump,
      turret, turretMat, teamPlate, glowMat, base: this.neon ? p.char.color : null, kit, mShell, hitGlow };
  },

  // A junkyard robot riding its sled: a dark torso with a chest plate in its color and arms gripping the sled, and a
  // rounded head with a glass visor and glowing eyes. Each bot (id) gets its own head shape and gear on top so they
  // read apart at a glance; without an id (boss drones) it's the plain model. userData: head (turns to watch the
  // bolt), headMat (tinted when frozen), eyeZ (where the eyes are: the Neon headlights go there), spin (parts that turn).
  makeBot(color, id = '') {
    const b = new THREE.Group(), spin = [];
    const dark = mat3('#3b4055', { metalness: 0.5, roughness: 0.45 }), steel = mat3('#8a93a8', { metalness: 0.7, roughness: 0.3 });
    const headMat = mat3(color, { roughness: 0.42, metalness: 0.25 });
    const glass = mat3('#10142e', { roughness: 0.15, metalness: 0.6 }), eyeMat = new THREE.MeshBasicMaterial({ color: 0x9ff3ff });
    const add = (parent, mesh, x, y, z) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
    const cyl = (rt, rb, h, m, seg = 12) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); c.castShadow = true; return c; };
    const ball = (r, m) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), m); s.castShadow = true; return s; };
    const glowOf = c => mat3(c, { emissive: c, emissiveIntensity: 0.7 });

    // body: torso, chest plate, neck, and arms down to the sled's handles
    add(b, rbox3(20, 14, 15, 4, dark), 0, 7, 0);
    add(b, rbox3(13, 8, 3, 1.5, headMat), 0, 8, 7.4);
    add(b, cyl(3, 3.6, 6, steel), 0, 15, 0);
    for (const s of [-1, 1]) {
      add(b, ball(3.6, steel), s * 11.5, 11, 0);
      const arm = add(b, cyl(1.8, 1.8, 1, dark, 8), 0, 0, 0);
      this.limb(arm, new THREE.Vector3(s * 12.5, 10, 1), new THREE.Vector3(s * 14, -1, 8));
      add(b, rbox3(5, 4, 5, 1.5, steel), s * 14, -2, 8.5);
    }

    const head = new THREE.Group();
    head.position.y = 25;
    b.add(head);
    // the head shell (w, h, d: the face is at z = d / 2)
    let w = 34, h = 26, d = 26, eyeW = 6.5, antenna = true;
    switch (id) {
      case 'volt': w = 30; h = 24; break;
      case 'rusty': w = 38; h = 24; d = 28; break;
      case 'boomer': w = 38; h = 28; d = 28; break;
      case 'pixel': w = 32; h = 28; d = 28; break;
    }
    if (id === 'rusty') { // a dented bucket
      const bucket = add(head, cyl(w / 2 - 1, w / 2 + 1, h, headMat, 16), 0, 0, 0);
      bucket.scale.z = d / w;
    } else if (id === 'chrome') { // a polished egg
      headMat.metalness = 0.45; headMat.roughness = 0.2; // (no environment map: fully metal would render black)
      add(head, ball(17, headMat), 0, 0, 0).scale.set(1, 0.82, 0.86);
      d = 29;
    } else if (id === 'pixel') add(head, box3(w, h, d, headMat), 0, 0, 0); // a sharp cube: it's from a game
    else add(head, rbox3(w, h, d, 7, headMat), 0, 0, 0);
    if (id === 'nugget') { headMat.metalness = 0.45; headMat.roughness = 0.3; }
    const fz = d / 2; // the face

    // the face: a glass visor, glowing eyes and a mouth grille
    if (id === 'pixel') { // a screen with a pixel face
      add(head, box3(26, 16, 2, glass), 0, 1, fz + 0.6);
      const px = new THREE.MeshBasicMaterial({ color: 0x7bd88f });
      for (const s of [-1, 1]) add(head, box3(4, 4, 1, px), s * 6, 4, fz + 1.8);
      for (const k of [-1.5, -0.5, 0.5, 1.5]) add(head, box3(2.6, 2.2, 1, px), k * 3, k * k > 1 ? -2.4 : -4.2, fz + 1.8);
    } else {
      add(head, rbox3(w - 8, 12, 3, 3, glass), 0, 2, fz);
      for (const s of [-1, 1]) {
        const eye = add(head, new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 1, 14), eyeMat), s * eyeW, 2, fz + 1.7);
        eye.rotation.x = Math.PI / 2;
        if (id === 'volt') eye.scale.set(1.25, 1, 0.7); // narrow, mean eyes
      }
      for (const k of [-1, 0, 1]) add(head, box3(8, 1.2, 1, dark), 0, -8 + k * 2, fz + 0.3);
    }
    // ear bolts
    if (id !== 'chrome') for (const s of [-1, 1]) {
      const bolt = add(head, cyl(3.8, 3.8, 3, steel, 6), s * (w / 2 + 1.2), 0, 0);
      bolt.rotation.z = Math.PI / 2;
    }

    // what makes each one itself
    const top = h / 2;
    switch (id) {
      case 'sprocket': { // a cog on its head, slowly turning
        antenna = false;
        const cog = add(head, new THREE.Group(), 0, top + 3, 0);
        cog.add(cyl(7, 7, 3.5, steel, 16));
        for (let k = 0; k < 8; k++) {
          const tooth = box3(3, 3.5, 3.2, steel), a = k / 8 * Math.PI * 2;
          tooth.position.set(Math.cos(a) * 8, 0, Math.sin(a) * 8);
          tooth.rotation.y = -a;
          cog.add(tooth);
        }
        cog.add(cyl(2.5, 2.5, 4.5, headMat, 10));
        spin.push({ o: cog, v: 1.2 });
        break;
      }
      case 'volt': { // a lightning bolt for an antenna and swept-back fins
        antenna = false;
        const zap = glowOf('#ffe066');
        const pts = [[0, 0], [3, 6], [-2, 9], [2, 16]];
        for (let k = 0; k < 3; k++) {
          const seg = add(head, box3(2.6, 1, 2.6, zap), 0, 0, 0);
          this.limb(seg, new THREE.Vector3(pts[k][0], top + pts[k][1], 0), new THREE.Vector3(pts[k + 1][0], top + pts[k + 1][1], 0));
        }
        for (const s of [-1, 1]) {
          const fin = add(head, box3(2, 10, 16, headMat), s * (w / 2 + 2), 5, -6);
          fin.rotation.x = -0.5;
          fin.rotation.z = s * -0.25;
        }
        break;
      }
      case 'rusty': { // rust patches, rivets and a bent antenna
        const rust = mat3('#7a3420', { roughness: 0.95 });
        add(head, box3(8, 6, 1, rust), -10, -6, fz + 0.2).rotation.z = 0.3;
        add(head, box3(6, 9, 6, rust), w / 2 - 2, 4, -6);
        for (let k = 0; k < 6; k++) add(head, ball(1.2, steel), -14 + k * 5.6, top - 2, fz - 0.6);
        add(head, cyl(w / 2 - 0.5, w / 2 - 0.5, 1.5, steel, 16), 0, top + 0.5, 0).scale.z = d / w; // the bucket's rim
        antenna = false;
        const bent = add(head, cyl(1, 1, 1, steel, 6), 0, 0, 0);
        this.limb(bent, new THREE.Vector3(6, top, 0), new THREE.Vector3(9, top + 9, -2));
        const bent2 = add(head, cyl(1, 1, 1, steel, 6), 0, 0, 0);
        this.limb(bent2, new THREE.Vector3(9, top + 9, -2), new THREE.Vector3(15, top + 12, -3));
        add(head, ball(2.6, glowOf('#ff9f1c')), 15, top + 12, -3);
        break;
      }
      case 'pixel': { // a stack of pixels for an antenna and a cube floating over its head
        antenna = false;
        for (let k = 0; k < 3; k++) add(head, box3(3.2, 3.2, 3.2, k === 2 ? glowOf(color) : steel), 0, top + 2 + k * 3.2, 0);
        const cube = add(head, box3(5, 5, 5, glowOf(color)), 9, top + 12, 0);
        spin.push({ o: cube, v: 2.5, bob: top + 12 });
        break;
      }
      case 'boomer': { // a heavy jaw and a steel crest
        add(head, rbox3(w - 4, 8, 8, 2.5, steel), 0, -top + 1, fz - 1);
        for (const s of [-1, 1]) add(head, new THREE.Mesh(new THREE.ConeGeometry(1.8, 4, 6), steel), s * 7, -top + 6, fz + 2).rotation.x = Math.PI;
        add(head, rbox3(5, 8, d - 4, 2.4, dark), 0, top + 2, -1);
        for (let k = 0; k < 4; k++) add(head, new THREE.Mesh(new THREE.ConeGeometry(2.2, 5, 6), steel), 0, top + 8, -9 + k * 6);
        antenna = false;
        break;
      }
      case 'chrome': { // a fin on top and little wings
        add(head, box3(1.8, 8, 22, headMat), 0, 12, -2).rotation.x = 0.15;
        for (const s of [-1, 1]) {
          const wing = add(head, box3(10, 2, 7, headMat), s * 18, 2, -3);
          wing.rotation.z = s * 0.35;
        }
        antenna = false;
        break;
      }
      case 'magna': { // a horseshoe magnet on its head
        antenna = false;
        const red = mat3('#e63946', { roughness: 0.4 });
        const shoe = add(head, new THREE.Mesh(new THREE.TorusGeometry(7, 2.8, 8, 18, Math.PI), red), 0, top + 8, 0);
        shoe.castShadow = true;
        for (const s of [-1, 1]) add(head, cyl(2.8, 2.8, 4, steel, 10), s * 7, top + 4, 0);
        break;
      }
      case 'patch': { // tape, an eye patch and a bandaged antenna
        const tape = mat3('#e8dfc6', { roughness: 0.9 });
        add(head, box3(5, 1.2, d + 1, tape), -w / 2 + 6, top + 0.2, 0).rotation.y = 0.5;
        add(head, box3(5, 1.2, d + 1, tape), -w / 2 + 6, top + 0.2, 0).rotation.y = -0.5;
        add(head, box3(9, 7, 1.6, dark), eyeW, 2, fz + 2);
        add(head, box3(w + 1, 1.4, 1.4, dark), 0, 6, fz + 1.2).rotation.z = -0.25;
        add(head, box3(7, 3, 1, tape), -9, -6, fz + 0.8).rotation.z = 0.4;
        add(head, cyl(1.9, 1.9, 4, tape, 8), 0, top + 8, 0);
        break;
      }
      case 'tick': { // alarm-clock bells with a hammer, and a clock on its chest
        antenna = false;
        for (const s of [-1, 1]) {
          const bell = add(head, new THREE.Mesh(new THREE.SphereGeometry(6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), steel), s * 9, top + 2, 0);
          bell.rotation.z = s * -0.45;
          bell.castShadow = true;
        }
        add(head, cyl(1.2, 1.2, 8, steel, 6), 0, top + 4, 0);
        const hammer = add(head, ball(2.2, steel), 0, top + 8, 0);
        spin.push({ o: hammer, v: 0, swing: top + 8 });
        const dial = add(b, cyl(4.6, 4.6, 1, mat3('#f4f1e8'), 18), 0, 8, 9.4);
        dial.rotation.x = Math.PI / 2;
        const hand = add(b, box3(0.8, 3.6, 0.6, dark), 0, 8, 10.2);
        hand.geometry.translate(0, 1.6, 0);
        spin.push({ o: hand, v: -3, axis: 'z' });
        break;
      }
      case 'spinner': { // a beanie with a spinning propeller
        antenna = false;
        add(head, new THREE.Mesh(new THREE.SphereGeometry(9, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat3('#ff5d73')), 0, top, 0);
        add(head, cyl(1, 1, 5, steel, 6), 0, top + 10, 0);
        const prop = add(head, new THREE.Group(), 0, top + 12.5, 0);
        for (const s of [-1, 1]) {
          const blade = box3(10, 0.8, 3.4, mat3('#4cc9f0'));
          blade.position.x = s * 5.5;
          blade.rotation.x = s * 0.35;
          prop.add(blade);
        }
        spin.push({ o: prop, v: 14 });
        break;
      }
      case 'nugget': { // gold lumps and a diamond
        for (const [x, z, r] of [[-9, -4, 5], [8, 3, 4.2], [2, -8, 3.6]]) {
          const lump = add(head, new THREE.Mesh(new THREE.DodecahedronGeometry(r), headMat), x, top + r * 0.4, z);
          lump.castShadow = true;
        }
        antenna = false;
        const gem = add(head, new THREE.Mesh(new THREE.OctahedronGeometry(4.2), mat3('#9ff3ff', { emissive: '#4cc9f0', emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.1 })), 0, top + 10, 0);
        gem.scale.y = 1.4;
        spin.push({ o: gem, v: 1.8 });
        break;
      }
      case 'nova': { // a glowing portal ring orbiting its head, tilted, and a little star on top
        antenna = false;
        const orbit = add(head, new THREE.Group(), 0, 4, 0), glow = mat3('#5eead4', { emissive: '#5eead4', emissiveIntensity: 0.9 });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 6, 1.6, 8, 40), glow);
        ring.rotation.set(Math.PI / 2 + 0.45, 0.3, 0);
        orbit.add(ring);
        spin.push({ o: orbit, v: 1.6 });
        const star = add(head, new THREE.Mesh(new THREE.OctahedronGeometry(3.6), mat3('#ffffff', { emissive: '#bffcf0', emissiveIntensity: 0.8 })), 0, top + 8, 0);
        spin.push({ o: star, v: 2.6 });
        break;
      }
    }
    if (antenna) { // the plain model
      add(head, cyl(1, 1, 12, steel, 6), 0, top + 6, 0);
      add(head, ball(3.2, glowOf(color)), 0, top + 13, 0);
    }
    b.userData = { head, headMat, eyeZ: fz + 2, spin };
    return b;
  },

  // A pilot's electricity (Volt so far), from markers in its model (tools/blender/volt4.py): Zap_<k>_a / _b, an arc
  // crackling between the two (a jagged glowing line, a new shape about ten times a second, now and then gone);
  // Fx_spark_<k>, sparks that pop off and fall; Fx_glow, a glow that pulses (brighter while an arc is lit). Its
  // 'Spark' material (the glowing coil rings) flickers along. Everything sits in one group in game units.
  // ZapY_<k>: a yellow arc crawling along a charged bolt; Fx_aura_<k>, a soft yellow aura round one; its 'Charge'
  // material (the bolts) glows in pulses that run through it. In the dark neon arena all of it burns brighter.
  pilotFx(pilotNode, holder) {
    const zaps = {}, emitters = [], glowAt = [], auraAt = [], smokeAt = [], pixelAt = [], glintAt = [], fieldAt = {};
    pilotNode.traverse(o => {
      const m = /^Zap(Y?)_(\d+)_([ab])/.exec(o.name), f = /^Fx_field_(\d+)_([abc])/.exec(o.name);
      if (m) { const z = zaps[m[2]] = zaps[m[2]] || { y: !!m[1] }; z[m[3]] = o; }
      else if (f) (fieldAt[f[1]] = fieldAt[f[1]] || {})[f[2]] = o; // (Magna: a field line from N, a, round c, to S, b)
      else if (/^Fx_aura/.test(o.name)) auraAt.push(o);
      else if (/^Fx_smoke/.test(o.name)) smokeAt.push(o);
      else if (/^Fx_pixel/.test(o.name)) pixelAt.push(o);
      else if (/^Fx_glint/.test(o.name)) glintAt.push(o); // (Chrome: a star of light flashing off his polish)
      else if (/^Fx_(spark|ember)/.test(o.name)) emitters.push(o); // (embers: orange, off a lit fuse)
      else if (/^Fx_(glow|fire)/.test(o.name)) glowAt.push(o);      // (fire: an orange glow)
    });
    const pairs = Object.keys(zaps).sort().map(k => zaps[k]).filter(z => z.a && z.b);
    const lines = Object.keys(fieldAt).sort().map(k => fieldAt[k]).filter(f => f.a && f.b && f.c);
    const siren = this.sirenFx(pilotNode, holder), cuckoo = this.cuckooFx(pilotNode), tapeEnd = pilotNode.getObjectByName('Part_Tape'), jack = this.jackFx(pilotNode), brain = this.brainFx(pilotNode, holder), lab = this.labFx(pilotNode), hood = this.voidFx(pilotNode, holder), runes = this.runeFx(pilotNode), valor = this.valorFx(pilotNode, holder), captain = this.captainFx(pilotNode), galleon = this.galleonFx(pilotNode), steam = this.steamFx(pilotNode), derby = this.derbyFx(pilotNode), storm = this.stormFx(pilotNode), viking = this.vikingFx(pilotNode), ninja = this.ninjaFx(pilotNode), count = this.countFx(pilotNode), hive = this.hiveFx(pilotNode), mummy = this.mummyFx(pilotNode), toy = this.toyFx(pilotNode), time = this.timeFx(pilotNode), sun = this.sunFx(pilotNode);
    if (!pairs.length && !emitters.length && !glowAt.length && !auraAt.length && !smokeAt.length && !pixelAt.length && !glintAt.length && !lines.length && !siren && !tapeEnd && !cuckoo && !jack && !lab && !hood && !runes && !valor && !captain && !galleon && !steam && !derby && !storm && !viking && !ninja && !count && !hive && !mummy && !toy && !time && !sun) return null;
    const group = new THREE.Group();
    group.scale.setScalar(1 / holder.scale.x); // (game units inside the pilot's scaled group)
    group.visible = false; // (until a match runs it: menu pictures show the bot alone)
    holder.add(group);
    let field = null;
    if (lines.length) { // field lines: a string of soft dots flowing along each, red at the N pole fading to blue at S
      // (solid dots, not added light: glow alone vanished against her red and a bright sky)
      const D = 12, n = lines.length * D, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dotMap(), size: 7, vertexColors: true, transparent: true,
        alphaTest: 0.05, depthWrite: false }));
      pts.frustumCulled = false;
      group.add(pts);
      field = { lines, D, pts, red: new THREE.Color('#ff4d5e'), blue: new THREE.Color('#4da6ff'), white: new THREE.Color('#ffffff') };
    }
    const segGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    const add = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const coreMat = add('#e6fbff', 1), outerMat = add('#38bdf8', 0.55), N = 6, neon = !!this.neon;
    const coreY = add('#fff7d1', 1), outerY = add('#ffb81a', neon ? 0.7 : 0.5);
    const arcs = pairs.map((z, k) => {
      const segs = [];
      const [cm, om, sc] = z.y ? [coreY, outerY, 0.7] : [coreMat, outerMat, 1];
      for (let j = 0; j < N; j++) for (const [mt, w] of [[cm, 0.5 * sc], [om, 1.4 * sc]]) {
        const s = new THREE.Mesh(segGeo, mt);
        s.userData.w = w; s.visible = false; s.renderOrder = 2;
        group.add(s); segs.push(s);
      }
      return { a: z.a, b: z.b, segs, next: 0, on: false, jag: z.y ? 0.22 : 0.45, duty: z.y ? 0.4 : [0.55, 0.55, 0.7, 0.7, 0.35, 0.35][k] || 0.5 };
    });
    // sparks: a small pool of points that fade (vertex colors to black: invisible when added)
    const S = 36, pos = new Float32Array(S * 3).fill(-9999), col = new Float32Array(S * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.haloMap(), size: 11, vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    points.frustumCulled = false;
    group.add(points);
    const parts = Array.from({ length: S }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3() }));
    // (the glows hang on their markers; hidden like the rest until a match runs them: in a menu picture they'd be cut
    // off square at its edges)
    const glows = glowAt.map(o => { const h = this.halo(/^Fx_fire/.test(o.name) ? '#ffa040' : '#9ff3ff', 1); h.visible = false; o.add(h); return { h, k: 1 / holder.scale.x }; });
    const auras = auraAt.map((o, i) => { const h = this.halo('#ffc83a', 1); h.visible = false; o.add(h); return { h, k: 1 / holder.scale.x, ph: i * 2.1 }; });
    let sparkMat = null, chargeMat = null;
    pilotNode.traverse(o => { if (o.isMesh && o.material.name === 'Spark') sparkMat = o.material; if (o.isMesh && o.material.name === 'Charge') chargeMat = o.material; });
    return { group, arcs, emitters, points, parts, glows, auras, neon, sparkMat, sparkBase: sparkMat ? sparkMat.emissiveIntensity : 0,
      chargeMat, chargeBase: chargeMat ? chargeMat.emissiveIntensity : 0, t: null, spawn: 0,
      smokeAt, puffs: null, puffT: [0, 0.4, 0.8], hurtWas: false,
      pixelAt, pixels: pixelAt.length ? this.pixelPool(group) : null, pixT: 0, node: pilotNode, glitchy: false, stutter: null,
      glints: glintAt.map(o => { const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glintMap(), color: '#ffffff', transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false })); h.visible = false; o.add(h); return { h, o, k: 1 / holder.scale.x, at: -9 }; }), glintT: 1,
      vain: this.vainFx(pilotNode), field, hook: pilotNode.getObjectByName('Part_Hook') || pilotNode.getObjectByName('Part_Antenna'), junk: pilotNode.getObjectByName('Part_Junk'),
      siren, tapeEnd, cuckoo, jack, brain, lab, hood, runes, valor, captain, galleon, steam, derby, storm, viking, ninja, count, hive, mummy, toy, time, sun };
  },

  // Patch's ambulance siren (patch4.py: 'Part_Siren', the mirror inside 'Part_SirenSpin', the red glass 'Siren', a
  // marker Fx_siren): dark at rest; when he uses Duct Tape it wails for a few seconds, the mirror spinning fast and
  // the dome flashing with a red glow round it; while the tape still holds his goal it turns slowly, softly pulsing.
  sirenFx(pilotNode, holder) {
    const node = pilotNode.getObjectByName('Part_Siren');
    if (!node) return null;
    let mat = null;
    node.traverse(o => { if (o.isMesh && o.material.name === 'Siren') mat = o.material; });
    if (mat) { mat.transparent = true; mat.opacity = 0.8; } // (the spinning mirror shows through the glass)
    const at = pilotNode.getObjectByName('Fx_siren') || node, halo = this.halo('#ff3040', 1);
    halo.visible = false; at.add(halo);
    const spin = pilotNode.getObjectByName('Part_SirenSpin'), k = 1 / holder.scale.x, beams = [];
    if (spin) for (const side of [-1, 1]) { // two beams of red light sweeping round with the mirror, like a real beacon
      const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.haloMap(), color: '#ff3a4a',
        transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); // (not added light: red must stay red on a bright sky)
      b.scale.set(46 * k, 9 * k, 1); b.position.x = side * 21 * k; b.visible = false; b.renderOrder = 2;
      spin.add(b); beams.push(b);
    }
    return { spin, mat, base: mat ? mat.emissiveIntensity : 0, halo, k, beams, t: null, burst: -9, fixN: 0 };
  },

  updateSiren(s, t, off, p) {
    const dt = s.t == null ? 0 : clamp(t - s.t, 0, 0.05);
    s.t = t;
    const taped = !!(p && p.tape), n = (p && p.fixN) || 0;
    if (n !== s.fixN) { s.fixN = n; s.burst = n ? t + 3.5 : -9; } // (Duct Tape used)
    const burst = !off && t < s.burst, hold = !off && taped;
    if (s.spin) s.spin.rotation.y += dt * (burst ? 13 : hold ? 2.5 : 0);
    const f = burst ? 0.5 + 0.5 * Math.sin(t * 26) : hold ? 0.3 + 0.2 * Math.sin(t * 4) : 0;
    if (s.mat) s.mat.emissiveIntensity = s.base * 0.25 + f * 5; // (dim red glass at rest)
    s.halo.visible = f > 0.02;
    if (s.halo.visible) s.halo.scale.setScalar((burst ? 34 : 14) * f * s.k);
    for (const b of s.beams) { b.visible = burst || hold; b.material.opacity = burst ? 0.55 + 0.3 * f : 0.3; }
  },

  // Spinner the jack-in-the-box (spinner4.py): his head rides a big spring. It's a real spring (a pull back to rest, a
  // little damping) that the match kicks: he bobs along, leans with the sled, shoots up laughing when he scores, ducks
  // and rebounds when he's hit, rattles when he's stunned. Using Curve Ball winds the crank while he sinks into his box,
  // then he springs out sideways with a whip. Knocked out, the spring goes limp and his head hangs over the side.
  // x, y, z: his head's offset (his left, up, forward), in the pilot's own size; w: the velocity; the coil, the lid and
  // the bells follow.
  jackFx(pilotNode) {
    const spring = pilotNode.getObjectByName('Part_Spring'), head = pilotNode.getObjectByName('Head');
    if (!spring || !head) return null;
    const get = n => pilotNode.getObjectByName(n);
    return { spring, head, h0: head.position.clone(), s0: spring.position.clone(), rest: head.position.y - spring.position.y,
      lid: get('Part_Lid'), crank: get('Part_Crank'), horns: ['L', 'M', 'R'].map((k, i) => ({ g: get('Part_Horn' + k), a: 0, w: 0, s: i - 1 })).filter(o => o.g),
      x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, t: null, joy: 0, ouch: 0, armed: null, windAt: -9, side: 1, lidA: 0, lidW: 0, turn: 0, u: null, idle: null, off: 0, tilt: 0, nod: 0 };
  },
  updateJack(c, t, off, p) {
    const dt = c.t == null ? 0 : clamp(t - c.t, 0, 0.05), REST = c.rest;
    c.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, cold = !!(p && p.freeze > 0), stun = !!(p && p.stun > 0), at = p ? p.abilityAt : null;
    if (c.idle == null) c.idle = t + 3 + Math.random() * 5;
    if (joy > c.joy + 0.2) { c.wy += 3.4; c.wx += (Math.random() - 0.5) * 0.8; }          // ta-da!
    if (ouch > c.ouch + 0.2) { c.wy -= 2.2; c.wz -= 1.6; c.wx += (Math.random() < 0.5 ? -1 : 1) * 1.1; }
    if (at !== c.armed) { c.armed = at; if (at != null && !off) { c.windAt = t; c.side = -c.side; } } // (Curve Ball)
    c.joy = joy; c.ouch = ouch;
    if (t > c.idle) { c.idle = t + 4 + Math.random() * 6; if (!cold && !off) c.wy += 1.1; } // (a little hop now and then)
    // where the spring wants him: bobbing at rest, down in the box while the crank winds, up while he laughs
    let gx = 0, gy = 0.012 * Math.sin(t * 5.2), gz = 0, k = 150, damp = 5.2;
    const w = t - c.windAt, WIND = 0.42;
    if (w >= 0 && w < WIND) { gy = -0.115; k = 260; damp = 16; }
    else if (w >= WIND && c.windAt > 0) { c.windAt = -9; c.wy += 3.0; c.wx += 2.7 * c.side; c.lidW -= 9; } // (sprung!)
    if (joy > 0) gy += 0.05 + 0.045 * Math.sin(t * 15);
    if (p && p.boostT > 0) { gz = 0.05; gy -= 0.02; }
    if (stun) { gx = 0.05 * Math.sin(t * 17); gz = 0.05 * Math.cos(t * 17); }
    if (cold) { damp = 30; gy = -0.03; }
    // the sled's own slide: he lags behind it (u: how far along its wall it is)
    if (p && p.u != null) { if (c.u != null && dt > 0) { const v = clamp((p.u - c.u) / dt / 600, -1.5, 1.5); c.v = (c.v || 0) + (v - (c.v || 0)) * Math.min(1, dt * 12); gx -= (c.flip || 1) * 0.055 * c.v; } c.u = p.u; }
    c.off += ((off ? 1 : 0) - c.off) * Math.min(1, dt * 3.2);
    if (off) { gx = 0.24; gy = -0.05; gz = 0.05; k = 60; damp = 3.2; } // (limp: hanging over the side of his box)
    for (let left = dt; left > 1e-5; left -= 0.012) { // (small steps, so a slow frame can't blow the spring up)
      const h = Math.min(0.012, left), f = Math.max(0, 1 - damp * h);
      c.wx = (c.wx + (gx - c.x) * k * h) * f; c.wy = (c.wy + (gy - c.y) * k * 1.15 * h) * f; c.wz = (c.wz + (gz - c.z) * k * h) * f;
      c.x += c.wx * h; c.y += c.wy * h; c.z += c.wz * h;
      c.lidW = (c.lidW + (-c.lidA * 130 - c.wy * 5) * h) * Math.max(0, 1 - 7 * h); c.lidA += c.lidW * h;
      for (const o of c.horns) { o.w = (o.w + (-o.a * 170 - c.wx * 14 + c.wy * 9 * (o.s || 0.7)) * h) * Math.max(0, 1 - 4.5 * h); o.a += o.w * h; }
    }
    c.x = clamp(c.x, off ? -0.3 : -0.2, off ? 0.3 : 0.2); c.z = clamp(c.z, -0.07, 0.16);
    if (c.y < -0.13) { c.y = -0.13; c.wy = Math.abs(c.wy) * 0.4; } // (his chin on the box)
    if (c.y > 0.3) { c.y = 0.3; c.wy = Math.min(0, c.wy); }
    c.lidA = clamp(c.lidA, -0.32, 0.3);
    // the coil reaches from the box to his head, wherever that is
    c.tilt = -c.x * 2.1; c.nod = c.z * 1.6;
    const d = this.jackDir || (this.jackDir = new THREE.Vector3()), up = this.jackUp || (this.jackUp = new THREE.Vector3(0, 1, 0));
    d.set(c.x, REST + c.y, c.z);
    c.spring.scale.y = d.length() / REST;
    c.spring.quaternion.setFromUnitVectors(up, d.normalize());
    if (c.lid) c.lid.rotation.x = c.lidA;
    for (const o of c.horns) { if (o.s) o.g.rotation.z = clamp(o.a, -0.5, 0.5); else { o.g.rotation.x = clamp(o.a, -0.4, 0.4); o.g.rotation.z = clamp(o.a * 0.4, -0.3, 0.3); } }
    // the crank: ticks round slowly, whirls while it winds him up, runs back as he springs
    if (!off && !cold) c.turn += dt * (w >= 0 && w < WIND ? 21 : stun ? -14 : joy > 0 ? 9 : 1.1);
    if (c.crank) c.crank.rotation.x = c.turn;
  },
  jackHead(c) { // (on top of the head's own turn, which the match sets every frame)
    c.head.position.set(c.h0.x + c.x, c.h0.y + c.y, c.h0.z + c.z);
    c.head.rotation.z += c.tilt; c.head.rotation.x += c.nod;
  },

  // Nugget's robot brain (nugget4.py): its metal folds ('BrainMetal') light up and 'Part_Brain' throbs, under a
  // glass 'Dome'; his tesla coil's arcs (Zap_<k>) are recoloured green. A lazy crackle at rest; a storm when he scores
  // (his head thrown back, laughing) or during Gold Rush; it surges and stutters when he's hit, flickers when he's nearly
  // out, runs wild when he's stunned, freezes with him, and splutters out when he's knocked out.
  greenArcs(arcs) { // (solid colour, not added light: green light alone vanishes against a bright sky)
    arcs.forEach(a => a.segs.forEach((s, i) => {
      const m = s.material, core = i % 2 === 0;
      s.userData.w = core ? 0.3 : 0.75;
      if (m.userData.green) return;
      m.userData.green = true; m.blending = THREE.NormalBlending; m.color.set(core ? '#f0fff6' : '#1fdc78'); m.opacity = core ? 1 : 0.5; m.needsUpdate = true;
    }));
  },
  brainFx(pilotNode, holder) {
    const node = pilotNode.getObjectByName('Part_Brain'), at = pilotNode.getObjectByName('Fx_brain');
    if (!node || !at) return null;
    let core = null, folds = null;
    pilotNode.traverse(o => {
      if (!o.isMesh) return;
      if (o.material.name === 'BrainCore') core = o.material; // (the window in his power pack)
      if (o.material.name === 'BrainMetal') folds = o.material;
      if (o.material.name === 'Dome') { Object.assign(o.material, { transparent: true, opacity: 0.2, depthWrite: false }); o.castShadow = false; o.renderOrder = 1; }
    });
    const halo = this.halo('#9fd4ff', 1); halo.visible = false; at.add(halo);
    if (core) { core.color.set('#0f8a48'); core.emissive.set('#22e878'); core.emissiveIntensity = 1; }
    if (folds) { folds.emissive.set('#3f9dff'); folds.emissiveIntensity = 0; }
    return { node, core, folds, halo, k: 1 / holder.scale.x, lv: 0.5, nod: 0, joy: 0, ouch: 0, surge: 0, t: null, out: null };
  },
  updateBrain(fx, t, off, p) {
    const b = fx.brain, dt = b.t == null ? 0 : clamp(t - b.t, 0, 0.05);
    b.t = t;
    this.greenArcs(fx.arcs);
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, gold = !!(p && p.goldT > 0), stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0);
    if (ouch > b.ouch + 0.2) b.surge = 1;
    b.joy = joy; b.ouch = ouch; b.surge = Math.max(0, b.surge - dt * 1.6);
    const low = p && p.lives <= 2 && p.maxLives > 3, flick = Math.sin(t * 31) * Math.sin(t * 13.3 + 1);
    let want = 0.55 + 0.18 * Math.sin(t * 2.4), duty = 0.2;
    if (low) { want = flick > 0.1 ? 0.55 : 0.18; duty = 0.12; }
    if (p && p.boostT > 0) { want = 1.05; duty = 0.65; }
    if (joy > 0) { want = 1.25 + 0.35 * Math.sin(t * 15); duty = 0.9; }
    if (gold) { want = 1.5 + 0.4 * Math.sin(t * 19); duty = 1; }
    if (stun) { want = Math.random() < 0.5 ? 1.6 : 0.2; duty = 0.55; }
    if (b.surge > 0) { want = Math.random() < 0.6 ? 2 : 0.1; duty = 1; }
    if (cold) { want = 0.14; duty = 0; }
    if (off) { // (a last few splutters, then dark)
      if (b.out == null) b.out = t;
      const u = t - b.out; want = u < 1.6 && Math.sin(u * 27) * Math.sin(u * 11) > 0.25 ? 1 - u * 0.5 : 0;
    } else b.out = null;
    b.lv += (want - b.lv) * Math.min(1, dt * 22);
    if (b.core) b.core.emissiveIntensity = b.lv;
    if (b.folds) b.folds.emissiveIntensity = Math.max(0, b.lv - 0.6) * 0.42; // (plain silver at rest, lit up a cool electric blue in a storm: gold made it look like bone)
    for (const a of fx.arcs) { a.duty = duty; a.jag = gold || joy > 0 ? 0.36 : 0.26; }
    const thump = gold || joy > 0 ? 0.045 * Math.abs(Math.sin(t * 8)) : cold || off ? 0 : 0.018 * Math.pow(Math.max(0, Math.sin(t * 2.4)), 6);
    b.node.scale.setScalar(1 + thump);
    // it floats: a slow bob and sway, a shiver in a storm; knocked out, it sinks to the bottom of the glass
    if (b.y0 == null) b.y0 = b.node.position.y;
    const storm = gold || joy > 0 || stun || b.surge > 0;
    b.drop = (b.drop || 0) + ((off ? 1 : 0) - (b.drop || 0)) * Math.min(1, dt * 4);
    b.node.position.y = b.y0 + (1 - b.drop) * (cold ? 0 : 0.009 * Math.sin(t * 1.9) + (storm ? 0.004 * Math.sin(t * 37) : 0)) - 0.014 * b.drop;
    b.node.rotation.y = (1 - b.drop) * (cold ? 0 : 0.13 * Math.sin(t * 0.8)); b.node.rotation.z = (1 - b.drop) * (cold ? 0 : 0.035 * Math.sin(t * 1.3)) - 0.1 * b.drop;
    b.halo.visible = !off && b.lv > 0.7;
    if (b.halo.visible) { b.halo.scale.setScalar(38 * Math.min(1.5, b.lv) * b.k); b.halo.material.opacity = Math.min(0.55, (b.lv - 0.6) * 0.6); }
    const lean = off ? 0 : joy > 0 ? -0.2 + 0.05 * Math.sin(t * 17) : gold ? -0.07 + 0.012 * Math.sin(t * 40) : b.surge > 0 ? 0.16 * b.surge : 0;
    b.nod += (lean - b.nod) * Math.min(1, dt * 11);
  },
  // His laboratory sled: bubbles rising through its tubes (Fx_bubble_<k>_a to _b), an arc climbing his Jacob's ladder
  // (Zap_0, from its foot to Fx_ladder_a / _b, over and over), its 'SGlass' see-through, the red 'SButton' flashing during
  // Gold Rush.
  labFx(node) {
    const la = node.getObjectByName('Fx_ladder_a'), lb = node.getObjectByName('Fx_ladder_b');
    if (!la || !lb) return null;
    const tubes = [0, 1].map(k => ({ a: node.getObjectByName(`Fx_bubble_${k}_a`), b: node.getObjectByName(`Fx_bubble_${k}_b`), k })).filter(o => o.a && o.b), mats = {};
    node.traverse(o => {
      if (!o.isMesh) return;
      mats[o.material.name] = o.material;
      if (o.material.name === 'SGlass') { Object.assign(o.material, { transparent: true, opacity: 0.26, depthWrite: false }); o.castShadow = false; o.renderOrder = 1; }
    });
    return { la, lb, tubes, button: mats.SButton || null, base: mats.SButton ? mats.SButton.emissiveIntensity : 0, bubbles: null, a0: null };
  },
  updateLab(fx, t, off, p) {
    const L = fx.lab, busy = !!(p && (p.goldT > 0 || p.joy > 0));
    this.greenArcs(fx.arcs);
    if (L.button) L.button.emissiveIntensity = off ? 0 : L.base * (p && p.goldT > 0 ? (Math.sin(t * 14) > 0 ? 4 : 0.5) : 1);
    if (off) return;
    const arc = fx.arcs[0];
    if (arc) { // (the arc climbs, stretches, snaps, starts again at the bottom)
      if (!L.a0) L.a0 = [arc.a.position.clone(), arc.b.position.clone()];
      const u = (t * (busy ? 1.7 : 0.8)) % 1;
      arc.a.position.lerpVectors(L.a0[0], L.la.position, u); arc.b.position.lerpVectors(L.a0[1], L.lb.position, u);
      arc.duty = u > 0.95 ? 0 : 0.95; arc.jag = 0.3;
    }
    if (!L.bubbles) {
      const geo = new THREE.SphereGeometry(1, 8, 6), mat = new THREE.MeshBasicMaterial({ color: '#c8ffdf' });
      L.bubbles = L.tubes.flatMap(tube => Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(geo, mat); fx.group.add(m); return { m, tube, ph: i / 6 + tube.k * 0.08, x: Math.sin(i * 2.4) * 2.1, z: Math.cos(i * 2.4) * 2.1, r: 0.55 + (i % 3) * 0.22 }; }));
      L.A = new THREE.Vector3(); L.B = new THREE.Vector3();
    }
    for (const q of L.bubbles) {
      const u = (t * (busy ? 1.5 : 0.55) + q.ph) % 1;
      fx.group.worldToLocal(q.tube.a.getWorldPosition(L.A)); fx.group.worldToLocal(q.tube.b.getWorldPosition(L.B));
      q.m.position.lerpVectors(L.A, L.B, u); const w = q.tube.k ? 1 - 0.65 * u : 1; // (the flask narrows to its neck)
      q.m.position.x += (q.x + Math.sin(t * 5 + q.ph * 9) * 0.4) * w; q.m.position.z += q.z * w;
      q.m.scale.setScalar(q.r * Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.05)) + 0.01);
    }
  },

  // Nugget's Captain Brainbeard skin (skin_nugget_galleon.py): his brass hook ('Part_HookArm') goes up when he scores or
  // uses Gold Rush; the cables of his beard ('Part_Strand_<k>') and his plume swing with his slide; the parrot on his
  // shoulder looks about, and flaps and hops when there's something to shout about.
  captainFx(pilotNode) {
    const get = n => pilotNode.getObjectByName(n), arm = get('Part_HookArm'), parrot = get('Part_Parrot');
    if (!arm || !parrot) return null;
    return { arm, parrot, head: get('Head'), y0: parrot.position.y, wings: [get('Part_Wing_0'), get('Part_Wing_1')], plume: get('Part_Plume'),
      strands: [0, 1, 2, 3, 4].map(k => get('Part_Strand_' + k)).filter(Boolean), t: null, up: 0, upW: 0, sw: 0, swW: 0, back: 0, backW: 0, look: 0, lookTo: 0, next: 0, flap: 0, ouch: 0, jolt: 0, u: null, v: 0, nod: 0 };
  },
  updateCaptain(fx, t, off, p) {
    const c = fx.captain, dt = c.t == null ? 0 : clamp(t - c.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    c.t = t;
    const joy = !!(p && p.joy > 0), gold = !!(p && p.goldT > 0), stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), ouch = (p && p.ouch) || 0;
    if (ouch > c.ouch + 0.2) { c.jolt = 1; c.swW += 4; c.backW -= 3; }
    c.ouch = ouch; c.jolt = Math.max(0, c.jolt - dt * 1.8);
    // the hook: 0 at rest, 1 raised high
    const beat = Math.max(0, Math.sin(t * 9)) ** 2;
    let want = 0.04 * Math.sin(t * 1.7);
    if (boost) want = 0.35; if (gold) want = 0.8 + 0.08 * Math.sin(t * 5); if (joy) want = 0.62 + 0.38 * beat;
    if (c.jolt > 0) want = 0.3 * c.jolt; if (stun) want = 0.2 + 0.18 * Math.sin(t * 8); if (cold) want = 0; if (off) want = -0.3;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); c.upW = (c.upW + (want - c.up) * (off ? 60 : 150) * s) * Math.max(0, 1 - (off ? 7 : 14) * s); c.up += c.upW * s; }
    const U = this.HOOK_POSE; c.arm.rotation.set(U[0] * c.up, 0.5 * Math.min(0, c.head ? c.head.rotation.y : 0), U[1] * Math.max(0, c.up)); // (it makes way for his beard as he turns to that side)
    // beard and plume trail his slide and his nods
    let lag = 0;
    if (p && p.u != null) { if (c.u != null && dt > 0) c.v += (clamp((p.u - c.u) / dt / 600, -1.5, 1.5) - c.v) * ease(8); c.u = p.u; lag = c.v * (c.flip || 1); }
    const nod = fx.brain ? fx.brain.nod : 0;
    c.swW = (c.swW + (-c.sw * 60 + lag * 15 + (joy ? 6 * Math.cos(t * 9) : 0)) * dt) * Math.max(0, 1 - 3 * dt); c.sw = clamp(c.sw + c.swW * dt, -0.42, 0.42);
    c.backW = (c.backW + (-c.back * 70 - (nod - c.nod) * 70) * dt) * Math.max(0, 1 - 3.4 * dt); c.back = clamp(c.back + c.backW * dt, -0.3, 0.12); c.nod += (nod - c.nod) * ease(10);
    const still = off || cold ? 0 : 1, turn = c.head ? c.head.rotation.y : 0, droop = c.head ? Math.max(0, c.head.rotation.x) : 0; // (as his head turns, the beard hangs back and swings clear of his shoulders)
    c.strands.forEach((s, k) => { s.rotation.z = c.sw * (0.85 + 0.08 * k) - 0.24 * turn + still * 0.05 * Math.sin(t * 2 + k * 1.3); s.rotation.x = Math.min(0.04, c.back) - 0.3 * Math.abs(turn) - droop + still * (0.025 * Math.sin(t * 1.6 + k * 0.9) - 0.025) - (gold ? 0.05 + 0.04 * Math.sin(t * 23 + k * 2) : 0); });
    if (c.plume) { c.plume.rotation.z = -c.sw * 0.5 + still * 0.05 * Math.sin(t * 1.9); c.plume.rotation.x = -c.back * 0.6 + still * 0.05 * Math.sin(t * 2.3 + 1) - (boost ? 0.12 + 0.05 * Math.sin(t * 18) : 0); }
    // the parrot
    if (t > c.next) { c.next = t + 0.8 + Math.random() * 2.2; c.lookTo = (Math.random() * 2 - 1) * 0.7; if (Math.random() < 0.15) c.ruffle = t + 0.5; }
    c.look += ((off || cold ? 0 : stun ? 0.7 * Math.sin(t * 9) : c.lookTo) - c.look) * ease(9);
    const wild = still && (joy || gold || c.jolt > 0 || stun || boost), fl = wild ? 0.75 + 0.55 * Math.sin(t * 26) : still && c.ruffle > t ? 0.3 + 0.25 * Math.sin(t * 30) : 0;
    c.flap += (fl - c.flap) * ease(30);
    c.wings.forEach((w, k) => { if (w) w.rotation.z = (k ? 1 : -1) * c.flap; });
    c.parrot.rotation.y = c.look; c.parrot.rotation.x = off ? 0.55 : joy ? 0.16 * Math.sin(t * 18) : 0.05 * Math.sin(t * 2.7);
    c.parrot.position.y = c.y0 + (joy || gold ? 0.014 * Math.abs(Math.sin(t * 13)) : 0);
  },
  HOOK_POSE: [-0.85, 0.3], // (the raised arm: up and forward, out from his side)
  // His Treasure Galleon: both cannons fire (a flash, puffs of smoke) when he scores or uses Gold Rush, and gold coins jump
  // out of the chest on its back, all through the rush.
  galleonFx(node) {
    const chest = node.getObjectByName('Fx_chest'), guns = [0, 1].map(k => node.getObjectByName('Fx_muzzle_' + k)).filter(Boolean);
    return chest && guns.length ? { chest, guns, coins: null, puffs: null, t: null, joy: 0, gold: false, due: 0, fire: [] } : null;
  },
  updateGalleon(fx, t, off, p) {
    const G = fx.galleon, dt = G.t == null ? 0 : clamp(t - G.t, 0, 0.05), joy = (p && p.joy) || 0, gold = !!(p && p.goldT > 0);
    G.t = t;
    if (!off && (joy > G.joy + 0.2 || (gold && !G.gold))) { G.due += 9; G.fire = [t, t + 0.16]; } // (one side, then the other)
    G.joy = joy; G.gold = gold;
    if (!G.coins) {
      const geo = new THREE.CylinderGeometry(1, 1, 0.3, 14), mat = new THREE.MeshPhongMaterial({ color: '#ffc93c', emissive: '#8a5200', shininess: 90, specular: '#fff2c0' });
      G.coins = Array.from({ length: 14 }, () => { const m = new THREE.Mesh(geo, mat); m.visible = false; fx.group.add(m); return { m, life: 0, v: new THREE.Vector3() }; });
      G.puffs = Array.from({ length: 12 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotMap(), transparent: true, depthWrite: false })); s.visible = false; fx.group.add(s); return { s, life: 0, max: 1, v: new THREE.Vector3(), hot: false }; });
      G.at = new THREE.Vector3();
    }
    G.due = off ? 0 : Math.min(14, G.due + dt * (gold ? 7 : 0));
    for (const q of G.coins) {
      if (q.life <= 0 && G.due >= 1) { G.due--; fx.group.worldToLocal(G.chest.getWorldPosition(q.m.position)); q.m.position.x += (Math.random() - 0.5) * 14; q.v.set((Math.random() - 0.5) * 46, 62 + Math.random() * 34, (Math.random() - 0.7) * 22); q.life = 0.95; q.w = 6 + Math.random() * 9; q.m.scale.setScalar(2.1 + Math.random() * 0.8); }
      if (q.life > 0) { q.life -= dt; q.v.y -= 190 * dt; q.m.position.addScaledVector(q.v, dt); q.m.rotation.set(t * q.w, 0, t * q.w * 0.6); }
      q.m.visible = q.life > 0 && !off;
    }
    G.guns.forEach((g, k) => {
      if (G.fire[k] == null || t < G.fire[k]) return;
      G.fire[k] = null; fx.group.worldToLocal(g.getWorldPosition(G.at)); let n = 0;
      for (const q of G.puffs) { if (q.life > 0 || n > 5) continue; q.hot = n === 0; q.life = q.max = q.hot ? 0.14 : 0.55 + Math.random() * 0.35; q.s.position.copy(G.at); q.v.set((Math.random() - 0.5) * 14, 5 + Math.random() * 12, q.hot ? 30 : 18 + 13 * n); q.s.material.color.set(q.hot ? '#ffd24a' : '#e9e4dc'); n++; }
    });
    for (const q of G.puffs) {
      if (q.life > 0) { q.life -= dt; const u = Math.max(0, q.life / q.max); q.s.position.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.max(0, 1 - 2.6 * dt)); q.s.scale.setScalar(q.hot ? 17 : 7 + 13 * (1 - u)); q.s.material.opacity = q.hot ? 0.95 : 0.75 * u; }
      q.s.visible = q.life > 0 && !off;
    }
  },

  // Rivet's Chief Steamwhistle skin (skin_sprocket_steam.py) and his locomotive, both run on steam pressure: it climbs when he
  // boosts, scores or builds his Junk Wall, and shows on their gauges ('Part_Needle_<k>'). Scoring: steam shoots out of his
  // whistles (Fx_jet_<k>) and from under his cap (Fx_lid), which rattles and hops like a kettle's lid ('Part_Cap'), and his
  // wrench goes up ('Part_ToolArm'); it turns bolts while the wall stands. The sled's wheels ('Part_Wheel_<k>') roll as it slides.
  steamFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean);
    const turn = o => o && { o, q: o.quaternion.clone() }; // (turns about its own axle: three's y)
    const cap = get('Part_Cap'), wheels = list('Part_Wheel_', 4).map(turn), arm = get('Part_ToolArm');
    if (!arm && !get('Part_Needle_1')) return null; // (other sleds have wheels too)
    return { arm, cap, capY: cap ? cap.position.y : 0, head: get('Head'), lid: get('Fx_lid'), jets: list('Fx_jet_', 3), needles: list('Part_Needle_', 2).map(turn), valve: turn(get('Part_Valve')), wheels,
      k: 1, press: 0.35, up: 0, upW: 0, hop: 0, hopW: 0, ouch: 0, joy: 0, wall: false, t: null, u: null, roll: 0, vt: 0, blow: 0, due: 0, puffs: null, off: 0 };
  },
  updateSteam(fx, t, off, p) {
    const S = fx.steam, dt = S.t == null ? 0 : clamp(t - S.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    S.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, wall = !!(p && p.shield > 0), stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), low = p && p.lives <= 2 && p.maxLives > 3;
    if (joy > S.joy + 0.2) S.blow = 1.5;
    if (wall && !S.wall) S.blow = Math.max(S.blow, 0.5);
    if (ouch > S.ouch + 0.2) { S.hopW = 2.1; S.blow = Math.max(S.blow, 0.18); }
    S.joy = joy; S.ouch = ouch; S.wall = wall; S.blow = off || cold ? 0 : Math.max(0, S.blow - dt);
    const hot = joy > 0 || S.blow > 0.3;
    let want = 0.34 + 0.05 * Math.sin(t * 1.3);
    if (boost) want = 0.75; if (wall) want = 0.7; if (low) want = 0.86 + 0.05 * Math.sin(t * 8); if (stun) want = 0.5 + 0.5 * Math.sin(t * 7); if (hot) want = 1; if (cold) want = 0.12; if (off) want = 0;
    S.press += (want - S.press) * ease(off ? 2.5 : 7);
    const spin = (g, a) => g.o.quaternion.copy(g.q).multiply(S.dq.setFromAxisAngle(S.ay, a));
    if (!S.dq) { S.dq = new THREE.Quaternion(); S.ay = new THREE.Vector3(0, 1, 0); }
    S.needles.forEach((g, k) => spin(g, 2.0 - 4.0 * S.press + (S.press > 0.6 && !off ? 0.09 * Math.sin(t * 43 + k * 2) : 0)));
    if (S.valve) { S.vt += dt * (off || cold ? 0 : hot ? 9 : wall || boost ? 5 : 0.5 * Math.max(0, Math.sin(t * 0.9))); spin(S.valve, S.vt); }
    if (S.wheels.length && p && p.u != null) {
      if (S.u != null && Math.abs(p.u - S.u) < 80) S.roll -= (p.u - S.u) * (S.flip || 1) / 8; // (8: their radius)
      S.u = p.u; for (const w of S.wheels) spin(w, S.roll);
    }
    if (S.arm) { // the wrench: 0 at rest, 1 raised; while the wall stands he works away with it
      const beat = Math.max(0, Math.sin(t * 9)) ** 2;
      let up = 0.04 * Math.sin(t * 1.9), tw = 0;
      if (boost) up = 0.3; if (wall) { up = 0.42 + 0.2 * Math.sin(t * 11); tw = 0.16 * Math.sin(t * 11 + 1); } if (joy > 0) up = 0.6 + 0.4 * beat;
      if (stun) up = 0.2 + 0.18 * Math.sin(t * 8); if (ouch > 0.6) up = 0.25; if (cold) up = 0; if (off) up = -0.3;
      for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); S.upW = (S.upW + (up - S.up) * (off ? 60 : 150) * s) * Math.max(0, 1 - (off ? 7 : 14) * s); S.up += S.upW * s; }
      const U = this.WRENCH_POSE; S.arm.rotation.set(U[0] * S.up, 0, U[1] * Math.max(0, S.up) + (cold || off ? 0 : tw));
    }
    if (S.cap) { // the cap: it rattles while the steam's blowing, jumps when he's hit, slips forward when he's knocked out
      if (hot && S.hop <= 0.001) S.hopW = 0.5 + Math.random() * 0.45;
      S.hopW -= 6.5 * dt; S.hop += S.hopW * dt * 0.3; if (S.hop < 0) { S.hop = 0; S.hopW = 0; } if (S.hop > 0.12) { S.hop = 0.12; S.hopW = Math.min(0, S.hopW); }
      S.off += ((off ? 1 : 0) - S.off) * ease(5);
      S.cap.position.y = S.capY + S.hop; const j = S.hop > 0.002 ? 1 : 0;
      S.cap.rotation.x = 0.05 * j * Math.sin(t * 31) - Math.min(0.12, S.hop) * 0.8 + 0.1 * S.off; S.cap.rotation.z = 0.05 * j * Math.sin(t * 37 + 1) - 0.07 * S.off;
    }
    // jets of steam: long ones while it blows, and a little wisp from a whistle now and then
    if (!S.puffs) { S.puffs = Array.from({ length: 34 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap(), color: '#f2f6fa', transparent: true, depthWrite: false })); s.visible = false; fx.group.add(s); return { s, life: 0, max: 1, v: new THREE.Vector3(), r: 1 }; }); S.k0 = 0; }
    S.due = off || cold ? 0 : Math.min(6, S.due + dt * (S.blow > 0 ? (S.lid ? 42 : 18) : boost ? 7 : 0.6));
    for (const q of S.puffs) {
      if (q.life <= 0 && S.due >= 1) {
        S.due--; const n = S.jets.length, i = S.k0++ % (S.lid && S.blow > 0 ? n + 1 : n), lid = i === n, at = lid ? S.lid : S.jets[i], strong = S.blow > 0 ? 1 : 0.45;
        fx.group.worldToLocal(at.getWorldPosition(q.s.position)); const a = Math.random() * 6.28;
        if (lid) { q.v.set(Math.cos(a) * 34, 9 + Math.random() * 10, Math.sin(a) * 34); q.s.position.x += Math.cos(a) * 9; q.s.position.z += Math.sin(a) * 8; }
        else if (S.head) { const s = i ? 1 : -1; S.dv = (S.dv || new THREE.Vector3()).set(s, 0.35, 0).applyAxisAngle(S.ay, S.head.rotation.y); q.v.copy(S.dv).multiplyScalar(58 * strong); q.v.y += Math.random() * 10; }
        else q.v.set((Math.random() - 0.5) * 8, 52 * strong, (Math.random() - 0.5) * 8);
        q.life = q.max = 0.4 + Math.random() * 0.3; q.r = 0.6 + Math.random() * 0.6; q.s.material.rotation = Math.random() * 6.28;
      }
      if (q.life > 0) { q.life -= dt; const u = Math.max(0, q.life / q.max); q.s.position.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.max(0, 1 - 3 * dt)); q.v.y += 16 * dt; q.s.scale.setScalar((3.5 + 13 * (1 - u)) * q.r); q.s.material.opacity = 0.85 * Math.min(1, u * 1.6); }
      q.s.visible = q.life > 0 && !off;
    }
  },
  WRENCH_POSE: [-0.75, 0.34], // (the raised arm: up and forward, out from his side)

  // Boomer's Derby Dynamite skin (skin_boomer_derby.py) and his banger, run on revs: the flames at their exhausts
  // ('Part_Flame_<k>') lick low when idling and roar when he boosts, scores or has his wrecker loaded; the sled's blower
  // ('Part_Shaker') shakes with them. His visor ('Part_Visor') slams down as he boosts or loads up; when he scores he waves
  // the checkered flag ('Part_FlagArm'; the cloth's strips 'Part_Flag_<k>' ripple). The tyres ('Part_Wheel_<k>') roll.
  derbyFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean), base = o => ({ o, q: o.quaternion.clone() });
    const arm = get('Part_FlagArm'), shaker = get('Part_Shaker');
    if (!arm && !shaker) return null;
    let glass = null;
    node.traverse(o => { if (o.isMesh && o.material.name === 'Visor') { glass = o.material; Object.assign(o.material, { transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }); o.castShadow = false; o.renderOrder = 1; } });
    return { arm, shaker, glass, y0: shaker ? shaker.position.y : 0, visor: get('Part_Visor'), flames: list('Part_Flame_', 6).map(base), flag: list('Part_Flag_', 5).map(base), wheels: arm ? [] : list('Part_Wheel_', 5).map(base),
      dq: new THREE.Quaternion(), ay: new THREE.Vector3(0, 1, 0), rev: 0.2, up: 0, upW: 0, vis: 0, visW: 0, joy: 0, ouch: 0, pop: 0, next: 0, wave: 0, ph: 0, roll: 0, u: null, t: null };
  },
  updateDerby(fx, t, off, p) {
    const D = fx.derby, dt = D.t == null ? 0 : clamp(t - D.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    D.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), armed = !!(p && p.armed);
    if (joy > D.joy + 0.2 || ouch > D.ouch + 0.2) D.pop = 0.22; // (a backfire)
    if (t > D.next) { D.next = t + 2.5 + Math.random() * 4; if (D.next && !off && !cold) D.pop = Math.max(D.pop, 0.1); }
    D.joy = joy; D.ouch = ouch; D.pop = Math.max(0, D.pop - dt);
    let want = 0.2 + 0.06 * Math.sin(t * 2.2);
    if (armed) want = 0.62 + 0.14 * Math.sin(t * 9); if (joy > 0) want = 0.75 + 0.3 * Math.sin(t * 13); if (boost) want = 1.1; if (stun) want = Math.random() < 0.4 ? 0.8 : 0.05; if (D.pop > 0) want = 1.35; if (cold || off) want = 0;
    D.rev += (want - D.rev) * ease(D.pop > 0 || boost ? 26 : 9);
    const turn = (g, a) => g.o.quaternion.copy(g.q).multiply(D.dq.setFromAxisAngle(D.ay, a));
    D.flames.forEach((g, k) => {
      const f = D.rev * (0.8 + 0.2 * Math.sin(t * 37 + k * 2.1) + 0.14 * Math.sin(t * 61 + k * 4.3)); g.o.visible = f > 0.06;
      if (g.o.visible) { g.o.scale.set(0.55 + 0.45 * Math.min(1.1, f), 0.25 + 1.05 * f, 0.55 + 0.45 * Math.min(1.1, f)); turn(g, t * 9 + k); }
    });
    if (D.shaker) { const s = off || cold ? 0 : 0.0016 + 0.0045 * Math.min(1.2, D.rev); D.shaker.position.y = D.y0 + s * Math.sin(t * 71); D.shaker.rotation.z = s * 4 * Math.sin(t * 53); }
    if (D.wheels.length && p && p.u != null) { if (D.u != null && Math.abs(p.u - D.u) < 80) D.roll -= (p.u - D.u) * (D.flip || 1) / 10; D.u = p.u; for (const w of D.wheels) turn(w, D.roll); }
    if (D.visor) { // (0: pushed up over his brow, 1: down over his face; it bounces as it lands)
      const to = !off && (boost || armed || p && p.pushT > 0) && !(joy > 0) ? 1 : 0;
      for (let r = dt; r > 1e-5; r -= 0.01) { const s = Math.min(0.01, r); D.visW = (D.visW + (to - D.vis) * 330 * s) * Math.max(0, 1 - 20 * s); D.vis += D.visW * s; if (D.vis > 1) { D.vis = 1; D.visW *= -0.35; } if (D.vis < 0) { D.vis = 0; D.visW *= -0.3; } }
      D.visor.rotation.x = 0.977 * D.vis + (off ? 0.16 : 0);
      if (D.glass) D.glass.opacity = 0.42 - 0.24 * D.vis; // (clearer when it's down: his grin glows through it)
    }
    if (D.arm) { // the flag: 0 at rest, 1 held high and waved from side to side
      let up = 0.05 * Math.sin(t * 1.7), wave = 0;
      if (boost) up = 0.25; if (armed) up = 0.32 + 0.08 * Math.sin(t * 9); if (joy > 0) { up = 1; wave = 1; } if (ouch > 0.6) up = 0.3; if (stun) up = 0.2 + 0.18 * Math.sin(t * 8); if (cold) up = 0; if (off) up = -0.35;
      for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); D.upW = (D.upW + (up - D.up) * (off ? 60 : 140) * s) * Math.max(0, 1 - (off ? 7 : 14) * s); D.up += D.upW * s; }
      D.wave += (wave - D.wave) * ease(8);
      const U = this.FLAG_POSE, sw = Math.sin(t * 10.5); D.arm.rotation.set(U[0] * D.up, 0, U[1] * Math.max(0, D.up) + 0.2 * D.wave * sw);
      D.ph += dt * (off || cold ? 0 : 4 + 9 * D.wave + (boost ? 9 : 0)); const amp = off ? 0.05 : cold ? 0.02 : 0.2 + 0.2 * D.wave + (boost ? 0.12 : 0);
      D.flag.forEach((g, k) => turn(g, amp * (k ? 1 : 0.5) * Math.sin(D.ph - k * 1.05) - (k ? 0 : 0.35 * D.wave * Math.cos(t * 10.5)) + (off ? 0.22 : 0)));
    }
  },
  FLAG_POSE: [-0.5, 0.2], // (the raised arm: up and forward, out from his side)

  // Volt's Lord Thunderclap skin (skin_volt_thunder.py) and his Cloud Chariot, run on weather. The clouds ('Storm', their dark
  // puffs) flash from inside: a distant flicker now and then, a storm when his Lightning Shot is loaded. When he scores he
  // raises the thunderbolt ('Part_BoltArm') and lightning strikes it out of the sky (the arc on Zap_9); firing the shot jabs
  // it forward. His little cloud ('Part_Cloud') floats at his back, but hit, stunned or knocked out it drifts over his head and
  // rains on him. The chariot's puffs ('Part_Puff_<k>') breathe.
  stormFx(node) {
    const arm = node.getObjectByName('Part_BoltArm'), puffs = Array.from({ length: 11 }, (_, k) => node.getObjectByName('Part_Puff_' + k)).filter(Boolean);
    if (!arm && !puffs.length) return null;
    let mat = null, rain = null;
    node.traverse(o => { if (o.isMesh && o.material.name === 'Storm') mat = o.material; });
    const cloud = node.getObjectByName('Part_Cloud');
    if (cloud) {
      rain = new THREE.InstancedMesh(new THREE.BoxGeometry(0.009, 0.075, 0.009), new THREE.MeshBasicMaterial({ color: '#8fdcff', transparent: true, opacity: 0.85 }), 18);
      rain.visible = false; rain.frustumCulled = false; rain.castShadow = false; cloud.add(rain);
    }
    return { arm, bolt: node.getObjectByName('Part_Bolt'), puffs, mat, cloud, rain, beard: node.getObjectByName('Part_Beard'), c0: cloud && cloud.position.clone(), m4: new THREE.Matrix4(), flash: 0, next: 1, up: 0, upW: 0, jab: 0, over: 0, wet: 0, strike: 0, struck: true, joy: 0, armed: false, t: null };
  },
  updateStorm(fx, t, off, p) {
    const S = fx.storm, dt = S.t == null ? 0 : clamp(t - S.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    S.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), armed = !!(p && p.armed);
    if (joy > S.joy + 0.2) S.struck = false;
    if (S.armed && !armed && !off && !stun) { S.jab = 0.26; S.flash = 1; }
    S.joy = joy; S.armed = armed; S.jab = Math.max(0, S.jab - dt); S.strike = Math.max(0, S.strike - dt);
    if (t > S.next) { // lightning inside the clouds
      S.next = t + (joy > 0 ? 0.1 + Math.random() * 0.2 : armed ? 0.12 + Math.random() * 0.35 : stun || boost ? 0.2 + Math.random() * 0.4 : 2.2 + Math.random() * 3);
      if (!off && !cold) S.flash = Math.max(S.flash, armed || joy > 0 ? 0.75 + Math.random() * 0.25 : 0.5 + Math.random() * 0.3);
    }
    S.flash *= Math.max(0, 1 - dt * 7);
    if (S.mat) S.mat.emissiveIntensity = off ? 0 : 0.05 + 0.1 * (armed ? 1 : 0) + 1.5 * S.flash * (0.7 + 0.3 * Math.sin(t * 70));
    S.puffs.forEach((g, k) => { const s = 1 + (off || cold ? 0 : 0.035 * Math.sin(t * 1.9 + k * 1.7)) + 0.05 * S.flash; g.scale.set(s, s * (off ? 0.86 : 1), s); });
    if (!S.arm) { if (fx.arcs[0]) fx.arcs[0].jag = 0.18; return; } // (the arc from column to column passes behind him, not over his face)
    // the thunderbolt: 0 at rest, 1 held high
    let up = 0.03 * Math.sin(t * 1.6);
    if (boost) up = 0.15; if (armed) up = 0.4 + 0.04 * Math.sin(t * 11); if (joy > 0) up = 1; if (ouch > 0.6) up = 0.25; if (stun) up = 0.15 + 0.15 * Math.sin(t * 9); if (cold) up = 0; if (off) up = -0.35;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); S.upW = (S.upW + (up - S.up) * (off ? 60 : 170) * s) * Math.max(0, 1 - (off ? 7 : 15) * s); S.up += S.upW * s; }
    const U = this.BOLT_POSE, j = Math.sin(Math.PI * Math.min(1, S.jab / 0.26));
    S.arm.rotation.set(U[0] * S.up + 0.55 * j, 0, U[1] * Math.max(0, S.up) + (S.strike > 0 ? 0.03 * Math.sin(t * 90) : 0));
    if (S.bolt) S.bolt.rotation.x = -0.9 * U[0] * Math.max(0, S.up);
    if (!S.struck && S.up > 0.85) { S.struck = true; S.strike = 0.7; S.flash = 1.3; }
    if (S.arc === undefined) { S.arc = fx.arcs.find(a => /^Zap_9/.test(a.a.name)) || null; if (S.arc) { S.arc.jag = 0.2; for (const s of S.arc.segs) s.userData.w *= 1.8; } }
    if (S.arc) S.arc.duty = S.strike > 0 ? 0.85 : 0; if (S.arc && S.strike <= 0) S.arc.on = false;
    if (S.beard) { S.beard.rotation.z = off ? 0 : 0.035 * Math.sin(t * 2.3) + (stun ? 0.08 * Math.sin(t * 13) : 0); S.beard.rotation.x = off ? 0 : -0.03 - 0.03 * Math.sin(t * 1.7) - (boost ? 0.1 : 0); }
    // the cloud: up behind him first, then forward over his head
    if (S.cloud) {
      const gloom = off || stun || ouch > 0.15; S.wet = gloom ? 0.8 : Math.max(0, S.wet - dt);
      S.over += clamp((S.wet > 0 ? 1 : 0) - S.over, -dt * 1.8, dt * 3.4);
      const o = S.over, e = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, rise = e(o / 0.7), fwd = e((o - 0.55) / 0.45), C = this.CLOUD_OVER;
      S.cloud.position.set(S.c0.x + (cold ? 0 : 0.02 * Math.sin(t * 0.9)), S.c0.y + (C[0] - S.c0.y) * rise + (cold ? 0 : 0.012 * Math.sin(t * 1.7)), S.c0.z + (C[1] - S.c0.z) * fwd);
      const k = 1 + 0.03 * Math.sin(t * 2.1) + 0.06 * S.flash; S.cloud.scale.set(k, k, k);
      S.rain.visible = o > 0.75;
      if (S.rain.visible) { for (let i = 0; i < 18; i++) { const h = (i * 0.618) % 1, f = (t * (1.5 + 0.4 * h) + h * 7) % 1, x = -0.24 + 0.48 * ((i * 0.37) % 1), z = -0.1 + 0.22 * ((i * 0.73) % 1); S.m4.makeTranslation(x, -0.06 - 1.15 * f, z); S.rain.setMatrixAt(i, S.m4); } S.rain.instanceMatrix.needsUpdate = true; }
    }
  },
  BOLT_POSE: [-1.15, 0.1], // (the raised arm: up and forward, out from his side)
  CLOUD_OVER: [1.4, 0.02], // (the cloud's height and depth over his head, clear of the crown)

  // Rusty's Jarl Ironhorn skin (skin_rusty_viking.py) and his Dragon Longship, under the northern lights. The glowing edge of
  // his axe ('Frost') and the curtain of light behind him ('Aurora', made here) follow his mood: a faint glimmer at rest, a
  // blaze when he scores: he swings the axe up ('Part_AxeArm'), the patch over his dead eye flips open ('Part_Patch') and both
  // dragons breathe northern fire ('Part_Flame_<k>'). While his Scrap Turret stands he holds his shield up in front of him
  // ('Part_ShieldArm') and beats the axe behind it; hit, he ducks behind it too. The oars ('Part_Oar_<k>') row as he slides.
  vikingFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean);
    const axe = get('Part_AxeArm'), dragons = list('Part_Dragon_', 2);
    if (!axe && !dragons.length) return null;
    const flames = list('Part_Flame_', 2); for (const o of flames) o.visible = false; // (lit by updateViking; out in the shop's pictures)
    const turn = o => ({ o, q: o.quaternion.clone(), s: o.position.x < 0 ? -1 : 1 });
    let mat = null, aurora = null, motes = null;
    node.traverse(o => { if (o.isMesh && o.material.name === 'Frost') mat = o.material; });
    if (axe) {
      const g = new THREE.PlaneGeometry(2.5, 1, 40, 6), a = g.attributes.position;
      for (let i = 0; i < a.count; i++) { const u = a.getX(i) / 1.25; a.setZ(i, -0.5 + 0.42 * u * u); a.setY(i, a.getY(i) + 0.5); }
      aurora = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uLv: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: `uniform float uT; varying vec2 vU; void main() { vU = uv; vec3 p = position; p.z += 0.1 * sin(p.x * 4.0 + uT * 1.3) + 0.05 * sin(p.x * 9.0 - uT * 2.1); p.y += 0.07 * sin(p.x * 3.1 + uT * 0.9);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `uniform float uT, uLv; varying vec2 vU; void main() {
          float x = vU.x * 9.0 + 0.5 * sin(vU.x * 7.0 + uT * 0.8), ray = 0.5 + 0.28 * sin(x * 3.1 + uT * 1.7) + 0.22 * sin(x * 7.7 - uT * 2.3), tall = 0.45 + 0.4 * ray;
          float y = vU.y, a = smoothstep(0.0, 0.3, y) * pow(max(0.0, 1.0 - y / tall), 1.25) * smoothstep(0.0, 0.2, vU.x) * smoothstep(1.0, 0.8, vU.x);
          vec3 c = mix(vec3(0.3, 1.0, 0.7), vec3(0.25, 0.6, 1.0), smoothstep(0.1, 0.6, y));
          gl_FragColor = vec4(c, min(1.0, a * (0.6 + 0.9 * ray) * uLv)); }` }));
      aurora.name = 'Aurora'; aurora.position.y = 0.92; aurora.visible = false; aurora.castShadow = false; aurora.frustumCulled = false; node.add(aurora);
      motes = Array.from({ length: 16 }, () => ({ s: this.halo('#8dffdc', 1), life: 0, max: 1, v: new THREE.Vector3() }));
    }
    return { axe: axe, haft: get('Part_Axe'), shield: get('Part_ShieldArm'), patch: get('Part_Patch'), beard: get('Part_Beard'), head: get('Head'), edge: get('Fx_axe'), boss: get('Fx_boss'), mat, aurora, motes, held: null,
      dragons: dragons.map(turn), flames, oars: list('Part_Oar_', 6).map(turn), e: new THREE.Euler(), dq: new THREE.Quaternion(),
      lv: 0, up: 0, upW: 0, sh: 0, shW: 0, flip: 0, fire: 0, row: 0, rowing: 0, duck: 0, due: 0, u: null, joy: 0, t: null };
  },
  updateViking(fx, t, off, p) {
    const V = fx.viking, dt = V.t == null ? 0 : clamp(t - V.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    V.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), wall = !!(p && p.turret);
    if (joy > V.joy + 0.2) V.fire = 1.3;
    V.joy = joy; V.fire = off || cold ? 0 : Math.max(0, V.fire - dt); V.duck = ouch > 0.15 ? 0.5 : Math.max(0, V.duck - dt);
    let lv = 0.16 + 0.06 * Math.sin(t * 1.1);
    if (boost) lv = 0.5; if (wall) lv = 0.62 + 0.1 * Math.sin(t * 5); if (joy > 0) lv = 1; if (stun) lv = Math.random() < 0.3 ? 0.4 : 0.05; if (cold) lv = 0.08; if (off) lv = 0;
    V.lv += (lv - V.lv) * ease(lv > V.lv ? 6 : 2.2);
    if (V.mat) V.mat.emissiveIntensity = off ? 0.05 : 0.5 + 1.7 * V.lv;
    // the sled: the dragons look about and breathe, the oars row
    V.dragons.forEach((g, k) => {
      const calm = off || cold ? 0 : 1, rear = V.fire > 0 ? 0.1 : 0;
      V['d' + k] = (V['d' + k] || 0) + ((off ? 0.3 : stun ? 0.12 : -rear) - (V['d' + k] || 0)) * ease(6);
      V.e.set(V['d' + k] + calm * 0.035 * Math.sin(t * 1.4 + k * 1.9), calm * (0.12 * Math.sin(t * 0.7 + k * 2.2) + (stun ? 0.2 * Math.sin(t * 8 + k) : 0)), 0);
      g.o.quaternion.copy(g.q).multiply(V.dq.setFromEuler(V.e));
    });
    V.flames.forEach((o, k) => {
      const f = (V.fire > 0 ? Math.min(1, V.fire * 3) : boost && !off && !cold ? 0.5 : 0) * (0.85 + 0.15 * Math.sin(t * 41 + k * 2) + 0.12 * Math.sin(t * 67 + k));
      o.visible = f > 0.05; if (o.visible) o.scale.set(0.6 + 0.5 * f, 0.3 + 1.1 * f, 0.6 + 0.5 * f); // (y: out of its mouth)
    });
    if (V.oars.length) {
      const moved = p && p.u != null && V.u != null ? Math.abs(p.u - V.u) : 0; V.u = p && p.u != null ? p.u : null;
      const want = off || cold ? 0 : moved > 0.05 && moved < 80 ? 1 : joy > 0 || boost ? 0.8 : 0.12;
      V.rowing += (want - V.rowing) * ease(8); V.row += dt * (1.2 + 9 * V.rowing);
      for (const g of V.oars) { V.e.set(0.2 * V.rowing * Math.cos(V.row) - (off ? -0.12 : 0.1 * V.rowing), g.s * 0.34 * V.rowing * Math.sin(V.row), 0); g.o.quaternion.copy(g.q).multiply(V.dq.setFromEuler(V.e)); }
    }
    if (!V.axe) return;
    // the axe: 0 at rest, 1 swung up; the shield: 0 at his side, 1 up in front of him
    const beat = Math.abs(Math.sin(t * 7.5));
    let up = 0.03 * Math.sin(t * 1.5), sh = 0.03 * Math.sin(t * 1.5 + 1);
    if (boost) { up = 0.3; sh = 0.45; } if (wall) { up = 0.22 + 0.26 * beat; sh = 0.95; } if (joy > 0) { up = 0.8 + 0.25 * beat; sh = 0.25; } if (V.duck > 0) { up = 0.12; sh = 1; }
    if (stun) { up = 0.15 + 0.14 * Math.sin(t * 8); sh = 0.2 + 0.14 * Math.sin(t * 8 + 2); } if (cold) up = sh = 0; if (off) { up = -0.3; sh = -0.25; }
    for (let r = dt; r > 1e-5; r -= 0.012) {
      const s = Math.min(0.012, r), k = off ? 60 : 160, d = Math.max(0, 1 - (off ? 7 : 15) * s);
      V.upW = (V.upW + (up - V.up) * k * s) * d; V.up += V.upW * s; V.shW = (V.shW + (sh - V.sh) * k * s) * d; V.sh += V.shW * s;
    }
    const A = this.AXE_POSE, H = this.SHIELD_POSE;
    V.axe.rotation.set(A[0] * V.up, 0, A[1] * Math.max(0, V.up)); if (V.haft) V.haft.rotation.x = -0.42 * A[0] * Math.max(0, V.up); // (turned back in his fist: the axe stays upright)
    V.shield.rotation.set(H[0] * V.sh, H[1] * Math.max(0, V.sh), H[2] * Math.max(0, V.sh));
    if (V.beard) { V.beard.rotation.x = -0.3 * Math.min(1, Math.abs(V.head.rotation.y)) + (off ? 0 : -0.02 - 0.02 * Math.sin(t * 1.8) - (boost ? 0.06 : 0) - (joy > 0 ? 0.05 * beat : 0)); V.beard.rotation.z = off ? 0 : 0.035 * Math.sin(t * 2.1) + (stun ? 0.07 * Math.sin(t * 12) : 0); }
    if (V.patch) { V.flip += clamp((joy > 0 ? 1 : 0) - V.flip, -dt * 5, dt * 9); const e = V.flip * V.flip * (3 - 2 * V.flip); V.patch.rotation.x = -2.5 * e - (off ? 0 : 0.05 * Math.max(0, Math.sin(t * 2.6)) * (boost ? 4 : 1)); }
    V.aurora.visible = V.lv > 0.25 && !off; V.aurora.material.uniforms.uT.value = t; V.aurora.material.uniforms.uLv.value = clamp((V.lv - 0.25) * 1.25, 0, 0.9);
    // motes of light drifting off the axe's edge while it's bright
    if (!V.held) { V.held = true; for (const q of V.motes) { q.s.visible = false; fx.group.add(q.s); } }
    V.due = off || cold ? 0 : Math.min(3, V.due + dt * (joy > 0 ? 22 : wall ? 9 : boost ? 12 : 0.8));
    for (const q of V.motes) {
      if (q.life <= 0 && V.due >= 1) { V.due--; const at = wall && Math.random() < 0.5 ? V.boss : V.edge; fx.group.worldToLocal(at.getWorldPosition(q.s.position)); q.s.position.x += (Math.random() - 0.5) * 8; q.s.position.y += (Math.random() - 0.5) * 16; q.v.set((Math.random() - 0.5) * 14, 10 + Math.random() * 16, (Math.random() - 0.5) * 14); q.life = q.max = 0.6 + Math.random() * 0.5; }
      if (q.life > 0) { q.life -= dt; q.s.position.addScaledVector(q.v, dt); q.s.scale.setScalar(6.5 * Math.sin(Math.PI * clamp(q.life / q.max, 0, 1))); }
      q.s.visible = q.life > 0 && !off;
    }
  },
  AXE_POSE: [-1.55, 0.2],           // (the raised arm: up and forward, out from his side)
  SHIELD_POSE: [-0.6, -0.3, 0],// (the shield: round in front of him)

  // Pixel's Sensei Eightbit skin (skin_pixel_ninja.py) and the Bamboo Skiff. A Glitch Bolt is a ninja's trick: while it's loaded
  // his throwing star ('Part_Shuriken') whirls and two green shadow clones of him flicker at his sides; as it goes off the star
  // flies out and a new one pops into his hand. Scoring, he slashes with his pixel sword ('Part_SwordArm') and the clones do it with
  // him. His mask ('Part_Mask') covers his mouth and folds down when there's something to see there. The scarf ('Part_Scarf_<k>') and
  // the headband's ends ('Part_Tie_<k>') stream out behind. Knocked out, he's gone in a puff of square smoke: 'Part_Log' sits there.
  ninjaFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean);
    const sword = get('Part_SwordArm'), stars = list('Part_Star_', 2);
    if (!sword && !stars.length) return null;
    const base = o => o && { o, q: o.quaternion.clone(), p: o.position.clone() }, log = get('Part_Log'), root = sword && sword.parent;
    if (log) log.visible = false;
    let glow = null; node.traverse(o => { if (o.isMesh && o.material.name === 'PixGlow') glow = o.material; });
    const N = { sword, blade: get('Part_Sword'), hand: get('Part_StarArm'), star: base(get('Part_Shuriken')), mask: get('Part_Mask'), log, root, head: get('Head'), tip: get('Fx_tip'), glow, stars: stars.map(base),
      stalks: list('Part_Stalk_', 6).map(base), scarf: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => get('Part_Scarf_' + k)).filter(Boolean), ties: list('Part_Tie_', 7), body: [], clones: null, smoke: null,
      dq: new THREE.Quaternion(), ay: new THREE.Vector3(0, 1, 0), m4: new THREE.Matrix4(), inv: new THREE.Matrix4(), e: new THREE.Euler(), v: new THREE.Vector3(), up: 0, upW: 0, hold: 0, spin: 0, turn: 0, fly: 0, fold: 0, lv: 0, wind: 0, ph: 0, joy: 0, armed: false, gone: 0, away: false, t: null };
    if (root) {
      N.body = root.children.filter(o => o !== log);
      // the clones: his own meshes again, drawn in green scanlines like a ghost in an old
      // arcade game (their places are copied from him every frame; solid lines, so there's nothing to sort)
      const src = []; root.traverse(o => { if (!o.isMesh) return; for (let a = o; a && a !== root; a = a.parent) if (a === log) return; src.push(o); });
      N.src = src; const uLv = N.cloneLv = { value: 0 }, uT = N.cloneT = { value: 0 }, make = b => new THREE.ShaderMaterial({ uniforms: { uLv, uT, uB: { value: b } },
        vertexShader: 'varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vN; uniform float uLv, uT, uB; void main() {
          if (mod(floor(gl_FragCoord.y), 4.0) > 2.5) discard;
          vec2 c = floor(gl_FragCoord.xy / 5.0); if (fract(sin(dot(c, vec2(12.9898, 78.233)) + floor(uT * 14.0)) * 43758.5453) > uLv * 1.03) discard;
          vec3 n = normalize(vN); float l = 0.35 + 0.65 * max(0.0, dot(n, normalize(vec3(0.3, 0.7, 0.6)))), rim = pow(1.0 - abs(n.z), 3.0);
          gl_FragColor = vec4(mix(vec3(0.0, 0.1, 0.06), vec3(0.4, 1.0, 0.58), clamp(uB * l + 0.35 * rim, 0.0, 1.0)), 1.0); }` });
      const dim = make(0.38), lit = make(1.0), black = make(0.0), eye = new THREE.BoxGeometry(0.036, 0.066, 0.012), mark = get('EyeMark');
      N.clones = [-1, 1].map(s => { const g = new THREE.Group(); g.name = 'FxClone'; g.visible = false; g.userData.s = s; for (const o of src) { const c = new THREE.Mesh(o.geometry, !o.material.name || o.material.name === 'Face' ? black : /^(Body|PixGlow|NinjaRed|Wrap|Blade)$/.test(o.material.name) ? lit : dim); c.name = 'FxClone'; c.matrixAutoUpdate = false; c.frustumCulled = false; g.add(c); }
        for (const x of [-0.052, 0.052]) { const c = new THREE.Mesh(eye, lit); c.name = 'FxClone'; c.userData.eye = x; c.matrixAutoUpdate = false; c.frustumCulled = false; g.add(c); } root.add(g); return g; });
      N.mark = mark;
      N.smoke = Array.from({ length: 48 }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1 }));
      const im = N.puff = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#dfeee6', transparent: true, opacity: 0.8 }), 48);
      im.name = 'FxSmoke'; im.visible = false; im.frustumCulled = false; im.castShadow = false; root.add(im);
    }
    return N;
  },
  ninjaSmoke(N, n, x, y, z, r) { // n square puffs bursting out round a spot (in his own space)
    for (const q of N.smoke) {
      if (n <= 0) break; if (q.life > 0) continue; n--;
      const a = Math.random() * 6.28, u = Math.random() * 2 - 1, w = Math.sqrt(1 - u * u);
      q.p.set(x + Math.cos(a) * w * r * 0.5, y + u * r * 0.6, z + Math.sin(a) * w * r * 0.5); q.v.set(Math.cos(a) * w * r * 2.4, u * r * 1.6 + 0.25, Math.sin(a) * w * r * 2.4); q.life = q.max = 0.4 + Math.random() * 0.35; q.s = 0.045 + Math.random() * 0.075;
    }
  },
  updateNinja(fx, t, off, p) {
    const N = fx.ninja, dt = N.t == null ? 0 : clamp(t - N.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    N.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), armed = !!(p && p.armed), still = off || cold;
    // the sled: the engines' stars spin up with him, the bamboo sways
    N.spin += ((off ? 0 : cold ? 0.3 : boost ? 22 : armed || joy > 0 ? 16 : stun ? 9 : 3) - N.spin) * ease(off ? 1.5 : 4); N.turn += N.spin * dt;
    N.stars.forEach((g, k) => g.o.quaternion.copy(g.q).multiply(N.dq.setFromAxisAngle(N.ay, (k ? -1 : 1) * N.turn)));
    N.stalks.forEach((g, k) => { const w = still ? 0 : 0.03 + (boost ? 0.07 : 0); g.o.rotation.set(w * Math.sin(t * 1.7 + k) - (boost && !still ? 0.1 : 0), 0, w * 1.4 * Math.sin(t * 1.3 + k * 1.9)); });
    if (!N.root) return;
    if (joy > N.joy + 0.2) this.ninjaSmoke(N, 14, 0, 0.12, 0.05, 0.6);
    if (armed && !N.armed) for (const s of [-1, 1]) this.ninjaSmoke(N, 14, s * this.CLONE_AT, 0.35, 0, 0.35);
    if (N.armed && !armed && !off && !stun) N.fly = 0.0001;
    N.joy = joy; N.armed = armed;
    // knocked out: a moment of his face, then a puff, and there's a log in his seat
    N.gone = off ? N.gone + dt : 0; const away = N.gone > 0.75;
    if (away !== N.away) { N.away = away; this.ninjaSmoke(N, 48, 0, 0.45, 0, 0.6); for (const o of N.body) o.visible = !away; N.log.visible = away; }
    if (away) { const u = Math.min(1, (N.gone - 0.75) / 0.6), w = (1 - u) * (1 - u); N.log.position.y = 0.1 * w * Math.abs(Math.cos(u * 8)); N.log.rotation.z = 0.16 * w * Math.sin(u * 16) + 0.05; }
    // the sword: 0 at rest, 1 raised; scoring, it cuts down and up again
    const beat = t * 9, cut = joy > 0 ? 0.62 + 0.55 * Math.sin(beat) : 0;
    let up = 0.03 * Math.sin(t * 1.7); if (boost) up = -0.35; if (armed) up = 0.45 + 0.03 * Math.sin(t * 9); if (joy > 0) up = cut; if (ouch > 0.5) up = 0.3; if (stun) up = 0.12 + 0.15 * Math.sin(t * 8); if (cold) up = 0; if (off) up = -0.3;
    let hold = 0.05 * Math.sin(t * 1.4 + 1); if (armed) hold = 0.5; if (N.fly > 0 && N.fly < 0.3) hold = 0.9; if (joy > 0) hold = 0.25; if (off) hold = -0.35; if (cold) hold = 0;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); N.upW = (N.upW + (up - N.up) * (off ? 60 : 210) * s) * Math.max(0, 1 - (off ? 7 : 17) * s); N.up += N.upW * s; }
    N.hold += (hold - N.hold) * ease(10);
    const A = this.SWORD_POSE; N.sword.rotation.set(A[0] * N.up, 0, A[1] * Math.max(0, N.up)); N.blade.rotation.x = -0.45 * A[0] * Math.max(0, N.up); N.hand.rotation.set(-0.7 * N.hold, 0, -0.1 * Math.max(0, N.hold));
    // his star: turning over his palm; thrown, it shoots off ahead, and another pops in
    if (N.star) {
      if (N.fly > 0) { N.fly += dt; if (N.fly > 0.75) N.fly = 0; }
      const out = N.fly > 0 ? Math.min(1, N.fly / 0.28) : 0, back = N.fly > 0.45 ? (N.fly - 0.45) / 0.3 : N.fly > 0 ? 0 : 1;
      N.sp = (N.sp || 0) + dt * (still ? 0 : armed || N.fly > 0 ? 26 : joy > 0 ? 12 : stun ? 7 : 1.6);
      N.star.o.quaternion.copy(N.star.q).multiply(N.dq.setFromAxisAngle(N.ay, N.sp));
      const fly = N.fly > 0 && N.fly < 0.45; N.star.o.position.copy(N.star.p); N.star.o.position.y += still ? 0 : 0.012 * Math.sin(t * 2.6); if (fly) N.star.o.position.z += 3.2 * out;
      N.star.o.scale.setScalar(fly ? Math.max(0.01, 1 - 0.6 * out) : back < 1 ? back * (2 - back) * 1.15 : 1); N.star.o.visible = !(fly && out >= 1) && !(N.fly > 0.28 && N.fly < 0.45);
    }
    // the mask: up while he's cool, down for a grin, a yelp or a knockout
    const face = joy > 0 || ouch > 0.05 || stun || cold || off || armed; N.fold += clamp((face ? 1 : 0) - N.fold, -dt * 4, dt * 8);
    if (N.mask) { const e = N.fold * N.fold * (3 - 2 * N.fold); N.mask.rotation.x = 2.55 * e; }
    // scarf and headband
    N.wind += ((off ? 0 : cold ? 0.05 : boost ? 1 : joy > 0 ? 0.7 : 0.38) - N.wind) * ease(4); N.ph += dt * (cold ? 0 : 3 + 11 * N.wind);
    const trail = (L, n0, droop, amp) => L.forEach((o, k) => { const j = k < n0 ? k : k - n0, d = droop * (1 - N.wind); o.rotation.x = (j ? 0.35 * d : -d * 0.9 - 0.1 * (1 - N.wind)) * (j ? -0.5 : 1) + amp * (0.25 + N.wind) * (j ? 1 : 0.4) * Math.sin(N.ph - j * 0.95 + (k < n0 ? 0 : 1.3)); o.rotation.y = (k < n0 ? -1 : 1) * (j ? 0.03 : 0.12) + 0.07 * Math.sin(N.ph * 0.6 - j * 0.7); });
    trail(N.scarf, 6, 1.0, 0.24); trail(N.ties, 4, 1.15, 0.28);
    if (N.glow) N.glow.emissiveIntensity = off ? 0.1 : cold ? 0.4 : 1.3 + (armed || joy > 0 ? 1 + 0.5 * Math.sin(t * 17) : 0.25 * Math.sin(t * 2.4));
    // the clones, flickering like a bad signal (in a match only: the bot select's picture has no room for them)
    const lv = off || cold || !p || p.u == null ? 0 : armed || joy > 0 ? 1 : 0; N.lv += (lv - N.lv) * ease(lv > N.lv ? 9 : 7);
    const show = N.lv > 0.04 && Math.sin(t * 31) + Math.sin(t * 47) > -1.75;
    for (const g of N.clones) {
      g.visible = show; if (!show) continue;
      const s = g.userData.s; N.cloneLv.value = N.lv; N.cloneT.value = t; g.position.set(s * this.CLONE_AT * (0.25 + 0.75 * N.lv) + (Math.sin(t * 61 + s) > 0.93 ? 0.05 : 0), 0, 0.06); g.scale.setScalar(0.9);
    }
    if (show) { N.root.updateMatrixWorld(true); N.inv.copy(N.root.matrixWorld).invert(); N.src.forEach((o, k) => { N.m4.multiplyMatrices(N.inv, o.matrixWorld); for (const g of N.clones) { const c = g.children[k]; c.matrix.copy(N.m4); c.matrixWorldNeedsUpdate = true; c.visible = o.visible; } });
      N.m4.multiplyMatrices(N.inv, N.mark.matrixWorld); for (const g of N.clones) for (const c of g.children) if (c.userData.eye) { c.matrix.makeTranslation(c.userData.eye, -0.01, 0.004).premultiply(N.m4); c.matrixWorldNeedsUpdate = true; } }
    let any = false;
    N.smoke.forEach((q, i) => { if (q.life > 0) { q.life -= dt; any = true; q.p.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.max(0, 1 - 3.5 * dt)); q.v.y += 0.25 * dt; } const u = Math.max(0, q.life / q.max), s = q.life > 0 ? q.s * Math.min(1, (1 - u) * 6 + 0.3) * Math.min(1, u * 2.2) : 0; N.m4.makeScale(s, s, s).setPosition(q.p); N.puff.setMatrixAt(i, N.m4); });
    N.puff.visible = any; if (any) N.puff.instanceMatrix.needsUpdate = true;
  },
  SWORD_POSE: [-1.35, 0.25], // (the raised arm: up and forward, out from his side)
  CLONE_AT: 0.76,            // (how far to his sides the shadow clones stand)

  // Chrome's Count Chromula skin (skin_chrome_count.py) and the Midnight Coach. His cape's halves ('Part_Wing_<k>') are a pair of
  // bat's wings: they lift a little when he boosts and beat wide open when he scores, his goblet up in a toast ('Part_CupArm'),
  // bats bursting out from under them. While his Mirror Sled stands, bats circle him. He still lifts his hand mirror to admire
  // himself (vainFx), but there's nobody in it: he shakes it, and his head (huff: his face too, FACE_OWN). Knocked out he bursts
  // into bats and a little one with his hair, 'Part_Bat', flutters down into his seat. On the coach the candles ('Part_Candle_<k>')
  // flicker, and go out with him; a bat's wing on each engine beats ('Part_BatFin_<k>').
  BATS: 18, // (0 to 5 circle him, the rest burst out)
  countFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean);
    const wings = list('Part_Wing_', 2), candles = list('Part_Candle_', 6);
    if (!wings.length && !candles.length) return null;
    const mats = new Set(), bat = get('Part_Bat'), root = bat && bat.parent;
    node.traverse(o => { if (o.isMesh && /^(Ruby|CoRuby)$/.test(o.material.name)) mats.add(o.material); });
    const C = { wings, candles, fins: list('Part_BatFin_', 2).map(o => ({ o, q: o.quaternion.clone() })), mats: [...mats], root, bat, body: root ? root.children.filter(o => o !== bat) : [], batWings: list('Part_BatWing_', 2), capeArm: get('Part_CapeArm'), cupArm: get('Part_CupArm'), cup: get('Part_Cup'), mirror: get('Part_Mirror'),
      dq: new THREE.Quaternion(), e: new THREE.Euler(), m4: new THREE.Matrix4(), v: new THREE.Vector3(), one: new THREE.Vector3(), op: 0, opW: 0, tip: 0, tipW: 0, sway: 0, swayW: 0, slide: 0, at: null, cloth: null, cupUp: 0, arm: 0, lit: 1, gone: 0, away: false, ring: 0, joy: 0, huff: 0, t: null };
    if (wings.length) { const M = []; for (const w of wings) w.traverse(o => { if (o.isMesh) M.push(o); }); C.cloth = this.capeCloth(node, M); }
    if (bat) {
      bat.visible = false; C.y0 = bat.position.y; C.z0 = bat.position.z;
      // one little flat bat, drawn 18 times; its wings beat in the shader
      const P = [], K = [], tri = (c, ...p) => { for (const [x, z] of p) { P.push(x, 0, z); K.push(...c); } }, dark = [0.2, 0.05, 0.1], red = [0.86, 0.12, 0.22], deep = [0.5, 0.05, 0.13];
      for (const s of [-1, 1]) { tri(red, [0, 0.2], [s * 0.55, 0.42], [s * 0.42, -0.08]); tri(deep, [0, 0.2], [s * 0.42, -0.08], [s * 0.16, -0.22]); tri(deep, [s * 0.55, 0.42], [s, 0.12], [s * 0.42, -0.08]); tri(red, [s * 0.55, 0.42], [s, 0.12], [s * 0.76, -0.04]); tri(dark, [0, 0.36], [s * 0.15, 0.2], [0, -0.3]); tri(dark, [s * 0.02, 0.3], [s * 0.14, 0.5], [s * 0.15, 0.2]); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(K, 3));
      const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), uT = C.flap = { value: 0 };
      m.onBeforeCompile = sh => { sh.uniforms.uT = uT; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += abs(position.x) * (0.15 + 0.75 * sin(uT * 24.0 + instanceMatrix[3].y * 6.0 + instanceMatrix[3].x * 3.0));'); };
      m.customProgramCacheKey = () => 'bats';
      const im = C.swarm = new THREE.InstancedMesh(g, m, this.BATS); im.name = 'FxBats'; im.visible = false; im.frustumCulled = false; im.castShadow = false; root.add(im);
      C.bats = Array.from({ length: this.BATS }, (_, i) => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, ph: i * 1.7 }));
    }
    return C;
  },
  // His cape as cloth: each thread hangs from its spot on his shoulders (skin_chrome_count.py's cape_half gives the measures) and
  // the shader bends it along its length. uOp: how far it's open at the shoulders and, a beat behind, at the hem, so it
  // unfurls and trails; the middle keeps hanging while the sides sweep out, so it fans open in one piece, its folds pulled
  // flat. uSway: the hem swinging behind him as the sled slides. The lighting follows the bent cloth.
  // fire: it burns: brighter toward the hem, which is eaten away in tongues of flame (uFire: how hot, uFt: its own clock).
  capeCloth(pilotNode, meshes, fire = false) {
    pilotNode.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(pilotNode.matrixWorld).invert(), U = { uT: { value: 0 }, uWind: { value: 1 }, uOp: { value: new THREE.Vector2() }, uSway: { value: 0 }, uFire: { value: 1 }, uFt: { value: 0 } };
    for (const o of meshes) {
      const m = o.material = o.material.clone(), toP = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), fromP = toP.clone().invert();
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U, { uToP: { value: toP }, uFromP: { value: fromP } });
        sh.vertexShader = `uniform float uT, uWind, uSway; uniform vec2 uOp; uniform mat4 uToP, uFromP;
          vec3 drape(vec3 q) {
            float s = q.x < 0.0 ? -1.0 : 1.0, v = clamp((0.445 - q.y) / 0.5, 0.0, 1.05), u = clamp(abs(q.x) / (0.235 + 0.085 * v), 0.0, 1.05);
            float fan = u * (1.45 - 0.45 * u), open = clamp(mix(uOp.x, uOp.y, v), 0.0, 1.2), lean = 0.17 * u;
            vec2 p = vec2(s * 0.235 * u, 0.445); float len = (0.445 - q.y) / 4.0;
            for (int i = 0; i < 4; i++) { // down the thread, a piece at a time: lifted most at the shoulder, falling away toward the hem
              float w = (float(i) + 0.5) / 4.0 * v, o = mix(uOp.x, uOp.y, w);
              float a = s * (lean + fan * o * (1.95 - 0.75 * w * w)) + uSway * w * (0.5 + 0.5 * w) + 0.05 * uWind * w * sin(uT * 2.3 - w * 3.5 + s * u * 2.5);
              p += vec2(sin(a), -cos(a)) * len * (1.0 + 0.34 * fan * open);
            }
            float fold = sin(u * 15.0 + 0.5 * sin(uT * 0.9 + s) + v * 0.8) * (1.0 - 0.6 * open) + 0.45 * sin(u * 27.0 + 1.3 * s + v * 1.7) * (1.0 - open * 0.8);
            float z = q.z + 0.017 * pow(v, 0.7) * fold - 0.03 * v * v * uWind
              + uWind * v * (0.017 * sin(uT * 3.4 - v * 4.5 + s * u * 3.0) + 0.009 * sin(uT * 5.9 - v * 7.0 - s * u * 6.0))
              - open * 0.09 * sin(3.14 * min(1.0, v)) * (1.0 - 0.5 * u) + open * 0.1 * u * u * v; // (bellied out behind him, its edges coming round)
            return vec3(p, z);
          }
          ` + sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec3 cQ = (uToP * vec4(position, 1.0)).xyz;
          { vec3 n = normalize(mat3(uToP) * objectNormal), a = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))), b = cross(n, a);
            vec3 d = drape(cQ), c = cross(drape(cQ + a * 0.008) - d, drape(cQ + b * 0.008) - d);
            if (dot(c, c) > 1e-14) objectNormal = normalize(mat3(uFromP) * normalize(c)); }`).replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = (uFromP * vec4(drape(cQ), 1.0)).xyz;');
      };
      if (fire) {
        const cloth = m.onBeforeCompile; m.side = THREE.DoubleSide;
        m.onBeforeCompile = sh => {
          cloth(sh);
          sh.vertexShader = 'varying vec2 vCl;\n' + sh.vertexShader.replace('vec3 cQ = (uToP * vec4(position, 1.0)).xyz;', 'vec3 cQ = (uToP * vec4(position, 1.0)).xyz; vCl = vec2(cQ.x, clamp((0.445 - cQ.y) / 0.5, 0.0, 1.0));');
          sh.fragmentShader = 'varying vec2 vCl; uniform float uFire, uFt;\n' + this.SUN_NOISE + '\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
            float fv = vCl.y, fn = fbm(vec3(vCl.x * 13.0, fv * 5.0 - uFt * 1.15, uFt * 0.25)), eat = fv - (0.99 - 0.52 * fn * fn * 1.6); if (eat > 0.0) discard;
            float hot = smoothstep(-0.42, 0.0, eat) * uFire, core = smoothstep(-0.12, 0.0, eat) * min(1.0, uFire); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.22, 0.03), smoothstep(0.2, 0.9, fv) * 0.92);`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.38 * min(1.0, uFire) + vec3(0.75, 0.2, 0.02) * hot * (0.4 + 0.5 * fn) + vec3(0.6, 0.42, 0.12) * core;');
        };
      }
      m.customProgramCacheKey = () => fire ? 'capefire' : 'capecloth'; m.needsUpdate = true; o.frustumCulled = false;
    }
    return U;
  },
  countBats(C, n, y, up) { // n bats bursting out from behind him
    for (let i = 6; i < C.bats.length && n > 0; i++) {
      const q = C.bats[i]; if (q.life > 0) continue; n--;
      const a = (n * 2.4) % 6.283, r = 0.9 + 0.5 * Math.random(); q.p.set(Math.cos(a) * 0.2, y + (Math.random() - 0.5) * 0.3, -0.12 + Math.sin(a) * 0.12); q.v.set(Math.cos(a) * r, up * (0.6 + 0.6 * Math.random()), Math.sin(a) * r * 0.8); q.life = q.max = 1.1 + Math.random() * 0.5;
    }
  },
  updateCount(fx, t, off, p) {
    const C = fx.count, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    C.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), mirror = !!(p && p.mirror > 0), still = off || cold, play = !!(p && p.u != null);
    // the coach: candles and wings
    C.lit += ((off ? 0 : cold ? 0.35 : joy > 0 ? 1.7 : ouch > 0.2 || stun ? 0.45 : 1) - C.lit) * ease(off ? 4 : 7);
    C.candles.forEach((o, k) => { const f = C.lit * (0.92 + 0.1 * Math.sin(t * 11 + k * 2.3) + 0.08 * Math.sin(t * 23 + k)); o.visible = f > 0.06; o.scale.set(0.55 + 0.45 * f, f, 0.55 + 0.45 * f); o.rotation.set(boost ? -0.7 : 0.08 * Math.sin(t * 5 + k), 0, 0.1 * Math.sin(t * 4.1 + k * 1.7)); });
    C.fins.forEach((g, k) => { const s = k ? 1 : -1, w = off ? -0.5 : cold ? 0 : joy > 0 ? 0.3 * Math.sin(t * 15) : boost ? 0.22 * Math.sin(t * 19) - 0.15 : 0.07 * Math.sin(t * 2.2 + k); C.e.set(boost && !still ? -0.25 : 0, s * -1.2 * w, s * w); g.o.quaternion.copy(g.q).multiply(C.dq.setFromEuler(C.e)); });
    for (const m of C.mats) m.emissiveIntensity = off ? 0.1 : cold ? 0.5 : mirror || joy > 0 ? 2.4 + 0.8 * Math.sin(t * 9) : 1.4 + 0.4 * Math.sin(t * 2);
    if (!C.root) return;
    if (joy > C.joy + 0.2 && play) this.countBats(C, 8, 0.35, 1.1);
    C.joy = joy; C.flap.value = t;
    // the cape: 0 hanging, 1 swept wide open, slowly beating while he gloats
    let op = 0, cup = 0.03 * Math.sin(t * 1.6), arm = 0;
    if (boost) { op = 0.3 + 0.03 * Math.sin(t * 7); cup = 0.1; } if (mirror) op = 0.2; if (joy > 0) { op = 0.88 + 0.2 * Math.sin(t * 6.5); cup = 1; arm = 1; } if (ouch > 0.3) { op = 0.45; cup = 0.25; } if (stun) { op = 0.1 + 0.05 * Math.sin(t * 5); cup = 0.15 * Math.sin(t * 8); } if (cold) op = cup = 0; if (off) { op = -0.02; cup = -0.3; }
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); C.opW = (C.opW + (op - C.op) * 120 * s) * Math.max(0, 1 - 15 * s); C.op += C.opW * s; C.tipW = (C.tipW + (C.op - C.tip) * 75 * s) * Math.max(0, 1 - 9 * s); C.tip += C.tipW * s; C.swayW = (C.swayW + (clamp(-C.slide * 0.0032, -0.75, 0.75) - C.sway) * 60 * s) * Math.max(0, 1 - 7 * s); C.sway += C.swayW * s; }
    C.cupUp += (cup - C.cupUp) * ease(9); C.arm += (arm - C.arm) * ease(10);
    if (C.cloth) {
      // (how fast he's sliding, along his own left and right, in game units a second)
      const at = C.root.getWorldPosition(C.v), e = C.root.matrixWorld.elements, l = Math.hypot(e[0], e[1], e[2]) || 1;
      if (C.at && dt > 0) { const v = ((at.x - C.at.x) * e[0] + (at.y - C.at.y) * e[1] + (at.z - C.at.z) * e[2]) / l / dt; C.slide += ((Math.abs(v) > 3000 ? 0 : v) - C.slide) * ease(14); }
      C.at = (C.at || new THREE.Vector3()).copy(at);
      const L = C.cloth, wind = still ? 0.12 : boost ? 2 : joy > 0 ? 1.4 : 1 + Math.min(0.6, Math.abs(C.slide) / 500);
      L.uWind.value += (wind - L.uWind.value) * ease(4); C.ph = (C.ph || 0) + dt * (still ? 0.15 : 0.8 + 0.35 * L.uWind.value); L.uT.value = C.ph; L.uOp.value.set(Math.max(-0.05, C.op), Math.max(-0.08, C.tip)); L.uSway.value = C.sway;
    }
    const u = C.cupUp; C.cupArm.rotation.set(-1.05 * u, 0, 0.3 * Math.max(0, u)); C.cup.rotation.x = 0.95 * u; C.cup.rotation.z = -0.3 * Math.max(0, u) + (stun ? 0.2 * Math.sin(t * 8) : 0);
    C.capeArm.rotation.set(-0.35 * C.arm, 0, -1.0 * C.arm);
    // nobody in the mirror: he shakes it, and his head
    const V = fx.vain, ma = V ? t - V.mirrorAt : 9, h = V && V.admire > 0.9 && ma > 0.95 && ma < 2.3 ? 1 : 0; C.huff += (h - C.huff) * ease(12);
    if (C.huff > 0.02) C.mirror.rotateZ(0.3 * C.huff * Math.sin(t * 24));
    // knocked out: a moment of his face, then he bursts into bats, and a little one sinks into the seat
    C.gone = off ? C.gone + dt : 0; const away = C.gone > 0.75;
    if (away !== C.away) { C.away = away; if (play) this.countBats(C, 12, 0.45, away ? 0.9 : 0.5); for (const b of C.body) b.visible = !away; C.bat.visible = away; }
    if (away) {
      const a = C.gone - 0.75, f = clamp(1 - (a - 1.5) / 0.7, 0, 1), k = f * f * (3 - 2 * f), pop = Math.min(1, a / 0.2);
      C.bat.position.set(0.22 * k * Math.sin(a * 4.2), C.y0 + 0.11 + (0.24 + 0.07 * Math.sin(a * 9)) * k, C.z0 + 0.03); C.bat.rotation.set(0.25 * (1 - k), 0.3 * k * Math.sin(a * 3), 0.25 * k * Math.sin(a * 5.3) + 0.14 * (1 - k)); C.bat.scale.setScalar(1.25 * pop * (2 - pop));
      C.batWings.forEach((g, i) => { const s = i ? 1 : -1; g.rotation.set(0, 0, s * (k > 0 ? k * (0.15 + 0.75 * Math.sin(a * 30)) - 0.85 * (1 - k) : -0.85 + 0.04 * Math.sin(t * 2))); });
    }
    // the bats: in a ring round him while his Mirror Sled stands; or bursting out
    C.ring += ((mirror && play && !off ? 1 : 0) - C.ring) * ease(5);
    const flying = C.ring > 0.03 || C.bats.some(q => q.life > 0); C.swarm.visible = flying;
    if (flying) {
      C.bats.forEach((q, i) => {
        let s = 0;
        if (i < 6) {
          const a = t * 2.3 + i * Math.PI / 3, r = 0.35 + 0.33 * C.ring; q.p.set(Math.cos(a) * r, 0.62 + 0.2 * Math.sin(t * 1.9 + i * 2.1), Math.sin(a) * r); q.yaw = -a; s = C.ring;
        } else if (q.life > 0) {
          q.life -= dt; q.p.addScaledVector(q.v, dt); q.p.y += 0.25 * dt * Math.sin(t * 9 + q.ph); q.v.x *= 1 - 0.7 * dt; q.v.z *= 1 - 0.7 * dt; q.yaw = Math.atan2(q.v.x, q.v.z); s = Math.min(1, (q.max - q.life) * 6 + 0.2) * clamp(q.life * 3, 0, 1);
        }
        C.e.set(-0.55, q.yaw, 0.2 * Math.sin(t * 5 + q.ph), 'YXZ'); C.m4.compose(q.p, C.dq.setFromEuler(C.e), C.one.setScalar(Math.max(1e-4, 0.15 * s))); C.swarm.setMatrixAt(i, C.m4);
      });
      C.swarm.instanceMatrix.needsUpdate = true;
    }
  },

  // Magna's Queen Buzzbolt skin (skin_magna_queen.py) and the Royal Hive. Her bees are steered, not on rails: each has somewhere it
  // wants to be (hiveTarget) and flies there with a little wobble. One or two keep her company; all of them whirl round her while a
  // magnet's on and shoot off ahead as she fires what it caught; a ring over her crown when she scores; scattering when she's hit;
  // round and round her head when she's dizzy. Wings buzz ('Part_BeeWing_<k>'); her tail ('Part_Tail_<k>') and feelers
  // ('Part_Feel_<k>') are chains that swing a beat behind her, and the tail does a waggle dance when she scores. Honey gathers on her
  // dipper ('Part_Drop') and falls; a bee looks out of her hair ('Part_Peek'). Knocked out, honey pours over her ('Part_Goo').
  // On the sled three bees potter round each hive ('Fx_hive_<k>'), the daisies nod ('Part_Daisy_<k>').
  BEES: 14,
  beeSwarm(n) {
    const P = [], N = [], K = [], put = (g, col) => { const q = g.index ? g.toNonIndexed() : g, a = q.attributes.position, b = q.attributes.normal; for (let i = 0; i < a.count; i++) { P.push(a.getX(i), a.getY(i), a.getZ(i)); N.push(b.getX(i), b.getY(i), b.getZ(i)); K.push(...col(a.getX(i), a.getY(i), a.getZ(i))); } };
    const yel = [1, 0.72, 0.12], dark = [0.2, 0.1, 0.06];
    for (const [z, r, c] of [[-0.62, 0.36, dark], [-0.3, 0.52, yel], [0.02, 0.57, dark], [0.34, 0.5, yel], [0.74, 0.38, dark]]) { const g = new THREE.SphereGeometry(r, 9, 7); g.translate(0, 0, z); put(g, () => c); }
    for (const s of [-1, 1]) { const g = new THREE.CircleGeometry(0.62, 9); g.rotateX(-Math.PI / 2); g.scale(1.15, 1, 0.62); g.translate(s * 0.78, 0.5, -0.05); put(g, () => [1, 1, 1]); const e = new THREE.SphereGeometry(0.12, 6, 5); e.translate(s * 0.2, 0.12, 1.04); put(e, () => [0.98, 0.95, 0.9]); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(K, 3));
    const uT = { value: 0 }, m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#553a10' });
    m.onBeforeCompile = sh => { sh.uniforms.uT = uT; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n if (color.b > 0.99) transformed.y += (abs(position.x) - 0.1) * 0.75 * sin(uT * 71.0 + instanceMatrix[3].x * 9.0);'); };
    m.userData.lit = true; m.customProgramCacheKey = () => 'bees';
    const im = new THREE.InstancedMesh(geo, m, n); im.name = 'FxBees'; im.visible = false; im.frustumCulled = false; im.castShadow = false;
    return { im, uT, b: Array.from({ length: n }, (_, i) => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, yaw: 0, ph: i * 2.399, r: ((i * 0.618) % 1) })) };
  },
  hiveFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean), base = o => o && { o, q: o.quaternion.clone(), p: o.position.clone() };
    const wings = list('Part_BeeWing_', 4), hives = list('Fx_hive_', 2);
    if (!wings.length && !hives.length) return null;
    const mats = new Set(), root = wings.length ? wings[0].parent : null, goo = get('Part_Goo');
    node.traverse(o => { if (!o.isMesh) return; const m = o.material; if (/^(Amber|BzHoney)$/.test(m.name)) mats.add(m); if (m.name === 'BeeWing') { m.transparent = true; m.opacity = 0.5; m.depthWrite = false; m.side = THREE.DoubleSide; o.castShadow = false; } });
    if (goo) this.hiveGoo(goo);
    const chain = n => Array.from({ length: n }, () => ({ x: 0, y: 0, vx: 0, vy: 0 })), S = this.beeSwarm(root ? this.BEES : 6);
    (root || node).add(S.im);
    return { node, wings, hives, daisies: list('Part_Daisy_', 6).map(base), mats: [...mats].map(m => ({ m, e: m.emissiveIntensity })), root, goo, S, tail: list('Part_Tail_', 5).map(base), tailA: chain(5), feel: [0, 1, 2, 3, 4, 5].map(k => base(get('Part_Feel_' + k))).filter(Boolean), feelA: [chain(3), chain(3)],
      arm: get('Part_DipArm'), dip: get('Part_Dipper'), drop: base(get('Part_Drop')), peek: base(get('Part_Peek')), crown: base(get('Part_Crown')), head: get('Head'), e: new THREE.Euler(), dq: new THREE.Quaternion(), m4: new THREE.Matrix4(), v: new THREE.Vector3(), w: new THREE.Vector3(), one: new THREE.Vector3(), ay: new THREE.Vector3(0, 1, 0),
      slide: 0, at: null, headY: 0, turn: 0, buzz: 0, ph: 0, armX: 0, armW: 0, armZ: 0, dripT: 0, out: 0, peekT: 3, hop: 0, hopV: 0, joy: 0, hurt: false, mag: false, fire: 0, gone: 0, tilt: 0, glow: 0, t: null };
  },
  // The honey running down over her: its front (goo.userData.uF: 0 none, 1 all of it) creeps down at a different pace all the way
  // round, and what's still below it is gathered up at the front, held to the blob's own outline.
  hiveGoo(goo) {
    const uF = goo.userData.uF = { value: 0 }; goo.visible = false; goo.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(goo.matrixWorld).invert();
    goo.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material = o.material.clone(), toG = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), fromG = toG.clone().invert();
      m.transparent = true; m.opacity = 0.74; m.userData.lit = true; m.color.set('#ffb21f'); m.emissive.set('#ff9408'); m.emissiveIntensity = 0.45; // (lit: it glows on while the rest of her goes dark)
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { uF, uToG: { value: toG }, uFromG: { value: fromG } });
        sh.vertexShader = 'uniform float uF; uniform mat4 uToG, uFromG;\nfloat gooR(float h) { return sqrt(max(0.004, 1.0 - pow(max(h - 0.07, 0.0) / 0.32, 2.6))); }\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 q = (uToG * vec4(transformed, 1.0)).xyz; float a = atan(q.z, q.x), lag = 0.5 + 0.3 * sin(a * 5.0 + 1.0) + 0.2 * sin(a * 9.0);
            float f = 0.39 - 0.72 * max(0.0, uF * 1.45 - 0.45 * lag);
            if (q.y < f) { q.xz *= gooR(f) / gooR(q.y); q.y = f; }
            transformed = (uFromG * vec4(q, 1.0)).xyz; }`);
      };
      m.customProgramCacheKey = () => 'goo'; m.needsUpdate = true;
    });
  },
  // where bee i wants to be (in her own space), its pull and how big it's drawn; false: home in her hair
  hiveTarget(H, i, q, t, mood, v) {
    const a = q.ph + t * (2.6 + q.r * 1.4), n = this.BEES;
    if (mood === 'magnet') { const r = 0.66 + 0.24 * q.r, k = i % 3 - 1, b = q.ph + t * (5 + q.r * 1.5); v.set(Math.cos(b) * r, 0.62 + 0.34 * k * Math.sin(b + 0.7) + 0.12 * k, Math.sin(b) * r); return 60; }
    if (mood === 'fire') { v.set((q.r - 0.5) * 1.4, 0.5 + 0.3 * Math.sin(q.ph), 3.4); return 46; }
    if (mood === 'joy') { const b = i / n * Math.PI * 2 + t * 3.4; v.set(Math.cos(b) * 0.4, 1.42 + 0.06 * Math.sin(t * 8 + i * 1.8), Math.sin(b) * 0.4); return 70; }
    if (mood === 'hit') { v.set(Math.cos(q.ph) * 1.15 + 0.2 * Math.sin(t * 21 + i), 0.9 + 0.5 * Math.sin(q.ph * 1.7) + 0.2 * Math.sin(t * 25 + i * 2), Math.sin(q.ph) * 0.9); return 55; }
    if (mood === 'dizzy' && i < 5) { const b = i / 5 * Math.PI * 2 + t * 4.2; v.set(Math.cos(b) * 0.36, 1.16 + 0.05 * Math.sin(b * 2 + t), Math.sin(b) * 0.36); return 70; }
    if (mood === 'boost' && i < 6) { v.set(0.45 * Math.sin(q.ph) + 0.08 * Math.sin(t * 9 + i), 0.75 + 0.2 * Math.cos(q.ph), -0.75 - 0.35 * q.r); return 50; }
    if (mood === 'out' && i < 3) { v.set(Math.cos(a * 0.6 + i * 2.1) * 0.5, 1.3 + 0.08 * Math.sin(t * 2 + i), Math.sin(a * 0.6 + i * 2.1) * 0.4); return 18; }
    if (mood === 'calm' && i < 2) { v.set(Math.cos(a * 0.5) * (0.46 + 0.14 * Math.sin(t * 0.7 + i)), 0.95 + 0.22 * Math.sin(t * 1.1 + i * 2.6), Math.sin(a * 0.5) * 0.4 + 0.05); return 22; }
    return 0;
  },
  flyBees(H, t, dt, size, aim, jolt) { // each bee toward what aim(i, bee, v) says; 0: home (v), where it goes in
    const S = H.S; S.uT.value = t; let any = false;
    S.b.forEach((q, i) => {
      const k = aim(i, q, H.v), home = !k, pull = k || 40, want = home ? (q.p.distanceTo(H.v) < size * 2.4 ? 0 : 1) : 1;
      if (q.s < 0.02 && !home) { q.p.copy(H.w); q.v.set(Math.sin(q.ph) * 1.2, 0.8, Math.cos(q.ph) * 1.2).multiplyScalar(size * 14); }
      q.s += (want - q.s) * Math.min(1, dt * (home ? 9 : 12));
      if (q.s < 0.02 && home) { q.s = 0; q.p.copy(H.v); q.v.set(0, 0, 0); }
      else {
        any = true; const j = jolt * size;
        for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r), c = Math.max(0, 1 - 1.5 * Math.sqrt(pull) * s); q.v.x = (q.v.x + ((H.v.x - q.p.x) * pull + j * Math.sin(t * 7.3 + q.ph * 3)) * s) * c; q.v.y = (q.v.y + ((H.v.y - q.p.y) * pull + j * Math.sin(t * 9.1 + q.ph * 5)) * s) * c; q.v.z = (q.v.z + ((H.v.z - q.p.z) * pull + j * Math.sin(t * 6.1 + q.ph * 7)) * s) * c; q.p.addScaledVector(q.v, s); }
        const sp = Math.hypot(q.v.x, q.v.z); if (sp > size * 1.5) q.yaw += clamp(angDiff(Math.atan2(q.v.x, q.v.z), q.yaw), -9 * dt, 9 * dt);
      }
      H.e.set(-0.25 - clamp(q.v.y / (size * 40), -0.4, 0.4), q.yaw, 0, 'YXZ'); S.im.setMatrixAt(i, H.m4.compose(q.p, H.dq.setFromEuler(H.e), H.one.setScalar(Math.max(1e-4, size * q.s))));
    });
    S.im.visible = any; if (any) S.im.instanceMatrix.needsUpdate = true;
  },
  updateHive(fx, t, off, p) {
    const H = fx.hive, dt = H.t == null ? 0 : clamp(t - H.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    H.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), magnet = !!(p && p.magnet > 0), still = off || cold, play = !!(p && p.u != null);
    if (H.mag && !magnet && !off) H.fire = 0.55;
    H.mag = magnet; H.fire = Math.max(0, H.fire - dt);
    H.glow += ((off ? 0.1 : cold ? 0.4 : joy > 0 || magnet ? 1.9 + 0.5 * Math.sin(t * 8) : 1 + 0.2 * Math.sin(t * 1.8)) - H.glow) * ease(6);
    for (const q of H.mats) q.m.emissiveIntensity = q.e * H.glow;
    H.daisies.forEach((g, k) => { const a = still ? 0 : boost ? 0.12 : 0.06; g.o.quaternion.copy(g.q).multiply(H.dq.setFromEuler(H.e.set(off ? 0.75 : (boost && !still ? -0.3 : 0) + a * Math.sin(t * 1.9 + k * 1.3), 0, a * 1.4 * Math.sin(t * 1.4 + k * 2.1) + (joy > 0 ? 0.25 * Math.sin(t * 9 + k) : 0), 'XYZ'))); });
    if (!H.root) { // the sled's own bees, pottering round their hives
      if (!play) { H.S.im.visible = false; return; }
      const at = H.hives.map(o => H.node.worldToLocal(o.getWorldPosition(new THREE.Vector3())));
      this.flyBees(H, t, dt, 0.026, (i, q, v) => { const h = at[i % at.length]; H.w.copy(h); v.copy(h); if (off || (cold && i > 1)) return 0; const f = magnet || joy > 0 ? 2.6 : 1, a = q.ph + t * (0.9 + q.r) * f; v.x += Math.cos(a) * 0.17; v.y += 0.12 + 0.09 * Math.sin(a * 1.7 + i); v.z += 0.09 + Math.sin(a) * 0.12; return 26 * f; }, cold ? 0 : 60);
      return;
    }
    const spring = (a, k, x, y, st, dm) => { const q = a[k]; for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r), d = Math.max(0, 1 - dm * s); q.vx = (q.vx + (x - q.x) * st * s) * d; q.x += q.vx * s; q.vy = (q.vy + (y - q.y) * st * s) * d; q.y += q.vy * s; } return q; };
    // how fast she's sliding, along her own left and right, and how fast her head's turning: what the loose bits feel
    const at = H.root.getWorldPosition(H.v), e = H.root.matrixWorld.elements, l = Math.hypot(e[0], e[1], e[2]) || 1;
    if (H.at && dt > 0) { const v = ((at.x - H.at.x) * e[0] + (at.y - H.at.y) * e[1] + (at.z - H.at.z) * e[2]) / l / dt; H.slide += ((Math.abs(v) > 3000 ? 0 : v) - H.slide) * ease(14); const w = (H.head.rotation.y - H.headY) / dt; H.turn += (clamp(w, -8, 8) - H.turn) * ease(12); }
    H.at = (H.at || new THREE.Vector3()).copy(at); H.headY = H.head.rotation.y;
    const drag = clamp(H.slide * 0.0016, -0.4, 0.4);
    // the wings: folded back, breathing; a burst of buzzing now and then, all the time while she's busy
    const spell = Math.sin(t * 0.9) + Math.sin(t * 2.3 + 1) > 1.25, want = still ? 0 : boost || magnet || joy > 0 || H.fire > 0 ? 1 : ouch > 0.1 ? 0.8 : stun ? 0.25 : spell ? 0.6 : 0;
    H.buzz += (want - H.buzz) * ease(10); H.ph += dt * (cold ? 0 : 6 + 62 * H.buzz);
    H.wings.forEach((g, k) => { const s = k % 2 ? 1 : -1, h = k > 1 ? 1 : 0, rest = off ? 1.0 : 0.5 - 0.42 * H.buzz + (still ? 0 : 0.05 * Math.sin(t * 1.6 - h * 0.7)); g.rotation.set(0, s * (rest + (still ? 0 : 0.6 * H.buzz * Math.sin(H.ph - h * 0.8))), s * (off ? -0.45 : 0.16 * H.buzz * Math.cos(H.ph - h * 0.8)) * (h ? 0.7 : 1)); });
    // the tail and feelers, link after link
    H.tail.forEach((g, k) => { const j = (k + 1) / 5, w = joy > 0 ? 0.24 * Math.sin(t * 12 - k * 0.8) : magnet ? 0.06 * Math.sin(t * 9 - k) : still ? 0 : 0.035 * Math.sin(t * 1.7 - k * 0.6), q = spring(H.tailA, k, off ? -0.13 : boost ? 0.1 * j : 0.05 * Math.sin(t * 2.1 - k * 0.7) * (still ? 0 : 1) + (ouch > 0.2 ? 0.14 : 0), w + drag * j * 0.75, 210 - 28 * k, 13); g.o.quaternion.copy(g.q).multiply(H.dq.setFromEuler(H.e.set(q.x, q.y, 0, 'XYZ'))); });
    H.feel.forEach((g, n) => { const f = n < 3 ? 0 : 1, k = n % 3, s = f ? 1 : -1, tw = still ? 0 : 0.05 * Math.sin(t * 2.2 + f * 1.9 - k * 0.8) + (Math.sin(t * 1.3 + f * 2.4) > 0.93 ? 0.12 * Math.sin(t * 30) : 0), q = spring(H.feelA[f], k, off ? 0.5 : (boost ? -0.28 : 0) + (ouch > 0.2 ? -0.3 : 0) + (joy > 0 ? 0.14 * Math.sin(t * 11 - k) : 0) + tw, (off ? -s * 0.2 : magnet ? s * (0.2 + 0.05 * Math.sin(t * 38 + k)) : stun ? 0.2 * Math.sin(t * 6 + f * 2 - k) : 0) + drag * 0.8 + clamp(H.turn * 0.06, -0.3, 0.3) + tw * 0.6, 190 - 45 * k, 9); g.o.quaternion.copy(g.q).multiply(H.dq.setFromEuler(H.e.set(q.x, 0, q.y, 'XYZ'))); });
    H.tilt += ((joy > 0 ? 0.13 * Math.sin(t * 6) : 0) - H.tilt) * ease(12);
    // the dipper: waved high when she scores, stirring the air while a magnet's on, swung forward as she fires
    let up = still ? 0 : 0.05 * Math.sin(t * 1.5), sw = 0;
    if (boost) up = -0.2; if (magnet) { up = 0.5 + 0.2 * Math.sin(t * 6); sw = 0.22 * Math.cos(t * 6); } if (joy > 0) { up = 0.95 + 0.12 * Math.sin(t * 12); sw = 0.25 * Math.sin(t * 6); } if (H.fire > 0) up = H.fire > 0.42 ? 1.15 : -0.1; if (ouch > 0.3) up = 0.35; if (stun) { up = 0.1 * Math.sin(t * 6); sw = 0.12 * Math.sin(t * 5); } if (off) up = -0.35;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); H.armW = (H.armW + (up - H.armX) * (off ? 60 : 190) * s) * Math.max(0, 1 - 16 * s); H.armX += H.armW * s; }
    H.armZ += (sw - H.armZ) * ease(9); H.arm.rotation.set(-1.15 * H.armX, 0, -0.18 * Math.max(0, H.armX) + H.armZ); H.dip.rotation.x = 0.35 * Math.max(0, H.armX); H.dip.rotation.z = -0.4 * H.armZ;
    if (H.drop) { // a drop of honey swells, hangs, falls
      H.dripT = still ? 0 : (H.dripT + dt * (joy > 0 || magnet ? 1.8 : 1)) % 3.4; const a = H.dripT, f = Math.max(0, a - 2.3), g = clamp(a / 1.9, 0, 1), k = f > 0 ? clamp(1 - (f - 0.32) / 0.12, 0, 1) : g * g * (3 - 2 * g);
      H.drop.o.position.copy(H.drop.p); H.drop.o.position.y -= 0.014 * k * (f > 0 ? 1 : g) + 4.2 * f * f; H.drop.o.scale.set(Math.max(0.01, k), Math.max(0.01, k * (1 + (f > 0 ? 0.25 : 0.2 * g))), Math.max(0.01, k)); H.drop.o.visible = k > 0.03;
    }
    // the bee in her hair, looking out; the crown hops when she's hit
    if (t > H.peekT + 1.8) H.peekT = t + 3 + Math.random() * 4;
    const pk = off || cold ? 0 : ouch > 0 || joy > 0 ? 1 : t > H.peekT ? Math.min(1, (t - H.peekT) * 4, (H.peekT + 1.8 - t) * 4) : 0; H.out += (pk - H.out) * ease(12);
    if (H.peek) { H.v.copy(H.ay).applyQuaternion(H.peek.q); H.peek.o.position.copy(H.peek.p).addScaledVector(H.v, -0.045 + 0.075 * H.out); H.peek.o.quaternion.copy(H.peek.q).multiply(H.dq.setFromAxisAngle(H.ay, 0.3 * H.out * Math.sin(t * 5))); }
    const hurt = ouch > 0.1; if (hurt && !H.hurt) H.hopV = 1.25; H.hurt = hurt; if (joy > 0 && H.hop <= 0 && Math.sin(t * 6) > 0.95) H.hopV = 0.5;
    H.hopV -= 7 * dt; H.hop = Math.max(0, H.hop + H.hopV * dt); if (H.hop <= 0) H.hopV = Math.max(0, H.hopV);
    H.crown.o.position.y = H.crown.p.y + H.hop; H.crown.o.rotation.set(0, H.hop * 2, off ? 0.16 : 1.3 * H.hop);
    // knocked out: honey pours down over her hair
    H.gone = off ? H.gone + dt : 0;
    if (H.goo) { const k = clamp((H.gone - 0.4) / 2.2, 0, 1); H.goo.visible = k > 0; H.goo.userData.uF.value = 1 - (1 - k) * (1 - k); }
    // the bees
    if (!play) { H.S.im.visible = false; return; }
    const mood = off ? 'out' : cold ? 'cold' : H.fire > 0 ? 'fire' : ouch > 0.1 ? 'hit' : stun ? 'dizzy' : joy > 0 ? 'joy' : magnet ? 'magnet' : boost ? 'boost' : 'calm';
    H.w.set(0, 1.0, 0.2); this.flyBees(H, t, dt, 0.043, (i, q, v) => { const k = this.hiveTarget(H, i, q, t, mood, v); if (!k) v.copy(H.w); return k; }, 90);
  },

  // Patch's Pharaoh Fixit skin (skin_patch_pharaoh.py) and the Sun Barge. The loose ends of his bandages are real cloth
  // (clothStrip), hung on the markers Fx_wrap_<k>: they trail as he slides, stream out when he boosts, float while his Duct Tape
  // holds, and whirl round him, longer, as he puts it on (his siren, the red sun on his headdress, is sirenFx's). The scarab on
  // his chest ('Part_Scarab') stirs now and then; when he scores it flies circles over him and his crook goes up
  // ('Part_CrookArm'). Hit, sand puffs out of him. Knocked out he comes unwound: a puff, the strips let go, his head drops onto a
  // heap of bandages ('Part_Pile') and the scarab keeps watch. The pyramids' tips float ('Part_Cap_<k>').
  linenMap() {
    if (this.linenTex) return this.linenTex;
    const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#fffaf0'; g.fillRect(0, 0, 64, 256);
    for (let y = 0; y < 256; y += 3) { g.fillStyle = `rgba(120,105,85,${0.08 + 0.1 * ((y * 7) % 5) / 5})`; g.fillRect(0, y, 64, 1); }
    for (let x = 0; x < 64; x += 3) { g.fillStyle = `rgba(120,105,85,${0.07 + 0.1 * ((x * 5) % 7) / 7})`; g.fillRect(x, 0, 1, 256); }
    g.fillStyle = 'rgba(110,95,80,0.35)'; g.fillRect(2, 0, 1.5, 256); g.fillRect(60, 0, 1.5, 256); // (its hems)
    for (let x = 0; x < 64; x += 2) { const h = 6 + ((x * 37) % 23); g.clearRect(x, 0, (x * 11) % 3 ? 1.2 : 2, h); } // (the end, frayed)
    this.linenTex = new THREE.CanvasTexture(c); this.sharedMaps.add(this.linenTex);
    return this.linenTex;
  },
  // A strip of cloth hanging from a marker: a chain of points in the world, each with its own speed (Verlet), pulled by its
  // weight, dragged along by the air and kept at their distances; drawn as a ribbon that carries its own twist. o: len, w (in the
  // model's units), drop: how much of its weight it keeps, seed, satin: a ribbon of this colour instead of linen. cloth.step moves it; cloth.draw lays the ribbon through it.
  clothStrip(parent, at, o) {
    const N = 10, geo = new THREE.BufferGeometry(), uv = [], ix = [];
    for (let i = 0; i < N * 2 - 1; i++) uv.push(0, i / (N * 2 - 2), 1, i / (N * 2 - 2)); // (the frayed end's at the bottom)
    for (let i = 0; i < N * 2 - 2; i++) { const a = i * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N * 2 - 1) * 6), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((N * 2 - 1) * 6), 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(ix);
    const m = new THREE.MeshStandardMaterial(o.satin ? { color: o.satin, emissive: o.satin, emissiveIntensity: 0.18, roughness: 0.45, metalness: 0.05, side: THREE.DoubleSide } : { map: this.linenMap(), color: '#dfc08a', emissive: '#33291a', roughness: 0.9, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.4 });
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'FxCloth'; mesh.frustumCulled = false; mesh.castShadow = false; mesh.visible = false; parent.add(mesh);
    return { N, at, o, mesh, p: Array.from({ length: N }, () => new THREE.Vector3()), q: Array.from({ length: N }, () => new THREE.Vector3()), live: false, free: false, long: 1, a: new THREE.Vector3() };
  },
  // f: { dt, t, k (a model unit in the world), wind (world, units a second), drop, swirl, up, axis (world point he turns round), solids, floor }
  clothStep(c, f) {
    const { N, p, q, o } = c, k = f.k, a = c.at.getWorldPosition(c.a), want = o.len * k / (N - 1);
    if (!c.live || a.distanceTo(p[0]) > 3 * k && !c.free) { c.live = true; for (let i = 0; i < N; i++) { p[i].copy(a); p[i].y -= want * i; p[i].addScaledVector(f.wind, 0.01 * i); q[i].copy(p[i]); } }
    const a0x = p[0].x, a0y = p[0].y, a0z = p[0].z, n = Math.max(1, Math.ceil(f.dt / 0.0085)), h = f.dt / n, seg = want * c.long;
    for (let s = 1; s <= n && h > 0; s++) {
      const u = s / n, tt = f.t - f.dt + h * s;
      for (let i = c.free ? 0 : 1; i < N; i++) {
        const P = p[i], Q = q[i], vx = (P.x - Q.x) / h, vy = (P.y - Q.y) / h, vz = (P.z - Q.z) / h, e = i / (N - 1);
        const gx = Math.sin(tt * 3.1 + o.seed + i * 0.7) + 0.6 * Math.sin(tt * 7.3 + o.seed * 2 - i * 1.1), gy = Math.sin(tt * 4.3 + o.seed * 3 - i * 0.9), gust = 0.16 * k * (0.5 + f.wind.length() / (1.4 * k));
        let wx = f.wind.x + gx * gust, wy = f.wind.y + gy * gust * 0.7, wz = f.wind.z + gx * gust * 0.4;
        if (f.swirl) { const dx = P.x - f.axis.x, dz = P.z - f.axis.z, r = Math.hypot(dx, dz) || 1, R = (0.5 + 0.06 * Math.sin(o.seed * 5)) * k; wx += (-dz / r) * f.swirl - dx / r * (r - R) * 16; wz += (dx / r) * f.swirl - dz / r * (r - R) * 16; wy += (f.axis.y + (0.34 * Math.sin(o.seed * 2.4 + tt * 1.6)) * k - P.y) * 5; }
        const dr = 3.4 + 2.2 * e, ax = (wx - vx) * dr, ay = (wy - vy) * dr - 7.5 * k * f.drop * (o.drop || 1) + f.up * k, az = (wz - vz) * dr;
        Q.copy(P); P.x += (vx + ax * h) * h; P.y += (vy + ay * h) * h; P.z += (vz + az * h) * h;
      }
      if (!c.free) { p[0].set(a0x + (a.x - a0x) * u, a0y + (a.y - a0y) * u, a0z + (a.z - a0z) * u); q[0].copy(p[0]); }
      for (let it = 0; it < 7; it++) {
        for (let i = 1; i < N; i++) { const A = p[i - 1], B = p[i], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, d = Math.hypot(dx, dy, dz) || 1e-6, g = (d - seg) / d, wa = i === 1 && !c.free ? 0 : 0.5, wb = 1 - wa; A.x += dx * g * wa; A.y += dy * g * wa; A.z += dz * g * wa; B.x -= dx * g * wb; B.y -= dy * g * wb; B.z -= dz * g * wb; }
        for (let i = 2; i < N; i++) { const A = p[i - 2], B = p[i], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, d = Math.hypot(dx, dy, dz) || 1e-6, m = seg * 1.35; if (d < m) { const g = (d - m) / d * 0.12; B.x -= dx * g; B.y -= dy * g; B.z -= dz * g; if (i > 2 || c.free) { A.x += dx * g; A.y += dy * g; A.z += dz * g; } } } // (it won't fold sharply)
      }
      for (let i = 1; i < N; i++) { // (kept outside him and above the deck)
        const P = p[i];
        for (const b of f.solids) { const dx = (P.x - b.x) / b.r, dy = (P.y - b.y) / b.h, dz = (P.z - b.z) / b.r, d = dx * dx + dy * dy + dz * dz; if (d < 1) { const g = 1 / Math.sqrt(d + 1e-6); P.set(b.x + dx * g * b.r, b.y + dy * g * b.h, b.z + dz * g * b.r); } }
        if (f.inv && s === n) { // (his seat's back: over it or behind it, not through it)
          const v = this._cv || (this._cv = new THREE.Vector3()); v.copy(P).applyMatrix4(f.inv);
          if (v.y < 0.215 && v.z < -0.1 && v.z > -0.29 && Math.abs(v.x) < 0.31) { if (v.z < -0.2 && v.y < 0.17) v.z = -0.29; else v.y = 0.215; P.copy(v.applyMatrix4(f.mat)); }
        }
        if (P.y < f.floor) { P.y = f.floor; q[i].x += (P.x - q[i].x) * 0.2; q[i].z += (P.z - q[i].z) * 0.2; q[i].y = P.y; }
      }
    }
  },
  clothDraw(c, inv, k, side, t) {
    const { N, p, o, mesh } = c, pos = mesh.geometry.attributes.position, nor = mesh.geometry.attributes.normal, M = this._cloth || (this._cloth = { W: new THREE.Vector3(), T: new THREE.Vector3(), n: new THREE.Vector3(), x: new THREE.Vector3(), a: new THREE.Vector3(), nm: new THREE.Matrix3() }), { W, T, n, x, a } = M, L = N * 2 - 1;
    M.nm.setFromMatrix4(inv); W.copy(side);
    for (let j = 0; j < L; j++) {
      const f = j / 2, i = Math.min(N - 2, Math.floor(f)), u = f - i, P0 = p[Math.max(0, i - 1)], P1 = p[i], P2 = p[i + 1], P3 = p[Math.min(N - 1, i + 2)];
      const cr = (e0, e1, e2, e3) => 0.5 * (2 * e1 + (e2 - e0) * u + (2 * e0 - 5 * e1 + 4 * e2 - e3) * u * u + (3 * e1 - e0 - 3 * e2 + e3) * u * u * u);
      x.set(cr(P0.x, P1.x, P2.x, P3.x), cr(P0.y, P1.y, P2.y, P3.y), cr(P0.z, P1.z, P2.z, P3.z)); T.subVectors(P2, P1); if (T.lengthSq() < 1e-8) T.set(0, -1, 0); T.normalize();
      W.addScaledVector(T, -W.dot(T)); if (W.lengthSq() < 1e-6) W.set(1, 0, 0).addScaledVector(T, -T.x); W.normalize();
      const e = j / (L - 1), tw = e * (0.9 * Math.sin(t * 1.7 + o.seed) + 0.5 * Math.sin(t * 2.9 + o.seed * 2 + e * 3)); n.crossVectors(T, W); a.copy(W).multiplyScalar(Math.cos(tw)).addScaledVector(n, Math.sin(tw)); n.crossVectors(T, a).normalize();
      const hw = o.w * k * 0.5 * (1 - 0.12 * e), px = x.x, py = x.y, pz = x.z; n.applyMatrix3(M.nm).normalize();
      for (const s of [-1, 1]) { x.set(px + a.x * hw * s, py + a.y * hw * s, pz + a.z * hw * s).applyMatrix4(inv); const v = j * 2 + (s > 0 ? 1 : 0); pos.setXYZ(v, x.x, x.y, x.z); nor.setXYZ(v, n.x, n.y, n.z); }
    }
    pos.needsUpdate = nor.needsUpdate = true; mesh.visible = true;
  },
  mummyFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean), base = o => o && { o, q: o.quaternion.clone(), p: o.position.clone(), s: o.scale.x };
    const caps = list('Part_Cap_', 2), arm = get('Part_CrookArm');
    if (!caps.length && !arm) return null;
    const root = arm ? arm.parent : null, pile = get('Part_Pile'), scarab = get('Part_Scarab'), head = root && get('Head'), wraps = root ? list('Fx_wrap_', 6) : list('Fx_rag_', 2), mats = [];
    node.traverse(o => { if (!o.isMesh) return; const m = o.material; if (/^(Scarab|PhGlow|PhCap)$/.test(m.name) && !mats.some(e => e.m === m)) mats.push({ m, e: m.emissiveIntensity }); if (m.name === 'BeeWing') { m.transparent = true; m.opacity = 0.55; m.depthWrite = false; m.side = THREE.DoubleSide; } });
    if (pile) { pile.visible = false; pile.position.y += 0.085; }
    const Y = { node, root, caps: caps.map(base), arm, crook: get('Part_Crook'), pile, head, h0: head ? head.position.y : 0, body: root ? root.children.filter(o => o !== pile && o !== scarab && o !== head) : [], scarab: base(scarab), cases: list('Part_Case_', 2).map(base), wings: list('Part_ScWing_', 2).map(base), mats,
      e: new THREE.Euler(), dq: new THREE.Quaternion(), m4: new THREE.Matrix4(), v: new THREE.Vector3(), w: new THREE.Vector3(), X: new THREE.Vector3(), wind: new THREE.Vector3(), side: new THREE.Vector3(), inv: new THREE.Matrix4(), up: 0, upW: 0, sw: 0, fly: 0, sp: new THREE.Vector3(), sv: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), stir: 4, blow: 0.4, fixN: 0, burst: 0, spin: 0, rise: 0, joy: 0, hurt: false, gone: 0, away: false, drop: 0, dropV: 0, t: null };
    const S = root ? [[0.66, 0.066], [0.52, 0.06], [0.56, 0.062], [0.48, 0.058], [0.36, 0.05], [0.32, 0.048]] : [[0.36, 0.044], [0.36, 0.044]];
    Y.strips = wraps.map((o, k) => this.clothStrip(root || node, o, { len: S[k][0], w: S[k][1], seed: k * 1.9 + (root ? 0 : 7) }));
    if (root) { // sand, puffing out of him
      const n = 150, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      Y.sand = Array.from({ length: n }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1, o: 1 }));
      const im = Y.puff = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: { value: 1 } }, // (a: size, how solid; big faint wisps of dust and small solid grains)
        vertexShader: 'attribute vec2 a; uniform float uS; varying float vA; void main() { vA = a.y; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = a.x * uS * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / -m.z; }',
        fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float k = smoothstep(1.0, 0.15, d) * vA; if (k < 0.01) discard; gl_FragColor = vec4(0.95, 0.83, 0.6, k); }' }));
      im.name = 'FxSand'; im.visible = false; im.frustumCulled = false; root.add(im);
    }
    return Y;
  },
  mummySand(Y, n, y, r, up) {
    n *= 3; for (const q of Y.sand) { if (n <= 0) break; if (q.life > 0) continue; n--; const wisp = n % 3 === 0; const a = Math.random() * 6.283, h = Math.random(); q.p.set(Math.cos(a) * r * 0.7, y + (h - 0.5) * r, Math.sin(a) * r * 0.6); q.v.set(Math.cos(a) * (0.5 + h) * r * 2.6, up * (0.3 + Math.random()), Math.sin(a) * (0.5 + h) * r * 2.6); q.life = q.max = (wisp ? 0.7 : 0.45) + 0.45 * Math.random(); q.s = wisp ? 0.1 + 0.11 * Math.random() : 0.012 + 0.016 * Math.random(); q.o = wisp ? 0.17 : 0.95; if (!wisp) q.v.multiplyScalar(1.5); }
  },
  updateMummy(fx, t, off, p) {
    const Y = fx.mummy, dt = Y.t == null ? 0 : clamp(t - Y.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    Y.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), still = off || cold, play = !!(p && p.u != null), taped = !!(p && p.tape) && !off, n = (p && p.fixN) || 0;
    if (n !== Y.fixN) { Y.fixN = n; Y.burst = n && play ? 2.6 : 0; }
    Y.burst = off ? 0 : Math.max(0, Y.burst - dt); const fix = Y.burst > 0;
    for (const q of Y.mats) q.m.emissiveIntensity = q.e * (off ? 0.1 : cold ? 0.4 : fix || joy > 0 ? 2 + 0.7 * Math.sin(t * 14) : taped ? 1.6 + 0.4 * Math.sin(t * 4) : 1 + 0.25 * Math.sin(t * 1.9));
    // the pyramids' tips: turning in the air, up and spinning for the big moments, down with a bump when he's out
    Y.rise += ((off ? -0.034 : fix ? 0.085 : joy > 0 ? 0.06 : taped ? 0.03 : 0) - Y.rise) * ease(off ? 9 : 5); Y.spin += dt * (off ? 0 : cold ? 0.15 : fix ? 9 : joy > 0 ? 7 : boost ? 4 : 0.7);
    Y.caps.forEach((g, k) => { g.o.position.copy(g.p); g.o.position.y += Y.rise + (still ? 0 : 0.008 * Math.sin(t * 1.8 + k * 2)); g.o.quaternion.copy(g.q).multiply(Y.dq.setFromEuler(Y.e.set(off ? 0.2 : 0, (k ? -1 : 1) * Y.spin, off ? (k ? -0.16 : 0.16) : 0))); });
    // the wind he feels: a breeze from ahead, more when he boosts
    const from = Y.root || Y.node, W = from.matrixWorld.elements, k = Math.hypot(W[0], W[1], W[2]) || 1;
    Y.blow += ((off ? 0.05 : cold ? 0.05 : boost ? 3.4 : joy > 0 ? 0.9 : 0.55 + 0.25 * Math.sin(t * 0.8)) - Y.blow) * ease(5);
    Y.wind.set(-W[8], -W[9], -W[10]).multiplyScalar(Y.blow); if (joy > 0) Y.wind.y += 1.1 * k; Y.side.set(W[0], W[1], W[2]).normalize();
    Y.inv.copy(from.matrixWorld).invert();
    const at = (x, y, z) => Y.v.set(x, y, z).applyMatrix4(from.matrixWorld), F = { dt, t, k, wind: Y.wind, drop: fix ? 0.05 : 1, swirl: fix ? 6.5 * k * Math.min(1, Y.burst * 1.5) : 0, up: taped && !fix ? 6.2 : 0, axis: Y.w, solids: [], floor: 0 };
    Y.w.copy(at(0, 0.4, 0));
    if (Y.root) { const s = (x, y, z, r, h) => { const q = at(x, y, z); return { x: q.x, y: q.y, z: q.z, r: r * k, h: h * k }; }; F.solids = Y.away ? [s(0, 0.14, 0, 0.235, 0.17)] : [s(0, 0.24, 0, 0.235, 0.3), s(0, 0.72, 0, 0.225, 0.2), s(0, 0.27, -0.19, 0.1, 0.13)]; F.floor = at(0, Y.away ? 0.225 : 0.11, 0).y; F.inv = Y.inv; F.mat = from.matrixWorld; } else F.floor = at(0, 0.06, 0).y;
    for (const c of Y.strips) { const l = fix ? 2.7 : 1; c.long += (l - c.long) * ease(l > c.long ? 5 : 2.5); c.free = Y.away; this.clothStep(c, F); this.clothDraw(c, Y.inv, k, Y.side, t); }
    if (!Y.root) return;
    // the crook: tapped along, raised when he scores, held up while he works his Duct Tape
    let up = still ? 0 : 0.05 * Math.sin(t * 1.6), sw = 0;
    if (boost) up = 0.3; if (taped) up = 0.12 + 0.03 * Math.sin(t * 2); if (joy > 0) { up = 0.92 + 0.16 * Math.sin(t * 9); sw = 0.12 * Math.sin(t * 4.5); } if (fix) { up = 1.05; sw = 0.2 * Math.sin(t * 7); } if (ouch > 0.3) up = 0.35; if (stun) { up = 0.12 * Math.sin(t * 7); sw = 0.1 * Math.sin(t * 5); } if (off) up = -0.3;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); Y.upW = (Y.upW + (up - Y.up) * 170 * s) * Math.max(0, 1 - 15 * s); Y.up += Y.upW * s; }
    Y.sw += (sw - Y.sw) * ease(9); Y.arm.rotation.set(-1.0 * Y.up, 0, -0.2 * Math.max(0, Y.up) + Y.sw); Y.crook.rotation.set(0.45 * Math.max(0, Y.up), 0, 0.1 * Math.max(0, Y.up) - 0.5 * Y.sw);
    // sand
    const hurt = ouch > 0.1; if (play && hurt && !Y.hurt) this.mummySand(Y, 18, 0.35, 0.34, 0.9); Y.hurt = hurt;
    if (play && joy > Y.joy + 0.2) this.mummySand(Y, 8, 0.12, 0.3, 0.7); Y.joy = joy;
    // knocked out: he comes unwound
    Y.gone = off ? Y.gone + dt : 0; const away = Y.gone > 0.7;
    if (away !== Y.away) { Y.away = away; for (const o of Y.body) o.visible = !away; Y.pile.visible = away; for (const c of Y.strips) if (!away) c.live = false; if (play) this.mummySand(Y, 40, 0.3, 0.36, 1); if (!away) Y.drop = Y.dropV = 0; }
    if (away) { Y.dropV += 5.5 * dt; Y.drop += Y.dropV * dt; const lim = 0.25; if (Y.drop > lim) { Y.drop = lim; Y.dropV = Y.dropV > 0.35 ? -0.36 * Y.dropV : 0; } }
    Y.head.position.y = Y.h0 - Y.drop;
    // the scarab: a stir now and then; up and round when he scores; round the heap once he's down
    const C = Y.scarab, want = joy > 0 || away ? 1 : 0; Y.fly += clamp(want - Y.fly, -dt * 1.4, dt * 3);
    if (Y.stir < t - 1.1) Y.stir = t + 4 + Math.random() * 5; const st = still ? 0 : t > Y.stir ? Math.sin(Math.min(1, (t - Y.stir) / 1.1) * Math.PI) : 0;
    if (Y.fly > 0 || Y.sv.lengthSq() > 1e-6) {
      if (Y.fly <= 0.02 && want === 0 && Y.sp.distanceTo(C.p) < 0.02) { Y.sp.copy(C.p); Y.sv.set(0, 0, 0); }
      else {
        const a = t * (away ? 1.3 : 3.1), R = away ? 0.36 : 0.44, T = Y.v; if (want) T.set(Math.sin(a) * R, away ? 0.86 + 0.05 * Math.sin(t * 2.2) : 1.12 + 0.07 * Math.sin(t * 5), Math.cos(a) * R); else T.copy(C.p).addScaledVector(Y.w.set(0, 0, 1), 0.25 * Math.min(1, Y.sp.distanceTo(C.p) * 1.5));
        for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); Y.X.subVectors(T, Y.sp).multiplyScalar(48 * s); Y.sv.add(Y.X).multiplyScalar(Math.max(0, 1 - 9 * s)); Y.sp.addScaledVector(Y.sv, s); }
        if (Math.hypot(Y.sv.x, Y.sv.z) > 0.15) Y.dir.lerp(Y.w.set(Y.sv.x, 0, Y.sv.z).normalize(), ease(8)).normalize();
      }
    } else Y.sp.copy(C.p);
    const f = Y.fly * Y.fly * (3 - 2 * Y.fly); C.o.position.copy(Y.sp);
    // (its own axes: y out of its back, -z to its nose)
    Y.w.set(0, 1, 0).addScaledVector(Y.dir, 0.35).normalize(); Y.v.copy(Y.dir).addScaledVector(Y.w, -Y.dir.dot(Y.w)).normalize().negate(); Y.X.crossVectors(Y.w, Y.v); Y.dq.setFromRotationMatrix(Y.m4.makeBasis(Y.X, Y.w, Y.v)); C.o.quaternion.copy(C.q).slerp(Y.dq, f); C.o.scale.setScalar(C.s * (1 + 0.45 * f));
    const open = Math.max(f, 0.55 * st), beat = f > 0.05 ? Math.sin(t * 74) : st > 0 ? 0.4 * Math.sin(t * 60) : 0;
    Y.cases.forEach((g, i) => { const s = i ? 1 : -1; g.o.quaternion.copy(g.q).multiply(Y.dq.setFromEuler(Y.e.set(0.35 * open, s * 1.0 * open, s * 0.55 * open, 'YXZ'))); });
    Y.wings.forEach((g, i) => { const s = i ? 1 : -1; g.o.visible = open > 0.08; g.o.quaternion.copy(g.q).multiply(Y.dq.setFromEuler(Y.e.set(0, -s * 1.15 * (1 - open), s * (0.15 + 0.6 * beat) * open, 'YXZ'))); g.o.scale.setScalar(0.45 + 0.75 * open); });
    let any = false;
    Y.sand.forEach((q, i) => { if (q.life > 0) { q.life -= dt; any = true; q.p.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.max(0, 1 - 3 * dt)); q.v.y -= 0.9 * dt; if (q.p.y < 0.1) { q.p.y = 0.1; q.v.y = 0; } } const u = Math.max(0, q.life / q.max), g = Y.puff.geometry.attributes; g.position.setXYZ(i, q.p.x, q.p.y, q.p.z); g.a.setXY(i, q.life > 0 ? q.s * (q.o < 0.5 ? 1 + 1.3 * (1 - u) : 1) : 0, q.life > 0 ? q.o * Math.min(1, u * 1.6) : 0); });
    Y.puff.visible = any; if (any) { const g = Y.puff.geometry.attributes; g.position.needsUpdate = g.a.needsUpdate = true; Y.puff.material.uniforms.uS.value = this.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2())).y * 0.5; }
  },

  // Spinner's General Crackjaw skin (skin_spinner_nutcracker.py) and the Toy Sleigh: a wind-up nutcracker. The key in his back
  // ('Part_Key') ticks round; loading a Curve Ball winds it fast and puts a walnut in his jaw ('Part_Nut', 'Part_Jaw'), and as the
  // ball goes the jaw snaps shut and the shell flies. He laughs with it when he scores, saluting with his candy-cane sabre
  // ('Part_SabreArm') in a flurry of snow. His hat ('Part_Hat') hops when he's hit; the plume ('Part_Plume_<k>') and beard sway
  // behind him, the ribbons of his bow are cloth (clothStrip). Knocked out, the key runs back, his jaw drops and snow settles on
  // him. On the sleigh the fairy lights ('TyBulb<k>') run round and the little trees ('Part_Tree_<k>') turn.
  FLAKES: 120,
  toyFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean), base = o => o && { o, q: o.quaternion.clone(), p: o.position.clone() };
    const jaw = get('Part_Jaw'), trees = list('Part_Tree_', 2);
    if (!jaw && !trees.length) return null;
    const bulbs = []; let star = null; node.traverse(o => { if (!o.isMesh) return; const m = /^TyBulb(\d)$/.exec(o.material.name); if (m) bulbs[+m[1]] = o.material; else if (o.material.name === 'TyStar') star = o.material; });
    const Q = { node, trees: trees.map(base), bulbs, star, spin: 0, spinV: 0.5, wob: 0, wobW: 0, run: 0, jaw, root: jaw ? get('Part_SabreArm').parent : null, e: new THREE.Euler(), dq: new THREE.Quaternion(), ay: new THREE.Vector3(0, 1, 0), m4: new THREE.Matrix4(), v: new THREE.Vector3(), one: new THREE.Vector3(), inv: new THREE.Matrix4(), side: new THREE.Vector3(), wind: new THREE.Vector3(), t: null, joy: 0, hurt: false, armed: false, nod: 0, tilt: 0 };
    if (!jaw) return Q;
    const head = get('Head'), nut = get('Part_Nut'), snow = get('Part_Snow'), cap = get('Part_SnowHat');
    nut.visible = snow.visible = cap.visible = false;
    Object.assign(Q, { head, nut: base(nut), snow, cap, key: base(get('Part_Key')), beard: get('Part_Beard'), arm: get('Part_SabreArm'), sabre: get('Part_Sabre'), hat: base(get('Part_Hat')), plume: list('Part_Plume_', 4).map(base), plumeA: Array.from({ length: 4 }, () => ({ x: 0, y: 0, vx: 0, vy: 0 })), beardA: { x: 0, y: 0, vx: 0, vy: 0 },
      keyV: 1.6, turn: 0, open: 0, openW: 0, clack: 3, bite: 0, up: 0, upW: 0, sw: 0, hop: 0, hopV: 0, slide: 0, at: null, headY: 0, yaw: 0, fall: 0, gone: 0, blow: 0.5 });
    Q.strips = list('Fx_wrap_', 2).map((o, k) => this.clothStrip(Q.root, o, { len: 0.34 + 0.05 * k, w: 0.058, seed: 2 + k * 2.3, satin: '#e8b13a' }));
    // snowflakes (a: size, how solid) and bits of walnut shell
    const n = this.FLAKES, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    Q.flakes = Array.from({ length: n }, (_, i) => ({ a: i * 2.399, r: 0.2 + 0.62 * Math.sqrt((i * 0.618) % 1), y: ((i * 0.7549) % 1) * 1.5, s: 0.0065 + 0.0085 * ((i * 0.38) % 1), f: 0.75 + 0.5 * ((i * 0.27) % 1), o: 0 }));
    const pts = Q.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: { value: 1 } }, vertexShader: 'attribute vec2 a; uniform float uS; varying float vA; void main() { vA = a.y; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = a.x * uS * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / -m.z; }',
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, k = smoothstep(1.0, 0.35, d) * vA; if (k < 0.02) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, k); }' }));
    pts.name = 'FxSnow'; pts.visible = false; pts.frustumCulled = false; Q.root.add(pts);
    const im = Q.shell = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#c98d52', emissive: '#3a2410', side: THREE.DoubleSide }), 14); im.name = 'FxShell'; im.visible = false; im.frustumCulled = false; im.castShadow = false; Q.root.add(im);
    Q.bits = Array.from({ length: 14 }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: 0, s: 1 }));
    return Q;
  },
  toyCrack(Q) { // the walnut goes: two half shells and crumbs
    this.fxAt = this.fxAt || new THREE.Vector3(); Q.root.worldToLocal(Q.nut.o.getWorldPosition(this.fxAt));
    Q.bits.forEach((b, i) => { const big = i < 4, a = i * 2.4; b.life = 0.7 + 0.35 * ((i * 0.37) % 1); b.p.copy(this.fxAt); b.p.z += 0.03; b.v.set(Math.sin(a) * (big ? 0.7 : 1), 0.5 + 0.8 * ((i * 0.61) % 1), 0.9 + 0.6 * Math.cos(a)); b.r.set(a, a * 2, 0); b.w = 9 + 8 * ((i * 0.43) % 1); b.s = big ? 0.036 : 0.009 + 0.008 * ((i * 0.7) % 1); });
  },
  updateToy(fx, t, off, p) {
    const Q = fx.toy, dt = Q.t == null ? 0 : clamp(t - Q.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    Q.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), armed = !!(p && p.armed) && !off, still = off || cold, play = !!(p && p.u != null), hurt = ouch > 0.1;
    const spring = (q, x, y, st, dm) => { for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r), d = Math.max(0, 1 - dm * s); q.vx = (q.vx + (x - q.x) * st * s) * d; q.x += q.vx * s; q.vy = (q.vy + (y - q.y) * st * s) * d; q.y += q.vy * s; } return q; };
    // the sleigh: lights running round, trees turning, rocking when he's hit
    Q.run += dt * (off ? 0 : cold ? 0.6 : armed ? 13 : joy > 0 ? 9 : boost ? 8 : 2.2);
    Q.bulbs.forEach((m, k) => { if (!m) return; const on = Math.floor(Q.run) % 4, f = off ? 0.04 : stun ? (Math.sin(t * 37 + k * 5) > 0.2 ? 2.2 : 0.2) : joy > 0 ? (Math.floor(Q.run) % 2 === k % 2 ? 3 : 0.5) : k === on || k === (on + 2) % 4 && !armed ? 2.4 : 0.55; m.emissiveIntensity += (f * (cold ? 0.5 : 1) - m.emissiveIntensity) * ease(16); });
    if (Q.star) Q.star.emissiveIntensity = off ? 0.05 : 1.1 + 0.35 * Math.sin(t * 2.3) + (joy > 0 || armed ? 0.8 : 0);
    Q.spinV += ((off ? 0 : cold ? 0.05 : joy > 0 ? 6.5 : armed ? 4 : boost ? 3 : 0.55) - Q.spinV) * ease(off ? 1.4 : 3); Q.spin += Q.spinV * dt;
    if (hurt && !Q.hurt) Q.wobW += 4.2;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); Q.wobW = (Q.wobW - Q.wob * 160 * s) * Math.max(0, 1 - 4 * s); Q.wob += Q.wobW * s; }
    Q.trees.forEach((g, k) => { const w = Q.wob * (k ? 1 : -1); g.o.quaternion.copy(g.q).premultiply(Q.dq.setFromEuler(Q.e.set(off ? 0.12 : boost && !still ? -0.12 : 0, 0, w + (off ? (k ? -0.2 : 0.2) : 0), 'XYZ'))).multiply(Q.dq.setFromAxisAngle(Q.ay, (k ? -1 : 1) * Q.spin)); });
    if (!Q.root) { Q.hurt = hurt; return; }
    // how he's sliding and turning his head: what the loose bits feel
    const W = Q.root.matrixWorld.elements, k = Math.hypot(W[0], W[1], W[2]) || 1, at = Q.root.getWorldPosition(Q.v);
    if (Q.at && dt > 0) { const v = ((at.x - Q.at.x) * W[0] + (at.y - Q.at.y) * W[1] + (at.z - Q.at.z) * W[2]) / k / dt; Q.slide += ((Math.abs(v) > 3000 ? 0 : v) - Q.slide) * ease(14); Q.yaw += (clamp((Q.head.rotation.y - Q.headY) / dt, -8, 8) - Q.yaw) * ease(12); }
    Q.at = (Q.at || new THREE.Vector3()).copy(at); Q.headY = Q.head.rotation.y; const drag = clamp(Q.slide * 0.0013, -0.35, 0.35);
    // armed: a walnut; fired: crack
    const crack = Q.armed && !armed && !off && !stun; if (crack && play) { this.toyCrack(Q); Q.openW = -14; Q.bite = 0.45; Q.wobW += 1.5; } Q.armed = armed; Q.bite = Math.max(0, Q.bite - dt);
    // the key: ticks round in little steps
    Q.gone = off ? Q.gone + dt : 0; const rv = off ? -26 * Math.max(0, 1 - Q.gone / 1.5) : cold ? 0.08 : armed ? 15 : joy > 0 ? 9 : stun ? -7 : 1.7; Q.keyV += (rv - Q.keyV) * ease(7); Q.turn += Q.keyV * dt;
    const st = Math.PI / 6, u = Q.turn / st, f0 = Math.floor(u), slow = Math.abs(Q.keyV) < 4, step = slow ? (f0 + Math.min(1, (u - f0) * 3.2)) * st : Q.turn; Q.key.o.quaternion.copy(Q.key.q).multiply(Q.dq.setFromAxisAngle(Q.ay, step));
    // the jaw, on a stiff spring
    if (t > Q.clack + 0.42) Q.clack = t + 3 + Math.random() * 5;
    let jw = 0; if (!still && t > Q.clack) jw = 0.13 * Math.abs(Math.sin((t - Q.clack) * 15)); if (armed) jw = 0.27 + 0.025 * Math.sin(t * 9); if (joy > 0) jw = 0.13 + 0.13 * Math.sin(t * 21); if (ouch > 0.3) jw = 0.3; if (stun) jw = 0.09 + 0.07 * Math.sin(t * 25); if (cold) jw = 0.03 + 0.03 * Math.sin(t * 52); if (Q.bite > 0) jw = 0; if (off) jw = 0.34;
    for (let r = dt; r > 1e-5; r -= 0.008) { const s = Math.min(0.008, r); Q.openW = (Q.openW + (jw - Q.open) * 900 * s) * Math.max(0, 1 - 34 * s); Q.open += Q.openW * s; if (Q.open < 0) { Q.open = 0; Q.openW = Math.abs(Q.openW) * 0.25; } }
    Q.jaw.rotation.x = Q.open; const bd = spring(Q.beardA, still ? 0 : (boost ? 0.2 : 0) + 0.03 * Math.sin(t * 1.9) + (joy > 0 ? 0.1 * Math.sin(t * 10) : 0), drag * 0.8 + clamp(Q.yaw * 0.05, -0.25, 0.25), 130, 8); Q.beard.rotation.set(-Q.open + clamp(bd.x, -0.12, 0.3), 0, clamp(bd.y, -0.3, 0.3));
    Q.nut.o.visible = armed; if (armed) { const g = Q.nutS = Math.min(1, (Q.nutS || 0) + dt * 7); Q.nut.o.scale.setScalar(1.18 * g * (2 - g)); Q.nut.o.position.copy(Q.nut.p); Q.nut.o.position.y -= 0.012; Q.nut.o.position.z += 0.062; Q.nut.o.rotation.z = 0.12 * Math.sin(t * 9); } else Q.nutS = 0;
    // the head: a tick with the key, thrown back laughing, a hard nod on the crack
    const nod = joy > 0 ? -0.1 + 0.05 * Math.sin(t * 21) : Q.bite > 0.25 ? 0.16 : armed ? -0.05 : 0; Q.nod += (nod - Q.nod) * ease(18); Q.tilt += ((still || joy > 0 || armed ? 0 : (f0 % 2 ? 0.035 : -0.035)) - Q.tilt) * ease(14);
    // the sabre: at his side, a salute when he scores, held ready with a walnut in, a cut as it cracks
    let up = still ? 0 : 0.03 * Math.sin(t * 1.7), sw = 0; if (boost) up = 0.55; if (armed) { up = 0.62 + 0.04 * Math.sin(t * 9); sw = -0.12; } if (joy > 0) { up = 0.85 + 0.2 * Math.sin(t * 10.5); sw = 0.1 * Math.sin(t * 5.2); } if (Q.bite > 0) up = -0.25; if (ouch > 0.3) up = 0.3; if (stun) { up = 0.12 * Math.sin(t * 8); sw = 0.1 * Math.sin(t * 6); } if (off) up = -0.32;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); Q.upW = (Q.upW + (up - Q.up) * (off ? 55 : 210) * s) * Math.max(0, 1 - (off ? 7 : 16) * s); Q.up += Q.upW * s; }
    Q.sw += (sw - Q.sw) * ease(10); Q.arm.rotation.set(-1.1 * Q.up, 0, -0.22 * Math.max(0, Q.up) + Q.sw); Q.sabre.rotation.x = 0.4 * Math.max(0, Q.up);
    // hat and plume
    if (hurt && !Q.hurt) Q.hopV = 1.35; Q.hurt = hurt; Q.hopV -= 7.5 * dt; Q.hop = Math.max(0, Q.hop + Q.hopV * dt); if (Q.hop <= 0) Q.hopV = Math.max(0, Q.hopV);
    Q.hat.o.position.y = Q.hat.p.y + Q.hop; Q.fall += ((off ? 1 : 0) - Q.fall) * ease(2.5); Q.hat.o.rotation.set(0.13 * Q.fall, Q.hop * 1.6, 0.9 * Q.hop + 0.1 * Q.fall);
    Q.plume.forEach((g, i) => { const j = (i + 1) / 4, q = spring(Q.plumeA[i], still ? (off ? 0.3 * j : 0) : (boost ? -0.3 * j : 0) + 0.05 * j * Math.sin(t * 2.4 - i * 0.7) + (joy > 0 ? 0.1 * Math.sin(t * 10.5 - i * 0.8) : 0) - Q.hopV * 0.05 * j, drag * 0.9 * j + clamp(Q.yaw * 0.06, -0.25, 0.25) * j + (still ? 0 : 0.04 * Math.sin(t * 1.7 - i * 0.6)), 180 - 30 * i, 8); g.o.quaternion.copy(g.q).multiply(Q.dq.setFromEuler(Q.e.set(q.x, 0, q.y, 'XYZ'))); });
    // the ribbons
    Q.blow += ((still ? 0.05 : boost ? 3.2 : joy > 0 ? 1.1 : 0.5 + 0.2 * Math.sin(t * 0.9)) - Q.blow) * ease(5); Q.wind.set(-W[8], -W[9], -W[10]).multiplyScalar(Q.blow); Q.side.set(W[0], W[1], W[2]).normalize(); Q.inv.copy(Q.root.matrixWorld).invert();
    const w = (x, y, z) => Q.v.set(x, y, z).applyMatrix4(Q.root.matrixWorld), s0 = w(0, 0.24, 0), F = { dt, t, k, wind: Q.wind, drop: 1.1, swirl: 0, up: 0, axis: Q.v, solids: [{ x: s0.x, y: s0.y, z: s0.z, r: 0.165 * k, h: 0.3 * k }], floor: w(0, 0.08, 0).y, inv: Q.inv, mat: Q.root.matrixWorld };
    for (const c of Q.strips) { this.clothStep(c, F); this.clothDraw(c, Q.inv, k, Q.side, t); }
    // snow: a few flakes always, a flurry when he scores; it settles on him once he's run down
    if (!play) { Q.points.visible = Q.shell.visible = false; return; }
    const lv = off ? 0.6 : joy > 0 ? 1 : cold ? 0.5 : 0.13, A = Q.points.geometry.attributes, N = Q.flakes.length;
    Q.flakes.forEach((q, i) => { q.o += ((i / N < lv ? 0.95 : 0) - q.o) * ease(3); q.y -= dt * 0.26 * q.f * (joy > 0 ? 1.5 : 1); q.a += dt * (joy > 0 ? 1.5 : 0.25) * (0.6 + 0.4 * q.f); if (q.y < 0.12) q.y += 1.5; const e = Math.min(1, (1.62 - q.y) * 5, (q.y - 0.12) * 6), r = q.r + 0.05 * Math.sin(t * 1.3 * q.f + i); A.position.setXYZ(i, Math.cos(q.a) * r, q.y, Math.sin(q.a) * r); A.a.setXY(i, q.s * 1.6, q.o * Math.max(0, e)); });
    A.position.needsUpdate = A.a.needsUpdate = true; Q.points.visible = true; Q.points.material.uniforms.uS.value = this.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2())).y * 0.5;
    const lay = clamp((Q.gone - 0.9) / 3, 0, 1), y = lay * (2 - lay); Q.snow.visible = Q.cap.visible = lay > 0; if (lay > 0) { Q.snow.scale.set(0.5 + 0.5 * y, Math.max(0.05, y), 0.5 + 0.5 * y); Q.cap.scale.set(0.75 + 0.25 * y, Math.max(0.05, y), 0.75 + 0.25 * y); }
    let any = false; Q.bits.forEach((b, i) => { if (b.life > 0) { b.life -= dt; any = true; b.v.y -= 3.6 * dt; b.p.addScaledVector(b.v, dt); b.r.x += b.w * dt; b.r.y += b.w * 0.7 * dt; } Q.shell.setMatrixAt(i, Q.m4.compose(b.p, Q.dq.setFromEuler(b.r), Q.one.setScalar(b.life > 0 ? b.s * Math.min(1, b.life * 6) : 1e-4))); }); Q.shell.visible = any; if (any) Q.shell.instanceMatrix.needsUpdate = true;
  },

  // Tick's Professor Backwhen skin (skin_tick_professor.py) and the Time Machine. The hourglass in his coat is his Rewind's charge:
  // the sand runs down as it recharges ('Part_SandTop', 'Part_SandLow') and glows when it's ready; using it, the sand pours back up,
  // the rings of hours round his head ('Part_Ring_<k>') tumble, a dial of light turns backwards on the floor under him and echoes of
  // himself split off to either side. Echoes trail him when he moves fast, too: where he was a moment ago. When he scores, a time
  // portal opens beside him and a small dinosaur leans out to cheer ('Part_Dino', 'Part_DinoJaw'). Knocked out he rewinds too far
  // and there's a baby watch asleep in his coat ('Part_Baby'). The cloak is cloth (capeCloth). On the machine every clock keeps
  // its own time ('Part_DialM_<k>', 'Part_DialH_<k>') and the gyroscopes spin ('Part_GyroA_<k>', 'Part_GyroB_<k>').
  RING_TILT: [0.5, -0.46], // (each ring's rest: the hours pass under his face, the other over it)
  timeFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean), base = o => o && { o, q: o.quaternion.clone(), p: o.position.clone() };
    const rings = list('Part_Ring_', 2), gyros = list('Part_GyroA_', 2);
    if (!rings.length && !gyros.length) return null;
    const mats = [], cloak = []; node.traverse(o => { if (!o.isMesh) return; const m = o.material; if (/^(Chrono|TmChrono|TimeSand)$/.test(m.name) && !mats.some(e => e.m === m)) mats.push({ m, e: m.emissiveIntensity, sand: m.name === 'TimeSand' }); if (m.name === 'HGlass') { m.transparent = true; m.opacity = 0.24; m.depthWrite = false; o.castShadow = false; o.renderOrder = 2; } });
    const H = { node, rings: rings.map(base), gyroA: gyros.map(base), gyroB: list('Part_GyroB_', 2).map(base), handM: list('Part_DialM_', 5).map(base), handH: list('Part_DialH_', 5).map(base), mats, root: rings.length ? get('Part_WandArm').parent : null, clock: 0, rate: 1, gy: 0, gyV: 1, rewN: 0, burst: 0,
      e: new THREE.Euler(), dq: new THREE.Quaternion(), d2: new THREE.Quaternion(), ax: new THREE.Vector3(1, 0, 0), ay: new THREE.Vector3(0, 1, 0), m4: new THREE.Matrix4(), v: new THREE.Vector3(), inv: new THREE.Matrix4(), t: null, joy: 0, hurt: false, nod: 0, tilt: 0 };
    if (!H.root) return H;
    const root = H.root, dino = get('Part_Dino'), baby = get('Part_Baby'), at = get('Fx_portal').position;
    dino.visible = baby.visible = false; H.babyY = baby.position.y;
    H.rings.forEach((g, k) => g.o.quaternion.copy(g.q).premultiply(H.dq.setFromAxisAngle(H.ax, this.RING_TILT[k])));
    for (const o of list('Part_Cloak_', 2)) o.traverse(q => { if (q.isMesh) cloak.push(q); });
    Object.assign(H, { head: get('Head'), sandT: get('Part_SandTop'), sandL: get('Part_SandLow'), stream: get('Part_Stream'), arm: get('Part_WandArm'), wand: get('Part_Wand'), wgyro: base(get('Part_WandGyro')), winder: get('Part_Crown9'), dino: base(dino), jaw: get('Part_DinoJaw'), baby, body: root.children.filter(o => o !== dino && o !== baby), cloth: this.capeCloth(node, cloak),
      lv: 0.5, spin: 0, spinV: 0.5, tum: 0, prec: 0, kick: 0, kickW: 0, up: 0, upW: 0, sw: 0, op: 0, opW: 0, tip: 0, tipW: 0, sway: 0, swayW: 0, slide: 0, at: null, ph: 0, wind: 1, show: 0, pop: 0, popW: 0, open: 0, dial: 0, dialA: 0, gone: 0, away: false, born: 0, bornW: 0, ghost: 0, past: [] });
    // the portal (a whirl of light, uOpen 0..1) and the dial on the floor
    const vs = 'varying vec2 vU; void main() { vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
    H.portal = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.78), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uOpen: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: vs,
      fragmentShader: `uniform float uT, uOpen; varying vec2 vU; void main() { float r = length(vU) / max(uOpen, 0.001), a = atan(vU.y, vU.x); if (r > 1.0) discard;
        float w = 0.5 + 0.5 * sin(a * 3.0 + 9.0 * pow(r, 0.55) - uT * 7.0), w2 = 0.5 + 0.5 * sin(a * 5.0 - 14.0 * r + uT * 5.0), rim = smoothstep(0.78, 0.9, r) * smoothstep(1.0, 0.95, r), tick = step(0.86, cos(a * 12.0)) * smoothstep(0.7, 0.74, r) * smoothstep(0.86, 0.82, r);
        vec3 c = mix(vec3(0.1, 0.1, 0.42), vec3(0.12, 0.68, 0.92), w * (0.35 + 0.65 * r)); c = mix(c, vec3(0.78, 0.98, 1.0), 0.55 * pow(w2, 4.0)); c = mix(c, vec3(1.0, 0.66, 0.25), max(rim, tick)); gl_FragColor = vec4(c, mix(0.92, 1.0, rim) * smoothstep(1.0, 0.97, r)); }` }));
    H.portal.position.copy(at); H.disc = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 }, uH: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: vs,
      fragmentShader: `uniform float uA, uH; varying vec2 vU; float hand(float a, float h, float r, float l, float w) { float d = abs(atan(sin(a - h), cos(a - h))); return step(r, l) * smoothstep(w / max(r, 0.05), 0.4 * w / max(r, 0.05), d); }
        void main() { float r = length(vU), a = atan(vU.x, vU.y); if (r > 1.0) discard; float ring = smoothstep(0.95, 0.965, r) * smoothstep(0.995, 0.98, r) + 0.7 * smoothstep(0.70, 0.71, r) * smoothstep(0.73, 0.72, r);
        float k = abs(fract(a / 6.28318 * 12.0 + 0.5) - 0.5), q = abs(fract(a / 6.28318 * 60.0 + 0.5) - 0.5), t = step(k * r, 0.022 * 2.0) * step(0.76, r) * step(r, 0.92) + 0.6 * step(q * r, 0.09) * step(0.86, r) * step(r, 0.92);
        float h = hand(a, uH, r, 0.82, 0.022) + hand(a, uH / 12.0, r, 0.56, 0.034), trail = 0.35 * step(r, 0.7) * pow(1.0 - fract((uH - a) / 6.28318 + 1.0), 3.0) * 0.0 + 0.3 * step(r, 0.7) * pow(fract((uH - a) / 6.28318), 4.0);
        gl_FragColor = vec4(mix(vec3(0.3, 0.92, 1.0), vec3(1.0, 0.72, 0.32), clamp(h, 0.0, 1.0)), uA * clamp(ring + t + h + trail + 0.09, 0.0, 1.0)); }` }));
    H.disc.rotation.x = -Math.PI / 2; H.disc.position.y = -0.27;
    for (const [m, n] of [[H.portal, 'FxPortal'], [H.disc, 'FxDial']]) { m.name = n; m.visible = false; m.castShadow = false; m.frustumCulled = false; root.add(m); }
    // echoes: his own meshes again, as see-through light
    const src = []; root.traverse(o => { if (!o.isMesh || /^Fx/.test(o.name) || /^(HGlass|TimeSand)$/.test(o.material.name)) return; for (let a = o; a && a !== root; a = a.parent) if (a === dino || a === baby || /^Part_Cloak/.test(a.name)) return; src.push(o); });
    H.src = src; H.echoes = [0, 1].map(i => { const lv = { value: 0 }, m = new THREE.ShaderMaterial({ uniforms: { uLv: lv, uC: { value: new THREE.Color(i ? '#ff9a45' : '#45dcff') } }, vertexShader: 'varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vN; uniform float uLv; uniform vec3 uC; void main() { vec3 n = normalize(vN); float rim = 0.3 + 0.7 * pow(1.0 - abs(n.z), 1.5); vec2 p = mod(floor(gl_FragCoord.xy), 2.0); float b = mod(p.x * 2.0 + p.y * 3.0, 4.0) / 4.0 + 0.125; if (b > uLv * rim * 1.25) discard; gl_FragColor = vec4(uC * (0.55 + 0.6 * rim), 1.0); }` });
      const g = new THREE.Group(); g.name = 'FxEcho'; g.visible = false; for (const o of src) { const c = new THREE.Mesh(o.geometry, m); c.name = 'FxEcho'; c.matrixAutoUpdate = false; c.frustumCulled = false; g.add(c); } root.add(g); return { g, lv }; });
    // sparks of time
    const n = 70, sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); sg.setAttribute('a', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); H.sparks = Array.from({ length: n }, () => ({ life: 0, max: 1, a: 0, r: 0, y: 0, vr: 0, vy: 0, va: 0, s: 1 }));
    const pts = H.points = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: { value: 1 } }, vertexShader: 'attribute vec2 a; uniform float uS; varying float vA; void main() { vA = a.y; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = a.x * uS * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / -m.z; }',
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, k = smoothstep(1.0, 0.2, d) * vA; if (k < 0.02) discard; gl_FragColor = vec4(mix(vec3(0.2, 0.82, 1.0), vec3(0.9, 1.0, 1.0), smoothstep(0.6, 0.0, d)), k); }' }));
    pts.name = 'FxSparks'; pts.visible = false; pts.frustumCulled = false; root.add(pts);
    return H;
  },
  timeSparks(H, n, out) { for (const q of H.sparks) { if (n <= 0) break; if (q.life > 0) continue; n--; q.a = Math.random() * 6.283; q.r = out ? 0.12 + 0.1 * Math.random() : 0.5 + 0.4 * Math.random(); q.y = 0.1 + 0.8 * Math.random(); q.vr = out ? 0.7 + 0.8 * Math.random() : -0.45; q.vy = out ? 0.6 * (Math.random() - 0.2) : 0.35 * Math.random(); q.va = (out ? 1.5 : 5) * (0.7 + 0.6 * Math.random()); q.life = q.max = 0.6 + 0.5 * Math.random(); q.s = 0.015 + 0.02 * Math.random(); } },
  updateTime(fx, t, off, p) {
    const H = fx.time, dt = H.t == null ? 0 : clamp(t - H.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    H.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), still = off || cold, play = !!(p && p.u != null), hurt = ouch > 0.1, n = (p && p.rewN) || 0;
    const began = n !== H.rewN; if (began) { H.rewN = n; H.burst = n && play ? 2.1 : 0; } H.burst = off ? 0 : Math.max(0, H.burst - dt); const rew = H.burst > 0;
    const cd = p && p.abilityCd != null && p.ability && p.ability.cd ? clamp(p.abilityCd / p.ability.cd, 0, 1) : 0.45, ready = play && cd <= 0 && !still;
    for (const q of H.mats) q.m.emissiveIntensity = q.e * (off ? 0.12 : cold ? 0.4 : rew || joy > 0 ? 1.9 + 0.5 * Math.sin(t * 15) : ready && q.sand ? 1.7 + 0.5 * Math.sin(t * 5) : 1 + 0.18 * Math.sin(t * 2.1));
    // the machine: clocks and gyroscopes
    H.rate += ((off ? 0 : cold ? 0.05 : rew ? -26 : stun ? 14 * Math.sin(t * 5) : boost ? 7 : joy > 0 ? 9 : 1) - H.rate) * ease(rew ? 9 : 5); H.clock += H.rate * dt; const R = [0.9, -0.6, 1.5, 0.35, -1.2];
    H.handM.forEach((g, k) => g.o.quaternion.copy(g.q).multiply(H.dq.setFromAxisAngle(H.ay, -H.clock * R[k]))); H.handH.forEach((g, k) => g.o.quaternion.copy(g.q).multiply(H.dq.setFromAxisAngle(H.ay, -H.clock * R[k] / 6)));
    H.gyV += ((off ? 0 : cold ? 0.05 : rew ? -13 : joy > 0 ? 9 : boost ? 7 : stun ? 5 : 1.1) - H.gyV) * ease(off ? 1.3 : 4); H.gy += H.gyV * dt;
    H.gyroA.forEach((g, k) => { const s = k ? -1 : 1; g.o.quaternion.copy(g.q).premultiply(H.dq.setFromEuler(H.e.set(H.gy * 0.9, s * H.gy * 0.35, 0, 'YXZ'))); }); H.gyroB.forEach((g, k) => { const s = k ? -1 : 1; g.o.quaternion.copy(g.q).premultiply(H.dq.setFromEuler(H.e.set(s * H.gy * 0.4, H.gy * 1.25, 0, 'XYZ'))); });
    if (!H.root) return;
    // the hourglass
    const want = off ? 1 : rew && H.burst > 0.9 ? 0 : 1 - cd; H.lv += clamp(want - H.lv, -dt * 1.5, dt * (off ? 1.5 : 0.7)); const lo = clamp(H.lv, 0.03, 1), hi = clamp(1 - H.lv, 0, 1);
    H.sandL.scale.set(0.66 + 0.34 * lo, lo * 0.98, 0.66 + 0.34 * lo); const c3 = Math.cbrt(hi); H.sandT.visible = hi > 0.015; H.sandT.scale.set(0.12 + 0.88 * c3, 0.12 + 0.86 * c3, 0.12 + 0.88 * c3); H.stream.visible = !off && !cold && (rew || hi > 0.015); H.stream.scale.set(rew ? 2.1 : 1, 1, rew ? 2.1 : 1);
    // how he's sliding
    const W = H.root.matrixWorld.elements, k = Math.hypot(W[0], W[1], W[2]) || 1, at = H.root.getWorldPosition(H.v);
    if (H.at && dt > 0) { const v = ((at.x - H.at.x) * W[0] + (at.y - H.at.y) * W[1] + (at.z - H.at.z) * W[2]) / k / dt; H.slide += ((Math.abs(v) > 3000 ? 0 : v) - H.slide) * ease(14); }
    H.at = (H.at || new THREE.Vector3()).copy(at);
    // the rings round his head: floating at rest, tumbling as time runs back, knocked askew by a hit
    if (hurt && !H.hurt) H.kickW += 9; H.hurt = hurt;
    H.spinV += ((off ? 0 : cold ? 0.04 : rew ? -9 : joy > 0 ? 7 : boost ? 4 : stun ? -3 : 0.55) - H.spinV) * ease(5); H.spin += H.spinV * dt; H.tum += ((rew ? 1 : 0) - H.tum) * ease(rew ? 5 : 2.5); H.prec += dt * 8.5 * H.tum;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); H.kickW = (H.kickW - H.kick * 95 * s) * Math.max(0, 1 - 4.5 * s); H.kick += H.kickW * s; H.opW = (H.opW + ((off ? -0.02 : boost ? 0.32 : rew ? 0.5 : joy > 0 ? 0.42 + 0.12 * Math.sin(t * 7) : hurt ? 0.25 : 0) - H.op) * 120 * s) * Math.max(0, 1 - 15 * s); H.op += H.opW * s; H.tipW = (H.tipW + (H.op - H.tip) * 75 * s) * Math.max(0, 1 - 9 * s); H.tip += H.tipW * s; H.swayW = (H.swayW + (clamp(-H.slide * 0.0032, -0.75, 0.75) - H.sway) * 60 * s) * Math.max(0, 1 - 7 * s); H.sway += H.swayW * s; }
    H.rings.forEach((g, i) => { const s = i ? -1 : 1, a = this.RING_TILT[i] + (still ? 0 : 0.045 * Math.sin(t * 1.3 + i * 2)) + 0.35 * H.kick * s, pr = s * (H.prec - Math.round(H.prec / 6.2832) * 6.2832 * (1 - H.tum)) * Math.min(1, H.tum * 1.4 + 0); g.o.quaternion.copy(g.q).premultiply(H.dq.setFromAxisAngle(H.ay, s * H.spin * (i ? 0.7 : 1))).premultiply(H.dq.setFromEuler(H.e.set(a * (1 + 0.35 * H.tum), 0, clamp(H.slide * 0.0006, -0.2, 0.2) + (stun ? 0.12 * Math.sin(t * 9 + i) : 0), 'XYZ'))).premultiply(H.dq.setFromAxisAngle(H.ay, pr)); g.o.position.y = g.p.y + (off ? 0 : 0.008 * Math.sin(t * 1.7 + i)); });
    H.winder.rotation.y = -H.clock * 0.5; const tick = Math.floor(t * 1.0) % 2 ? 0.03 : -0.03; H.tilt += ((still || rew || joy > 0 ? (joy > 0 ? 0.1 * Math.sin(t * 9) : 0) : tick) - H.tilt) * ease(16); H.nod += ((rew ? -0.09 : joy > 0 ? -0.04 : 0) - H.nod) * ease(8);
    // the cloak
    const L = H.cloth, wind = still ? 0.12 : boost ? 2 : rew ? 2.2 : joy > 0 ? 1.4 : 1 + Math.min(0.6, Math.abs(H.slide) / 500); L.uWind.value += (wind - L.uWind.value) * ease(4); H.ph += dt * (still ? 0.15 : 0.8 + 0.35 * L.uWind.value) * (rew ? -1 : 1); L.uT.value = H.ph; L.uOp.value.set(Math.max(-0.05, H.op), Math.max(-0.08, H.tip)); L.uSway.value = H.sway;
    // the cane
    let up = still ? 0 : 0.04 * Math.sin(t * 1.6), sw = 0; if (boost) up = 0.35; if (rew) { up = 1.0; sw = 0.3 * Math.sin(-t * 9); } if (joy > 0) { up = 0.8 + 0.2 * Math.sin(t * 9); sw = 0.12 * Math.sin(t * 4.5); } if (ouch > 0.3) up = 0.3; if (stun) { up = 0.12 * Math.sin(t * 7); sw = 0.1 * Math.sin(t * 5); }
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); H.upW = (H.upW + (up - H.up) * 180 * s) * Math.max(0, 1 - 15 * s); H.up += H.upW * s; } H.sw += (sw - H.sw) * ease(10); H.arm.rotation.set(-1.0 * H.up, 0, -0.2 * Math.max(0, H.up) + H.sw); H.wand.rotation.x = 0.35 * Math.max(0, H.up); H.wgyro.o.quaternion.copy(H.wgyro.q).multiply(H.dq.setFromAxisAngle(H.ay, H.gy * 1.6));
    if (!play) { H.portal.visible = H.disc.visible = H.points.visible = H.dino.o.visible = false; for (const e of H.echoes) e.g.visible = false; return; }
    // the portal and his visitor
    if (joy > H.joy + 0.2) H.show = 2.1; H.joy = joy; H.show = off ? 0 : Math.max(0, H.show - dt); H.open += ((H.show > 0.18 ? 1 : 0) - H.open) * ease(H.show > 0.18 ? 9 : 8); const pw = H.show > 0.45 && H.open > 0.55 ? 1 : 0;
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); H.popW = (H.popW + (pw - H.pop) * 210 * s) * Math.max(0, 1 - 12 * s); H.pop += H.popW * s; }
    H.portal.visible = H.open > 0.03; H.portal.material.uniforms.uOpen.value = H.open * (1 + 0.03 * Math.sin(t * 13)); H.portal.material.uniforms.uT.value = t;
    const D = H.dino.o, y = clamp(H.pop, 0, 1.2); D.visible = y > 0.04; if (D.visible) { D.scale.setScalar(Math.max(0.02, Math.min(1.08, y * 1.15))); D.position.copy(H.dino.p); D.position.z += -0.2 + 0.2 * y; D.position.y += 0.02 * Math.sin(t * 12) * y; D.rotation.set(0.16 * Math.sin(t * 6.2), 0.22 * Math.sin(t * 4.1), 0.1 * Math.sin(t * 8.3)); H.jaw.rotation.x = 0.26 + 0.22 * Math.sin(t * 15); }
    // the dial on the floor, running backwards
    H.dial += ((rew ? 1 : off && H.gone < 1.4 ? 0.8 : 0) - H.dial) * ease(rew ? 8 : 4); H.dialA -= dt * 9 * Math.max(0.2, H.dial); H.disc.visible = H.dial > 0.02; H.disc.material.uniforms.uA.value = 0.85 * H.dial; H.disc.material.uniforms.uH.value = H.dialA; H.disc.scale.setScalar(0.7 + 0.3 * H.dial);
    if (began && rew) this.timeSparks(H, 45, false); else if (rew && Math.random() < dt * 30) this.timeSparks(H, 1, false);
    // knocked out: rewound too far
    H.gone = off ? H.gone + dt : 0; const away = H.gone > 0.95; if (off && H.gone > 0.25 && !away && Math.random() < dt * 40) this.timeSparks(H, 1, false);
    if (away !== H.away) { H.away = away; for (const o of H.body) o.visible = !away; H.baby.visible = away; H.born = 0; H.bornW = 0; this.timeSparks(H, 60, true); }
    if (away) { for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); H.bornW = (H.bornW + (1 - H.born) * 170 * s) * Math.max(0, 1 - 9 * s); H.born += H.bornW * s; } H.baby.position.y = H.babyY + 0.05; const b = 1.3 * Math.max(0.05, H.born), br = 0.02 * Math.sin(H.gone * 2.2); H.baby.scale.set(b * (1 - br * 0.5), b * (1 + br), b * (1 - br * 0.5)); H.baby.rotation.z = 0.06 * Math.sin(H.gone * 1.1); }
    // echoes: where he was a moment ago; as he rewinds, one to each side
    const wp = H.at; H.past.unshift({ x: wp.x, y: wp.y, z: wp.z, t }); while (H.past.length > 60 || (H.past.length > 1 && t - H.past[H.past.length - 1].t > 0.6)) H.past.pop();
    const fast = clamp((Math.abs(H.slide) - 210) / 260, 0, 1), gl = off || cold ? 0 : rew ? Math.min(1, H.burst * 1.4) : hurt ? 0.55 : Math.max(boost ? 0.6 : 0, 0.6 * fast); H.ghost += (gl - H.ghost) * ease(gl > H.ghost ? 10 : 5); const show = H.ghost > 0.05 && !H.away;
    if (show) { H.root.updateMatrixWorld(true); H.inv.copy(H.root.matrixWorld).invert(); }
    H.echoes.forEach((e, i) => { e.g.visible = show; if (!show) return; const lag = 0.09 * (i + 1), q = H.past.find(o => t - o.t >= lag) || H.past[H.past.length - 1]; H.v.set(q.x, q.y, q.z).applyMatrix4(H.inv); const s = i ? 1 : -1; e.g.position.copy(H.v); e.g.position.x += s * 0.52 * H.tum * Math.min(1, H.burst) + (hurt ? s * 0.07 * Math.sin(t * 43 + i) : 0); e.g.position.z -= 0.03 * (i + 1); e.lv.value = H.ghost * (i ? 0.7 : 0.9);
      H.src.forEach((o, j) => { const c = e.g.children[j]; c.matrix.multiplyMatrices(H.inv, o.matrixWorld); c.matrixWorldNeedsUpdate = true; }); });
    let any = false; const A = H.points.geometry.attributes; H.sparks.forEach((q, i) => { if (q.life > 0) { q.life -= dt; any = true; q.a -= q.va * dt; q.r = Math.max(0.05, q.r + q.vr * dt); q.y += q.vy * dt; q.vr *= 1 - 1.2 * dt; } const u = Math.max(0, q.life / q.max); A.position.setXYZ(i, Math.cos(q.a) * q.r, q.y, Math.sin(q.a) * q.r); A.a.setXY(i, q.life > 0 ? q.s : 0, Math.min(1, u * 2)); }); H.points.visible = any; if (any) { A.position.needsUpdate = A.a.needsUpdate = true; H.points.material.uniforms.uS.value = this.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2())).y * 0.5; }
  },

  // Nova's Emperor Daybreak skin (skin_nova_sun.py) and the Chariot of the Sun. His head is a living sun: 'SunSkin' boils
  // (sunMat), a corona of fire licks round it (corona), his eyes are white-hot, edged in ember red. His cloak is
  // cloth that burns away at the hem (capeCloth, fire). Four planets go round him ('Part_Planet_<k>'). Scoring, the sun flares and
  // throws sparks. With a Wormhole the little star in his hands ('Part_Core') falls in on itself, a black hole with its ring of
  // light, and the planets are drawn in. Knocked out: a total eclipse, a last blaze of the corona, then only its embers. On the
  // chariot the orreries turn ('Part_OrrA_<k>', 'Part_OrrB_<k>').
  SUN_NOISE: `float h3(vec3 q) { return fract(sin(dot(q, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float n3(vec3 q) { vec3 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
    float fbm(vec3 q) { return 0.52 * n3(q) + 0.28 * n3(q * 2.1 + 3.7) + 0.2 * n3(q * 4.3 + 9.1); }`,
  sunMat() { // uLit: how bright; uEcl 0..1: the shadow across it; uHole 0..1: fallen in on itself; uHurt: spots
    return new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uLit: { value: 1 }, uEcl: { value: 0 }, uHole: { value: 0 }, uHurt: { value: 0 }, uFine: { value: 3.2 } },
      vertexShader: 'varying vec3 vO, vV; void main() { vO = normalize(normal); vV = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: this.SUN_NOISE + `uniform float uT, uLit, uEcl, uHole, uHurt, uFine; varying vec3 vO, vV; void main() {
        vec3 o = normalize(vO), w = vec3(fbm(o * uFine + uT * 0.16), fbm(o * uFine + 5.2 - uT * 0.13), fbm(o * uFine + 9.4)); float n = fbm(o * uFine * 1.25 + w * 1.7 + vec3(0.0, -uT * 0.12, 0.0)), rim = 1.0 - clamp(normalize(vV).z, 0.0, 1.0);
        float h = clamp((n - 0.28) * 2.1, 0.0, 1.0) * (1.0 - 0.45 * uHurt * step(0.5, fbm(o * 2.6 + floor(uT * 7.0))));
        vec3 c = mix(vec3(0.95, 0.27, 0.03), vec3(1.0, 0.62, 0.1), smoothstep(0.05, 0.5, h)); c = mix(c, vec3(1.0, 0.86, 0.36), smoothstep(0.42, 0.8, h)); c = mix(c, vec3(1.0, 0.97, 0.8), smoothstep(0.78, 1.0, h));
        c = mix(c, vec3(1.0, 0.5, 0.08), 0.75 * pow(rim, 2.2)); c *= 0.55 + 0.5 * uLit; c = min(c, vec3(1.0));
        float sh = smoothstep(-0.12, 0.12, uEcl * 2.5 - 1.25 - o.x * 0.96 - o.y * 0.2); c = mix(c, vec3(0.03, 0.02, 0.05) + vec3(1.0, 0.7, 0.4) * pow(rim, 7.0) * (0.25 + 0.75 * uLit), sh);
        c = mix(c, vec3(0.0) + vec3(1.0, 0.75, 0.35) * pow(rim, 9.0) * 0.6, uHole); gl_FragColor = vec4(c, 1.0); }` });
  },
  sunCard(name, frag, U, order) { // a square always facing the camera round a point (a tiny one: it's blown up in the shader, so it's never in the way when a picture is framed). uR: half its size, in the model's units
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.002, 0.002), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uR: { value: 0.4 }, uZ: { value: 0 }, ...U }, transparent: true, depthWrite: false,
      vertexShader: 'uniform float uR, uZ; varying vec2 vP; void main() { vP = position.xy * 1000.0; float s = length(modelMatrix[0].xyz); vec4 m = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); m.xy += vP * uR * s; m.z += uZ * s; gl_Position = projectionMatrix * m; }', fragmentShader: this.SUN_NOISE + frag }));
    m.name = name; m.frustumCulled = false; m.castShadow = false; m.visible = false; m.renderOrder = order; return m;
  },
  sunFx(node) {
    const get = n => node.getObjectByName(n), list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean), base = o => o && { o, q: o.quaternion.clone(), p: o.position.clone(), s: o.scale.x };
    const orrA = list('Part_OrrA_', 2), planets = list('Part_Planet_', 4), core = get('Part_Core');
    if (!orrA.length && !core) return null;
    const head = core && get('Head'), Q = { node, orrA: orrA.map(base), orrB: list('Part_OrrB_', 2).map(base), turn: 0, turnV: 0.6, root: core ? core.parent : null, glow: [], e: new THREE.Euler(), dq: new THREE.Quaternion(), v: new THREE.Vector3(), t: null, nod: 0, tilt: 0, joy: 0, hurt: false, heat: 1 };
    const under = (o, a) => { for (; o; o = o.parent) if (o === a) return true; return false; }, inside = o => core && under(o, core);
    Q.skin = this.sunMat(); Q.star = core ? this.sunMat() : null; if (Q.star) Q.star.uniforms.uFine.value = 2.2;
    node.traverse(o => { if (!o.isMesh) return; const m = o.material; if (m.name === 'SunSkin') { o.material = inside(o) ? Q.star : Q.skin; o.castShadow = false; } else if (/^(SunIn|SuGlow)$/.test(m.name) && !Q.glow.some(e => e.m === m)) Q.glow.push({ m, e: m.emissiveIntensity });
      else if (core && m.map && !m.name) Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.NormalBlending, customProgramCacheKey: () => 'sunface', needsUpdate: true,
        onBeforeCompile: sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
          { vec4 q = texture2D(map, vUv); float k = smoothstep(0.12, 0.6, max(q.r, max(q.g, q.b))), e = k; // e: the same, a little fatter
            for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; vec3 c = texture2D(map, vUv + vec2(cos(a) * 0.017, sin(a) * 0.034)).rgb; e = max(e, smoothstep(0.12, 0.6, max(c.r, max(c.g, c.b)))); }
            diffuseColor = vec4(mix(vec3(0.62, 0.09, 0.01), vec3(1.0, 0.98, 0.86), k), max(k, e * 0.92)); }`); } }); }); // (his face: white-hot eyes with an ember-red edge, so they show on the sun)
    if (!core) return Q;
    const cloak = []; for (const o of list('Part_Cloak_', 2)) o.traverse(q => { if (q.isMesh) cloak.push(q); });
    Object.assign(Q, { head, h0: head.position.y, halo: base(get('Part_Halo')), core: base(core), planets: planets.map(base).map((g, k) => ({ ...g, a: Math.atan2(g.p.z, g.p.x), r: Math.hypot(g.p.x, g.p.z), w: [0.95, 0.7, 0.45, 0.58][k], lean: [0.2, 0.24, 0.28, 0.17][k], mid: [0.74, 0.76, 0.78, 0.72][k], R: 0, vr: 0, y: 0, vy: 0 })), cloth: this.capeCloth(node, cloak, true),
      spin: 0, spinV: 0.25, lit: 1, amp: 0.5, ampW: 0, ecl: 0, hole: 0, size: 1, sizeW: 0, op: 0, opW: 0, tip: 0, tipW: 0, sway: 0, swayW: 0, slide: 0, at: null, ph: 0, gone: 0, orbit: 1 });
    Q.corona = this.sunCard('FxCorona', `uniform float uT, uR, uAmp, uLit, uCold; varying vec2 vP; void main() { float r = length(vP) * uR / 0.178, a = atan(vP.y, vP.x); if (r < 0.9 || r > uR / 0.178) discard; vec2 d = vP / max(length(vP), 0.001);
        float n = fbm(vec3(d * 2.3, r * 0.9 - uT * 0.85)), m = fbm(vec3(d * 5.2 + 3.0, r * 1.6 - uT * 1.5)), big = pow(n3(vec3(d * 1.4 + 7.0, uT * 0.45)), 2.0), edge = 1.02 + uAmp * (0.16 + 0.75 * n * n + 0.9 * big * n), k = clamp(1.0 - (r - 1.0) / max(edge - 1.0, 0.02), 0.0, 1.0);
        float f = pow(k, 1.15) * (0.55 + 0.75 * m), glow = 0.42 * exp(-(r - 1.0) * 3.4); vec3 c = mix(vec3(1.0, 0.34, 0.05), vec3(1.0, 0.68, 0.16), smoothstep(0.1, 0.55, f)); c = mix(c, vec3(1.0, 0.95, 0.68), smoothstep(0.55, 1.0, f)); c = mix(c, vec3(0.86, 0.92, 1.0), uCold);
        gl_FragColor = vec4(c, clamp((smoothstep(0.05, 0.6, f) + glow) * uLit, 0.0, 1.0) * smoothstep(uR / 0.178, uR / 0.178 * 0.8, r)); }`, { uAmp: { value: 0.5 }, uLit: { value: 1 }, uCold: { value: 0 } }, 1); Q.corona.material.uniforms.uR.value = 0.5; Q.corona.position.copy(get('Fx_sun').position); head.add(Q.corona);
    Q.disc = this.sunCard('FxDisc', `uniform float uT, uR, uK; varying vec2 vP; void main() { vec2 p = vP * 3.6; p = mat2(0.96, 0.28, -0.28, 0.96) * p; float r = length(p); vec2 q = vec2(p.x, p.y / 0.27); float e = length(q), a = atan(q.y, q.x), front = step(p.y, 0.0);
        float sw = 0.55 + 0.45 * sin(a * 2.0 + 9.0 / max(e, 0.5) + uT * 7.0) * n3(vec3(q * 1.3, uT)), D = smoothstep(1.25, 1.5, e) * smoothstep(3.3, 1.9, e) * sw * (1.0 + 0.45 * p.x / 3.0); D *= mix(step(1.0, r), 1.0, front);
        float arch = smoothstep(1.06, 1.2, r) * smoothstep(1.75, 1.3, r) * (p.y > 0.0 ? 1.0 : 0.45) * (0.7 + 0.3 * sin(atan(p.y, p.x) * 5.0 - uT * 6.0)), ring = exp(-pow((r - 1.04) * 14.0, 2.0)), f = clamp(max(D, arch * 0.85) + ring, 0.0, 1.0);
        vec3 c = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.93, 0.68), smoothstep(0.35, 0.95, f)); gl_FragColor = vec4(c, f * uK); }`, { uK: { value: 0 } }, 3); core.add(Q.disc);
    // sparks: thrown off the sun, or falling into the hole
    const n = 64, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); Q.sparks = Array.from({ length: n }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1, fall: false })); Q.due = 0;
    const pts = Q.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: { value: 1 } }, vertexShader: 'attribute vec2 a; uniform float uS; varying float vA; void main() { vA = a.y; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = a.x * uS * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / -m.z; }',
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, k = smoothstep(1.0, 0.25, d) * min(1.0, vA * 1.6); if (k < 0.02) discard; gl_FragColor = vec4(mix(vec3(1.0, 0.4, 0.06), vec3(1.0, 0.94, 0.62), smoothstep(0.7, 0.0, d) * vA), k); }' }));
    pts.name = 'FxSparks'; pts.visible = false; pts.frustumCulled = false; Q.root.add(pts);
    return Q;
  },
  updateSun(fx, t, off, p) {
    const Q = fx.sun, dt = Q.t == null ? 0 : clamp(t - Q.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    Q.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), worm = !!(p && p.wormhole) && !off, still = off || cold, play = !!(p && p.u != null), hurt = ouch > 0.1, low = !!(p && p.lives <= 2 && p.maxLives > 3);
    Q.heat += ((off ? 0.1 : cold ? 0.45 : joy > 0 || worm ? 1.5 + 0.2 * Math.sin(t * 11) : low ? 0.75 + 0.3 * Math.sin(t * 6) : 1 + 0.1 * Math.sin(t * 1.9)) - Q.heat) * ease(8);
    for (const q of Q.glow) q.m.emissiveIntensity = q.e * Q.heat;
    const sk = Q.skin.uniforms; Q.boil = (Q.boil || 0) + dt * (cold ? 0.15 : joy > 0 ? 3.2 : boost ? 2.4 : 1); sk.uT.value = Q.boil; sk.uLit.value = clamp(Q.heat, 0, 1.3); sk.uHurt.value += ((hurt || stun ? 1 : 0) - sk.uHurt.value) * ease(12);
    // the chariot's orreries
    Q.turnV += ((off ? 0 : cold ? 0.05 : joy > 0 ? 5 : worm ? -4 : boost ? 4 : stun ? 7 * Math.sin(t * 4) : 0.6) - Q.turnV) * ease(off ? 1.4 : 4); Q.turn += Q.turnV * dt;
    const spinY = (g, a, lean) => g.o.quaternion.copy(g.q).premultiply(Q.dq.setFromEuler(Q.e.set(lean * Math.sin(t * 0.7), a, lean * Math.cos(t * 0.8), 'XYZ')));
    Q.orrA.forEach((g, k) => spinY(g, (k ? -1 : 1) * Q.turn * 1.7, 0.05)); Q.orrB.forEach((g, k) => spinY(g, (k ? -1 : 1) * Q.turn, 0.05));
    if (!Q.root) { sk.uEcl.value += ((off ? 1 : 0) - sk.uEcl.value) * ease(2.2); return; }
    // the eclipse: a shadow crosses, the corona blazes white, then dies down to embers
    Q.gone = off ? Q.gone + dt : 0; Q.ecl += ((off ? clamp(Q.gone / 1.5, 0, 1) : 0) - Q.ecl) * ease(off ? 30 : 5); sk.uEcl.value = Q.ecl; const tot = off ? clamp((Q.gone - 1.1) / 0.5, 0, 1) : 0, end = off ? clamp((Q.gone - 2.4) / 1.6, 0, 1) : 0;
    // the corona, on a spring: it leaps when he scores, gutters when he's hit
    const want = off ? 0.35 + 0.75 * tot * (1 - 0.72 * end) : cold ? 0.16 : hurt ? 0.12 : stun ? 0.3 + 0.35 * Math.random() : joy > 0 ? 1.55 + 0.35 * Math.sin(t * 8) : worm ? 0.35 : boost ? 1.05 : low ? 0.32 + 0.15 * Math.sin(t * 6) : 0.55 + 0.07 * Math.sin(t * 1.6);
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); Q.ampW = (Q.ampW + (want - Q.amp) * 70 * s) * Math.max(0, 1 - 9 * s); Q.amp = Math.max(0.05, Q.amp + Q.ampW * s); const z = worm ? 1.85 + 0.1 * Math.sin(t * 9) : joy > 0 ? 1.25 : cold ? 0.8 : off ? 0.55 : 1 + 0.05 * Math.sin(t * 2.3); Q.sizeW = (Q.sizeW + (z - Q.size) * 130 * s) * Math.max(0, 1 - 9 * s); Q.size = Math.max(0.05, Q.size + Q.sizeW * s); }
    const cu = Q.corona.material.uniforms; Q.corona.visible = true; cu.uT.value = Q.boil * 1.1; cu.uAmp.value = Q.amp; cu.uLit.value = (0.55 + 0.45 * Math.min(1, Q.heat)) * (off ? 1 - 0.55 * end : 1); cu.uCold.value += ((off ? tot * 0.85 : cold ? 0.8 : 0) - cu.uCold.value) * ease(6);
    // the star in his hands, and the black hole it becomes
    Q.hole += ((worm ? 1 : 0) - Q.hole) * ease(worm ? 6 : 4); const su = Q.star.uniforms; su.uT.value = Q.boil * 1.6 + 20; su.uLit.value = clamp(Q.heat, 0, 1.3); su.uHole.value = Q.hole; su.uEcl.value = off ? Q.ecl : 0; Q.core.o.scale.setScalar(Q.core.s * Q.size * (1 - 0.28 * Q.hole)); Q.core.o.position.y = Q.core.p.y + (off ? 0 : 0.008 * Math.sin(t * 2.1));
    const du = Q.disc.material.uniforms; Q.disc.visible = Q.hole > 0.03; du.uT.value = t; du.uK.value = Q.hole; du.uR.value = 0.043 * 3.6; du.uZ.value = 0.05;
    // the halo turns, his head floats
    Q.spinV += ((off ? 0 : cold ? 0.03 : joy > 0 ? 2.6 : worm ? -1.8 : boost ? 1.6 : 0.25) - Q.spinV) * ease(3); Q.spin += Q.spinV * dt; Q.halo.o.quaternion.copy(Q.halo.q).premultiply(Q.dq.setFromEuler(Q.e.set(0, 0, Q.spin, 'XYZ')));
    const W = Q.root.matrixWorld.elements, k = Math.hypot(W[0], W[1], W[2]) || 1, at = Q.root.getWorldPosition(Q.v); if (Q.at && dt > 0) { const v = ((at.x - Q.at.x) * W[0] + (at.y - Q.at.y) * W[1] + (at.z - Q.at.z) * W[2]) / k / dt; Q.slide += ((Math.abs(v) > 3000 ? 0 : v) - Q.slide) * ease(14); } Q.at = (Q.at || new THREE.Vector3()).copy(at);
    Q.nod += ((off ? 0 : joy > 0 ? -0.13 + 0.03 * Math.sin(t * 15) : worm ? 0.12 : hurt ? 0.16 : 0.025 * Math.sin(t * 1.3)) - Q.nod) * ease(9); Q.tilt += ((off ? 0 : clamp(-Q.slide * 0.0004, -0.14, 0.14) + 0.02 * Math.sin(t * 0.9)) - Q.tilt) * ease(6); Q.head.position.y = Q.h0 + (off ? -0.02 * end : 0.013 * Math.sin(t * 1.9));
    // the burning cloak
    for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); Q.opW = (Q.opW + ((off ? -0.02 : joy > 0 ? 0.72 + 0.14 * Math.sin(t * 6.5) : boost ? 0.32 : worm ? 0.4 : hurt ? 0.25 : 0) - Q.op) * 120 * s) * Math.max(0, 1 - 15 * s); Q.op += Q.opW * s; Q.tipW = (Q.tipW + (Q.op - Q.tip) * 75 * s) * Math.max(0, 1 - 9 * s); Q.tip += Q.tipW * s; Q.swayW = (Q.swayW + (clamp(-Q.slide * 0.0032, -0.75, 0.75) - Q.sway) * 60 * s) * Math.max(0, 1 - 7 * s); Q.sway += Q.swayW * s; }
    const L = Q.cloth, wind = still ? 0.12 : boost ? 2 : joy > 0 ? 1.5 : 1 + Math.min(0.6, Math.abs(Q.slide) / 500); L.uWind.value += (wind - L.uWind.value) * ease(4); Q.ph += dt * (still ? 0.15 : 0.8 + 0.35 * L.uWind.value); L.uT.value = Q.ph; L.uOp.value.set(Math.max(-0.05, Q.op), Math.max(-0.08, Q.tip)); L.uSway.value = Q.sway; L.uFire.value = off ? Math.max(0, 1 - Q.gone * 0.8) * 0.9 + 0.06 : cold ? 0.35 : Math.min(1.5, Q.heat); L.uFt.value = Q.boil;
    // the planets: going round; drawn in by the hole; knocked wide by a hit; sinking when his light goes
    Q.orbit += ((off ? 0 : 1) - Q.orbit) * ease(2); // (their paths are tilted: in front they pass below his face, behind him above his head)
    Q.planets.forEach((g, i) => {
      const rw = (off ? 0.15 : cold ? 0.05 : joy > 0 ? 3.4 : worm ? 4.2 : boost ? 2.2 : 1) * g.w; g.v = (g.v == null ? g.w : g.v) + (rw - (g.v == null ? g.w : g.v)) * ease(3); g.a += g.v * dt; if (hurt && !Q.hurt) { g.vr += 1.5 + 0.4 * i; g.vy += (i % 2 ? 1 : -1) * 0.7; }
      const tr = worm ? -0.42 * g.r : stun ? 0.12 * Math.sin(t * 7 + i * 2) : 0, ty = off ? -(g.mid - 0.26) * clamp((Q.gone - 1.2 - 0.2 * i) / 0.9, 0, 1) : worm ? (0.4 - g.mid) * 0.6 : stun ? 0.1 * Math.sin(t * 9 + i) : 0;
      for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); g.vr = (g.vr + (tr - g.R) * 45 * s) * Math.max(0, 1 - 5 * s); g.R += g.vr * s; g.vy = (g.vy + (ty - g.y) * 45 * s) * Math.max(0, 1 - 6 * s); g.y += g.vy * s; }
      const r = Math.max(0.3, g.r + g.R); g.o.position.set(Math.cos(g.a) * r, g.mid + g.y - Q.orbit * g.lean * Math.sin(g.a + 0.35 * (i - 1.5)), Math.sin(g.a) * r); g.o.quaternion.copy(g.q).premultiply(Q.dq.setFromEuler(Q.e.set(0, t * (still ? 0 : 1.1 + 0.3 * i), 0, 'XYZ')));
    });
    // sparks
    const c = Q.core.o.position, hy = Q.h0 + Q.corona.position.y; if (hurt && !Q.hurt) Q.due += 14; if (joy > Q.joy + 0.2) Q.due += 26; Q.joy = joy; Q.hurt = hurt;
    if (!play) { Q.points.visible = false; return; }
    Q.due = still ? 0 : Math.min(40, Q.due + dt * (joy > 0 ? 34 : worm ? 30 : boost ? 16 : 2.2)); let any = false; const A = Q.points.geometry.attributes;
    Q.sparks.forEach((q, i) => {
      if (q.life <= 0 && Q.due >= 1) { Q.due--; const a = Math.random() * 6.283, u = Math.random() * 2 - 1, w = Math.sqrt(1 - u * u); q.fall = worm; q.s = 0.014 + 0.022 * Math.random();
        if (worm) { q.p.set(c.x + Math.cos(a) * w * 0.42, c.y + u * 0.3 + 0.06, c.z + Math.abs(Math.sin(a)) * w * 0.3); q.v.set(-Math.sin(a) * 0.9, 0, Math.cos(a) * 0.5); q.life = q.max = 0.75; } else { q.p.set(Math.cos(a) * w * 0.18, hy + u * 0.18, Math.sin(a) * w * 0.18); const f = joy > 0 || hurt ? 1.3 : 0.28; q.v.set(Math.cos(a) * w * f, u * f * 0.8 + 0.35, Math.sin(a) * w * f); q.life = q.max = 0.5 + 0.5 * Math.random(); } }
      if (q.life > 0) { any = true; q.life -= dt; if (q.fall) { Q.v.subVectors(c, q.p); const d = Math.max(0.05, Q.v.length()); q.v.addScaledVector(Q.v, dt * 9 / d); q.v.multiplyScalar(Math.max(0, 1 - 2.2 * dt)); if (d < 0.06) q.life = 0; } else { q.v.multiplyScalar(Math.max(0, 1 - 1.8 * dt)); q.v.y += 0.35 * dt; } q.p.addScaledVector(q.v, dt); }
      const u = Math.max(0, q.life / q.max); A.position.setXYZ(i, q.p.x, q.p.y, q.p.z); A.a.setXY(i, q.life > 0 ? q.s * (0.5 + 0.5 * u) : 0, u); });
    Q.points.visible = any; if (any) { A.position.needsUpdate = A.a.needsUpdate = true; Q.points.material.uniforms.uS.value = this.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2())).y * 0.5; }
  },

  // Nova, the hooded void (nova4.py). There's nobody in the hood: 'Void' is a slow whirl of dark space, stars going round
  // in it, inside a ring of violet light that races when he's excited; his eyes are drawn on the see-through 'Face' in
  // front. 'Portal', the little whirlpool between his hands, breathes; using Wormhole tears it wide open, and while the
  // wormhole lasts it stays big and drinks in stardust from all round. Hit: the ring stutters. Stunned: it spins wild.
  // Knocked out: the void shrinks to a dot and winks out, and the empty hood sags.
  voidShader(kind) {
    return new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uOpen: { value: 1 }, uLit: { value: 1 }, uSpin: { value: 0 }, uTint: { value: new THREE.Color('#a970ff') } },
      vertexShader: 'attribute vec2 disc; varying vec2 vP; void main() { vP = disc; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vP; uniform float uT, uOpen, uLit, uSpin; uniform vec3 uTint;
        float h1(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          float r = length(vP) / max(uOpen, 0.02), a = atan(vP.y, vP.x), lr = log(max(r, 0.03));
          ${kind === 'void' ? `
          float arm = 0.5 + 0.5 * cos(3.0 * a + lr * 4.6 + uSpin * 0.5), haze = 0.5 + 0.5 * cos(2.0 * a + lr * 7.0 + uSpin * 0.8 + 1.7);
          float body = smoothstep(0.12, 0.45, r) * smoothstep(0.86, 0.6, r);
          vec3 c = vec3(0.010, 0.004, 0.026) + (vec3(0.30, 0.10, 0.62) * pow(arm, 3.0) + vec3(0.05, 0.34, 0.36) * pow(haze, 5.0) + vec3(0.42, 0.10, 0.34) * pow(arm * haze, 3.0)) * body * 0.42;
          float sa = a + lr * 0.9 + uSpin * 0.16; vec2 g = vec2(sa * 7.0 / 6.2832 * 3.0, r * 7.0), id = floor(g); id.x = mod(id.x, 21.0);
          vec2 o = vec2(h1(id), h1(id + 7.3)) * 0.7 + 0.15; float on = step(0.45, h1(id + 3.1));
          c += on * smoothstep(0.13, 0.0, length((fract(g) - o) * vec2(r * 1.4 + 0.2, 1.0))) * (0.55 + 0.45 * sin(uT * 3.0 + h1(id) * 40.0)) * step(r, 0.8) * vec3(1.0, 0.94, 0.86);
          float streak = 0.62 + 0.38 * sin(a * 9.0 + uSpin * 2.3) * sin(a * 4.0 - uSpin * 1.3 + 1.0), d = r - 0.875;
          float ring = exp(-d * d / 0.0016) + 0.5 * exp(-abs(d) / 0.05);
          c += (mix(uTint, vec3(1.0, 0.95, 1.0), exp(-d * d / 0.0004) * 0.85)) * ring * streak * uLit;
          c *= smoothstep(1.08, 0.98, r);` : `
          float arm = 0.5 + 0.5 * cos(3.0 * a + lr * 5.2 + uSpin), arm2 = 0.5 + 0.5 * cos(3.0 * a + lr * 5.2 + uSpin + 2.4);
          vec3 c = vec3(0.05, 0.01, 0.14) + (uTint * pow(arm, 2.5) * 1.1 + vec3(0.18, 0.95, 0.82) * pow(arm2, 5.0) * 0.8) * smoothstep(0.1, 0.4, r);
          c = mix(c, vec3(0.0), smoothstep(0.26, 0.12, r)); float d = r - 0.9; c += vec3(0.95, 0.85, 1.0) * exp(-d * d / 0.004);
          c *= uLit;`}
          gl_FragColor = vec4(c, 1.0);
        }` });
  },
  voidDisc(mesh) { // where each point of a round disc is, -1..1 across it as seen from the front
    const pos = mesh.geometry.attributes.position, v = new THREE.Vector3(), P = [], box = new THREE.Box3();
    for (let k = 0; k < pos.count; k++) { v.set(pos.getX(k), pos.getY(k), pos.getZ(k)).applyMatrix4(mesh.matrix); P.push(v.x, v.y); box.expandByPoint(v); }
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), a = new Float32Array(P.length);
    for (let k = 0; k < pos.count; k++) { a[k * 2] = (P[k * 2] - c.x) / (s.x / 2); a[k * 2 + 1] = (P[k * 2 + 1] - c.y) / (s.y / 2); }
    mesh.geometry = mesh.geometry.clone(); mesh.geometry.setAttribute('disc', new THREE.BufferAttribute(a, 2)); mesh.userData.ownGeo = true;
  },
  voidFx(pilotNode, holder) {
    const at = pilotNode.getObjectByName('Fx_void'), portal = pilotNode.getObjectByName('Part_Portal'), head = pilotNode.getObjectByName('Head');
    if (!at || !portal || !head) return null;
    const mats = {}, lit = {};
    pilotNode.traverse(o => {
      if (!o.isMesh) return;
      if (o.material.name === 'Void' || (o.material.name === 'Portal' && o.parent === portal)) {
        const kind = o.material.name === 'Void' ? 'void' : 'portal';
        this.voidDisc(o); o.material = mats[kind] = this.voidShader(kind); o.castShadow = false;
      } else if (/^(Star|Rune)$/.test(o.material.name)) lit[o.material.name] = o.material;
    });
    const halo = this.halo('#b07aff', 1); halo.visible = false; at.add(halo);
    return { portal, head, tip: pilotNode.getObjectByName('Part_HoodTip'), mats, lit, halo, k: 1 / holder.scale.x, h0: head.position.clone(), t: null, open: 1, spin: 0, rate: 1, size: 1, sizeW: 0,
      glow: 1, joy: 0, ouch: 0, jolt: 0, nod: 0, tilt: 0, tipA: 0, tipW: 0, u: null, dust: null, koAt: null };
  },
  updateVoid(fx, t, off, p) {
    const h = fx.hood, dt = h.t == null ? 0 : clamp(t - h.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    h.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, worm = !!(p && p.wormhole), stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0);
    if (ouch > h.ouch + 0.2) h.jolt = 1;
    h.joy = joy; h.ouch = ouch; h.jolt = Math.max(0, h.jolt - dt * 1.7);
    const low = p && p.lives <= 2 && p.maxLives > 3;
    let rate = 0.9, glow = 0.85 + 0.12 * Math.sin(t * 1.9), size = 0.92 + 0.07 * Math.sin(t * 2.3), open = 1 + 0.012 * Math.sin(t * 1.7);
    if (low) { glow = 0.55 + 0.4 * Math.abs(Math.sin(t * 5)); open -= 0.05; }
    if (boost) { rate = 4; glow = 1.5; }
    if (joy > 0) { rate = 5; glow = 1.5 + 0.3 * Math.sin(t * 13); size = 1.2 + 0.12 * Math.sin(t * 13); }
    if (worm) { rate = 5.5; glow = 1.55; size = 1.75 + 0.1 * Math.sin(t * 9); }
    if (stun) { rate = 11 * Math.sin(t * 3); glow = 0.7 + 0.5 * Math.random(); }
    if (h.jolt > 0) { glow = Math.random() < 0.5 ? 1.9 : 0.25; open -= 0.12 * h.jolt; size *= 1 - 0.5 * h.jolt; }
    if (cold) { rate = 0.12; glow = 0.4; size = 0.6; }
    if (off) { // (it closes: slowly, then all at once)
      if (h.koAt == null) h.koAt = t;
      const u = clamp((t - h.koAt) / 1.5, 0, 1); open = 1 - u * u * u; rate = 1 + 9 * u; glow = u < 1 ? 1 + u : 0; size = 0;
    } else h.koAt = null;
    h.rate += (rate - h.rate) * ease(5); h.spin += h.rate * dt; h.glow += (glow - h.glow) * ease(18);
    h.open += (open - h.open) * ease(off ? 14 : 8);
    h.sizeW = (h.sizeW + (size - h.size) * 130 * dt) * Math.max(0, 1 - 9 * dt); h.size = clamp(h.size + h.sizeW * dt, 0.001, 2.1);
    for (const [k, m] of Object.entries(h.mats)) { const U = m.uniforms; U.uT.value = t; U.uSpin.value = h.spin * (k === 'portal' ? 1.8 : 1); U.uLit.value = h.glow; if (k === 'void') U.uOpen.value = Math.max(0.0, h.open); }
    h.portal.scale.setScalar(h.size); h.portal.position.y = h.py == null ? (h.py = h.portal.position.y) : h.py + 0.008 * Math.sin(t * 2.1);
    if (h.lit.Star) h.lit.Star.emissiveIntensity = off ? 0 : 1.1 + 0.6 * Math.sin(t * 3.1);
    if (h.lit.Rune) h.lit.Rune.emissiveIntensity = off ? 0 : 0.75 + 0.35 * Math.sin(t * 1.9) + (joy > 0 || worm || boost ? 0.7 : 0);
    h.halo.visible = !off && h.glow > 1; if (h.halo.visible) { h.halo.scale.setScalar(34 * h.size * h.k * 0.8); h.halo.material.opacity = Math.min(0.5, (h.glow - 0.9) * 0.6); }
    // the hood: it floats, leans back as he laughs, trails his slide; empty, it sags
    let lag = 0;
    if (p && p.u != null) { if (h.u != null && dt > 0) h.v = (h.v || 0) + (clamp((p.u - h.u) / dt / 600, -1.5, 1.5) - (h.v || 0)) * ease(8); h.u = p.u; lag = (h.v || 0) * (h.flip || 1); }
    const nod = off ? 0.1 : joy > 0 ? -0.17 + 0.04 * Math.sin(t * 15) : worm ? 0.13 : h.jolt > 0 ? 0.22 * h.jolt : 0.03 * Math.sin(t * 1.3);
    h.nod += (nod - h.nod) * ease(9); h.tilt += ((off ? 0 : 0.13 * lag + 0.02 * Math.sin(t * 0.9)) - h.tilt) * ease(6);
    h.sag = (h.sag || 0) + ((off ? clamp((t - h.koAt - 1.1) / 0.5, 0, 1) : 0) - (h.sag || 0)) * ease(9);
    h.head.position.y = h.h0.y + (off ? 0 : 0.011 * Math.sin(t * 1.9)) - 0.05 * h.sag;
    h.head.scale.set(1 - 0.05 * h.sag, 1 - 0.27 * h.sag, 1 - 0.14 * h.sag);
    if (h.tip) { h.tipW = (h.tipW + (-h.tipA * 60 + lag * 9 - (h.nod - (h.nod0 || 0)) / Math.max(dt, 0.004) * 2.2) * dt) * Math.max(0, 1 - 3.2 * dt); h.tipA = clamp(h.tipA + h.tipW * dt, -0.5, 0.5); h.nod0 = h.nod; h.tip.rotation.z = h.tipA + 0.05 * Math.sin(t * 1.7); h.tip.rotation.x = 0.07 * Math.sin(t * 2.3) + 0.35 * h.sag; }
    // stardust falling into the portal: a trickle at rest, a flood while the wormhole's open
    if (!h.dust) {
      const n = 44, geo = new THREE.BufferGeometry(), col = new Float32Array(n * 3), pal = ['#e6d4ff', '#a970ff', '#4ff0d6'].map(c => new THREE.Color(c));
      for (let i = 0; i < n; i++) pal[i % 3].toArray(col, i * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-9999), 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dotMap(), size: 4.2, vertexColors: true, transparent: true, alphaTest: 0.05, depthWrite: false }));
      pts.frustumCulled = false; fx.group.add(pts);
      h.dust = { pts, n, q: Array.from({ length: n }, () => ({ a: Math.random() * 6.28, r: 0.4 + Math.random() * 0.6, z: Math.random() - 0.5, u: Math.random(), s: 0.7 + Math.random() * 0.6 })), c: new THREE.Vector3() };
    }
    const D = h.dust, pos = D.pts.geometry.attributes.position, busy = worm || joy > 0, few = busy ? D.n : 12, far = busy ? 34 : 17;
    fx.group.worldToLocal(h.portal.getWorldPosition(D.c));
    D.q.forEach((q, i) => {
      q.u += dt * q.s * (busy ? 1.25 : 0.4); if (q.u > 1) { q.u -= 1; q.a = Math.random() * 6.28; }
      if (off || cold || i >= few) return pos.setXYZ(i, 0, -9999, 0);
      const k = (1 - q.u) ** 1.4, rr = 2 + far * q.r * k, a = q.a + (1 - k) * 5.5; // (spiralling in)
      pos.setXYZ(i, D.c.x + Math.cos(a) * rr, D.c.y + Math.sin(a) * rr, D.c.z + (3 + q.z * 12) * k + 1);
    });
    pos.needsUpdate = true;
  },
  // Star-map symbols of light hanging over his altar (the sled's Fx_rune_<k>): they bob and turn, blaze when he scores or opens a
  // wormhole, and go out with him.
  runeFx(node) {
    const at = [0, 1, 2, 3].map(k => node.getObjectByName('Fx_rune_' + k)).filter(Boolean);
    return at.length ? { at, s: null } : null;
  },
  runeMap(k) {
    this.runeMaps = this.runeMaps || [];
    if (this.runeMaps[k]) return this.runeMaps[k];
    const O = (x, y, r, a0 = 0, a1 = 6.2832, n = 20) => Array.from({ length: n + 1 }, (_, i) => [x + Math.cos(a0 + (a1 - a0) * i / n) * r, y + Math.sin(a0 + (a1 - a0) * i / n) * r]);
    // (the same made-up star-map symbols as on his altar, sled_themes.py star_glyphs: nothing like a letter or a real rune)
    const S = [[O(0, 0, 0.9), O(0, 0, 0.12), O(0.64, 0.64, 0.14)], [[...O(-0.1, 0, 0.9, 0.96, 5.32), ...O(0.38, 0, 0.78, 4.36, 1.92)], O(0.72, 0, 0.13)],
      [[[-0.9, -0.5], [-0.3, 0.25], [0.35, -0.1], [0.9, 0.7]], O(-0.9, -0.5, 0.12), O(-0.3, 0.25, 0.12), O(0.35, -0.1, 0.12), O(0.9, 0.7, 0.12)],
      [Array.from({ length: 30 }, (_, i) => [Math.cos(i / 29 * 9.4) * (0.1 + 0.8 * i / 29), Math.sin(i / 29 * 9.4) * (0.1 + 0.8 * i / 29)])]][k];
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.lineCap = 'round'; g.shadowBlur = 9;
    for (const [col, w] of [['#2fd8bd', 6], ['#d8fff7', 2.8]]) { g.strokeStyle = g.shadowColor = col; g.lineWidth = w; for (const q of S) { g.beginPath(); for (const [x, y] of q) g.lineTo(32 + x * 21, 32 - y * 21); g.stroke(); } }
    const tex = new THREE.CanvasTexture(c); this.sharedMaps.add(tex);
    return (this.runeMaps[k] = tex);
  },
  updateRunes(fx, t, off, p) {
    const R = fx.runes, hot = !!(p && (p.joy > 0 || p.wormhole)), A = this.runeV || (this.runeV = new THREE.Vector3());
    if (!R.s) R.s = R.at.map((_, k) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.runeMap(k), transparent: true, depthWrite: false })); fx.group.add(s); return s; });
    if (off) return;
    R.s.forEach((s, k) => {
      fx.group.worldToLocal(R.at[k].getWorldPosition(A)); s.position.copy(A); s.position.y += 2.2 * Math.sin(t * (hot ? 5 : 1.6) + k * 1.9);
      const z = (hot ? 15 : 11.5) * (1 + 0.06 * Math.sin(t * 3 + k)); s.scale.set(z * (0.35 + 0.65 * Math.abs(Math.cos(t * 0.8 + k))), z, 1);
      s.material.opacity = hot ? 1 : 0.62 + 0.2 * Math.sin(t * 2.2 + k * 2);
    });
  },

  // Haru the battle princess (haru4.py). Her shield arm turns at the shoulder on a spring: at her side at rest, a beat of the
  // shield when she scores, and while her Heart Shield is up she holds it out in front of her, glowing and beating like a
  // heart, and bashes with it as it turns a bolt back. Her ponytail swings behind her slide, her cape sways, hearts fly.
  // Knocked out: the arm drops, the glow dies and the shield is cracked.
  heartMap() {
    if (this.heartTex) return this.heartTex;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const path = s => { g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * Math.PI * 2; g.lineTo(32 + 16 * Math.sin(a) ** 3 * s, 31 - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * s); } g.closePath(); };
    g.shadowColor = '#ff4f92'; g.shadowBlur = 7; g.fillStyle = '#ff4f8e'; path(1.45); g.fill(); g.shadowBlur = 0; g.fillStyle = '#ffd0e2'; path(0.8); g.fill();
    this.heartTex = new THREE.CanvasTexture(c); this.sharedMaps.add(this.heartTex);
    return this.heartTex;
  },
  petalMap() {
    if (this.petalTex) return this.petalTex;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), q = g.createLinearGradient(32, 8, 32, 58);
    q.addColorStop(0, '#ffe3ef'); q.addColorStop(1, '#ff7fb4'); g.fillStyle = q; g.beginPath(); g.moveTo(32, 58); g.bezierCurveTo(6, 44, 10, 12, 27, 7); g.lineTo(32, 14); g.lineTo(37, 7); g.bezierCurveTo(54, 12, 58, 44, 32, 58); g.fill();
    this.petalTex = new THREE.CanvasTexture(c); this.sharedMaps.add(this.petalTex);
    return this.petalTex;
  },
  clothSway(pilotNode, meshes) { // (a cape in the wind, like Chrome's: pinned at the shoulders, freest at the hem)
    pilotNode.updateMatrixWorld(true);
    const toPilot = new THREE.Matrix4().copy(pilotNode.matrixWorld).invert(), wind = { value: 1 }, time = { value: 0 };
    for (const o of meshes) {
      const m = o.material, toP = new THREE.Matrix4().multiplyMatrices(toPilot, o.matrixWorld), fromP = toP.clone().invert();
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { uT: time, uWind: wind, uToP: { value: toP }, uFromP: { value: fromP } });
        sh.vertexShader = 'uniform float uT;\nuniform float uWind;\nuniform mat4 uToP;\nuniform mat4 uFromP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 q = (uToP * vec4(transformed, 1.0)).xyz; float v = clamp((0.44 - q.y) / 0.45, 0.0, 1.0); v *= v;
            float w = sin(uT * 2.6 + q.x * 7.0) * 0.6 + sin(uT * 4.1 - q.x * 11.0) * 0.4;
            transformed += (uFromP * vec4(vec3(0.012 * sin(uT * 1.7 + q.y * 6.0), 0.0, -(0.022 + 0.02 * w)) * v * uWind, 0.0)).xyz; }`);
      };
      m.customProgramCacheKey = () => 'cloth'; m.needsUpdate = true;
    }
    return { wind, time };
  },
  // What she holds, raised (at 1): the arm's lift and swing at the shoulder, then how the shield (or the taller fan) leans away
  // from her, turns and rolls at the hand. Measured to stay clear of her head (turned either way), chest, other arm and the
  // dashboard; the fan low enough that her face shows over it.
  VALOR_POSE: { shield: [-0.32, 0.55, 0.42, -0.3, 0], fan: [-0.05, 0.1, 0.72, -0.1, 0.24] },
  valorFx(pilotNode, holder) {
    const get = n => pilotNode.getObjectByName(n), arm = get('Part_ShieldArm'), shield = get('Part_Shield'), tail = get('Part_Tail'), crack = get('Part_Crack');
    if (!arm || !shield) return null;
    const capes = []; let glow = null, lite = null;
    pilotNode.traverse(o => { if (!o.isMesh) return; const n = o.material.name; if (/^Cape(Lining|Hem|Petal)?$/.test(n)) capes.push(o); else if (n === 'Heart') glow = o.material; else if (n === 'HeartLite') lite = o.material; });
    if (crack) crack.visible = false;
    // (her Blossom Samurai skin: a folding war fan instead of the shield, petals instead of hearts)
    const pin = get('Fx_fan'), blades = pin ? [0, 1, 2, 3, 4, 5, 6].map(k => get('Part_Blade_' + k)).filter(Boolean) : [];
    const fan = blades.length ? { blades, axis: pin.position.clone().normalize(), open: 0.05, w: 0 } : null;
    const halo = this.halo('#ff6aa8', 1); halo.visible = false; shield.add(halo);
    return { fan, arm, shield, tail, crack, glow, lite, halo, k: 1 / holder.scale.x, cloth: this.clothSway(pilotNode, capes), t: null, up: 0, upW: 0, bash: 0, left: 0, joy: 0, ouch: 0, jolt: 0, nod: 0, tilt: 0, tailA: 0, tailW: 0, tailB: 0, tailV: 0, u: null, lv: 0.5, hearts: null, due: 0 };
  },
  updateValor(fx, t, off, p) {
    const h = fx.valor, dt = h.t == null ? 0 : clamp(t - h.t, 0, 0.05), ease = k => Math.min(1, dt * k);
    h.t = t;
    const joy = (p && p.joy) || 0, ouch = (p && p.ouch) || 0, on = !!(p && p.heart) && !off, left = on ? p.heart.left : 0, stun = !!(p && p.stun > 0), cold = !!(p && p.freeze > 0), boost = !!(p && p.boostT > 0), low = p && p.lives <= 2 && p.maxLives > 3;
    if (ouch > h.ouch + 0.2) { h.jolt = 1; h.tailW += 5; }
    let burst = joy > h.joy + 0.2 ? 5 : 0;
    if (h.left > left && !off && ((p && p.heart) || h.left === 1)) { h.bash = 1; burst = 10; } // (a bolt turned back)
    h.joy = joy; h.ouch = ouch; h.left = left; h.jolt = Math.max(0, h.jolt - dt * 1.8); h.bash = Math.max(0, h.bash - dt * 3.2);
    // the shield arm, on a spring: 0 at her side, 1 up in front of her
    const beat = Math.max(0, Math.sin(t * 9.5)) ** 2;
    let want = 0.03 * Math.sin(t * 1.8);
    if (boost) want = 0.38;
    if (joy > 0) want = h.fan ? -0.32 + 0.14 * beat : 0.35 + 0.55 * beat; // (the fan's held low, clear of her smile)
    if (on || h.bash > 0) want = 1 + 0.03 * Math.sin(t * 6);
    if (h.jolt > 0) want = 0.55 * h.jolt;
    if (stun) want = 0.2 + 0.2 * Math.sin(t * 8);
    if (off) want = -0.42;
    for (let left_ = dt; left_ > 1e-5; left_ -= 0.012) { const s = Math.min(0.012, left_); h.upW = (h.upW + (want - h.up) * (off ? 60 : 150) * s) * Math.max(0, 1 - (off ? 6 : 13) * s); h.up += h.upW * s; }
    const thrust = h.bash > 0 ? Math.sin(Math.min(1, (1 - h.bash) * 2.2) * Math.PI) : 0;
    const upF = Math.max(0, h.up), G = h.fan ? this.VALOR_POSE.fan : this.VALOR_POSE.shield;
    h.arm.rotation.set(G[0] * h.up - 0.12 * thrust, G[1] * upF, 0.1 * h.up, 'YXZ'); h.shield.rotation.set(G[2] * upF + 0.12 * thrust, G[3] * upF, G[4] * upF);
    h.shield.scale.setScalar(1 + (on ? 0.13 + 0.05 * beat : 0.03 * Math.max(0, h.up)) + 0.14 * thrust);
    let lv = 0.42 + 0.08 * Math.sin(t * 2.2);
    if (on) lv = 1.15 + 0.55 * beat; if (joy > 0) lv = 0.95 + 0.5 * beat; if (low && !on) lv = 0.25 + 0.6 * Math.max(0, Math.sin(t * 6)); if (h.bash > 0) lv = 2.2; if (cold) lv = 0.12; if (off) lv = 0;
    h.lv += (lv - h.lv) * ease(16);
    if (h.glow) h.glow.emissiveIntensity = h.lv; if (h.lite) h.lite.emissiveIntensity = h.lv * 0.6;
    h.halo.visible = !off && h.lv > 0.85; if (h.halo.visible) { h.halo.scale.setScalar((26 + 6 * beat) * h.k); h.halo.material.opacity = Math.min(0.45, (h.lv - 0.8) * 0.5); }
    if (h.crack) h.crack.visible = !!off;
    if (h.fan) { // the fan: folded at rest, snaps open for her Heart Shield, flutters when she scores, spread a little as she boosts
      const F = h.fan, to = off ? 0.03 : on || h.bash > 0 ? 1 : joy > 0 ? 0.62 + 0.38 * Math.sin(t * 12) : boost ? 0.4 : stun ? 0.3 + 0.3 * Math.sin(t * 9) : 0.05;
      F.w = (F.w + (to - F.open) * 260 * dt) * Math.max(0, 1 - 19 * dt); F.open = clamp(F.open + F.w * dt, 0.02, 1.08);
      F.blades.forEach((b, k) => b.quaternion.setFromAxisAngle(F.axis, -(k - 3) * 0.44 * F.open));
    }
    // her hair and cape trail her slide; her head goes up, proud, when she scores
    let lag = 0;
    if (p && p.u != null) { if (h.u != null && dt > 0) h.v = (h.v || 0) + (clamp((p.u - h.u) / dt / 600, -1.5, 1.5) - (h.v || 0)) * ease(8); h.u = p.u; lag = (h.v || 0) * (h.flip || 1); }
    const nod = off ? 0.05 : joy > 0 ? -0.13 - 0.05 * beat : on ? 0.07 : h.jolt > 0 ? 0.2 * h.jolt : 0.015 * Math.sin(t * 1.6);
    h.tailW = (h.tailW + (-h.tailA * 55 + lag * 13 + (joy > 0 ? 9 * Math.cos(t * 9.5) : 0)) * dt) * Math.max(0, 1 - 2.8 * dt); h.tailA = clamp(h.tailA + h.tailW * dt, -0.6, 0.6);
    h.tailV = (h.tailV + (-h.tailB * 60 - (nod - h.nod) * 60) * dt) * Math.max(0, 1 - 3 * dt); h.tailB = clamp(h.tailB + h.tailV * dt, -0.3, 0.45);
    if (h.tail) { h.tail.rotation.z = h.tailA + (cold || off ? 0 : 0.045 * Math.sin(t * 2.1)); h.tail.rotation.x = h.tailB + (off ? -0.2 : 0.03 * Math.sin(t * 1.5)); }
    h.nod += (nod - h.nod) * ease(10); h.tilt += ((off ? 0 : 0.09 * lag + (joy > 0 ? 0.06 * Math.sin(t * 4.75) : 0)) - h.tilt) * ease(6);
    h.cloth.time.value = t; h.cloth.wind.value += ((off ? 0.1 : cold ? 0 : boost ? 3 : joy > 0 ? 1.8 : 1) - h.cloth.wind.value) * ease(4);
    // hearts: a few floating off the shield while it's up, a shower when she scores or turns a bolt back
    if (!h.hearts) h.hearts = Array.from({ length: 18 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: h.fan ? this.petalMap() : this.heartMap(), transparent: true, depthWrite: false })); s.visible = false; fx.group.add(s); return { s, life: 0, max: 1, v: new THREE.Vector3(), size: 1 }; });
    h.due += dt * (off || cold ? 0 : joy > 0 ? 9 : on ? 4 : h.fan ? 0.9 : 0) + burst; if (off) h.due = 0;
    for (const q of h.hearts) {
      if (q.life <= 0 && h.due >= 1) {
        h.due--; fx.group.worldToLocal(h.shield.getWorldPosition(q.s.position)); const a = Math.random() * 6.28;
        q.s.position.x += Math.cos(a) * 5; q.s.position.y += Math.sin(a) * 5; q.s.position.z += 3; q.v.set(Math.cos(a) * 16, 14 + Math.random() * 16, 6 + Math.random() * 8); q.life = q.max = 0.8 + Math.random() * 0.5; q.size = 4.5 + Math.random() * 4; q.ph = Math.random() * 6;
      }
      if (q.life > 0) { q.life -= dt; q.s.position.addScaledVector(q.v, dt); q.s.position.x += Math.sin(t * 5 + q.ph) * 4 * dt; const u = q.life / q.max; q.s.scale.setScalar(q.size * Math.min(1, (1 - u) * 6 + 0.2)); q.s.material.opacity = Math.min(1, u * 2.2); q.s.material.rotation = h.fan ? q.ph + t * 2.5 * (q.ph > 3 ? 1 : -1) : 0.25 * Math.sin(t * 4 + q.ph); if (h.fan) q.v.y -= 13 * dt; } // (petals tumble and sink)
      q.s.visible = q.life > 0 && !off;
    }
    h.due = Math.min(h.due, 12);
  },

  // Tick's clockwork (tick4.py): the bird in his roof ('Part_Bird', on a spring) pops out and calls three times when he
  // scores or uses Rewind, and once now and then; the pendulum in his chest ('Part_Pendulum') swings, faster when he's
  // racing or nearly out, wildly when he's stunned; the clock on the back of his head ('Part_HandM', 'Part_HandH') runs,
  // and whirls backwards during a Rewind. Frozen, it all all but stops. Knocked out, the bird hangs out on its spring.
  cuckooFx(pilotNode) {
    const bird = pilotNode.getObjectByName('Part_Bird');
    if (!bird) return null;
    return { bird, z0: bird.position.z, y0: bird.position.y, pend: pilotNode.getObjectByName('Part_Pendulum'), hm: pilotNode.getObjectByName('Part_HandM'),
      hh: pilotNode.getObjectByName('Part_HandH'), t: null, ph: 0, turn: 0, amp: 0.28, calls: 0, at: -9, idle: null, joy: 0, rewN: 0, back: -9, out: 0, koAt: null };
  },

  updateCuckoo(c, t, off, p) {
    const dt = c.t == null ? 0 : clamp(t - c.t, 0, 0.05), CALL = 0.62;
    c.t = t;
    if (c.idle == null) c.idle = t + 6 + Math.random() * 10;
    const joy = (p && p.joy) || 0, n = (p && p.rewN) || 0, cold = !!(p && p.freeze > 0), stun = !!(p && p.stun > 0);
    if (joy > c.joy + 0.2) { c.calls = 3; c.at = t; }
    if (n !== c.rewN) { c.rewN = n; if (n) { c.calls = 3; c.at = t; c.back = t + 2.2; } }
    c.joy = joy;
    if (t > c.idle) { c.idle = t + 14 + Math.random() * 12; if (t > c.at + c.calls * CALL && !cold && !stun) { c.calls = 1; c.at = t; } }
    // the bird: how far out it is (0..1), and its nod
    let out = 0, nod = 0;
    if (off) { // (dangling, swinging to a stop)
      if (c.koAt == null) c.koAt = t;
      const u = t - c.koAt;
      out = Math.min(1, u * 5) * 0.9; nod = Math.min(1, u * 3) * 0.95 + Math.exp(-u * 1.3) * 0.5 * Math.sin(u * 13);
    } else {
      c.koAt = null;
      const u = (t - c.at) / CALL, k = Math.floor(u);
      if (u >= 0 && k < c.calls) {
        const q = u - k, lo = k ? 0.3 : 0, hi = k < c.calls - 1 ? 0.3 : 0; // (it only draws half back in between calls)
        const e = Math.min(1, q / 0.24) - 1, pop = 1 + 2.7 * e * e * e + 1.7 * e * e; // (springs out, a little too far)
        const w = clamp((q - 0.62) / 0.38, 0, 1);
        out = q < 0.24 ? lo + (1 - lo) * pop : 1 - (1 - hi) * w * w * (3 - 2 * w);
        nod = 0.42 * Math.sin(Math.PI * clamp((q - 0.12) / 0.5, 0, 1));
      }
    }
    c.out = out;
    c.bird.position.z = c.z0 + 0.13 * out;
    c.bird.position.y = c.y0 - (off ? 0.02 * out : 0);
    c.bird.rotation.x = nod;
    // the pendulum, and the clock behind him
    const back = !off && t < c.back, rate = off ? 0 : cold ? 0.8 : stun ? 15 : back ? -11 : p && p.boostT > 0 ? 9 : p && p.lives <= 2 && p.maxLives > 3 ? 7.5 : 4.2;
    c.ph += dt * rate;
    c.amp += ((off ? 0 : cold ? 0.1 : 0.28) - c.amp) * Math.min(1, dt * 2.5);
    if (c.pend) c.pend.rotation.z = c.amp * Math.sin(c.ph);
    c.turn += dt * (off ? 0 : cold ? 0.05 : back ? -15 : stun ? 11 : 0.7);
    if (c.hm) c.hm.rotation.z = c.turn; // (seen from behind, that's clockwise)
    if (c.hh) c.hh.rotation.z = c.turn / 12;
  },

  // Magna's field lines: dots flowing along each curve (a quadratic from its N marker round its bend to its S marker),
  // red fading to blue on the way; while her magnet's on (Magnet Grab, or a magnet cube) they rush and burn brighter.
  fieldLines(fx, t, p) {
    const f = fx.field, on = p && p.magnet > 0, pos = f.pts.geometry.attributes.position, col = f.pts.geometry.attributes.color;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), q = new THREE.Vector3(), c = new THREE.Color();
    f.ph = (f.ph || 0) + (on ? 1.3 : 0.38) * clamp(t - (f.t == null ? t : f.t), 0, 0.05); f.t = t;
    f.pts.material.size = on ? 7 : 5;
    f.lines.forEach((L, i) => {
      fx.group.worldToLocal(L.a.getWorldPosition(A)); fx.group.worldToLocal(L.b.getWorldPosition(B)); fx.group.worldToLocal(L.c.getWorldPosition(C));
      for (let j = 0; j < f.D; j++) {
        const u = (j / f.D + f.ph + i * 0.37) % 1, w = 1 - u;
        q.copy(A).multiplyScalar(w * w).addScaledVector(C, 2 * u * w).addScaledVector(B, u * u);
        pos.setXYZ(i * f.D + j, q.x, q.y, q.z);
        c.copy(f.red).lerp(f.blue, u); // (N red to S blue; brighter while her magnet's on)
        if (on) c.lerp(f.white, 0.35);
        col.setXYZ(i * f.D + j, c.r, c.g, c.b);
      }
    });
    pos.needsUpdate = col.needsUpdate = true;
  },

  // Chrome's vanity (parts named in chrome4.py): his cape sways in the wind, more when he boosts ('Cape*' materials);
  // his quiff springs up and settles with a gleam when he scores ('Part_Quiff'); now and then he lifts his hand mirror
  // on a telescopic rod to admire himself, turning to look ('Part_Mirror'); a gleam sweeps up his black chrome ('Body').
  // (The model's positions are quantized, so the shaders work through the pilot's own frame, passed in as matrices.)
  vainFx(pilotNode) {
    const mirror = pilotNode.getObjectByName('Part_Mirror'), quiff = pilotNode.getObjectByName('Part_Quiff');
    const capes = [];
    let body = null, rim = null;
    pilotNode.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name;
      if (/^Cape(Lining|Hem)?$/.test(n)) capes.push(o);
      else if (n === 'Body') body = o.material;
      else if (n === 'MirrorGold') rim = o.material;
    });
    if (!mirror || !quiff || !capes.length || !body) return null;
    pilotNode.updateMatrixWorld(true);
    const toPilot = new THREE.Matrix4().copy(pilotNode.matrixWorld).invert();
    const wind = { value: 1 }, time = { value: 0 };
    if (!pilotNode.getObjectByName('Part_Wing_0')) for (const o of capes) { // (Count Chromula's has its own cloth: capeCloth)
      const m = o.material, toP = new THREE.Matrix4().multiplyMatrices(toPilot, o.matrixWorld), fromP = toP.clone().invert();
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { uT: time, uWind: wind, uToP: { value: toP }, uFromP: { value: fromP } });
        sh.vertexShader = 'uniform float uT;\nuniform float uWind;\nuniform mat4 uToP;\nuniform mat4 uFromP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 q = (uToP * vec4(transformed, 1.0)).xyz; // (in the pilot's frame: y up, his back toward -z)
            float v = clamp((0.44 - q.y) / 0.47, 0.0, 1.0); v *= v; // pinned at his shoulders, freest at the hem
            float w = sin(uT * 2.6 + q.x * 7.0) * 0.6 + sin(uT * 4.1 - q.x * 11.0) * 0.4;
            vec3 d = vec3(0.012 * sin(uT * 1.7 + q.y * 6.0), 0.0, -(0.022 + 0.02 * w)) * v * uWind;
            transformed += (uFromP * vec4(d, 0.0)).xyz; }`);
      };
      m.customProgramCacheKey = () => 'cape';
      m.needsUpdate = true;
    }
    const sh = { o: { value: new THREE.Vector3() }, s: { value: 1 }, at: { value: 9 } };
    body.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uShO: sh.o, uShS: sh.s, uSh: sh.at });
      s.vertexShader = 'varying vec3 vShP;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvShP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = 'uniform vec3 uShO;\nuniform float uShS;\nuniform float uSh;\nvarying vec3 vShP;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 q = (vShP - uShO) / uShS; float d = q.y + 0.35 * (q.x + q.z) - uSh; // a slanted band of light, sweeping up him
          totalEmissiveRadiance += vec3(0.8, 0.78, 0.9) * 0.8 * exp(-d * d * 700.0); }`);
    };
    body.customProgramCacheKey = () => 'shine';
    body.needsUpdate = true;
    // the mirror's rod: a thin gold telescope from his hip to the mirror's handle, there only while it's up
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 1, 8), rim || body);
    rod.visible = false;
    mirror.parent.add(rod);
    return { mirror, base: mirror.position.clone(), baseQ: mirror.quaternion.clone(), rod, quiff, quiffX: quiff.rotation.x,
      head: pilotNode.getObjectByName('Head'), wind, time, sh, shineT: 2, mirrorT: 2.5, mirrorAt: -9, flickAt: -9, joyWas: false, admire: 0 };
  },

  updateVain(fx, t, off, p) {
    const v = fx.vain, boost = p && p.boostT > 0;
    v.time.value = t;
    v.wind.value += ((boost ? 2.2 : 1) - v.wind.value) * 0.08;
    // the gleam: up him in 0.7 s, every 4 to 7 s
    if (t >= v.shineT) { v.shineAt = t; v.shineT = t + 4 + Math.random() * 3; }
    const sa = (t - (v.shineAt || -9)) / 0.7;
    v.sh.at.value = sa >= 0 && sa < 1 && !off ? -0.25 + 1.5 * sa : 9;
    fx.node.getWorldPosition(v.sh.o.value);
    v.sh.s.value = fx.node.getWorldScale(new THREE.Vector3()).y;
    // the quiff: springs up off his forehead and settles when he scores, a gleam on it
    const joy = !!(p && p.joy > 0);
    if (joy && !v.joyWas) { v.flickAt = t; const g = fx.glints.find(q => /hair/.test(q.o.name)); if (g) g.at = t + 0.3; }
    v.joyWas = joy;
    const fa = t - v.flickAt;
    v.quiff.rotation.x = v.quiffX + (fa < 1.6 ? -0.5 * Math.sin(fa * 9) * Math.exp(-fa * 2.6) : 0);
    // the mirror: up on its rod, a long admiring look, back down (not while he's hurt, stunned or out)
    if (t >= v.mirrorT) {
      if (!off && p && !(p.ouch > 0) && !(p.stun > 0)) v.mirrorAt = t;
      v.mirrorT = t + 9 + Math.random() * 6;
    }
    const ma = t - v.mirrorAt, D = 2.8;
    let k = off || ma < 0 || ma > D ? 0 : ma < 0.45 ? ma / 0.45 : ma > D - 0.5 ? (D - ma) / 0.5 : 1;
    k = k * k * (3 - 2 * k);
    v.mirror.position.copy(v.base).add(new THREE.Vector3(-0.066, 0.65, 0.3).multiplyScalar(k));
    v.mirror.quaternion.copy(v.baseQ);
    if (k > 0) { v.mirror.rotateY((-2.2 + 0.1 * Math.sin(ma * 3)) * k); v.mirror.rotateZ(0.18 * k); } // (turned to face him, angled now and then)
    v.rod.visible = k > 0.02;
    if (v.rod.visible) {
      const d = v.mirror.position.clone().sub(v.base), l = d.length();
      v.rod.position.copy(v.base).addScaledVector(d, 0.5);
      v.rod.scale.set(1, l, 1);
      v.rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(l));
    }
    v.admire = k; // (riderUpdate turns his head to the mirror by this much)
    if (v.head && k > 0) v.head.rotation.y += (-0.8 - v.head.rotation.y) * k;
  },

  updatePilotFx(fx, t, off, p, down) {
    if (fx.vain) this.updateVain(fx, t, off, p);
    if (fx.junk) { // Magna's hairdo of stuck-on scrap: it rattles when she's hit, a twitch now and then, and while her
      // magnet's on it lifts and buzzes on her head
      const j = fx.junk, hit = p && p.ouch > 0, on = p && p.magnet > 0 && !off;
      if (j.userData.y0 == null) j.userData.y0 = j.position.y;
      if (t >= (fx.twitchT || 0)) { fx.twitchAt = t; fx.twitchT = t + 2.5 + Math.random() * 3; }
      const tw = Math.max(0, 1 - (t - (fx.twitchAt || -9)) / 0.35);
      const shake = off ? 0 : hit ? 0.09 : on ? 0.035 : 0.05 * tw;
      fx.junkLift = (fx.junkLift || 0) + ((on ? 1 : 0) - (fx.junkLift || 0)) * 0.12;
      j.rotation.x = shake * Math.sin(t * 47); j.rotation.z = shake * Math.sin(t * 53 + 1);
      j.position.y = j.userData.y0 + 0.025 * fx.junkLift + (on ? 0.004 * Math.sin(t * 60) : 0);
    }
    if (fx.hook) { // (a part that sways loosely on top, like Magna's magnet antenna; harder when she boosts or is hit)
      const k = p && (p.boostT > 0 || p.ouch > 0) ? 2 : 1;
      fx.hookK = (fx.hookK || 1) + (k - (fx.hookK || 1)) * 0.05;
      fx.hook.rotation.z = 0.13 * fx.hookK * Math.sin(t * 2.1);
      fx.hook.rotation.x = 0.09 * fx.hookK * Math.sin(t * 1.6 + 1.2);
    }
    if (fx.siren) this.updateSiren(fx.siren, t, off, p);
    if (fx.cuckoo) this.updateCuckoo(fx.cuckoo, t, off, p);
    if (fx.jack) this.updateJack(fx.jack, t, off, p);
    if (fx.brain) this.updateBrain(fx, t, off, p);
    if (fx.lab) this.updateLab(fx, t, off, p);
    if (fx.hood) this.updateVoid(fx, t, off, p);
    if (fx.runes) this.updateRunes(fx, t, off, p);
    if (fx.valor) this.updateValor(fx, t, off, p);
    if (fx.captain) this.updateCaptain(fx, t, off, p);
    if (fx.galleon) this.updateGalleon(fx, t, off, p);
    if (fx.steam) this.updateSteam(fx, t, off, p);
    if (fx.derby) this.updateDerby(fx, t, off, p);
    if (fx.storm) this.updateStorm(fx, t, off, p);
    if (fx.viking) this.updateViking(fx, t, off, p);
    if (fx.ninja) this.updateNinja(fx, t, off, p);
    if (fx.count) this.updateCount(fx, t, off, p);
    if (fx.hive) this.updateHive(fx, t, off, p);
    if (fx.mummy) this.updateMummy(fx, t, off, p);
    if (fx.toy) this.updateToy(fx, t, off, p);
    if (fx.time) this.updateTime(fx, t, off, p);
    if (fx.sun) this.updateSun(fx, t, off, p);
    if (fx.tapeEnd && !off) { // (Patch's loose end of duct tape fluttering off the back of his head; wilder when he boosts)
      const k = p && (p.boostT > 0 || p.ouch > 0) ? 1.8 : 1;
      fx.tapeEnd.rotation.x = k * (0.18 * Math.sin(t * 11) + 0.07 * Math.sin(t * 17.3));
      fx.tapeEnd.rotation.z = k * 0.1 * Math.sin(t * 7 + 1);
    }
    if (fx.smokeAt.length) this.pilotSmoke(fx, t, p, down);
    if (fx.glitchy) this.glitchStutter(fx, t, off);
    fx.group.visible = !off;
    for (const g of fx.glows) g.h.visible = !off;
    for (const a of fx.auras) a.h.visible = !off;
    if (fx.glints.length) { // a glint now and then: a little four-point star that flares and fades in a quarter second
      if (t >= fx.glintT) { fx.glintT = t + 0.9 + Math.random() * 1.6; fx.glints[Math.floor(Math.random() * fx.glints.length)].at = t; }
      for (const g of fx.glints) {
        const a = (t - g.at) / 0.28, on = !off && a >= 0 && a < 1;
        g.h.visible = on;
        if (on) { g.h.scale.setScalar(16 * Math.sin(Math.PI * a) * g.k); g.h.material.rotation = a * 0.8; }
      }
    }
    if (off) return;
    if (fx.field) this.fieldLines(fx, t, p);
    if (fx.pixels) this.pixelPops(fx, t);
    const dt = fx.t == null ? 0 : clamp(t - fx.t, 0, 0.05);
    fx.t = t;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), P = [], up = new THREE.Vector3(0, 1, 0);
    let lit = 0;
    for (const a of fx.arcs) {
      if (t >= a.next) { // a new shape, or a gap, a few times a second
        a.next = t + 0.05 + Math.random() * 0.08;
        a.on = Math.random() < a.duty;
        a.offs = Array.from({ length: 7 }, () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5));
      }
      for (const s of a.segs) s.visible = a.on;
      if (!a.on) continue;
      lit++;
      fx.group.worldToLocal(a.a.getWorldPosition(A)); fx.group.worldToLocal(a.b.getWorldPosition(B));
      const len = A.distanceTo(B);
      P.length = 0;
      for (let j = 0; j <= 6; j++) { // the jagged line: wanders off the straight path most in the middle
        const q = A.clone().lerp(B, j / 6);
        if (j > 0 && j < 6) q.addScaledVector(a.offs[j], len * a.jag * Math.sin(Math.PI * j / 6));
        P.push(q);
      }
      a.segs.forEach((s, i) => {
        const j = i >> 1, p0 = P[j], p1 = P[j + 1], d = p1.clone().sub(p0), l = d.length() || 0.001;
        s.position.copy(p0).add(p1).multiplyScalar(0.5);
        s.scale.set(s.userData.w, l, s.userData.w);
        s.quaternion.setFromUnitVectors(up, d.divideScalar(l));
      });
    }
    // sparks: about 22 a second from the emitters, popping out and falling, fading from white-blue to nothing
    fx.spawn += dt * 22;
    const pos = fx.points.geometry.attributes.position, col = fx.points.geometry.attributes.color;
    for (const q of fx.parts) {
      if (q.life <= 0 && fx.spawn >= 1 && fx.emitters.length) {
        fx.spawn--;
        const em = fx.emitters[Math.floor(Math.random() * fx.emitters.length)];
        fx.group.worldToLocal(em.getWorldPosition(q.p));
        q.hot = /^Fx_ember/.test(em.name);
        q.v.set(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).multiplyScalar(70);
        q.life = q.max = 0.3 + Math.random() * 0.35;
      }
      if (q.life > 0) {
        q.life -= dt; q.v.y -= 260 * dt; q.p.addScaledVector(q.v, dt);
      }
    }
    fx.spawn = Math.min(fx.spawn, 2);
    fx.parts.forEach((q, i) => {
      const k = q.life > 0 ? q.life / q.max : 0;
      if (k > 0) pos.setXYZ(i, q.p.x, q.p.y, q.p.z); else pos.setXYZ(i, 0, -9999, 0);
      if (q.hot) col.setXYZ(i, k, 0.55 * k * k + 0.15 * k, 0.1 * k); else col.setXYZ(i, 0.75 * k, 0.95 * k, k); // (embers: yellow-white to deep orange)
    });
    pos.needsUpdate = col.needsUpdate = true;
    // the orb's glow breathes, flaring while arcs are lit; the coil rings flicker
    const flick = 0.75 + 0.25 * Math.sin(t * 9) * Math.sin(t * 23.7);
    for (const g of fx.glows) g.h.scale.setScalar((7 + 3 * flick + lit * 2) * g.k);
    if (fx.sparkMat) fx.sparkMat.emissiveIntensity = fx.sparkBase * (0.55 + 0.6 * flick + 0.15 * lit);
    // the charged bolts: a slow breath with a quick surge every second or so (a pulse of current running through),
    // a soft aura round each that swells with it; far stronger in the dark
    const surge = Math.pow(Math.max(0, Math.sin(t * 5.5)), 12), breath = 0.5 + 0.5 * Math.sin(t * 2.2), boost = fx.neon ? 2.2 : 1;
    if (fx.chargeMat) fx.chargeMat.emissiveIntensity = fx.chargeBase * boost * (0.45 + 0.35 * breath + 1.1 * surge);
    for (const a of fx.auras) {
      const s = (fx.neon ? 13 : 9) * (0.85 + 0.15 * breath + 0.3 * surge + 0.06 * Math.sin(t * 31 + a.ph)); // (kept to the bolt: never over his face)
      a.h.scale.setScalar(s * a.k);
      a.h.material.opacity = (fx.neon ? 0.7 : 0.4) * (0.6 + 0.3 * breath + 0.4 * surge);
    }
  },

  // Smoke from a pilot's Fx_smoke markers (Rusty's exhaust pipes and cannon): soft grey puffs that rise, swell and
  // fade where they came out (left in the arena, so they trail behind the moving sled); a cough of black smoke when
  // it's hit, thick black smoke while it's knocked out. A small pool of sprites, made the first time, in the match.
  pilotSmoke(fx, t, p, down) {
    const root = fx.root || this.root; // (the match's arena; or the bot select's studio)
    if (!root) return;
    if (!fx.puffs) fx.puffs = Array.from({ length: 24 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap(), color: '#9a948e', transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      root.add(s);
      return { s, life: 0, max: 1, v: new THREE.Vector3(), size: 1, grow: 1, dark: false };
    });
    const dt = fx.smokeT == null ? 0 : clamp(t - fx.smokeT, 0, 0.05);
    fx.smokeT = t;
    const loco = !!(fx.steam && fx.steam.wheels.length); // (his engine's stack stands in front of him: small, short puffs)
    const puff = (at, dark, size, rise) => {
      if (fx.steam && !down) dark = false; // (he coughs steam, not smoke)
      if (loco && down) return; // (knocked out: only the chimney on his back smokes, clear of his face)
      if (loco) size *= 0.45;
      const q = fx.puffs.find(q => q.life <= 0);
      if (!q) return;
      root.worldToLocal(at.getWorldPosition(q.s.position));
      q.v.set((Math.random() - 0.5) * 10, rise * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * 10);
      q.s.material.rotation = Math.random() * Math.PI * 2; // (each puff its own lumpy shape)
      q.life = q.max = ((dark ? 1.4 : 1.1) + Math.random() * 0.7) * (loco ? 0.4 : 1);
      q.size = size; q.grow = size * 2.6; q.dark = dark;
      q.s.material.color.set(dark ? '#1c1816' : fx.steam ? '#f2f6fa' : '#8f8984'); // (steam is white)
      q.s.visible = true;
    };
    const hurt = !!(p && p.ouch > 0);
    if (!down) {
      fx.smokeAt.forEach((at, k) => { // the pipes chug a few puffs a second; the cannon lets out a wisp now and then
        const cannon = /_0$/.test(at.name);
        if (t < (fx.puffT[k] || 0)) return;
        fx.puffT[k] = t + (cannon ? 1.6 + Math.random() * 2 : 0.35 + Math.random() * 0.3);
        puff(at, false, cannon ? 6 : 7, cannon ? 14 : 46);
      });
      if (hurt && !fx.hurtWas) for (let k = 0; k < 8; k++) puff(fx.smokeAt[k % fx.smokeAt.length], true, 9, 50); // (the cough)
    } else if (t >= (fx.downT || 0)) { // knocked out: thick black smoke pouring off him
      fx.downT = t + 0.12;
      puff(fx.smokeAt[Math.floor(Math.random() * fx.smokeAt.length)], true, 9, 44);
    }
    fx.hurtWas = hurt;
    for (const q of fx.puffs) {
      if (q.life <= 0) { q.s.visible = false; continue; }
      q.life -= dt;
      const k = 1 - Math.max(0, q.life) / q.max; // (0 to 1 over its life)
      q.v.multiplyScalar(Math.max(0, 1 - 0.9 * dt));
      q.s.position.addScaledVector(q.v, dt);
      q.s.scale.setScalar(q.size + q.grow * k);
      q.s.material.opacity = (q.dark ? 0.95 : 0.8) * Math.min(1, k * 5) * Math.pow(1 - k, 0.7);
    }
  },

  // A glint: a thin four-point star of light, white, soft at its tips.
  glintMap() {
    if (!this.glintTex) {
      const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 64;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 10); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      for (const [w, h] of [[64, 5], [5, 64]]) { const l = g.createRadialGradient(32, 32, 0, 32, 32, 32); l.addColorStop(0, 'rgba(255,255,255,0.95)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(32 - w / 2, 32 - h / 2, w, h); }
      this.glintTex = new THREE.CanvasTexture(c); this.sharedMaps.add(this.glintTex);
    }
    return this.glintTex;
  },

  // A soft, lumpy smoke puff (a few overlapping round blobs), white so a sprite's color tints it.
  smokeMap() {
    if (!this.smokeTex) {
      const c = document.createElement('canvas'), g = c.getContext('2d'), rnd = this.seeded(77);
      c.width = c.height = 64;
      for (const [x, y, r] of [[32, 34, 22], [22, 30, 14], [42, 28, 15], [30, 22, 13], [40, 40, 13], [24, 42, 12]]) {
        const gr = g.createRadialGradient(x, y, 0, x, y, r + rnd() * 3);
        gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      }
      this.smokeTex = new THREE.CanvasTexture(c);
      this.sharedMaps.add(this.smokeTex); // (kept between matches)
    }
    return this.smokeTex;
  },

  // Glitch pixels (Pixel's Fx_pixel markers): small glowing squares in his arcade colors that pop in round him, hang,
  // blink and vanish, drifting up a little. A pool of little cubes in the pilot's effects group, in game units.
  pixelPool(group) {
    const geo = new THREE.BoxGeometry(1, 1, 1), cols = ['#ff3df0', '#3dfcff', '#7bd88f', '#ffd23f'];
    return Array.from({ length: 16 }, (_, k) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: cols[k % cols.length] }));
      m.visible = false;
      group.add(m);
      return { m, life: 0, max: 1, v: 0 };
    });
  },
  pixelPops(fx, t) {
    const dt = fx.pixLast == null ? 0 : clamp(t - fx.pixLast, 0, 0.05);
    fx.pixLast = t;
    if (t >= fx.pixT) { // a pop every quarter second or so, sometimes two
      fx.pixT = t + 0.12 + Math.random() * 0.25;
      const q = fx.pixels.find(q => q.life <= 0);
      if (q) {
        fx.group.worldToLocal(fx.pixelAt[Math.floor(Math.random() * fx.pixelAt.length)].getWorldPosition(q.m.position));
        q.m.position.add(new THREE.Vector3((Math.random() - 0.5) * 22, (Math.random() - 0.3) * 14, (Math.random() - 0.5) * 16));
        q.m.scale.setScalar(1.6 + Math.random() * 2.2);
        q.life = q.max = 0.35 + Math.random() * 0.5; q.v = 6 + Math.random() * 8;
      }
    }
    for (const q of fx.pixels) {
      if (q.life <= 0) { q.m.visible = false; continue; }
      q.life -= dt;
      q.m.position.y += q.v * dt;
      const k = q.life / q.max; // (1 to 0)
      q.m.visible = k > 0.35 || Math.floor(t * 24) % 2 === 0; // (blinks out at the end)
    }
  },

  // Glitchy bots (GLITCHY): every few seconds the whole pilot judders for a split second, like a bad signal: it
  // jumps sideways a little a few times, its height flickering, then snaps back.
  GLITCHY: { pixel: true },
  glitchStutter(fx, t, off) {
    const n = fx.node;
    if (!fx.stutter) fx.stutter = { next: t + 2 + Math.random() * 2, end: 0, x: n.position.x, sy: n.scale.y };
    const s = fx.stutter;
    if (!off && t >= s.next) { s.end = t + 0.16 + Math.random() * 0.1; s.next = t + 2.5 + Math.random() * 2.5; }
    if (!off && t < s.end) {
      const f = Math.floor(t * 30); // (a new jump every frame or two)
      n.position.x = s.x + (((f * 7919) % 13) / 13 - 0.5) * 0.09;
      n.scale.y = s.sy * (1 + (((f * 104729) % 7) / 7 - 0.5) * 0.08);
    } else { n.position.x = s.x; n.scale.y = s.sy; }
  },

  // Old, rusted necks (CREAKY): the head sticks until what it watches has moved well away, then jerks round in fits
  // and starts with a shudder and stops with a jolt, instead of gliding.
  CREAKY: { rusty: true },
  creakyTurn(bot, want, t) {
    const c = bot.creak = bot.creak || { y: want, moving: false, t, jolt: 0 };
    const dt = clamp(t - c.t, 0, 0.05);
    c.t = t;
    const d = want - c.y;
    if (!c.moving && Math.abs(d) > 0.22) c.moving = true;
    if (c.moving) {
      c.y += Math.sign(d) * Math.min(Math.abs(d), 2.6 * dt * (0.3 + 0.7 * Math.abs(Math.sin(t * 17))));
      if (Math.abs(want - c.y) < 0.02) { c.moving = false; c.jolt = 0.14; }
    }
    c.jolt = Math.max(0, c.jolt - dt);
    return c.y + (c.moving ? Math.sin(t * 47) * 0.02 : 0) + c.jolt * Math.sin(t * 60) * 0.35;
  },

  // Turn the parts of a bot that move by themselves (a cog, a propeller, a clock hand, a floating pixel...).
  AXES: { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) },
  spinBot(bot, t) {
    for (const s of bot.spin) {
      if (s.swing !== undefined) { s.o.position.x = Math.sin(t * 22) * 2.4; continue; } // the alarm hammer rattles
      if (s.q0) { s.o.quaternion.copy(s.q0); s.o.rotateOnAxis(this.AXES[s.axis || 'y'], t * s.v); }
      else s.o.rotation[s.axis || 'y'] = t * s.v;
      if (s.bob !== undefined) s.o.position.y = s.bob + Math.sin(t * 3) * 1.5;
    }
  },

  // A bolt: a shiny ball with a hex-nut band, and a ring in the color of whoever hit it last.
  // A white ring with a dark edge (reads on any background), for the bolts' see-through outline.
  ghostRingMap() {
    if (!this.ghostTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      g.lineWidth = 9; g.strokeStyle = 'rgba(10,12,20,0.6)'; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
      this.ghostTex = new THREE.CanvasTexture(c);
    }
    return this.ghostTex;
  },

  makeBolt() {
    const g = new THREE.Group();
    this.root.add(g);
    const r = CFG.ballRadius + 1, mat = mat3('#dce6f2', { metalness: 0.75, roughness: 0.25 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat);
    ball.castShadow = true;
    ball.rotation.order = 'YXZ';
    g.add(ball);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 1.2, r + 1.2, 5, 6), mat3('#7d849c', { metalness: 0.6, roughness: 0.35 }));
    band.rotation.x = Math.PI / 2;
    ball.add(band);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 5, 1.8, 6, 28), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -r + 2;
    g.add(ring);
    const o = { g, ball, band, mat, ring, ringMat, roll: 0, px: 0, py: 0 };
    // an outline drawn through everything, shown while it's beside a corner pillar (a near one can hide it)
    o.ghost = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.ghostRingMap(), transparent: true, opacity: 0.75,
      depthTest: false, depthWrite: false }));
    o.ghost.scale.set(30, 30, 1);
    o.ghost.renderOrder = 999;
    o.ghost.visible = false;
    g.add(o.ghost);
    o.mag = this.halo(POWERUPS.magnet.color, 70); // around a bolt a magnet is holding
    g.add(o.mag);
    if (this.neon) { // no glow at all: a dark bolt that only shows when a headlight catches it
      mat.color.set('#9aa3b8');
      ring.visible = false;
    }
    return o;
  },

  // ---------- every frame ----------

  update(m) {
    const { CX, CY } = ARENA, t = m.time, cp = this.camPos, cl = this.camLook;
    if (this.cinematic) { // the title screen: swinging slowly to and fro in front, the arena framed right of the menu
      const C = this.CINE, a = C.swing * Math.sin(0.35 + t * 0.075); // (CINE: its arc, kept clear of backdrop pieces, see cineBlocks)
      this.camera.position.set(Math.sin(a) * C.r, C.h, Math.cos(a) * C.r);
      this.camera.lookAt(0, C.look, 0);
      this.camera.setViewOffset(W + 2 * SCREEN.ex, H, -(W + 2 * SCREEN.ex) * 0.215, 0, W + 2 * SCREEN.ex, H);
    } else {
      if (this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
      const ec = m.stage && m.stage.epic && m.boss ? this.epicCam(m, cp, cl) // (the final boss's camera work)
        : m.boss && m.boss.sled ? this.captainCam(m, cp, cl) // (Rustbeard's: rustbeard.js)
        : m.stage && m.stage.bonus && m.cine > 0 ? this.bonusCam(m, cp, cl) : null; // (the bonus stage's intro)
      this.fpP = null; this.fpHide = null;
      const ct = !ec ? this.camPreset(m) : null; // (the player's camera choice)
      const fov = ct ? ct.fov : this.fov;
      if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      const pp = ec ? ec.p : ct ? ct.p : cp, ll = ec ? ec.l : ct ? ct.l : cl;
      this.camera.position.set(pp.x, pp.y, pp.z); // (no screen shake: it's been removed)
      this.camera.lookAt(ll.x, ll.y, ll.z);
    }
    const tl = m.tilt; // the vault floor really tips (bolts roll the same way in the game)
    const tk = m.stage && m.stage.thunder ? THUNDER.look : 0.09; // (the Thunder Works' dock lurches further)
    this.root.rotation.set(tl ? tl.y * tk : 0, 0, tl ? -tl.x * tk : 0);

    const step = clamp((t - (this.lastT == null ? t : this.lastT)) * 2.6, 0, 1); // (the blockers' rise and fall)
    if (this.cores) this.animateCores(m, clamp(t - (this.lastT == null ? t : this.lastT), 0, 0.1));
    this.lastT = t;
    for (let i = 0; i < 4; i++) {
      const p = m.wallOwner(i) || { alive: false };
      // (a sled-riding boss keeps the top goal open; on its U-track only the wall it's docked at, the others sealed)
      const B = m.boss, bp = B && B.p && (B.track ? i > 0 : i === 2) ? (B.track && B.dock !== i && B.hp > 0 ? { alive: false } : B.p) : p;
      // a goal shutting rises out of the floor; one opening sinks back down into it
      const bl = this.blockers[i], want = !bp.alive && p !== m.winner ? 1 : 0, u = bl.userData;
      u.k = u.k == null ? want : u.k + clamp(want - u.k, -step, step);
      bl.visible = u.k > 0.01;
      bl.position.y = u.y0 - (1 - u.k) * 48;
      // the goal's barrier: Force Field / Junk Wall, or Haru's Heart Shield (pink), from whoever rides this wall
      // (or Patch's Duct Tape: teal, till a bolt tears it)
      const q = m.riders[i].find(r => r.alive && (r.shield > 0 || r.heart || r.tape)) || p;
      const sh = this.shields[i], heart = !!q.heart && q.shield <= 0, tape = !!q.tape && q.shield <= 0 && !heart;
      sh.visible = !!q.alive && (q.shield > 0 || heart || tape);
      if (sh.visible) {
        const c = heart ? ABILITIES.heart.color : tape ? ABILITIES.fix.color : POWERUPS.shield.color;
        sh.material.color.set(c); sh.material.emissive.set(c);
        sh.material.opacity = heart ? 0.45 + Math.sin(t * 6) * 0.15 : tape ? 0.6 : 0.5;
      }
    }

    for (const mo of this.mouths) {
      const pl = mo.pl, lit = m.vault ? pl.need > 0 : m.pending.some(q => q.chute === pl);
      mo.ringMat.emissiveIntensity = pl.flash > 0 ? 1.4 : lit ? 0.8 + Math.sin(t * 8) * 0.3 : 0.15;
      mo.ring.scale.setScalar(1 + pl.flash * 0.5);
      if (mo.halo) mo.halo.material.opacity = lit ? 0.9 : 0.25;
      if (mo.sign) this.paintSign(mo, pl);
    }

    this.placeHazards(m);
    this.animateBackdrop(m);
    if (this.jets && this.jets.length) this.animateJets(m);
    if (this.blackout) this.lightArena(m);
    this.frameNo = (this.frameNo || 0) + 1;
    for (const d of this.displays) { // repainted every other frame, two screens at a time
      if ((this.frameNo + d.n) % 2) continue;
      this.paintDisplay(d, m);
      this.paintLeds(d, m);
      d.tex.needsUpdate = true;
    }
    this.placeBoss(m);
    if (m.boss && this.bossParts && this.bossParts.v5) this.scrapKing(m, m.boss, this.bossParts); // (junkking.js)
    if (m.stage && m.stage.epic && m.boss && this.bossParts && this.bossParts.v3) this.epicShow(m, m.boss, this.bossParts);
    this.placeWeather(m);
    m.players.forEach((p, i) => this.placeSled(m, p, this.sleds[i]));
    this.animateWrecks(m);
    this.animatePowers(m);
    if (this.vaultParts) this.animateVault(m);

    while (this.bolts.length < m.balls.length) this.bolts.push(this.makeBolt());
    this.bolts.forEach((o, k) => {
      const b = m.balls[k];
      o.g.visible = !!b;
      if (!b) return;
      if (!o.on) { o.px = b.x; o.py = b.y; }
      o.on = true;
      const moved = Math.hypot(b.x - o.px, b.y - o.py);
      o.roll += moved / (b.r + 1); // it really rolls
      o.px = b.x; o.py = b.y;
      // a caught bolt stays on the floor against the sled, in a magnetic glow (on the wall nearest the camera its outline
      // shows through the sled)
      o.g.position.set(b.x - CX, b.r + 1 + (b.grab && b.grab.hand ? 30 + b.grab.hand.h * 150 // (in the King's fist)
        : b.grab && m.boss && m.boss.sled ? (m.boss.def.giant ? m.boss.def.giant.hold : 20) : 0), b.y - CY); // (in Rustbeard's hold: up on his deck)
      if (b.grab && m.boss && m.boss.sled) this.holdSpot(o.g, b); // (on Rustbeard's rail)
      o.mag.visible = !!b.held;
      o.ghost.visible = b.held ? m.players[b.held.p].i === (m.view || 0) : !this.neon && m.pillars.some(pl => Math.hypot(b.x - pl.x, b.y - pl.y) < CFG.pillar + 60);
      o.ghost.material.opacity = b.held ? 0.35 : 0.75;
      if (b.vx || b.vy) o.ball.rotation.y = Math.atan2(b.vx, b.vy);
      o.ball.rotation.x = o.roll;
      // its look: the Blender ball of whoever hit it last (Match.boltSkin). An ability or power-up it carries, and
      // the dark neon arena, show on the plain sphere instead, so they always read clearly.
      // (the color language: a bolt that costs 2 lives glows red-hot, one that stuns or slows ice blue, one on a tricky
      // path violet: boltKind, BOLT_DANGER)
      const kind = boltKind(b), want = m.boltSkin(b), id = this.ballNode(want) ? want : want.split('__')[0], plain = !!kind || this.neon;
      if (o.skinId !== id) {
        if (o.skinNode) o.skinNode.visible = false;
        o.skins = o.skins || {};
        if (!(id in o.skins)) { o.skins[id] = this.ballModel(id); if (o.skins[id]) o.ball.add(o.skins[id]); }
        o.skinNode = o.skins[id];
        o.skinId = id;
      }
      const model = !!o.skinNode && !plain;
      if (o.skinNode) o.skinNode.visible = model;
      o.mat.visible = o.band.material.visible = !model;
      o.mat.color.set(SKIN_3D[id] || SKIN_3D.nut);
      o.mat.emissive.set(id === 'plasma' ? '#9d4edd' : '#000000');
      o.mat.emissiveIntensity = 0.5;
      o.ring.visible = (b.owner >= 0 || !!b.carry) && !this.neon;
      if (b.owner >= 0) o.ringMat.color.set(m.players[b.owner].char.color);
      if (b.carry) o.ringMat.color.set(POWERUPS[b.carry].color).multiplyScalar(0.7 + 0.3 * Math.sin(t * 10)); // (carrying a cube: its color, pulsing)
      if (this.neon) { // dark: only headlights show it (Neon World's glow in its neon's color, till the power cuts)
        o.mat.color.set('#9aa3b8');
        // (a steady near-white glow, whatever color the neon is: it always stands out from the floor)
        if (m.neonGlow) { o.mat.emissive.set(NEON.bolt); o.mat.emissiveIntensity = 0.6 * Math.max(0.15, m.neonGlow.level); } else o.mat.emissiveIntensity = 0;
      }
      // what it carries, in the color language: red-hot (a big dark one while it's a Wrecking Ball), ice blue (crackling
      // while it's a Lightning Shot), violet (a Glitch or Curve bolt)
      o.g.scale.setScalar(b.r / CFG.ballRadius);
      if (kind === 'danger') { o.mat.color.set(b.heavy > 0 ? '#3a1714' : '#ff8a6a'); o.mat.emissive.set(BOLT_DANGER.danger); o.mat.emissiveIntensity = (b.heavy > 0 ? 0.55 : 0.85) + 0.25 * Math.sin(t * 14); }
      else if (kind === 'ice') { o.mat.color.set('#e4f8ff'); o.mat.emissive.set(BOLT_DANGER.ice); o.mat.emissiveIntensity = b.charged || b.volt ? 0.5 + Math.random() * 0.9 : 0.65; }
      else if (kind === 'tricky') { o.mat.color.set('#efe4ff'); o.mat.emissive.set(BOLT_DANGER.tricky); o.mat.emissiveIntensity = 0.7 + 0.2 * Math.sin(t * 9); }
      if (b.glitch > 0 && Math.random() < 0.25) o.g.visible = false;
      if (b.inWell > 0) o.g.visible = false; // (inside the Gravity Well)
    });
    // neon: the pillars' LEDs chase, the goal lines flash white when a goal goes in and go dark when their bot is out
    const ng = this.neon && m.neonGlow; // (Neon World: its lights' colors and power, see SkyNeon)
    for (const l of this.leds) {
      const w = 0.35 + 0.65 * Math.max(0, Math.sin(t * 5 - l.k * 0.9));
      if (ng) l.mat.color.set(l.k >= 10 ? ng.color2 : ng.color).multiplyScalar(w * (0.03 + 0.97 * ng.level));
      else l.mat.color.set(l.base).multiplyScalar(w);
    }
    for (const gg of this.goalGlows) {
      const p = gg.p;
      gg.mat.color.set(p.lifeFlash > 0 && Math.floor(p.lifeFlash * 16) % 2 ? '#ffffff' : p.char.color);
      // a bolt about to reach your core: your goal line flashes red, faster and stronger the closer it is
      if (p.threat > 0 && p.alive && !(p.lifeFlash > 0)) gg.mat.color.lerp(this.dangerCol || (this.dangerCol = new THREE.Color(BOLT_DANGER.danger)), p.threat * (0.55 + 0.45 * Math.sin(t * (14 + 16 * p.threat))));
      if (!p.alive) gg.mat.color.multiplyScalar(0.15);
    }
    for (let k = m.balls.length; k < this.bolts.length; k++) this.bolts[k].on = false;
  },

  placeHazards(m) {
    const { CX, CY } = ARENA, t = m.time;
    m.crates.forEach((c, k) => { // riding the belt, or sinking into / rising out of a hatch
      const g = this.crateMeshes[k];
      g.visible = c.scale > 0;
      g.position.set(c.x - CX, -(1 - c.scale) * 38, c.y - CY);
    });
    const rushing = m.ev && m.ev.name === 'rush';
    for (const hm of this.hopperMeshes) { // the ring pulses before a hopper fires and flashes as it does
      const h = hm.h;
      hm.ringMat.emissiveIntensity = h.warn > 0 || rushing ? 0.6 + Math.sin(t * 18) * 0.5 : h.flash > 0 ? 1.2 : 0.05;
    }
    const dark = m.light() < 0.5;
    this.buoys.forEach((tr, k) => { // buoys bob (and drift or orbit); a hit flashes them; beacons light up in the dark
      tr.g.position.set(tr.bp.x - CX, 0, tr.bp.y - CY);
      if (tr.buoy) tr.body.position.y = 16 + Math.sin(t * 2.2 + k * 1.7) * 3;
      tr.mt.emissive.set(tr.bp.flash > 0 ? '#9aa3bd' : '#000000');
      tr.mt.emissiveIntensity = tr.bp.flash > 0 ? 0.8 : 0;
      if (tr.lampMat) { tr.lampMat.color.set(dark ? '#fff4c8' : '#4a4636'); tr.halo.visible = dark; }
    });
    for (const lv of this.lavaLights) { // lava pools come and go, swell when they erupt, and cool to a dark crust
      const pool = lv.pool, s = Math.max(0.001, pool.r / (pool.r0 || pool.r || 1)), on = pool.r > 1;
      lv.glow.visible = lv.rim.visible = on;
      const cool = pool.state === 'cooling' ? pool.t / LAVA.cool : pool.hot ? 0 : 1;
      lv.glow.material.color.set('#ff7a2f').lerp(new THREE.Color('#2a1a18'), cool);
      lv.light.intensity = on ? (1 - cool) * (1 + Math.sin(t * 3 + lv.k) * 0.3) : 0;
      lv.glow.position.set(pool.x - CX, 0.6, pool.y - CY);
      lv.glow.scale.setScalar(s);
      lv.rim.position.set(pool.x - CX, 2, pool.y - CY);
      lv.rim.scale.set(s, s, 1);
      lv.light.position.set(pool.x - CX, 30, pool.y - CY);
    }
    if (this.armMesh) {
      this.armMesh.rotation.y = -m.arm.a;
      this.armBlades.scale.x = Math.max(0.001, m.arm.ext);
      this.armBlades.visible = m.arm.ext > 0.02;
    }
    const tw = m.twister;
    this.twisterMesh.visible = !!tw;
    if (tw) {
      this.twisterMesh.position.set(tw.x - CX, 95, tw.y - CY);
      this.twisterMesh.rotation.y = -tw.a;
      this.twisterMesh.scale.setScalar(Math.min(1, tw.t / 0.5, (7 - tw.t) / 0.5 + 0.1));
    }
    // junk blocks: landed ones (blinking before they crumble), and ones still falling onto their shadow
    const junk = [...m.blocks.map(bl => ({ x: bl.x, y: bl.y, h: 0, rot: bl.rot, hide: bl.life < 1.5 && Math.floor(bl.life * 8) % 2 === 0 })),
      ...m.drops.map(dr => ({ x: dr.x, y: dr.y, h: (dr.t / 1.1) * 520, rot: 0 }))];
    while (this.junk.length < junk.length) this.junk.push(this.makeJunk());
    this.junk.forEach((mesh, k) => {
      const j = junk[k];
      mesh.visible = !!j && !j.hide;
      if (j) { mesh.position.set(j.x - CX, 22 + j.h, j.y - CY); mesh.rotation.y = j.rot || 0; }
    });
    this.placeCrates(m);
    m.sky.forEach((h, k) => h.place3d(this, this.skyParts[k]));
  },

  // The bots' abilities, so everyone can see them (Match.abilityState): while one's on, a glowing ring circles the
  // sled on the floor and a badge floats over its pilot (the ability's icon, a ring of time draining round it, or
  // what it's waiting for: NEXT HIT, 2 LEFT...). Using one: a column of energy shoots up out of the sled and a
  // shockwave spreads over the floor, in the ability's color. Per sled, made on first use in each match.
  animatePowers(m) {
    const t = m.time;
    m.players.forEach((p, i) => {
      const s = this.sleds[i];
      if (!s || !p.ability || p.sitOut || p.absent) return;
      let W = s.pw;
      if (!W) {
        const col = p.ability.color, aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.fxMat('fx_ring', col, 0.9));
        aura.rotation.order = 'YXZ'; aura.renderOrder = 3;
        const cv = document.createElement('canvas'); cv.width = cv.height = 128;
        const tex = new THREE.CanvasTexture(cv), badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
        badge.scale.set(36, 36, 1); badge.renderOrder = 6;
        const colGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true); colGeo.translate(0, 0.5, 0);
        const cc = [], pos = colGeo.attributes.position; // (bright at the foot, gone at the top)
        for (let k = 0; k < pos.count; k++) { const v = 1 - pos.getY(k); cc.push(v, v, v); }
        colGeo.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
        const column = new THREE.Mesh(colGeo, this.fxMat('fx_streaks', col, 1, true, true)), shock = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.fxMat('fx_ring', col, 1));
        shock.rotation.x = -Math.PI / 2;
        for (const o of [aura, badge, column, shock]) { o.visible = false; o.castShadow = false; o.frustumCulled = false; this.root.add(o); }
        W = s.pw = { aura, badge, cv, tex, column, shock, key: '', lastAt: p.abilityAt == null ? -1 : p.abilityAt, burst: 0 };
      }
      const st = p === m.winner ? { on: false } : m.abilityState(p), pos = s.g.position, len = m.paddleLen(p);
      // the aura and badge, while it's on
      W.aura.visible = W.badge.visible = st.on && s.g.visible;
      if ((p.fixN || 0) !== (W.fixN || 0)) { W.fixN = p.fixN; W.quiet = t + 3.5; } // (Patch: the badge waits while his siren wails, or it'd hide it and his face)
      if (p.char.id === 'nugget' && p.abilityAt != null && p.abilityAt !== W.jackAt) { W.jackAt = p.abilityAt; W.quiet = t + 2.6; } // (Nugget: his brain storm shows first)
      if (p.char.id === 'haru' && p.abilityAt != null && p.abilityAt !== W.jackAt) { W.jackAt = p.abilityAt; W.quiet = t + 1.8; } // (Haru: her shield goes up first)
      if (p.char.id === 'nova' && p.abilityAt != null && p.abilityAt !== W.jackAt) { W.jackAt = p.abilityAt; W.quiet = t + 1.8; } // (Nova: his portal tears open first)
      if (p.char.id === 'spinner' && p.abilityAt != null && p.abilityAt !== W.jackAt) { W.jackAt = p.abilityAt; W.quiet = t + 1.3; } // (Spinner: it waits till he's sprung out of his box)
      if (t < (W.quiet || 0)) W.badge.visible = false;
      if (st.on) {
        W.aura.position.set(pos.x, 0.8, pos.z); W.aura.rotation.set(-Math.PI / 2, s.g.rotation.y, 0);
        const k = 1 + 0.05 * Math.sin(t * 6);
        W.aura.scale.set(len * 1.3 * k, len * 0.85 * k, 1);
        W.aura.material.opacity = 0.55 + 0.3 * Math.sin(t * 6);
        W.badge.position.set(pos.x, 62, pos.z); // (under the lives bar, over the pilot)
        const frac = st.frac == null ? null : Math.round(clamp(st.frac, 0, 1) * 40) / 40, blink = st.frac == null && Math.floor(t * 3) % 2;
        const key = `${frac}|${st.wait || ''}|${blink}`;
        if (key !== W.key) { W.key = key; this.paintPowerBadge(W, p.char.ability, frac, st.wait, blink); }
      }
      // the burst, when it's used
      if (p.abilityAt != null && p.abilityAt !== W.lastAt) { W.lastAt = p.abilityAt; W.burst = 1; }
      if (W.burst > 0) {
        W.burst = Math.max(0, W.burst - (t - (W.bt == null ? t : W.bt)) / 0.75);
        const k = 1 - W.burst, e = 1 - (1 - k) * (1 - k);
        W.column.visible = W.shock.visible = W.burst > 0;
        W.column.position.set(pos.x, 0, pos.z); W.column.scale.set(26 + e * 26, 30 + e * 170, 26 + e * 26);
        W.column.material.opacity = Math.min(1, W.burst * 1.6);
        W.shock.position.set(pos.x, 1, pos.z); W.shock.scale.setScalar(40 + e * 340);
        W.shock.material.opacity = W.burst;
      }
      W.bt = t;
    });
  },
  // The badge over a sled: its ability's icon on a dark disc, with the time left as a ring round it (frac), or a
  // blinking ring and what it's waiting for under the icon (wait).
  paintPowerBadge(W, id, frac, wait, blink) {
    const g = W.cv.getContext('2d'), c = 64, a = ABILITIES[id];
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(10,12,30,0.85)'; g.beginPath(); g.arc(c, c, 52, 0, Math.PI * 2); g.fill();
    g.lineWidth = 9; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,0.15)';
    g.beginPath(); g.arc(c, c, 52, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = a.color;
    if (frac != null) { g.beginPath(); g.arc(c, c, 52, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); g.stroke(); }
    else if (!blink) { g.beginPath(); g.arc(c, c, 52, 0, Math.PI * 2); g.stroke(); }
    drawAbilityBadge(g, id, c, wait ? c - 8 : c, 32);
    if (wait) {
      g.font = 'bold 17px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 4; g.strokeStyle = '#10142e'; g.strokeText(wait, c, c + 34); g.fillStyle = '#ffffff'; g.fillText(wait, c, c + 34);
    }
    W.tex.needsUpdate = true;
  },
  // Scrapped bots' wrecks (see placeSled: powered down): a thin trail of dark smoke curling up off each, and now and
  // then a spark spitting from it. One small pool of sprites for all of them, made on first use in each match.
  animateWrecks(m) {
    const t = m.time + (m.winner ? m.victoryT : 0), dt = clamp(t - (this.wreckT == null ? t : this.wreckT), 0, 0.1);
    this.wreckT = t;
    const down = m.players.filter(p => !p.alive && p.koAt != null && !(m.boss && m.boss.p === p) && m.winner !== p);
    if (!down.length && !this.wreck) return;
    if (!this.wreck) {
      const tex = this.puffTexture(), spark = this.fxTex('fx_spark'), W = this.wreck = { puffs: [], sparks: [], tex };
      for (let k = 0; k < 36; k++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#9aa0ae', transparent: true, depthWrite: false }));
        s.visible = false; s.userData = { life: 0 }; this.root.add(s); W.puffs.push(s);
      }
      for (let k = 0; k < 8; k++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, color: '#ffe9a0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        s.visible = false; s.userData = { life: 0 }; this.root.add(s); W.sparks.push(s);
      }
    }
    const W = this.wreck, spot = (p, up) => { // somewhere on the wreck (in the root's space)
      const [x, z] = toWorld(p.i, p.u + rand(-1, 1) * CFG.paddleLen * p.char.size * 0.3, CFG.paddleInset + rand(-6, 8));
      return [x - ARENA.CX, up, z - ARENA.CY];
    };
    for (const p of down) {
      p.smokeT = (p.smokeT || 0) - dt;
      if (p.smokeT <= 0 && dt > 0) { // a puff (thicker in the first seconds after it goes down)
        p.smokeT = t - p.koAt < 3 ? 0.12 : 0.32;
        const s = W.puffs.find(q => q.userData.life <= 0);
        if (s) { s.position.set(...spot(p, 22)); Object.assign(s.userData, { life: 1, max: rand(1.6, 2.4), vx: rand(-4, 4), vz: rand(-4, 4), r: rand(10, 16) }); s.visible = true; }
      }
      if (dt > 0 && Math.random() < dt * 0.9) { // a spark
        const s = W.sparks.find(q => q.userData.life <= 0);
        if (s) { s.position.set(...spot(p, rand(14, 30))); s.userData.life = 1; s.userData.max = rand(0.1, 0.2); s.scale.setScalar(rand(12, 22)); s.visible = true; }
      }
    }
    for (const s of W.puffs) {
      const d = s.userData;
      if (d.life <= 0) continue;
      d.life -= dt / d.max;
      if (d.life <= 0) { s.visible = false; continue; }
      const k = 1 - d.life;
      s.position.x += d.vx * dt; s.position.z += d.vz * dt; s.position.y += (16 + k * 10) * dt;
      s.scale.setScalar(d.r * (1 + k * 2.2));
      s.material.opacity = Math.sin(Math.min(1, k * 4) * Math.PI / 2) * d.life * 0.7;
    }
    for (const s of W.sparks) {
      const d = s.userData;
      if (d.life <= 0) continue;
      d.life -= dt / d.max;
      s.visible = d.life > 0; s.material.opacity = Math.max(0, d.life);
    }
  },
  placeSled(m, p, s) {
    const win = p === m.winner, t = m.time, side = SIDES[p.i], len = m.paddleLen(p) / CFG.paddleLen;
    const facing = Math.atan2(side.nx, side.ny);
    s.mirror.visible = p.alive && !win && p.mirror > 0;
    if (s.mirror.visible) {
      const [mx, my] = toWorld(p.i, ARENA.S - p.u, CFG.paddleInset);
      s.mirror.position.set(mx - ARENA.CX, 0, my - ARENA.CY);
      s.mirror.rotation.y = facing;
      s.mHull.scale.x = len;
      s.mNose.scale.set(len, len, 1);
      s.mBump.scale.set(len, len, 1);
      if (s.mShell) { s.mShell.scale.set(len, 1, len); s.mShell.position.z = 0.11 * (1 - len); }
    }
    s.turret.visible = p.alive && !!p.turret;
    if (p.turret) {
      const [tx, ty] = toWorld(p.i, p.turret.u, 8);
      s.turret.position.set(tx - ARENA.CX, 0, ty - ARENA.CY);
      s.turret.rotation.y = facing;
      s.turretMat.emissiveIntensity = p.turret.flash > 0 ? 0.8 : 0;
      const head = s.turret.getObjectByName('head'), sh = p.turret.shot; // (aimed where it last fired, with a kick back)
      if (head && sh) {
        let a = Math.atan2(sh[0], sh[1]) - facing;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        head.rotation.y = a;
        head.position.set(-Math.sin(a) * p.turret.flash * 20, 0, -Math.cos(a) * p.turret.flash * 20);
      }
    }
    // knocked out: a bot powers down where it was (downK 0..1: it settles onto the deck, slumps, its lights and
    // thrusters die, its pilot droops, and it smokes, see animateWrecks); a sled-riding boss still sinks away (dyingK)
    // (the match clock stops for the victory moment: the last bot knocked out carries on on the victory's clock)
    const out = !p.alive && !win && p.koAt != null, bossSled = !!(m.boss && m.boss.p === p);
    const since = out ? t - p.koAt + (m.winner ? m.victoryT : 0) : 0;
    const dyingK = out && bossSled ? since / 2.4 : 2, downK = out && !bossSled ? clamp(since / 0.9, 0, 1) : 0;
    s.g.visible = p.alive || win || dyingK < 1 || (out && !bossSled);
    if (!s.g.visible) return;
    let [x, y] = toWorld(p.i, p.u, CFG.paddleInset), yaw = facing, scale = 1, hop = 0;
    if (win) { // victory moment: drives to the middle, turns to face the camera and grows
      const v = m.victoryPose();
      x = v.x; y = v.y;
      yaw += angDiff(0, yaw) * v.e;
      scale = 1 + v.e * 0.9;
      if (m.victoryT >= Match.VICTORY_ARRIVE) hop = Math.abs(Math.sin((m.victoryT - Match.VICTORY_ARRIVE) * 5)) * 20;
    }
    if (dyingK < 1) hop = -Math.max(0, dyingK - 0.5) * 2 * 70; // (sinks away over the second half)
    if (downK > 0) hop = -5 * downK * downK + (downK < 1 ? 0 : Math.max(0, Math.sin(Math.min(1, (since - 0.9) / 0.35) * Math.PI)) * 1.5); // (drops onto the deck with a little bump)
    s.g.position.set(x - ARENA.CX, hop, y - ARENA.CY);
    s.g.rotation.y = yaw;
    s.g.rotation.z = dyingK < 1 ? Math.min(dyingK * 3, 1) * 0.18 : downK * 0.11; // (a slump to one side)
    s.g.rotation.x = downK * 0.05;
    s.g.scale.setScalar(scale);
    s.hull.scale.x = len;
    s.teamPlate.scale.x = len;
    s.nose.scale.set(len, len, 1);
    s.bumper.scale.set(len, len, 1);
    s.glowMat.opacity = ((this.match.teams ? 1 : 0.6) + Math.sin(t * 5 + p.i) * 0.1) * (1 - downK); // the hover glow breathes (and dies when it's out)
    const pr = m.pushRadius(p);
    s.pushRing.visible = pr > 0;
    if (pr) {
      const A = m.sledArc(p);
      s.pushRing.position.z = A.cd - CFG.paddleInset;
      s.pushRing.scale.setScalar(pr);
      s.pushMat.opacity = 0.9 * p.pushT / CFG.pushTime;
    }
    const boosting = p.boostT > 0 || (win && m.victoryT < Match.VICTORY_ARRIVE);
    const half = CFG.paddleLen * len / 2; // the pods ride the sled's ends; the flames come out of their nozzles
    // ...and stick out past them, so near a corner they tuck in (slide along the sled) rather than sink into the
    // pillar. tuck[k]: how far the pod on end k (-x, +x) pulls in, from 0 out in the open to POD_TUCK at the stop.
    const tuck = [0, 0], sd = SIDES[p.i], ux = Math.cos(yaw) * sd.tx - Math.sin(yaw) * sd.ty; // (+1: the sled's +x runs along u)
    if (!win && p.alive) {
      const room = [p.u - half - CFG.corner, ARENA.S - CFG.corner - p.u - half]; // gap to the corner stop: low u, high u
      const POD_TUCK = 50; // (the widest engines, Tick's, stick out about 22, and the towers' models reach ~25 past the pillar)
      for (let k = 0; k < 2; k++) tuck[k] = clamp(POD_TUCK - room[(k ? 1 : 0) ^ (ux < 0 ? 1 : 0)], 0, POD_TUCK);
    }
    // The engines are side thrusters in the sled's ends, nozzles pointing along the wall: the one at the trailing end
    // fires as the sled slides (harder the faster it goes, full blast on a boost), the other just idles.
    const go = p.alive && !win ? clamp(Math.abs(p.mv) / (CFG.paddleSpeed * p.char.speed), 0, 1) : 0;
    const trail = p.mv * ux > 0 ? 0 : 1, moving = go > 0.05;
    const thrust = k => win ? 1.2 : out ? (bossSled ? 0.35 : Math.max(0, 1 - downK * 1.6) * 0.35 * (Math.random() < 0.3 ? 0 : 1)) : (0.35 + Math.sin(t * 40 + k) * 0.08
      + (k === trail && moving ? (boosting ? 1.9 : 0.25 + go * 0.9) : boosting && !moving ? 0.9 : 0)) * (1 - tuck[k] / 60);
    s.pods.forEach((pod, k) => { pod.position.x = (k ? 1 : -1) * half; });
    s.jets.forEach((j, k) => {
      j.scale.y = thrust(k) * 1.6;
      j.position.x = (k ? 1 : -1) * (half + 15.5 + 8 * j.scale.y); // the flame's base stays on the nozzle
      j.material.color.set(boosting ? '#ffaa3c' : '#78e6ff');
    });
    s.nozzleMat.color.set(boosting ? '#ffaa3c' : '#78e6ff');
    const kit = s.kit;
    if (kit) { // the Blender sled: the shell stretches, the engines ride its ends, the flames come out the back
      kit.shell.scale.set(len, 1, len); // (stretched about its deck's front edge, where the bounce arc starts)
      kit.shell.position.z = 0.11 * (1 - len);
      kit.engines.forEach((e, k) => { e.position.x = (k ? 1 : -1) * 0.7 * len; });
      kit.jets.forEach((j, k) => { j.scale.y = thrust(k); }); // (tucked near a corner: a short flame, not one through the tower)
      kit.flameMat.color.set(boosting ? '#ffaa3c' : '#78e6ff');
      for (const m of kit.nozzleMats) { m.color.set(boosting ? '#ffaa3c' : '#78e6ff'); m.emissive.set(boosting ? '#ffaa3c' : '#78e6ff'); }
    }
    if (kit && kit.lights) { // its lights (lightSled), and a little life: a hit knocks it back on its springs, a slide leans it
      const L = kit.lights, h = p.hit, ago = h ? Math.max(0, t - h.at) : 9;
      L.uT.value = t + p.i * 0.37;
      L.uHit.value.set(h ? h.off * Math.sign(ux || 1) / 100 / len : 0, ago, h ? h.pow : 0);
      s.hitGlow.visible = ago < 1.2 && p.alive && !win;
      if (s.hitGlow.visible) {
        const A = m.sledArc(p);
        s.hitGlow.position.z = A.cd - CFG.paddleInset;
        s.hitGlow.scale.setScalar(A.R);
        s.hitGlow.children[0].position.z = s.hitGlow.userData.top / A.R; // (up at the bumper's top)
        s.hitGlow.material.uniforms.uR.value = A.R / 100 / len;
      }
      const kick = ago < 0.5 && !win ? Math.exp(-ago * 9) * Math.cos(ago * 22) * h.pow : 0;
      kit.sled.position.z = -3 * kick;
      kit.sled.rotation.x = -0.035 * kick;
      s.lean = (s.lean || 0) + ((win || !p.alive ? 0 : clamp(p.mv * ux / 600, -1, 1) * 0.03) - (s.lean || 0)) * 0.15;
      kit.sled.rotation.z = s.lean;
    }
    const glow = p.hitFlash > 0 ? '#ffffff' : p.stun > 0 ? (Math.random() < 0.5 ? '#9ff3ff' : '#ffffff')
      : p.magnet > 0 ? POWERUPS.magnet.color : p.armed || p.goldT > 0 ? p.ability.color : null;
    for (const mat of kit ? kit.glowMats : [s.hullMat, s.deckMat]) {
      mat.emissive.set(glow || s.base || '#000000');
      mat.emissiveIntensity = (p.hitFlash > 0 ? (kit && kit.lights ? 0.25 : 0.8) : glow ? 0.35 + Math.sin(t * 12) * 0.15 : s.base ? 0.35 : 0) * (1 - downK);
    }
    const stripe = p.grow > 0 ? POWERUPS.grow.color : p.turbo > 0 ? POWERUPS.turbo.color : p.char.color;
    s.stripeMat.color.set(stripe);
    if (kit) for (const m of kit.stripeMats) {
      m.color.set(stripe); m.emissive.set(stripe);
      if (downK > 0) { m.color.multiplyScalar(1 - 0.55 * downK); m.emissive.multiplyScalar(1 - downK); } // (its lights out)
    }
    if (downK > 0) { s.nozzleMat.color.set('#3a3f4a'); if (kit) { kit.flameMat.color.set('#3a3f4a'); for (const m of kit.nozzleMats) { m.color.set('#3a3f4a'); m.emissive.set('#000000'); } } }
    const bot = s.bot.userData;
    s.bot.visible = this.fpHide !== p; // (eyes view: you're the pilot, so it isn't in your way)
    s.placed = true; // (the eyes view measures your pilot's eyes once it's in place)
    bot.headMat.color.set(p.freeze > 0 || p.stun > 0 ? '#a8d8ea' : p.char.body || p.char.color); // (body: a pilot's own paint, if not its color)
    s.bot.position.y = (bot.model ? 21 : 24) + (s.lift || 0) + (downK > 0 ? -4 * downK : Math.sin(t * 6 + p.i) * 1.2);
    if (!downK) this.spinBot(bot, t + p.i); // (powered down: its spinning parts stop)
    if (bot.fx && bot.fx.hood) bot.fx.hood.flip = ux;
    if (bot.fx && bot.fx.valor) bot.fx.valor.flip = ux;
    if (bot.fx && bot.fx.captain) bot.fx.captain.flip = ux;
    if (kit && kit.sledFx && kit.sledFx.steam) kit.sledFx.steam.flip = ux; // (which way its wheels roll)
    if (kit && kit.sledFx && kit.sledFx.derby) kit.sledFx.derby.flip = ux;
    if (bot.fx && bot.fx.jack) bot.fx.jack.flip = ux; // (which way along the wall his left is)
    if (bot.fx) this.updatePilotFx(bot.fx, t, downK > 0 || !s.bot.visible, p, downK > 0); // (powered down: its electricity's out too)
    if (kit && kit.sledFx) this.updatePilotFx(kit.sledFx, t, downK > 0, p, downK > 0);
    // the head turns to watch the bolt it cares about (Match.updateLook picks it and smooths the turn); powered down,
    // it droops forward and to one side
    const look = angDiff(Math.atan2(p.lookX - x, p.lookY - y), yaw);
    const want = win || downK ? 0 : clamp(look, -0.8, 0.8);
    bot.head.rotation.y = bot.creaky ? this.creakyTurn(bot, want, t) : want;
    const vk = bot.fx && bot.fx.vain ? bot.fx.vain.admire : 0; // (Chrome admiring himself in his mirror: he looks at it)
    if (vk > 0) bot.head.rotation.y += (-0.8 - bot.head.rotation.y) * vk;
    const huff = bot.fx && bot.fx.count ? bot.fx.count.huff : 0; // (Count Chromula: no reflection!)
    if (huff > 0.02) bot.head.rotation.y += 0.16 * huff * Math.sin(t * 13);
    if (bot.face) { bot.face.huff = huff > 0.5; bot.face.toy = !!(bot.fx && bot.fx.toy); }
    bot.head.rotation.x = downK * 0.42; bot.head.rotation.z = downK * 0.16;
    if (bot.fx && bot.fx.jack) this.jackHead(bot.fx.jack); // (Spinner: his head rides its spring)
    if (bot.fx && bot.fx.brain) bot.head.rotation.x += bot.fx.brain.nod; // (Nugget: thrown back, laughing)
    if (bot.fx && bot.fx.valor) { bot.head.rotation.x += bot.fx.valor.nod; bot.head.rotation.z += bot.fx.valor.tilt; }
    if (bot.fx && bot.fx.hive) bot.head.rotation.z += bot.fx.hive.tilt; // (Queen Buzzbolt, dancing)
    if (bot.fx && bot.fx.sun) { bot.head.rotation.x = 0.3 * bot.head.rotation.x + bot.fx.sun.nod; bot.head.rotation.z = 0.3 * bot.head.rotation.z + bot.fx.sun.tilt; } // (Emperor Daybreak: knocked out, the sun hardly droops: it's eclipsed)
    if (bot.fx && bot.fx.time) { bot.head.rotation.x += bot.fx.time.nod; bot.head.rotation.z += bot.fx.time.tilt; } // (Professor Backwhen)
    if (bot.fx && bot.fx.toy) { bot.head.rotation.x += bot.fx.toy.nod; bot.head.rotation.z += bot.fx.toy.tilt; } // (General Crackjaw, ticking)
    if (bot.fx && bot.fx.hood) { bot.head.rotation.x += bot.fx.hood.nod; bot.head.rotation.z += bot.fx.hood.tilt; }
    if (bot.face) this.paintFace(bot.face, p, t, win ? 0 : clamp(look / 1.2, -1, 1), win);
    // powered down: the whole wreck's paint dims to half (its own materials, from their colors when it went down)
    if (downK > 0) {
      if (!s.dimMats) {
        s.dimMats = [];
        s.g.traverse(n => { if (n.isMesh) for (const mt of [].concat(n.material)) if (mt.color && !mt.userData.shared && !mt.userData.lit && !s.dimMats.some(e => e.m === mt)) s.dimMats.push({ m: mt, c: mt.color.clone(), ei: mt.emissiveIntensity }); });
      }
      for (const e of s.dimMats) { // (and its lights go out: lamps, light strips, glowing trims)
        e.m.color.copy(e.c).multiplyScalar(1 - 0.5 * downK);
        if (e.ei != null) e.m.emissiveIntensity = e.ei * (1 - downK);
      }
    }
  },

  // A pilot with a screen for a face (its 'Face' material, Rivet so far): the screen gets a canvas, mapped flat
  // across it from the front, and paintFace draws the digital eyes and mouth on it every frame.
  // What the robots' metal reflects: a soft, blurred studio (bright sky above, a warm key light, a dark floor),
  // as an equirectangular canvas (three turns it into a cube map per renderer, so the menus' studio can use it too).
  metalEnv() {
    if (this.env) return this.env;
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#f2f5ff'); sky.addColorStop(0.42, '#a9b3c8'); sky.addColorStop(0.55, '#6c6f7c'); sky.addColorStop(1, '#1c1d24');
    g.fillStyle = sky; g.fillRect(0, 0, 512, 256);
    g.filter = 'blur(18px)';
    for (const [x, y, w, h, col] of [[110, 40, 120, 50, '#ffffff'], [330, 60, 90, 40, '#ffe9c8'], [20, 150, 140, 40, '#40455a'], [400, 160, 120, 30, '#2a2c36']]) {
      g.fillStyle = col; g.fillRect(x, y, w, h);
    }
    g.filter = 'none';
    const t = new THREE.CanvasTexture(c);
    t.mapping = THREE.EquirectangularReflectionMapping;
    this.sharedMaps.add(t);
    return (this.env = t);
  },

  // A pilot's finish: clean, glossy toy plastic (smooth shells catching the studio's soft highlights), with real
  // metal parts (steel, chrome, gold) kept metallic. Lights, screens and glass keep their own look, and cloth,
  // rope, tape and leather stay matte.
  MATTE: { rustbeard: true, patch: true, tick: true, spinner: true, nugget: true, nova: true }, // (pilots with a satin finish instead of the glossy toy look)
  glossPilot(pilotNode, id) {
    const skip = /^(Face|LED|LEDHalo|Glow|Energy|Spark|Coin|Core|GlitchM|GlitchC|Bulb|Mirror|Glass|Eye|Pupil|Cape|Scarf|Ribbon\d?|Rope|Tape|Leather|Plaster|Bag|Charge|Siren|Toga|Cloud|CloudLow|Storm|Fur|FurPale|Beard|BeardLow|Haft|Cloth|ClothDark|ClothPale|NinjaRed|Wrap|LogBark|LogCut|Leaf|Velvet|Jabot|BatFur|BeeWing|Linen|LinenB|Skin|HGlass|TimeSand|Chrono|Glove|Ivory|IvoryB|SunCloth|SunSkin|SunIn)$/;
    const matte = !!this.MATTE[id];
    const done = new Set();
    pilotNode.traverse(o => {
      if (!o.isMesh || skip.test(o.material.name)) return;
      const m = o.material;
      if (done.has(m)) return;
      done.add(m);
      const metal = m.metalness > 0.6;
      if (!metal) { m.metalness = Math.min(m.metalness, 0.12); m.roughness = matte ? clamp(m.roughness, 0.5, 0.65) : clamp(m.roughness, 0.24, 0.38); }
      m.envMap = this.metalEnv(); m.envMapIntensity = metal ? 1.2 : matte ? 0.45 : 0.85;
      m.needsUpdate = true;
    });
  },

  // Each face's look: its light color, round eyes, lashes, blush lights, heart eyes when it scores.
  FACES: {
    // (eyes: each robot's own eyes for some moods, drawn by specialEyes: the mouth stays the mood's usual one)
    sprocket: { col: '#7ff3ff', eyes: { dizzy: 'cogs', joy: 'sparkle' } },
    volt: { col: '#ffe95a', bg: '#060a10', slant: true, eyes: { dizzy: 'bolts', joy: 'chevrons' } },
    rusty: { col: '#ffb347', bg: '#100804', lids: true, deadEye: true, eyes: { joy: 'revive' } },
    pixel: { col: '#5dff8a', bg: '#031008', pixel: true, glitch: true, eyes: { joy: 'oneup' } },
    boomer: { col: '#ff7a3a', bg: '#140604', angry: true, grin: true, eyes: { joy: 'boom', focus: 'boom', dizzy: 'smoke' } }, // (a manic toothy grin under angry brows)
    chrome: { col: '#ff3048', bg: '#0a0306', villain: true, smirk: true, eyes: { joy: 'gloat', ouch: 'crack' } }, // (a villain: smug red eyes, a smirk; gloats, never smiles)
    nova: { col: '#f1e6ff', bg: '#000000', light: true }, // (the hooded void: no face, just eyes; all his moods are in FACE_OWN)
    nugget: { col: '#ffcc33', bg: '#0c0800', villain: true, eyes: { joy: 'coineyes', dizzy: 'coinspin' } }, // (a villain)
    spinner: { col: '#ff3b4a', bg: '#0a0306', villain: true, eyes: { dizzy: 'pinwheel', joy: 'haha' } }, // (a villain)
    tick: { col: '#ffe0a0', bg: '#0d0806', clock: true }, // (his own set of faces: clockFace)
    patch: { col: '#7dffd9', bg: '#04120f', medic: true }, // (his own set of faces: medicFace)
    magna: { col: '#e8eeff', bg: '#080a14', poles: ['#ff4d5e', '#4da6ff'], eyes: { dizzy: 'compass', joy: 'magnets' } },
    haru: { col: '#ff8ccf', bg: '#16040f', round: true, smile: true, lash: true, blush: true, eyes: { joy: 'hearts', ouch: 'tears' } },
  },

  // A robot's own eyes for a mood (see FACES): explosions, cogs, tears, lightning... g is set up in the face's color.
  specialEyes(g, kind, ex, ey, t, col, W) {
    const star = (x, y, n, r1, r2, a0) => { g.beginPath(); for (let k = 0; k < n * 2; k++) { const a = a0 + Math.PI * k / n, r = k % 2 ? r2 : r1; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill(); };
    if (kind === 'hearts') for (const x of ex) { // heart eyes, beating
      const s = 15 * (1 + Math.sin(t * 14) * 0.08);
      g.beginPath(); g.moveTo(x, ey + s);
      g.bezierCurveTo(x - s * 1.6, ey - s * 0.2, x - s * 0.7, ey - s * 1.3, x, ey - s * 0.45);
      g.bezierCurveTo(x + s * 0.7, ey - s * 1.3, x + s * 1.6, ey - s * 0.2, x, ey + s);
      g.fill();
    }
    else if (kind === 'tears') { // eyes squeezed shut, tears running down
      g.lineWidth = 5;
      for (const x of ex) { g.beginPath(); g.arc(x, ey - 6, 14, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); }
      g.fillStyle = '#9fd8ff'; g.shadowColor = '#9fd8ff';
      for (const [i, x] of ex.entries()) for (let k = 0; k < 2; k++) {
        const y = ey + 8 + ((t * 45 + k * 22 + i * 9) % 44), tx = x + (i ? 12 : -12);
        g.beginPath(); g.moveTo(tx, y - 7); g.quadraticCurveTo(tx + 5, y + 2, tx, y + 4); g.quadraticCurveTo(tx - 5, y + 2, tx, y - 7); g.fill();
      }
    }
    else if (kind === 'bolts') for (const [i, x] of ex.entries()) { // Volt: lightning-bolt eyes, crackling (jitter and flicker)
      const jx = Math.sin(t * 47 + i * 3) * 2.5, jy = Math.cos(t * 39 + i) * 2, s = 1.4 + Math.sin(t * 23 + i) * 0.1;
      g.globalAlpha = 0.75 + 0.25 * Math.abs(Math.sin(t * 31 + i * 2));
      g.save(); g.translate(x + jx, ey + jy); g.scale(s, s);
      g.beginPath(); // (the badge's bolt, drawn big: top right down to bottom left)
      g.moveTo(5, -20); g.lineTo(-11, 3); g.lineTo(-1, 3); g.lineTo(-6, 20); g.lineTo(11, -4); g.lineTo(1, -4); g.closePath();
      g.fill(); g.restore(); g.globalAlpha = 1;
    }
    else if (kind === 'chevrons') { // Volt scores: fast-forward arrows racing across his eyes
      g.lineWidth = 6;
      for (const x of ex) for (let k = 0; k < 2; k++) {
        const dx = ((t * 60 + k * 14) % 28) - 14;
        g.globalAlpha = 1 - Math.abs(dx) / 18;
        g.beginPath(); g.moveTo(x + dx - 8, ey - 13); g.lineTo(x + dx + 6, ey); g.lineTo(x + dx - 8, ey + 13); g.stroke();
      }
      g.globalAlpha = 1;
    }
    else if (kind === 'cogs') for (const [i, x] of ex.entries()) { // Rivet stunned: turning cogs
      const a0 = (i ? 1 : -1) * t * 5;
      g.beginPath(); g.arc(x, ey, 12, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 8; k++) { const a = a0 + Math.PI * k / 4; g.save(); g.translate(x + Math.cos(a) * 14, ey + Math.sin(a) * 14); g.rotate(a); g.fillRect(-4, -4, 8, 8); g.restore(); }
      g.save(); g.shadowBlur = 0; g.fillStyle = '#03101a'; g.beginPath(); g.arc(x, ey, 5, 0, Math.PI * 2); g.fill(); g.restore();
    }
    else if (kind === 'sparkle') { // Rivet scores: happy arcs and twinkling stars
      g.lineWidth = 7;
      for (const x of ex) { g.beginPath(); g.arc(x, ey + 8, 15, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
      for (const [i, x] of ex.entries()) { const s = 6 + 3 * Math.abs(Math.sin(t * 9 + i * 2)); star(x + (i ? 24 : -24), ey - 18, 4, s, s * 0.3, 0); }
    }
    else if (kind === 'revive') { // Rusty scores: happy arcs, and his dead eye sputters back to life for a moment
      g.lineWidth = 7;
      for (const [i, x] of ex.entries()) {
        if (i && Math.sin(t * 23) < -0.6) continue; // (the dead eye flickers on and off)
        g.beginPath(); g.arc(x, ey + 8, 15, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      }
    }
    else if (kind === 'oneup') { // Pixel scores: star eyes and a "1UP" over them
      for (const [i, x] of ex.entries()) star(x, ey + 4, 5, 15 + Math.sin(t * 12 + i) * 2, 7, -Math.PI / 2);
      g.font = 'bold 22px monospace'; g.textAlign = 'center'; g.fillText('1UP', W / 2, 18);
    }
    else if (kind === 'boom') for (const [i, x] of ex.entries()) { // Boomer: explosions going off in his eyes
      const p = (t * 3 + i * 0.37) % 1, s = 0.7 + p * 0.6, a0 = t * 2 + i;
      g.globalAlpha = 1 - p * 0.35;
      g.fillStyle = '#ffd23f'; g.shadowColor = '#ffb020'; star(x, ey, 9, 30 * s, 14 * s, a0);
      g.fillStyle = col; star(x, ey, 7, 19 * s, 9 * s, -a0);
      g.fillStyle = '#fff6d0'; g.beginPath(); g.arc(x, ey, 5 * s, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.fillStyle = col; g.shadowColor = col;
    }
    else if (kind === 'gloat') { // Chrome scores: an evil gloat: thin glaring slits under hard brows, burning brighter
      g.shadowBlur = 16 + 10 * Math.abs(Math.sin(t * 5));
      for (const [i, x] of ex.entries()) {
        const o = i ? 1 : -1; // (o: +1 = the outside is to the right)
        g.beginPath(); g.moveTo(x + o * 18, ey - 4); g.lineTo(x - o * 16, ey + 3); g.lineTo(x - o * 13, ey + 9); g.lineTo(x + o * 16, ey + 5); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(x + o * 19, ey - 16); g.lineTo(x - o * 15, ey - 5); g.lineTo(x - o * 15, ey - 1); g.lineTo(x + o * 19, ey - 11); g.closePath(); g.fill(); // (the brow, down at the inside)
      }
      g.shadowBlur = 10;
    }
    else if (kind === 'crack') { // Chrome hit: furious, eyes squeezed into sharp chevrons, his precious screen cracked
      g.lineWidth = 6;
      for (const [i, x] of ex.entries()) { const o = i ? -1 : 1; g.beginPath(); g.moveTo(x - o * 12, ey - 12); g.lineTo(x + o * 10, ey); g.lineTo(x - o * 12, ey + 12); g.stroke(); }
      g.save(); g.shadowBlur = 0; g.strokeStyle = 'rgba(230,245,255,0.85)'; g.lineWidth = 2;
      const cx = W / 2 + 22, cy = 26;
      for (let k = 0; k < 7; k++) { // cracks running out from where he was hit
        const a = k * 0.9 + 0.3; g.beginPath(); g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 14); g.lineTo(cx + Math.cos(a + 0.2) * 40, cy + Math.sin(a + 0.2) * 30); g.stroke();
      }
      g.restore();
    }
    else if (kind === 'compass') for (const [i, x] of ex.entries()) { // Magna stunned: compass needles spinning wildly
      const a = t * (i ? 9 : -7) + Math.sin(t * 13 + i) * 1.2;
      g.lineWidth = 3; g.beginPath(); g.arc(x, ey, 17, 0, Math.PI * 2); g.stroke();
      g.save(); g.translate(x, ey); g.rotate(a);
      g.fillStyle = g.shadowColor = '#ff4d5e'; g.beginPath(); g.moveTo(0, -15); g.lineTo(5, 0); g.lineTo(-5, 0); g.closePath(); g.fill();
      g.fillStyle = g.shadowColor = '#4da6ff'; g.beginPath(); g.moveTo(0, 15); g.lineTo(5, 0); g.lineTo(-5, 0); g.closePath(); g.fill();
      g.restore(); g.fillStyle = g.shadowColor = col;
    }
    else if (kind === 'magnets') for (const [i, x] of ex.entries()) { // Magna scores: horseshoe-magnet eyes pulling, field lines pulsing
      const pole = ['#ff4d5e', '#4da6ff'][i];
      g.strokeStyle = g.shadowColor = pole; g.lineWidth = 7;
      g.beginPath(); g.arc(x, ey - 2, 11, Math.PI, 0); g.lineTo(x + 11, ey + 12); g.moveTo(x - 11, ey - 2); g.lineTo(x - 11, ey + 12); g.stroke();
      g.fillStyle = '#ffffff'; g.fillRect(x - 15, ey + 10, 8, 6); g.fillRect(x + 7, ey + 10, 8, 6); // (the silver tips)
      g.lineWidth = 2; g.strokeStyle = col;
      for (let k = 0; k < 2; k++) { // field lines pulsing out of the tips
        const p = (t * 2 + k * 0.5) % 1; g.globalAlpha = 1 - p;
        g.beginPath(); g.arc(x, ey + 14, 6 + p * 14, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
      }
      g.globalAlpha = 1; g.strokeStyle = g.fillStyle = g.shadowColor = col;
    }
    else if (kind === 'clocks') for (const [i, x] of ex.entries()) { // Tick stunned: clock-face eyes, hands spinning out of control
      g.lineWidth = 3; g.beginPath(); g.arc(x, ey, 17, 0, Math.PI * 2); g.stroke();
      for (let k = 0; k < 12; k += 3) { const a = k * Math.PI / 6; g.fillRect(x + Math.cos(a) * 13 - 1.5, ey + Math.sin(a) * 13 - 1.5, 3, 3); }
      const m = t * (i ? 14 : -11), h = m / 6;
      g.lineWidth = 3; g.beginPath(); g.moveTo(x, ey); g.lineTo(x + Math.sin(m) * 13, ey - Math.cos(m) * 13); g.stroke();
      g.lineWidth = 4; g.beginPath(); g.moveTo(x, ey); g.lineTo(x + Math.sin(h) * 8, ey - Math.cos(h) * 8); g.stroke();
    }
    else if (kind === 'brokenclock') for (const [i, x] of ex.entries()) { // Tick hit / out: smashed clock faces, hands snapped and hanging
      g.save(); g.translate(x, ey); g.scale(1.25, 1.25); g.translate(-x, -ey);
      g.lineWidth = 3; g.beginPath(); g.arc(x, ey, 17, 0.35, Math.PI * 2 - 0.15); g.stroke(); // (a chip out of the rim)
      g.save(); g.lineWidth = 1.5; g.globalAlpha *= 0.8; g.beginPath(); // cracks across the glass
      g.moveTo(x - 12, ey - 10); g.lineTo(x - 2, ey - 2); g.lineTo(x + 4, ey - 9); g.moveTo(x - 2, ey - 2); g.lineTo(x + 3, ey + 12); g.lineTo(x + 11, ey + 6);
      g.stroke(); g.restore();
      const droop = Math.sin(t * 3 + i) * 0.12;
      g.lineWidth = 3; g.beginPath(); g.moveTo(x, ey); g.lineTo(x + Math.sin(Math.PI - 0.3 + droop) * 9, ey - Math.cos(Math.PI - 0.3 + droop) * 9); g.stroke(); // the long hand, hanging limp
      g.beginPath(); g.moveTo(x + 2, ey + 12); g.lineTo(x + 7, ey + 16); g.stroke(); // ...its snapped-off tip lying below
      g.lineWidth = 4; g.beginPath(); g.moveTo(x, ey); g.lineTo(x + Math.sin(2.3 + droop) * 6, ey - Math.cos(2.3 + droop) * 6); g.stroke(); // the short hand, bent down
      g.fillRect(x - 2, ey - 2, 4, 4);
      if (i) { g.lineWidth = 2; g.beginPath(); for (let k = 0; k < 10; k++) g.lineTo(x + 15 + k * 1.6, ey - 14 - k * 1.2 + (k % 2 ? 3 : -3)); g.stroke(); } // a spring popping out
      g.restore();
    }
    else if (kind === 'pinwheel') for (const [i, x] of ex.entries()) { // Spinner stunned: pinwheel eyes, whirling
      const a0 = t * (i ? 12 : -12), cols = [col, '#ffffff', col, '#a8862e'];
      for (let k = 0; k < 4; k++) {
        const a = a0 + k * Math.PI / 2;
        g.fillStyle = g.shadowColor = cols[k]; g.beginPath(); g.moveTo(x, ey);
        g.lineTo(x + Math.cos(a) * 23, ey + Math.sin(a) * 23); g.lineTo(x + Math.cos(a + 0.9) * 14, ey + Math.sin(a + 0.9) * 14); g.closePath(); g.fill();
      }
      g.fillStyle = g.shadowColor = col; g.beginPath(); g.arc(x, ey, 3, 0, Math.PI * 2); g.fill();
    }
    else if (kind === 'haha') { // Spinner scores: laughing his head off: squeezed-shut eyes, "HA HA" bouncing round them
      g.lineWidth = 6;
      for (const [i, x] of ex.entries()) { // ">" "<" eyes squeezed shut with laughter
        const s = i ? -1 : 1; g.beginPath(); g.moveTo(x - 10 * s, ey - 10); g.lineTo(x + 8 * s, ey); g.lineTo(x - 10 * s, ey + 10); g.stroke();
      }
      g.font = 'bold 16px sans-serif'; g.textAlign = 'center';
      g.font = 'bold 18px sans-serif';
      for (let k = 0; k < 3; k++) { // (kept well inside the round screen, clear of its frame)
        const x = [52, W / 2, W - 52][k], y = [72, 30, 72][k] - Math.abs(Math.sin(t * 10 + k * 1.7)) * 5;
        g.save(); g.translate(x, y); g.rotate((k - 1) * 0.35); g.fillText('HA', 0, 0); g.restore();
      }
    }
    else if (kind === 'coineyes') for (const [i, x] of ex.entries()) { // Nugget scores: his eyes turn to gold coins with a "$", gleaming
      const s = 1 + Math.sin(t * 12 + i) * 0.06;
      g.beginPath(); g.arc(x, ey, 17 * s, 0, Math.PI * 2); g.fill();
      g.save(); g.shadowBlur = 0; g.fillStyle = '#0c0800'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('$', x, ey + 1); g.restore();
      if (i) { const k = 6 + 4 * Math.abs(Math.sin(t * 9)); g.fillStyle = '#ffffff'; g.fillRect(x + 8, ey - 16 - k / 2, 2, k); g.fillRect(x + 9 - k / 2, ey - 16, k, 2); g.fillStyle = col; }
    }
    else if (kind === 'coinspin') for (const [i, x] of ex.entries()) { // Nugget stunned: coins flipping in his eyes
      const w = Math.abs(Math.cos(t * 9 + i * 1.3)) * 17 + 2;
      g.beginPath(); g.ellipse(x, ey, w, 17, 0, 0, Math.PI * 2); g.fill();
      g.save(); g.shadowBlur = 0; g.strokeStyle = '#0c0800'; g.lineWidth = 2; g.beginPath(); g.ellipse(x, ey, Math.max(1, w - 5), 12, 0, 0, Math.PI * 2); g.stroke(); g.restore();
    }
    else if (kind === 'stareyes') for (const [i, x] of ex.entries()) { // Nova scores: shining five-point star eyes, twinkling
      const s = 1 + Math.sin(t * 10 + i * 2) * 0.12;
      star(x, ey, 5, 19 * s, 8 * s, -Math.PI / 2 + Math.sin(t * 3) * 0.15);
    }
    else if (kind === 'orbit') { // Nova stunned: her eyes circle round each other like two little planets
      const cx = W / 2, a = t * 5;
      g.lineWidth = 1.5; g.save(); g.globalAlpha *= 0.5; g.beginPath(); g.ellipse(cx, ey, 38, 14, 0, 0, Math.PI * 2); g.stroke(); g.restore();
      for (let k = 0; k < 2; k++) {
        const b = a + k * Math.PI, x = cx + Math.cos(b) * 38, y = ey + Math.sin(b) * 14, s = 10 + Math.sin(b) * 3; // (the near one bigger)
        g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
      }
    }
    else if (kind === 'deadclock') { // Tick knocked out: his whole face is one big broken clock, stopped for good
      const cx = W / 2, cy = 50, rx = 86, ry = 44; // (an ellipse on the canvas: a circle on his round screen)
      g.lineWidth = 4; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0.5, Math.PI * 2 - 0.1); g.stroke(); // the rim, a piece knocked out
      for (let k = 0; k < 12; k++) { // hour marks, two of them fallen out
        if (k === 4 || k === 9) continue;
        const a = k * Math.PI / 6, l = k % 3 ? 0.88 : 0.8;
        g.lineWidth = k % 3 ? 2 : 4; g.beginPath();
        g.moveTo(cx + Math.sin(a) * rx * 0.95, cy - Math.cos(a) * ry * 0.95); g.lineTo(cx + Math.sin(a) * rx * l, cy - Math.cos(a) * ry * l); g.stroke();
      }
      g.save(); g.shadowBlur = 0; g.lineWidth = 1.5; g.globalAlpha *= 0.75; g.beginPath(); // the glass shattered from a point
      const hx = cx + 28, hy = cy - 12;
      for (const [a, l] of [[0.3, 60], [1.4, 40], [2.3, 55], [3.3, 70], [4.4, 45], [5.4, 50]]) {
        g.moveTo(hx, hy); g.lineTo(hx + Math.cos(a) * l * 0.5, hy + Math.sin(a) * l * 0.25 + 4); g.lineTo(hx + Math.cos(a + 0.15) * l, hy + Math.sin(a + 0.15) * l * 0.5);
      }
      g.stroke(); g.restore();
      const sway = Math.sin(t * 2.5) * 0.06;
      g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(Math.PI - 0.15 + sway) * 26, cy - Math.cos(Math.PI - 0.15 + sway) * 34); g.stroke(); // the hour hand, hanging straight down
      g.lineWidth = 3.5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(2.0 + sway) * 30, cy - Math.cos(2.0 + sway) * 16); g.stroke(); // the minute hand, snapped short
      g.beginPath(); g.moveTo(cx + 18, cy + 38); g.lineTo(cx + 40, cy + 33); g.stroke(); // ...its broken end lying at the bottom
      g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
      g.lineWidth = 2; g.beginPath(); // a spring sprung loose out of the gap in the rim
      for (let k = 0; k < 14; k++) g.lineTo(cx + rx * 0.85 + k * 1.8, cy - 20 - k * 1.6 + (k % 2 ? 4 : -4));
      g.stroke();
    }
    else if (kind === 'alarm') { // Tick scores: his alarm goes off: happy eyes shaking, ringing lines round them
      const j = Math.sin(t * 70) * 2.5;
      g.lineWidth = 7;
      for (const x of ex) { g.beginPath(); g.arc(x + j, ey + 8, 15, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
      g.lineWidth = 3;
      for (const [i, x] of ex.entries()) for (let k = 0; k < 3; k++) { // ringing: little lines sticking out above each eye
        const a = -Math.PI / 2 + (k - 1) * 0.5 + (i ? 0.25 : -0.25), r1 = 22, r2 = 30 + Math.abs(Math.sin(t * 20 + k)) * 4;
        g.beginPath(); g.moveTo(x + j + Math.cos(a) * r1, ey + Math.sin(a) * r1); g.lineTo(x + j + Math.cos(a) * r2, ey + Math.sin(a) * r2); g.stroke();
      }
    }
    else if (kind === 'smoke') for (const [i, x] of ex.entries()) { // Boomer stunned: smoking like a dud
      g.save(); g.shadowBlur = 0;
      for (let k = 0; k < 3; k++) {
        const p = (t * 0.9 + k / 3 + i * 0.15) % 1;
        g.fillStyle = `rgba(170,160,150,${0.7 * (1 - p)})`;
        g.beginPath(); g.arc(x + Math.sin(p * 6 + k) * 5, ey + 10 - p * 34, 7 + p * 9, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      g.fillRect(x - 12, ey + 8, 24, 4); // (eyes shut tight under the smoke)
    }
  },
  faceScreen(pilotNode, id) {
    let mesh = null;
    pilotNode.traverse(o => { if (o.isMesh && o.material.name === 'Face') mesh = o; });
    if (!mesh) return null;
    const pos = mesh.geometry.attributes.position, v = new THREE.Vector3(), pts = [];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < pos.count; k++) {
      v.set(pos.getX(k), pos.getY(k), pos.getZ(k)).applyMatrix4(mesh.matrix); // (undoes the file's quantizing)
      pts.push(v.x, v.y);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    const uv = new Float32Array(pos.count * 2);
    for (let k = 0; k < pos.count; k++) { uv[k * 2] = (pts[k * 2] - x0) / (x1 - x0); uv[k * 2 + 1] = (pts[k * 2 + 1] - y0) / (y1 - y0); }
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    mesh.userData.ownGeo = true; // (its own copy and its own screen texture: dispose frees both)
    const canvas = document.createElement('canvas');
    canvas.width = 192; canvas.height = 100;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    mesh.material = new THREE.MeshBasicMaterial({ map: tex });
    if ((this.FACES[id] || {}).light) Object.assign(mesh.material, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); // (Nova: only the light of the eyes shows, over the void in his hood)
    mesh.material.userData.ownMap = true;
    mesh.castShadow = false;
    const face = { id: this.FACES[id] ? id : 'sprocket', canvas, g: canvas.getContext('2d'), tex, blink: 2 + Math.random() * 3, key: '', style: this.FACES[id] || this.FACES.sprocket,
      w: x1 - x0 }; // (its width in the model's units: where the painted eyes sit, for the headlights' glow)
    this.paintFace(face, null, 0, 0, false);
    return face;
  },

  // Patch's face, the medic's: his mouth is a heart monitor, its beat telling how he is. Calm: a slow beat on a smile;
  // boosting: racing, eyes set hard; Duct Tape used: siren eyes, red and blue by turns; scored: red medic crosses beating
  // over a big grin; hit: a plaster slapped over one eye, the trace spiking; stunned: crosses reeling, the beat all over
  // the place; frozen: a thermometer dropping, barely a beat; nearly out: a fast red beat, a small heart pounding, sweat;
  // out: thin X eyes and a flat line.
  medicFace(g, mood, ex, ey, t, shut, lx, W, H) {
    const teal = '#7dffd9', red = '#ff4a5a', blue = '#58b4ff', white = '#f4fbff';
    const ink = c => { g.fillStyle = g.strokeStyle = g.shadowColor = c; };
    const sz = [0.76, 1.12]; // (one eye bigger than the other: he's put together from spares)
    const cross = (x, y, s, a = 0) => { g.save(); g.translate(x, y); g.rotate(a); g.fillRect(-15 * s, -5 * s, 30 * s, 10 * s); g.fillRect(-5 * s, -15 * s, 10 * s, 30 * s); g.restore(); };
    const heart = (x, y, s) => { g.beginPath(); g.moveTo(x, y + 8 * s); g.bezierCurveTo(x - 16 * s, y - 3 * s, x - 7 * s, y - 13 * s, x, y - 4 * s); g.bezierCurveTo(x + 7 * s, y - 13 * s, x + 16 * s, y - 3 * s, x, y + 8 * s); g.fill(); };
    const beat = q => { // one heartbeat, q 0..1: a small bump, the sharp spike, a small bump after
      const pts = [[0, 0], [0.12, 0], [0.18, 0.18], [0.24, 0], [0.32, 0], [0.36, -0.2], [0.42, 1], [0.49, -0.45], [0.54, 0], [0.64, 0], [0.72, 0.28], [0.8, 0], [1, 0]];
      for (let k = 1; k < pts.length; k++) if (q <= pts[k][0]) { const [a, b] = pts[k - 1], [c, d] = pts[k]; return b + (d - b) * (q - a) / (c - a); }
      return 0;
    };
    // the trace: amp px high, rate beats a second, bend px (+ a smile, - a frown), wild 0..1 (the beat gone haywire)
    const trace = (amp, rate, bend, o = {}) => {
      const n = o.n || 1.5, hw = 44, mx = W / 2 - lx * 6, y0 = 78;
      g.lineWidth = 5; g.beginPath();
      for (let k = 0; k <= 84; k++) {
        const u = k / 84, q = (((u * n - t * rate) % 1) + 1) % 1, edge = Math.min(1, u * 7, (1 - u) * 7);
        const w = o.wild ? o.wild * Math.sin(u * 23 + t * 19) * Math.sin(u * 9 - t * 7) * 0.8 : 0;
        g.lineTo(mx + (u - 0.5) * 2 * hw, y0 + bend * (1 - (2 * u - 1) ** 2) - amp * 1.2 * edge * (beat(q) + w));
      }
      g.stroke();
    };
    const eye = (x, i, w, h) => { g.beginPath(); g.roundRect(x - w * sz[i] / 2, ey - h * sz[i] / 2, w * sz[i], h * sz[i], 8); g.fill(); };
    const cut = (low, d) => { // a slice off the top of each eye (low: -1 down at the outside, worried; 1 down at the inside, set hard)
      g.save(); g.shadowBlur = 0; g.fillStyle = '#04120f';
      for (const [i, x] of ex.entries()) { const s = (i ? -1 : 1) * low, top = ey - 17 * sz[i]; g.beginPath(); g.moveTo(x - 24, top - 6); g.lineTo(x + 24, top - 6); g.lineTo(x + 24, top + (s > 0 ? d : -2)); g.lineTo(x - 24, top + (s > 0 ? -2 : d)); g.fill(); }
      g.restore();
    };
    ink(teal);
    if (mood === 'joy') {
      const b = 1 + 0.22 * Math.max(0, Math.sin(t * 13));
      ink(red); for (const [i, x] of ex.entries()) cross(x, ey, sz[i] * 1.12 * b);
      ink(teal); g.beginPath(); g.moveTo(W / 2 - 32, 66); g.quadraticCurveTo(W / 2, 100, W / 2 + 32, 66); g.closePath(); g.fill();
    } else if (mood === 'tape') { // emergency!
      const f = Math.floor(t * 6) % 2;
      for (const [i, x] of ex.entries()) {
        const on = (i === f); ink(i ? blue : red); g.globalAlpha = on ? 1 : 0.35; g.shadowBlur = on ? 24 : 4;
        g.beginPath(); g.arc(x, ey + 4, 17, Math.PI, 0); g.lineTo(x + 17, ey + 11); g.lineTo(x - 17, ey + 11); g.closePath(); g.fill(); // (a siren's dome)
        g.fillRect(x - 21, ey + 15, 42, 5);
        if (on) { g.lineWidth = 3; for (const a of [-2.5, -1.57, -0.64]) { g.beginPath(); g.moveTo(x + Math.cos(a) * 22, ey + 4 + Math.sin(a) * 22); g.lineTo(x + Math.cos(a) * 29, ey + 4 + Math.sin(a) * 29); g.stroke(); } }
      }
      g.globalAlpha = 1; g.shadowBlur = 10; ink(teal); trace(15, 2.2, 4);
    } else if (mood === 'ouch') {
      ink(teal); g.lineWidth = 6; const x = ex[0]; // one eye squeezed shut, a plaster cross over the other
      g.beginPath(); g.moveTo(x - 11, ey - 11); g.lineTo(x + 9, ey); g.lineTo(x - 11, ey + 11); g.stroke();
      ink(white); g.shadowBlur = 4;
      for (const a of [0.7, -0.7]) { g.save(); g.translate(ex[1], ey); g.rotate(a); g.beginPath(); g.roundRect(-24, -8, 48, 16, 7); g.fill(); g.shadowBlur = 0; g.fillStyle = '#b9c6cc'; for (const d of [-17, 17]) for (const e of [-3, 3]) g.fillRect(d - 1, e - 1, 2.5, 2.5); g.restore(); }
      g.shadowBlur = 10; ink(red); trace(19, 3.4, 0, { n: 2.6, wild: 0.35 });
    } else if (mood === 'dizzy') {
      for (const [i, x] of ex.entries()) cross(x + Math.sin(t * 5 + i * 2) * 4, ey + Math.cos(t * 4 + i) * 3, sz[i] * 1.05, t * (i ? 6 : -8));
      trace(12, 1.3, 0, { n: 2, wild: 1 });
    } else if (mood === 'cold') {
      const sh = Math.sin(t * 40) * 1.5; ink('#bfe6ff');
      for (const [i, x] of ex.entries()) eye(x - 12 + sh, i, 26, 14);
      trace(6, 0.35, -3, { n: 1 });
      const bx = W - 24, lv = 10 + 5 * Math.sin(t * 1.5); // the thermometer, right down at the bottom
      ink(white); g.lineWidth = 2.5; g.beginPath(); g.roundRect(bx - 5, 18, 10, 48, 5); g.stroke();
      ink(blue); g.beginPath(); g.arc(bx, 70, 8, 0, Math.PI * 2); g.fill(); g.fillRect(bx - 2.5, 64 - lv, 5, lv);
    } else if (mood === 'out') {
      g.globalAlpha = 0.6; g.lineWidth = 4;
      for (const x of ex) { g.beginPath(); g.moveTo(x - 9, ey - 9); g.lineTo(x + 9, ey + 9); g.moveTo(x + 9, ey - 9); g.lineTo(x - 9, ey + 9); g.stroke(); }
      ink(red); g.globalAlpha = 0.9; g.lineWidth = 4; g.beginPath(); g.moveTo(26, 76); g.lineTo(W - 26, 76); g.stroke(); // flat line
      g.beginPath(); g.arc(26 + ((t * 90) % (W - 52)), 76, 5, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    } else {
      const worried = mood === 'worried', focus = mood === 'focus';
      for (const [i, x] of ex.entries()) eye(x, i, 30, shut ? 5 : 34);
      if (!shut && (worried || focus)) cut(worried ? -1 : 1, 15);
      if (worried) {
        ink(red); trace(13, 2.1, -5, { n: 2 });
        const k = 0.75 + 0.35 * Math.max(0, Math.sin(t * 13)); heart(W / 2, 22, k); // (his heart pounding)
        ink('#9fd8ff'); const y = 16 + (t * 26) % 26; // a bead of sweat
        g.beginPath(); g.moveTo(W - 26, y - 7); g.quadraticCurveTo(W - 20, y + 3, W - 26, y + 4); g.quadraticCurveTo(W - 32, y + 3, W - 26, y - 7); g.fill();
      } else if (focus) trace(14, 2.4, 0, { n: 2 });
      else trace(9, 0.7, 7, { n: 1.2 }); // calm: a steady beat on a kind smile
    }
  },

  // Tick's face, the clock's: his mouth is a pair of clock hands (ten past ten is a smile, twenty past eight a frown), his
  // round eyes glance from side to side with the pendulum. Boosting: eyes set hard, the hands level and trembling; Rewind:
  // rewind arrows for eyes, the hands whirling backwards; scored: his alarm goes off; hit: smashed clocks; stunned: clocks
  // spinning out of control; frozen: icicles, the hands stuck; nearly out: sand running out of an hourglass; out: his whole
  // face a stopped clock. (The canvas is stretched on his screen: circles are drawn 1.38 times as wide as high.)
  clockFace(g, mood, ex, ey, t, shut, lx, W, H) {
    const gold = '#ffe0a0', red = '#ff6b5e', ice = '#bfe6ff', bg = '#0d0806', K = 1.38, mx = W / 2 - lx * 6;
    const ink = c => { g.fillStyle = g.strokeStyle = g.shadowColor = c; };
    const wide = (x, y, fn) => { g.save(); g.translate(x, y); g.scale(K, 1); fn(); g.restore(); };
    // the mouth: clock hands on a pin at height y, at the given minutes (0..60): the hour hand (short, thick), the minute hand
    const hands = (h, m, y = 78, L = 19) => {
      g.lineWidth = 6; let a = h / 60 * Math.PI * 2; g.beginPath(); g.moveTo(mx, y); g.lineTo(mx + Math.sin(a) * L * 0.85 * K, y - Math.cos(a) * L * 0.85); g.stroke();
      g.lineWidth = 4.5; a = m / 60 * Math.PI * 2; g.beginPath(); g.moveTo(mx, y); g.lineTo(mx + Math.sin(a) * L * 1.1 * K, y - Math.cos(a) * L * 1.1); g.stroke();
      wide(mx, y, () => { g.beginPath(); g.arc(0, 0, 4.5, 0, Math.PI * 2); g.fill(); });
    };
    // a round eye, its pupil looking px, py; lid 0..1 down over it
    const eye = (x, r, px, py, pr = 7.5) => {
      wide(x, ey, () => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.save(); g.shadowBlur = 0; g.fillStyle = bg; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px + 2.5, py - 2.5, 2.2, 0, Math.PI * 2); g.fill(); g.restore(); });
    };
    const lids = (low, d) => { // (low 1: down at the inside, set hard; -1: down at the outside, worried)
      g.save(); g.shadowBlur = 0; g.fillStyle = bg;
      for (const [i, x] of ex.entries()) { const s = (i ? -1 : 1) * low, top = ey - 20; g.beginPath(); g.moveTo(x - 30, top - 6); g.lineTo(x + 30, top - 6); g.lineTo(x + 30, top + (s > 0 ? d : 0)); g.lineTo(x - 30, top + (s > 0 ? 0 : d)); g.fill(); }
      g.restore();
    };
    const special = kind => { // (his clock eyes from specialEyes, made round)
      g.save(); g.translate(W / 2, 0); g.scale(K, 1); g.translate(-W / 2, 0);
      this.specialEyes(g, kind, ex.map(x => W / 2 + (x - W / 2) / K), ey, t, gold, W); g.restore();
    };
    ink(gold);
    if (mood === 'joy') { // brrring!
      special('alarm');
      const j = Math.sin(t * 70) * 2;
      g.beginPath(); g.moveTo(W / 2 - 34 + j, 66); g.quadraticCurveTo(W / 2 + j, 102, W / 2 + 34 + j, 66); g.closePath(); g.fill();
    } else if (mood === 'rewind') { // two arrows racing left in each eye, the hands whirling backwards
      for (const x of ex) for (let k = 0; k < 2; k++) {
        const u = (t * 2.6 + k * 0.5) % 1, dx = 15 - u * 30;
        g.globalAlpha = Math.sin(Math.PI * u) * 0.9 + 0.1;
        g.beginPath(); g.moveTo(x + dx - 13, ey); g.lineTo(x + dx + 9, ey - 15); g.lineTo(x + dx + 9, ey + 15); g.closePath(); g.fill();
      }
      g.globalAlpha = 1; hands(-t * 14, -t * 95, 77, 15);
    } else if (mood === 'ouch') { ink(red); this.specialEyes(g, 'brokenclock', ex, ey, t, red, W); hands(36 + Math.sin(t * 30) * 2, 21, 70, 17); }
    else if (mood === 'dizzy') { special('clocks'); hands(t * 9, -t * 60, 77, 14); }
    else if (mood === 'cold') {
      ink(ice); const sh = Math.sin(t * 40) * 1.3;
      for (const x of ex) eye(x + sh, 16, 0, 5, 6);
      g.save(); g.shadowBlur = 0; g.fillStyle = bg; for (const x of ex) g.fillRect(x - 28, ey - 20, 56, 17); g.restore(); // (heavy lids)
      hands(40 + sh * 0.4, 20 + sh * 0.4, 70);
      g.shadowBlur = 4; for (let k = 0; k < 9; k++) { const x = 14 + k * 20.5, h = 9 + (k * 7) % 11; g.beginPath(); g.moveTo(x - 7, 0); g.lineTo(x + 7, 0); g.lineTo(x, h); g.fill(); } // (icicles)
    } else if (mood === 'out') {
      g.globalAlpha = 0.85; g.save(); g.translate(W / 2, 0); g.scale(0.72, 1); g.translate(-W / 2, 0);
      this.specialEyes(g, 'deadclock', ex, ey, t, gold, W); g.restore(); g.globalAlpha = 1;
    } else {
      const worried = mood === 'worried', focus = mood === 'focus', tick = Math.sin(t * (worried ? 7.5 : 4.2));
      if (worried) ink(red);
      const px = focus ? 0 : clamp(tick * 1.6, -1, 1) * 6; // (side to side with the pendulum, resting at each end)
      for (const x of ex) if (shut) { g.lineWidth = 5; g.beginPath(); g.moveTo(x - 20, ey + 2); g.lineTo(x + 20, ey + 2); g.stroke(); } else eye(x, 17, px - lx * 2, 0, worried ? 5 : 7.5);
      if (!shut && (worried || focus)) lids(worried ? -1 : 1, 17);
      if (worried) {
        hands(40, 20, 69, 17);
        const x = W - 21, u = (t * 0.45) % 1; // an hourglass, nearly run through
        g.lineWidth = 2.5; g.beginPath(); g.moveTo(x - 11, 62); g.lineTo(x + 11, 62); g.lineTo(x - 11, 92); g.lineTo(x + 11, 92); g.closePath(); g.stroke();
        g.beginPath(); g.moveTo(x - 6 * (1 - u), 77 - 8 * (1 - u)); g.lineTo(x + 6 * (1 - u), 77 - 8 * (1 - u)); g.lineTo(x, 77); g.fill();
        g.beginPath(); g.moveTo(x - 9, 91); g.lineTo(x + 9, 91); g.lineTo(x, 91 - 9 * (0.4 + u * 0.6)); g.fill(); g.fillRect(x - 0.8, 77, 1.6, 12);
      } else if (focus) { const j = Math.sin(t * 55) * 0.9; hands(45 + j, 15 - j, 77); }
      else hands(50, 10 + (tick > 0 ? 0.5 : -0.5), 85); // calm: ten past ten, twitching with every tick
    }
  },

  // Every bot has the same set of faces, in its own theme: calm, boosting, ability used, scored, hit, stunned, frozen,
  // nearly out and out, plus a small quirk now and then while calm ('idle'). Patch and Tick draw all of theirs in
  // medicFace / clockFace; for the others this holds the moods that specialEyes and the villains' set don't cover.
  // k is faceKit's: the bot's own eyes, mouths and little helpers; k.q runs 0..1 through an idle quirk.
  FACE_OWN: {
    sprocket: { // Rivet, the builder: bricks, nuts, bolts and warning lights
      idle(k) { k.eye(0); k.line([[k.ex[1] - 15, 40], [k.ex[1] + 15, 40]], 7); k.smile(8); }, // (a workmate's wink)
      focus(k) { k.eyes(34); k.cut(1); k.teeth(Math.sin(k.t * 50) * 1.2); k.ink('#ffc94a'); for (const [i, x] of k.ex.entries()) k.steam(x + (i ? 34 : -34), 60, i ? 1 : -1); },
      ability(k) { // Junk Wall: bricks stacking up, his eyes looking out over the top
        k.eyes(26, { y: 26 }); k.ink('#ffc94a'); k.g.lineWidth = 3;
        const n = Math.min(12, Math.floor(k.at * 12) + 1);
        for (let j = 0; j < n; j++) { const row = Math.floor(j / 4), x = 8 + (j % 4) * 46 - (row % 2 ? 20 : 0); k.g.strokeRect(x, 81 - row * 16, 42, 13); }
      },
      ouch(k) { k.x(0); k.ngon(k.ex[1] + Math.sin(k.t * 9) * 3, 38, 18, 6, k.t * 5); k.hole(k.ex[1] + Math.sin(k.t * 9) * 3, 38, 8); k.zig(); }, // (a nut knocked loose)
      cold(k) { k.eyes(16, { dx: k.sh }); k.teeth(k.sh * 2); k.frost(); },
      worried(k) { k.eyes(34); k.cut(-1); k.frown(); k.warn(k.W - 24, 78); },
      out(k) { k.dim(0.75); for (const [i, x] of k.ex.entries()) { k.ring(x, 38, 16, 4); const a = i ? 0.6 : -0.9; k.line([[x - Math.cos(a) * 10, 38 - Math.sin(a) * 10], [x + Math.cos(a) * 10, 38 + Math.sin(a) * 10]], 5); } k.flat(); }, // (two dead screws)
    },
    volt: { // Volt: current, sparks, fuses
      idle(k) { k.eyes(34); k.smile(5); const x = k.q * 230 - 20; k.ink('#ffffff'); k.arc(x - 24, 14, x + 12, 22, 5); }, // (static running over his visor)
      focus(k) { k.eyes(34, { glow: 22 }); k.cut(1); k.teeth(); for (let j = 0; j < 4; j++) { const u = (k.t * 3 + j * 0.27) % 1; k.line([[180 - u * 190, 12 + j * 25], [206 - u * 190, 12 + j * 25]], 2.5); } }, // (speed lines)
      ability(k) { k.ink('#ffffff'); k.eyes(34, { glow: 26 }); k.ink('#4cc9f0'); k.arc(k.ex[0] + 18, 38, k.ex[1] - 18, 38, 9); k.arc(k.ex[0], 14, k.ex[1], 14, 6); k.ink(k.col); k.grin(); }, // (charging: lightning from eye to eye)
      ouch(k) { k.x(0); if (Math.sin(k.t * 37) > -0.2) k.eye(1, 20); k.ink('#ffffff'); for (let j = 0; j < 5; j++) { const a = j * 1.3 + Math.floor(k.t * 10), r = 24; k.line([[k.ex[1] + Math.cos(a) * r, 38 + Math.sin(a) * r], [k.ex[1] + Math.cos(a) * (r + 9), 38 + Math.sin(a) * (r + 9)]], 3); } k.ink('#ff6b5e'); k.zig(); }, // (a short circuit)
      cold(k) { k.eyes(14, { dx: k.sh }); k.wave(k.sh); k.battery(k.W - 30, 82, 0.35); k.frost(); },
      worried(k) { k.ink('#ff9a4a'); k.eyes(34); k.cut(-1); k.frown(); k.battery(k.W - 30, 82, Math.sin(k.t * 9) > 0 ? 0.25 : 0); },
      out(k) { // unplugged
        k.dim(0.8); const s = 3 + 2 * Math.sin(k.t * 2); k.line([[0, 62], [36, 66], [56 - s, 50]], 5); k.bar(56 - s, 38, 26, 24, 6); k.line([[82 - s, 44], [92 - s, 44]], 4); k.line([[82 - s, 56], [92 - s, 56]], 4);
        k.g.lineWidth = 4; k.g.strokeRect(112 + s, 34, 28, 32); k.dot(120 + s, 44, 3); k.dot(120 + s, 56, 3); k.line([[140 + s, 50], [164, 40], [192, 44]], 5);
      },
    },
    rusty: { // Rusty: an old wreck with one good eye (his other side is cracked glass, drawn over this)
      idle(k) { const h = 20 * Math.abs(2 * k.q - 1); k.bar(k.ex[0] - 15, 44 - h / 2, 30, Math.max(4, h), 4); k.flat(18); k.word('z', 88, 30 - k.q * 14, 20); }, // (nodding off)
      focus(k) { k.eye(0, 34); k.cut(1); k.teeth(Math.sin(k.t * 45) * 1.5); k.ink('#d8c8b8'); k.steam(24, 66, -1); k.steam(k.W - 24, 78, 1); },
      ability(k) { const x = k.ex[0], r = 18 + Math.sin(k.t * 8) * 1.5; k.ink('#ff6a3a'); k.ring(x, 38, r, 4); for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2 + k.t * 0.8; k.line([[x + Math.cos(a) * 11, 38 + Math.sin(a) * 11], [x + Math.cos(a) * 26, 38 + Math.sin(a) * 26]], 4); } k.dot(x, 38, 4); k.ink(k.col); k.grin(); }, // (Scrap Cannon: taking aim)
      ouch(k) { const y = 48 + Math.abs(Math.sin(k.t * 6)) * 8; k.line(Array.from({ length: 9 }, (_, j) => [k.ex[0] + (j % 2 ? 6 : -6), 8 + (y - 22) * j / 8]), 3); k.bar(k.ex[0] - 13, y - 13, 26, 26, 6); k.zig(); }, // (his eye out on its spring)
      dizzy(k) { const x = k.ex[0]; k.ring(x, 38, 8, 4); for (let j = 0; j < 4; j++) { const a = k.t * 6 + j * Math.PI / 2; k.ngon(x + Math.cos(a) * 24, 38 + Math.sin(a) * 17, 6, 6, a * 2); } k.wave(); }, // (loose bolts circling)
      cold(k) { k.bar(k.ex[0] - 15 + k.sh, 40, 30, 9, 3); k.teeth(k.sh * 2); k.frost(); },
      worried(k) { k.eye(0, 34); k.cut(-1); k.wave(); k.g.shadowBlur = 0; for (let j = 0; j < 3; j++) { const p = (k.t * 0.7 + j / 3) % 1; k.g.fillStyle = `rgba(190,175,160,${0.75 * (1 - p)})`; k.dot(k.W / 2 + 26 + p * 34, 78 - p * 18, 5 + p * 9); } }, // (coughing smoke)
      out(k) { const f = 0.35 + 0.35 * Math.abs(Math.sin(k.t * 1.7)); k.g.globalAlpha = f; k.bar(k.ex[0] - 15, 44, 30, 6, 2); k.g.globalAlpha = 0.6; k.line([[62, 80], [84, 80], [90, 86], [110, 76], [128, 80]], 4); }, // (his last ember)
    },
    pixel: { // Pixel, the arcade machine (drawn at a quarter size: big, chunky shapes)
      idle(k) { k.eyes(34); k.flat(); const x = 24 + Math.abs(((k.q * 2) % 2) - 1) * 144; k.g.fillRect(x - 4, 8, 9, 9); k.g.fillRect(8, 2, 5, 22); k.g.fillRect(180, 2, 5, 22); }, // (a quick rally of pong)
      focus(k) { const j = Math.floor(k.t * 8) % 2 * 4; for (const x of k.ex) k.line([[x - 12 + j, 22], [x + 6 + j, 38], [x - 12 + j, 54]], 9); k.teeth(); }, // (fast forward)
      ability(k) { // Glitch Bolt: a space invader for each eye, jumping about
        const map = ['00100000100', '00010001000', '00111111100', '01101110110', '11111111111', '10111111101', '10100000101', '00011011000'], f = Math.floor(k.t * 7) % 3 - 1;
        for (const [i, x] of k.ex.entries()) { k.ink(i ? '#ff5dd0' : '#5dff8a'); map.forEach((r, y) => [...r].forEach((c, u) => { if (c === '1') k.g.fillRect(x - 22 + u * 4 + f * 8, 20 + y * 4 + (i ? f : -f) * 4, 4, 4); })); }
        k.ink(k.col); k.grin();
      },
      cold(k) { for (const x of k.ex) { k.g.fillRect(x - 14, 22, 10, 32); k.g.fillRect(x + 4, 22, 10, 32); } k.frown(); }, // (paused)
      worried(k) { k.eyes(28, { y: 46 }); k.ink('#ff5d73'); for (let j = 0; j < 3; j++) if (j === 0 ? Math.sin(k.t * 9) > -0.3 : true) { const x = 68 + j * 28; k.g.globalAlpha = j ? 0.3 : 1; k.g.fillRect(x - 10, 4, 8, 8); k.g.fillRect(x + 2, 4, 8, 8); k.g.fillRect(x - 10, 8, 20, 8); k.g.fillRect(x - 6, 16, 12, 4); k.g.fillRect(x - 2, 20, 4, 4); } k.g.globalAlpha = 1; k.ink(k.col); k.frown(); }, // (one life left)
      out(k) { // GAME OVER
        const F = { G: '111100101101111', A: '010101111101101', M: '101111111101101', E: '111100110100111', O: '111101101101111', V: '101101101101010', R: '110101110101101' };
        if (Math.sin(k.t * 4) > -0.6) ['GAME', 'OVER'].forEach((w, r) => [...w].forEach((c, i) => [...F[c]].forEach((b, n) => { if (b === '1') k.g.fillRect(36 + i * 32 + (n % 3) * 8, 6 + r * 48 + Math.floor(n / 3) * 8, 8, 8); })));
      },
    },
    boomer: { // Boomer: fuses, sparks and bad ideas
      idle(k) { k.eyes(34); k.cut(1); k.toothy(); k.spark(k.mx - 40 + k.q * 80, 68 + Math.sin(k.q * Math.PI) * 12, 9); }, // (a spark running along his grin)
      focus(k) { k.eyes(34, { glow: 20 }); k.cut(1); k.toothy(); k.ink('#ffd23f'); for (const [i, x] of k.ex.entries()) for (let j = 0; j < 3; j++) { const h = 12 + Math.sin(k.t * 23 + j * 2 + i) * 5, u = x + (j - 1) * 11; k.g.beginPath(); k.g.moveTo(u - 6, 20); k.g.quadraticCurveTo(u - 4, 20 - h * 0.6, u, 20 - h); k.g.quadraticCurveTo(u + 6, 20 - h * 0.4, u + 6, 20); k.g.fill(); } }, // (burning brows)
      ability(k) { // Wrecking Ball: one swinging in each eye
        for (const x of k.ex) { const a = Math.sin(k.t * 7) * 0.75, bx = x + Math.sin(a) * 34, by = 4 + Math.cos(a) * 38; k.line([[x, 0], [bx, by]], 3); k.dot(bx, by, 15); k.hole(bx - 5, by - 5, 3); }
        k.toothy();
      },
      ouch(k) { k.squeeze(); k.zig(); const x = 20 + ((k.t * 1.2) % 1) * 150; k.line([[x, 10], [90, 7], [178, 12]].filter((p, i) => !i || p[0] > x), 3); k.spark(x, 10, 11); }, // (somebody lit his fuse)
      cold(k) { for (const x of k.ex) for (let j = 0; j < 3; j++) { const a = j * Math.PI / 3 + k.t * 0.3; k.line([[x - Math.cos(a) * 16, 38 - Math.sin(a) * 16], [x + Math.cos(a) * 16, 38 + Math.sin(a) * 16]], 4); } k.teeth(k.sh * 2); }, // (snowflakes: his powder's frozen)
      worried(k) { const n = String(3 - Math.floor(k.t * 1.6) % 3); k.ink('#ff4a3a'); for (const x of k.ex) k.word(n, x, 40, 44); k.wave(); k.sweat(); }, // (counting down, and he can't stop it)
      out(k) { k.dim(0.75); k.word('DUD', k.W / 2, 42, 46); k.flat(); },
    },
    chrome: { // Chrome, the vain villain (no teeth): mirrors and cracks
      huff(k) { const j = Math.sin(k.t * 26) * 2; k.eye(0, 24, { dx: j }); k.eye(1, 9, { dx: j }); k.line([[k.ex[0] - 20, 8], [k.ex[0] + 14, 14]], 5); k.line([[k.ex[1] - 14, 22], [k.ex[1] + 18, 14]], 5); k.wave(j); k.vein(k.W - 22, 74); }, // (his skin Count Chromula: nobody in the mirror)
      idle(k) { k.eyes(11); const b = Math.sin(k.q * Math.PI) * 9; k.line([[k.ex[1] - 14, 24 - b * 0.6], [k.ex[1] + 18, 18 - b]], 4); k.smirk(); }, // (one eyebrow going up)
      ability(k) { // Mirror Sled: his reflection, and a gleam crossing the glass
        k.eyes(12, { y: 26, glow: 18 }); k.smirk(58); k.g.globalAlpha = 0.35; k.g.save(); k.g.translate(0, 146); k.g.scale(1, -1); k.eyes(12, { y: 56 }); k.g.restore(); k.g.globalAlpha = 1;
        k.ink('#9ff3ff'); k.line([[12, 73], [180, 73]], 2.5); const x = ((k.t * 0.9) % 1) * 260 - 30; k.g.globalAlpha = 0.45; k.line([[x, 100], [x + 34, 0]], 11); k.g.globalAlpha = 1;
      },
      cold(k) { k.eyes(8, { dx: k.sh }); k.wave(k.sh); k.frost(true); },
      worried(k) { const j = Math.sin(k.t * 31) * 1.8; k.eye(0, 8); k.eye(1, 17 + j, { dx: j }); k.wave(); k.vein(k.W - 26, 18); k.sweat(24); }, // (his mask is slipping)
      out(k) { k.dim(0.7); k.eyes(3); k.flat(); k.cracks(); },
    },
    magna: { // Magna: poles that pull and push
      idle(k) { const d = 22 * Math.sin(k.q * Math.PI) ** 0.6; k.eye(0, 34, { dx: d }); k.eye(1, 34, { dx: -d }); k.ink(k.col); k.smile(6); }, // (her eyes snap together, then apart)
      focus(k) { k.eyes(34); k.cut(1); k.ink(k.col); k.teeth(); k.field(1); },
      ability(k) { const d = 9 + Math.sin(k.t * 11) * 3; k.eye(0, 34, { dx: d }); k.eye(1, 34, { dx: -d }); k.field(3); k.ink(k.col); k.grin(); }, // (Magnet Grab: field lines from pole to pole)
      ouch(k) { const d = 14 + Math.sin(k.t * 40) * 3; k.ink('#4da6ff'); k.x(0, -d); k.ink('#ff4d5e'); k.x(1, d); k.ink('#ff6b5e'); k.zig(); }, // (her poles knocked the wrong way round, flying apart)
      cold(k) { k.ink('#e79aa6'); k.bar(k.ex[0] - 13 + k.sh, 34, 26, 11, 4); k.ink('#9cc8f0'); k.bar(k.ex[1] - 13 + k.sh, 34, 26, 11, 4); k.ink('#bfe6ff'); k.wave(k.sh); k.frost(); },
      worried(k) { const s = Math.sin(k.t * 8) > 0.55; k.ink(s ? '#4da6ff' : '#ff4d5e'); k.bar(k.ex[0] - 15, 21, 30, 34, 7); k.ink(s ? '#ff4d5e' : '#4da6ff'); k.bar(k.ex[1] - 15, 21, 30, 34, 7); k.cut(-1); k.ink(k.col); k.frown(); k.sweat(); }, // (her poles flickering over)
      out(k) { k.dim(0.7); k.ink('#ff4d5e'); k.word('N', k.ex[0], 44, 40, -0.35); k.ink('#4da6ff'); k.word('S', k.ex[1], 50, 40, 0.5); k.ink(k.col); k.flat(); },
    },
    spinner: { // Spinner, the jack-in-the-box: tricks, springs and laughter
      rundown(k) { k.dim(0.75); for (const [i, x] of k.ex.entries()) { const a = -k.t * (i ? 1.1 : 0.8); k.ring(x, 38, 14, 4); k.line([[x, 38], [x + Math.cos(a) * 10, 38 + Math.sin(a) * 10]], 4); } k.flat(); }, // (his skin General Crackjaw: his clockwork running down)
      idle(k) { const a = k.q * Math.PI * 2 - Math.PI / 2; for (const x of k.ex) { k.ring(x, 38, 15, 4); k.dot(x + Math.cos(a) * 8, 38 + Math.sin(a) * 8, 5); } k.vMouth('sneer'); }, // (rolling his eyes)
      focus(k) { // (his eyes out on springs)
        for (const [i, x] of k.ex.entries()) { const b = Math.sin(k.t * 16 + i * 1.7) * 6, y = 22 + b; k.line(Array.from({ length: 6 }, (_, n) => [x + (n % 2 ? 9 : -9), y + 10 + (50 - y - 10) * n / 5]), 3); k.eye(i, 14, { y, glow: 18 }); }
        k.vMouth('grin');
      },
      ability(k) { // Curve Ball: it hooks across from one eye to the other
        k.eyes(13, { glow: 20 }); k.vMouth('grin'); k.ink('#a3e635'); const pt = u => [22 + u * 148, 34 - Math.sin(u * Math.PI) * 28 + u * u * 22], h = (k.t * 1.3) % 1;
        k.line(Array.from({ length: 12 }, (_, j) => pt(Math.max(0, h - 0.45 + j * 0.45 / 11))), 4); k.dot(...pt(h), 8);
      },
      ouch(k) { k.squeeze(); k.vMouth('snarl'); k.ink('#ffd23f'); for (let j = 0; j < 3; j++) { const u = (k.t * 1.4 + j / 3) % 1; k.dot(30 + j * 66 + Math.sin(u * 9) * 5, 4 + u * 90, 5); } }, // (his bells knocked off)
      cold(k) { k.eyes(8, { dx: k.sh }); k.g.save(); k.g.translate(k.sh * 2, 0); k.vMouth('snarl'); k.g.restore(); k.frost(); },
      worried(k) { k.eye(0, 9); k.eye(1, 17, { dx: Math.sin(k.t * 27) * 1.5 }); k.vMouth('snarl'); k.word('ha..', k.W / 2, 16, 18, Math.sin(k.t * 5) * 0.1); k.sweat(); }, // (nobody's laughing now)
      out(k) { // his spring's gone limp: a little jack hanging out of its box, X for eyes
        const s = Math.sin(k.t * 1.6) * 0.1; k.dim(0.85); k.g.lineWidth = 5; k.g.strokeRect(34, 52, 44, 36); k.line([[34, 52], [22, 34]], 5);
        k.line(Array.from({ length: 13 }, (_, n) => { const u = n / 12, a = -Math.PI / 2 + u * (Math.PI * 0.95 + s), r = 34; return [92 + Math.cos(a - Math.PI * 0.45) * r + (n % 2 ? 6 : -6) * Math.cos(a), 52 + Math.sin(a - Math.PI * 0.45) * r * 0.9 + (n % 2 ? 6 : -6) * Math.sin(a)]; }), 4);
        const x = 134 + s * 30, y = 62; k.ring(x, y, 20, 5);
        for (const e of [-8, 8]) { k.line([[x + e - 4, y - 7], [x + e + 4, y + 1]], 3); k.line([[x + e + 4, y - 7], [x + e - 4, y + 1]], 3); }
        k.line([[x - 7, y + 10], [x + 7, y + 10]], 3);
      },
    },
    nugget: { // Nugget, the evil genius: ideas, currents, cogs and gold
      idle(k) { // (an idea!)
        const on = k.q > 0.35, x = k.W / 2, dy = on ? -2 : 0; k.eyes(11, { y: 42 + dy }); k.vMouth(on ? 'grin' : 'sneer');
        k.ink(on ? '#fff2a0' : '#6a5a20'); k.dot(x, 15, 11); k.bar(x - 6, 25, 12, 4, 1); k.bar(x - 5, 31, 10, 3, 1);
        if (on) for (let j = 0; j < 7; j++) { const a = Math.PI + j * Math.PI / 6; k.line([[x + Math.cos(a) * 17, 15 + Math.sin(a) * 15], [x + Math.cos(a) * 25, 15 + Math.sin(a) * 22]], 3); }
      },
      focus(k) { k.eyes(16, { glow: 22 }); k.vMouth('grin'); k.ink('#3dff9a'); k.arc(8, 14, k.ex[0] - 14, 22, 5); k.arc(k.ex[1] + 14, 22, k.W - 8, 14, 5); k.arc(k.ex[0] + 18, 40, k.ex[1] - 18, 40, 6); }, // (current running through him)
      ability(k) { // (Gold Rush: it rains gold, his mind on overdrive)
        for (let j = 0; j < 7; j++) { const u = (k.t * 0.9 + j * 0.37) % 1; k.g.globalAlpha = 0.75; k.coin(14 + j * 27, u * 120 - 10, 9, Math.abs(Math.cos(k.t * 6 + j))); }
        k.g.globalAlpha = 1; k.eyes(16, { glow: 24 }); k.vMouth('grin'); k.ink('#3dff9a'); k.arc(k.ex[0], 14, k.ex[1], 14, 8);
      },
      ouch(k) { k.squeeze(); k.vMouth('snarl'); k.ink('#ffcc33'); for (let j = 0; j < 3; j++) { const u = (k.t * 1.3 + j / 3) % 1, a = -2.5 + j * 0.95, x = k.W / 2 + Math.cos(a) * u * 95, y = 56 + Math.sin(a) * u * 66; k.star(x, y, 8, 10, 7, k.t * 6 + j); k.hole(x, y, 3.5); } }, // (cogs knocked loose)
      dizzy(k) { // (atoms whirling in his eyes)
        for (const [i, x] of k.ex.entries()) { k.g.lineWidth = 2.5; for (let j = 0; j < 3; j++) { const a = j * Math.PI / 3 + k.t * (i ? 1.5 : -1.5); k.g.beginPath(); k.g.ellipse(x, 38, 23, 8, a, 0, Math.PI * 2); k.g.stroke(); const e = k.t * 7 + j * 2.1, ex = Math.cos(e) * 23, ey = Math.sin(e) * 8; k.dot(x + ex * Math.cos(a) - ey * Math.sin(a), 38 + ex * Math.sin(a) + ey * Math.cos(a), 3.5); } k.dot(x, 38, 5); }
        k.wave();
      },
      cold(k) { k.eyes(8, { dx: k.sh }); k.wave(k.sh); k.word('-273°', k.W / 2 + 4, 15, 17); k.frost(); }, // (absolute zero)
      worried(k) { k.eye(0, 9); k.eye(1, 17, { dx: Math.sin(k.t * 27) * 1.5 }); k.wave(); k.ink('#ff4a3a'); if (Math.sin(k.t * 9) > -0.4) k.word('2+2=5', k.W / 2, 13, 19); k.sweat(); }, // (his sums don't add up any more)
      out(k) { // (his brain, cracked and dark)
        const x = k.W / 2, y = 46; k.dim(1); k.ink('#b08a24');
        for (const s of [-1, 1]) for (const [dx, dy, r] of [[12, -14, 15], [29, -8, 14], [36, 7, 12], [25, 17, 13], [10, 14, 14]]) k.dot(x + s * dx, y + dy, r);
        k.g.save(); k.g.shadowBlur = 0; k.g.globalAlpha = 1; k.g.strokeStyle = k.bg; k.line([[x, 10], [x - 4, 24], [x + 5, 36], [x - 5, 50], [x + 4, 62], [x, 82]], 5);
        for (const s of [-1, 1]) { k.line([[x + s * 14, 34], [x + s * 24, 38], [x + s * 26, 28]], 3.5); k.line([[x + s * 12, 54], [x + s * 23, 50], [x + s * 36, 55]], 3.5); }
        k.g.restore();
      },
    },
    nova: { // Nova, the hooded void: no face, only two eyes of light in the dark, trailing off like smoke (every mood is here)
      calm(k) { if (k.shut) return k.voidEye(0, 0.12), k.voidEye(1, 0.12); const b = 1 + 0.05 * Math.sin(k.t * 2); k.voidEye(0, 1.22 * b); k.voidEye(1, 1.22 * b); },
      idle(k) { // (a star falls past, his eyes go after it)
        const x = 200 - k.q * 220, y = 12 + k.q * 60, dx = clamp((x - 96) / 12, -8, 8); k.voidEye(0, 0.85, { dx, dy: 3 }); k.voidEye(1, 0.85, { dx, dy: 3 });
        k.ink('#fff3cf'); k.star(x, y, 4, 9, 3, k.q * 6); k.g.globalAlpha = 0.55; k.line([[x + 7, y - 2], [x + 38, y - 11]], 3); k.g.globalAlpha = 1;
      },
      focus(k) { for (let j = 0; j < 5; j++) { const u = (k.t * 2.4 + j * 0.21) % 1; k.g.globalAlpha = 0.5 * (1 - u); for (const s of [-1, 1]) k.line([[96 + s * (34 + u * 60), 20 + j * 13], [96 + s * (50 + u * 76), 17 + j * 14]], 2.5); } k.g.globalAlpha = 1; k.voidEye(0, 0.8, { long: 1.35, glow: 22 }); k.voidEye(1, 0.8, { long: 1.35, glow: 22 }); }, // (blazing, stretched by the speed)
      ability(k) { // (Wormhole: his eyes turn into portals themselves)
        for (const [i, x] of k.ex.entries()) for (let j = 0; j < 3; j++) { k.ink(['#a970ff', '#4ff0d6', '#ff8fd8'][j]); k.line(Array.from({ length: 16 }, (_, n) => { const u = n / 15, a = j * 2.094 + u * 4.2 + k.t * (i ? 7 : -7) * 1, r = 25 * (1 - u * 0.9); return [x + Math.cos(i ? a : -a) * r, 42 + Math.sin(i ? a : -a) * r]; }), 4.5); }
        k.ink('#ffffff'); for (const x of k.ex) k.dot(x, 42, 4);
      },
      joy(k) { // (laughing without a mouth: two sharp crescents, shaking)
        const s = Math.sin(k.t * 22) * 2.5; for (const [i, x] of k.ex.entries()) { const o = i ? 1 : -1; k.g.beginPath(); k.g.moveTo(x - 24, 50 + s); k.g.quadraticCurveTo(x + o * 2, 8 + s, x + 24, 50 + s); k.g.quadraticCurveTo(x + o * 2, 30 + s, x - 24, 50 + s); k.g.fill(); }
        k.ink('#fff3cf'); for (const [x, y, q] of [[20, 20, 0], [172, 24, 2], [96, 14, 4]]) k.star(x, y, 4, 7 + 3 * Math.sin(k.t * 9 + q), 2.5, 0);
      },
      ouch(k) { // (the light in him torn to pieces)
        for (const [i, x] of k.ex.entries()) { const o = i ? -1 : 1; k.line([[x - 20 * o, 26], [x + 14 * o, 40], [x - 20 * o, 54]], 7); }
        for (let j = 0; j < 9; j++) { const u = (k.t * 1.5 + j / 9) % 1, a = j * 2.4; k.g.globalAlpha = 1 - u; k.ngon(96 + Math.cos(a) * (20 + u * 80), 44 + Math.sin(a) * (10 + u * 46), 5 - u * 3, 3, a + k.t * 5); } k.g.globalAlpha = 1;
      },
      dizzy(k) { // (his eyes caught in the whirl, going round and round each other)
        for (const s of [0, 1]) for (let j = 0; j < 9; j++) { const a = k.t * 6 - j * 0.17 + s * Math.PI; k.g.globalAlpha = 1 - j / 9; k.dot(96 + Math.cos(a) * 46, 48 + Math.sin(a) * 24, 11 - j); } k.g.globalAlpha = 1;
      },
      cold(k) { k.voidEye(0, 0.45, { dx: k.sh, still: true }); k.voidEye(1, 0.45, { dx: k.sh, still: true }); for (const x of k.ex) for (let j = -2; j < 3; j++) { k.g.beginPath(); k.g.moveTo(x + j * 9 - 3, 50); k.g.lineTo(x + j * 9 + 3, 50); k.g.lineTo(x + j * 9, 60 + (j * j * 7) % 11); k.g.fill(); } k.frost(true); }, // (icicles hanging off them)
      worried(k) { const j = Math.sin(k.t * 30) * 1.6, d = Math.sin(k.t * 2.2) * 5; for (const x of k.ex) { k.g.beginPath(); k.g.ellipse(x + j, 42, 20, 23, 0, 0, Math.PI * 2); k.g.fill(); k.hole(x + j + d, 42, 9); } k.ink('#ff6fae'); for (let q = 0; q < 6; q++) { const u = (k.t * 0.7 + q / 6) % 1; k.g.globalAlpha = 0.8 * (1 - u); k.dot(k.ex[q % 2] + Math.sin(q * 7 + u * 5) * 18, 24 - u * 26, 3.5 * (1 - u) + 1); } k.g.globalAlpha = 1; }, // (coming apart at the edges)
      out(k) { // (two last embers sinking together)
        const u = Math.min(1, k.koU || 0); k.g.globalAlpha = 1 - u * 0.5; for (const s of [-1, 1]) { const x = 96 + s * 38 * (1 - u); k.dot(x, 42 + 6 * u, 9 * (1 - u) + 2.5); k.g.globalAlpha *= 0.6; k.line([[x, 34], [x + s * 5, 18]], 2.5); k.g.globalAlpha = 1 - u * 0.5; } k.g.globalAlpha = 1;
      },
    },
    haru: { // Haru, the battle princess, the good one: warm and brave, never angry: big shining eyes, a kind smile
      idle(k) { k.kindEyes(1, { only: 0 }); k.g.lineWidth = 5; k.g.beginPath(); k.g.arc(k.ex[1], 34, 15, Math.PI * 0.12, Math.PI * 0.88); k.g.stroke(); k.smile(10); k.ink('#ff5da8'); k.heart(k.ex[1] + 26 + k.q * 8, 30 - k.q * 22, 0.7 + k.q * 0.4); }, // (blowing a kiss)
      calm(k) { if (k.shut) k.eyes(5); else k.kindEyes(); k.smile(11, 72); },
      focus(k) { // (here she goes: eyes wide and sparkling, an eager open smile)
        k.kindEyes(1.04, { brow: 1, sparkle: true }); k.openSmile(70, 0.8);
        for (let j = 0; j < 4; j++) { const u = (k.t * 1.9 + j * 0.25) % 1, s = j % 2 ? 1 : -1; k.g.globalAlpha = 0.7 * (1 - u); k.ink('#ffd86a'); k.star(96 + s * (62 + u * 32), 62 - (j >> 1) * 38 + u * 6, 4, 6, 2, k.t * 3); } k.g.globalAlpha = 1;
      },
      ability(k) { // (Heart Shield: a big heart round her, glad to keep everyone safe)
        const b = Math.max(0, Math.sin(k.t * 9.5)) ** 2, s = 7.1 + b * 0.5; k.ink('#ff5a98'); k.g.lineWidth = 1; k.heart(k.W / 2, 44, s, true);
        k.ink('#ffd86a'); k.g.globalAlpha = 0.8; for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4 + 0.39; k.line([[96 + Math.cos(a) * 82, 48 + Math.sin(a) * 46], [96 + Math.cos(a) * (92 + 8 * b), 48 + Math.sin(a) * (52 + 5 * b)]], 3.5); } k.g.globalAlpha = 1;
        k.kindEyes(0.86, { squeeze: 0.68, y: 42 }); k.smile(10, 66);
      },
      joy(k) { // (hearts in her eyes, laughing happily)
        const s = 1.75 + 0.18 * Math.sin(k.t * 9); k.ink('#ff5a98'); for (const x of k.ex) k.heart(x, 40, s); k.ink('#ffffff'); for (const x of k.ex) k.dot(x - 9, 32, 3.5); k.ink(k.col); k.openSmile(66, 1);
      },
      ouch(k) { // (ow! one eye squeezed shut, but she's all right)
        const x = k.ex[0]; k.line([[x - 14, 27], [x + 10, 38], [x - 14, 49]], 6.5); k.kindEyes(0.95, { only: 1, brow: -1 }); k.g.lineWidth = 4.5; k.g.beginPath(); k.g.ellipse(k.mx, 78, 8, 6.5 + Math.sin(k.t * 20), 0, 0, Math.PI * 2); k.g.stroke();
        k.ink('#ffd86a'); for (let j = 0; j < 3; j++) { const a = -2.4 + j * 0.45, u = (k.t * 2 + j * 0.3) % 1; k.star(x + Math.cos(a) * (24 + u * 14), 36 + Math.sin(a) * (22 + u * 12), 4, 7 * (1 - u) + 1, 2.2, k.t * 4); }
      },
      dizzy(k) { // (little hearts going round her head)
        for (const [i, x] of k.ex.entries()) k.line(Array.from({ length: 26 }, (_, n) => { const a = n * 0.42, s = (i ? 1 : -1) * (a + k.t * 8); return [x + Math.cos(s) * a * 1.35, 42 + Math.sin(s) * a * 1.35]; }), 4);
        k.ink('#ff4f8e'); for (let j = 0; j < 4; j++) { const a = k.t * 3.4 + j * Math.PI / 2; k.heart(96 + Math.cos(a) * 80, 16 + Math.sin(a) * 9, 0.72 + 0.2 * Math.sin(a)); } k.ink(k.col); k.wave();
      },
      cold(k) { k.eyes(18, { dx: k.sh }); k.lash(0); k.lash(1); k.wave(k.sh); k.g.fillStyle = 'rgba(140,190,255,0.55)'; k.g.shadowBlur = 0; for (const x of k.ex) { k.g.beginPath(); k.g.ellipse(x + (x < k.W / 2 ? -8 : 8), 64, 13, 6, 0, 0, Math.PI * 2); k.g.fill(); } k.frost(); }, // (blue cheeks)
      worried(k) { // (one heart left: she holds on to it, a little shaky, still smiling)
        const w = Math.sin(k.t * 11) * 0.8; k.kindEyes(1.08, { brow: -1, dx: w, shine: true }); k.g.lineWidth = 4.5; k.g.beginPath(); k.g.moveTo(k.mx - 13, 76); k.g.quadraticCurveTo(k.mx - 5, 83 + w, k.mx + 1, 79); k.g.quadraticCurveTo(k.mx + 7, 77 - w, k.mx + 13, 75); k.g.stroke();
        const b = Math.max(0, Math.sin(k.t * 7)) ** 2; k.ink('#ff4f7e'); k.g.shadowBlur = 10 + 12 * b; k.heart(k.W / 2, 16, 1.15 + 0.3 * b);
      },
      out(k) { k.dim(0.75); for (const x of k.ex) { k.heart(x, 40, 1.8); k.g.save(); k.g.shadowBlur = 0; k.g.strokeStyle = k.bg; k.line([[x, 22], [x - 5, 34], [x + 5, 42], [x - 1, 58]], 4.5); k.g.restore(); } k.frown(); }, // (broken-hearted)
    },
    patch: { // Patch, the siren medic (the rest of his are in medicFace): he takes his medicine
      idle(k) {
        const u = Math.min(1, k.q / 0.55), gulp = k.q > 0.55; k.bar(k.ex[0] - 9, 26, 18, 24, 7);
        if (gulp) k.line([[k.ex[1] - 16, 38], [k.ex[1] + 16, 38]], 7); else k.bar(k.ex[1] - 16, 18, 32, 40, 8);
        if (gulp) k.smile(12); else { k.ring(k.mx, 78, 8, 4); const y = -8 + u * 84; k.ink('#ffffff'); k.bar(k.mx - 6, y - 12, 12, 13, 6); k.ink('#ff5d6e'); k.bar(k.mx - 6, y, 12, 13, 6); }
      },
    },
    tick: { // Tick, the cuckoo clock (the rest of his are in clockFace): his bird's shadow hops by, his eyes on it
      idle(k) {
        const x = -14 + k.q * 220, y = 82 - Math.abs(Math.sin(k.q * Math.PI * 4)) * 12;
        for (const e of k.ex) { k.g.beginPath(); k.g.ellipse(e, 34, 20, 18, 0, 0, Math.PI * 2); k.g.fill(); const a = Math.atan2(y - 34, x - e); k.hole(e + Math.cos(a) * 9, 34 + Math.sin(a) * 7, 8); }
        k.ink('#ff7a5e'); k.dot(x, y, 8); k.dot(x + 7, y - 8, 5.5); k.line([[x - 6, y], [x - 15, y - 5]], 5); k.ink('#ffd23f'); k.line([[x + 12, y - 8], [x + 17, y - 7]], 4);
      },
    },
  },

  // The drawing helpers for FACE_OWN: the bot's own eyes and mouths on canvas g.
  faceKit(g, st, col, bg, ex, ey, t, lx, W, H, vMouth, at, q) {
    const mx = W / 2 - lx * 6, sh = Math.sin(t * 40) * 1.6, ice = '#bfe6ff';
    const k = { g, col, bg, ex, ey, t, lx, W, H, vMouth, at, q, mx, sh,
      ink(c) { g.fillStyle = g.strokeStyle = g.shadowColor = c; },
      dim(a) { g.globalAlpha = a; g.shadowBlur = 5; },
      line(p, w) { g.lineWidth = w; g.beginPath(); for (const [x, y] of p) g.lineTo(x, y); g.stroke(); },
      bar(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); },
      dot(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); },
      ring(x, y, r, w) { g.lineWidth = w; g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); g.stroke(); },
      hole(x, y, r) { g.save(); g.shadowBlur = 0; g.globalAlpha = 1; g.fillStyle = bg; k.dot(x, y, r); g.restore(); },
      holes(r, dx) { for (const x of ex) k.hole(x + dx, ey, r); },
      ngon(x, y, r, n, a) { g.beginPath(); for (let j = 0; j < n; j++) g.lineTo(x + Math.cos(a + j * 2 * Math.PI / n) * r, y + Math.sin(a + j * 2 * Math.PI / n) * r); g.closePath(); g.fill(); },
      star(x, y, n, r1, r2, a) { g.beginPath(); for (let j = 0; j < n * 2; j++) { const b = a - Math.PI / 2 + Math.PI * j / n, r = j % 2 ? r2 : r1; g.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r); } g.closePath(); g.fill(); },
      word(s, x, y, size, a = 0) { g.save(); g.translate(x, y); g.rotate(a); g.font = `900 ${size}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore(); },
      // one eye in the bot's own shape, h high; o: { y, dx, glow }
      eye(i, h = 34, o = {}) {
        const x = ex[i] + (o.dx || 0), y = o.y == null ? ey : o.y, s = i ? 1 : -1; g.save(); if (o.glow) g.shadowBlur = o.glow;
        if (st.poles) k.ink(st.poles[i]);
        if (st.villain) { const v = Math.min(h, 18); g.beginPath(); g.moveTo(x + s * 17, y - v); g.lineTo(x - s * 17, y - v * 0.15); g.lineTo(x - s * 14, y + v * 0.75); g.lineTo(x + s * 15, y + v * 0.55); g.closePath(); g.fill(); }
        else if (st.round) { g.beginPath(); g.ellipse(x, y, 17, h / 2 + 1, 0, 0, Math.PI * 2); g.fill(); }
        else if (st.slant) { g.translate(x, y); g.transform(1, 0, -0.45, 1, 0, 0); const v = Math.max(5, h - 8); k.bar(-20, -v / 2, 40, v, 4); }
        else k.bar(x - 15, y - h / 2, 30, h, 7);
        g.restore();
      },
      eyes(h, o) { k.eye(0, h, o); k.eye(1, h, o); },
      // Haru's eyes: big, round and shining, lashes, soft brows. o: brow (1 raised and keen, -1 tilted up in the middle,
      // hopeful), sparkle (stars for highlights), shine (extra wet), only (one eye), squeeze (closer together), y, dx
      kindEyes(s = 1, o = {}) {
        for (const i of [0, 1]) {
          if (o.only != null && o.only !== i) continue;
          const d = i ? 1 : -1, x = W / 2 + (ex[i] - W / 2) * (o.squeeze || 1) + (o.dx || 0), y = o.y || 40; k.ink(col);
          g.beginPath(); g.ellipse(x, y, 18 * s, 20 * s, 0, 0, Math.PI * 2); g.fill();
          g.lineWidth = 3; for (let j = 0; j < 3; j++) { const a = -Math.PI / 2 + d * (0.62 + j * 0.34), x0 = x + Math.cos(a) * 19 * s, y0 = y + Math.sin(a) * 21 * s; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * 7 + d * 2, y0 + Math.sin(a) * 7); g.stroke(); }
          if (o.brow) { g.lineWidth = 3.5; g.beginPath(); const u = o.brow > 0 ? [9, 6, 10] : [14, 7, 7]; g.moveTo(x + d * 13, u[0]); g.quadraticCurveTo(x, u[1], x - d * 12, u[2] - (o.brow < 0 ? 3 : 0)); g.stroke(); }
          g.save(); g.shadowBlur = 0; g.fillStyle = '#ffffff';
          if (o.sparkle) { k.star(x + 5 * s, y - 6 * s, 4, 9 + Math.sin(t * 9 + i) * 1.5, 3, 0); k.dot(x - 6 * s, y + 8 * s, 2.8); }
          else { k.dot(x + 5.5 * s, y - 7 * s, 5.4 * s); k.dot(x - 5.5 * s, y + 7.5 * s, 2.9 * s); if (o.shine) k.dot(x + 7 * s, y + 8 * s, 2.2 + Math.sin(t * 6 + i)); }
          g.restore();
        }
      },
      openSmile(y = 68, s = 1) { g.beginPath(); g.moveTo(mx - 24 * s, y); g.quadraticCurveTo(mx, y + 6, mx + 24 * s, y); g.quadraticCurveTo(mx + 18 * s, y + 25 * s, mx, y + 26 * s); g.quadraticCurveTo(mx - 18 * s, y + 25 * s, mx - 24 * s, y); g.fill(); },
      // Nova's eye: a sharp almond of light, low at the inside, wisps drifting up off its outer end; h: how open (1)
      voidEye(i, h = 1, o = {}) {
        const s = i ? 1 : -1, x = ex[i] + (o.dx || 0), y = 44 + (o.dy || 0), L = (o.long || 1) * 27; g.save(); g.shadowBlur = o.glow || 15;
        g.beginPath(); g.moveTo(x - s * 22, y + 9 * h); g.quadraticCurveTo(x - s * 2, y - 19 * h, x + s * L, y - 20 * h - 3); g.quadraticCurveTo(x + s * 17, y + 12 * h, x - s * 22, y + 9 * h); g.fill();
        if (!o.still) for (let j = 0; j < 4; j++) { const u = (t * 0.75 + j / 4 + i * 0.13) % 1; g.globalAlpha = 0.6 * (1 - u) * Math.min(1, h * 1.5); k.dot(x + s * (L - 5 + u * 9 + Math.sin(t * 4 + j * 2) * 2), y - 19 * h - u * 22, 4 * (1 - u) + 0.8); }
        g.restore();
      },
      cut(low) { g.save(); g.shadowBlur = 0; g.fillStyle = bg; for (const [i, x] of ex.entries()) { const s = (i ? -1 : 1) * low; g.beginPath(); g.moveTo(x - 26, ey - 26); g.lineTo(x + 26, ey - 26); g.lineTo(x + 26, ey - (s > 0 ? 4 : 20)); g.lineTo(x - 26, ey - (s > 0 ? 20 : 4)); g.fill(); } g.restore(); },
      lash(i) { const s = i ? 1 : -1; g.lineWidth = 3; for (let j = 0; j < 3; j++) { const a = -Math.PI / 2 + s * (0.5 + j * 0.35), x0 = ex[i] + Math.cos(a) * 19, y0 = ey + Math.sin(a) * 18; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * 8 + s * 2, y0 + Math.sin(a) * 8); g.stroke(); } },
      x(i, dx = 0) { const x = ex[i] + dx; k.line([[x - 13, ey - 13], [x + 13, ey + 13]], 7); k.line([[x + 13, ey - 13], [x - 13, ey + 13]], 7); },
      squeeze() { for (const [i, x] of ex.entries()) { const s = i ? -1 : 1; k.line([[x - 12 * s, ey - 12], [x + 10 * s, ey], [x - 12 * s, ey + 12]], 6); } },
      smile(b = 8, y = 74) { g.lineWidth = 4.5; g.beginPath(); g.moveTo(mx - 18, y); g.quadraticCurveTo(mx, y + b * 1.6, mx + 18, y); g.stroke(); },
      smirk(y = 74) { g.lineWidth = 4.5; g.beginPath(); g.moveTo(mx - 24, y + 4); g.quadraticCurveTo(mx + 6, y + 10, mx + 26, y - 8); g.stroke(); },
      frown() { g.lineWidth = 4.5; g.beginPath(); g.moveTo(mx - 18, 84); g.quadraticCurveTo(mx, 70, mx + 18, 84); g.stroke(); },
      pout() { g.lineWidth = 4.5; g.beginPath(); g.moveTo(mx - 13, 80); g.quadraticCurveTo(mx - 6, 73, mx, 79); g.quadraticCurveTo(mx + 6, 73, mx + 13, 80); g.stroke(); },
      flat(w = 26) { k.line([[mx - w, 78], [mx + w, 78]], 4); },
      grin() { g.beginPath(); g.moveTo(mx - 30, 68); g.quadraticCurveTo(mx, 98, mx + 30, 68); g.closePath(); g.fill(); },
      toothy() { g.beginPath(); g.moveTo(mx - 40, 66); g.quadraticCurveTo(mx, 98, mx + 40, 66); g.quadraticCurveTo(mx, 78, mx - 40, 66); g.fill(); g.save(); g.shadowBlur = 0; g.strokeStyle = bg; for (let j = 1; j < 8; j++) k.line([[mx - 40 + j * 10, 64], [mx - 40 + j * 10, 94]], 2); g.restore(); },
      teeth(dx = 0) { g.lineWidth = 3; g.beginPath(); g.roundRect(mx - 26 + dx, 70, 52, 16, 4); g.stroke(); for (let j = 1; j < 5; j++) k.line([[mx - 26 + dx + j * 10.4, 70], [mx - 26 + dx + j * 10.4, 86]], 3); },
      wave(dx = 0) { k.line(Array.from({ length: 13 }, (_, j) => [mx - 30 + j * 5 + dx, 79 + Math.sin(j * 1.3 + t * 10) * 4]), 4); },
      zig() { k.line(Array.from({ length: 7 }, (_, j) => [mx - 30 + j * 10, 79 + (j % 2 ? -6 : 6)]), 5); },
      heart(x, y, s, open) { g.beginPath(); g.moveTo(x, y + 8 * s); g.bezierCurveTo(x - 16 * s, y - 3 * s, x - 7 * s, y - 13 * s, x, y - 4 * s); g.bezierCurveTo(x + 7 * s, y - 13 * s, x + 16 * s, y - 3 * s, x, y + 8 * s); if (open) { g.lineWidth = 6; g.stroke(); } else g.fill(); },
      coin(x, y, r, w) { g.beginPath(); g.ellipse(x, y, Math.max(1.5, r * w), r, 0, 0, Math.PI * 2); g.fill(); if (w > 0.6) { g.save(); g.shadowBlur = 0; g.fillStyle = bg; k.word('$', x, y + 0.5, r * 1.6); g.restore(); } },
      battery(x, y, f) { g.lineWidth = 3; g.strokeRect(x - 14, y - 8, 26, 16); g.fillRect(x + 14, y - 4, 4, 8); g.fillRect(x - 11, y - 5, 20 * f, 10); },
      arc(x0, y0, x1, y1, a) { const n = 7, s = Math.floor(t * 18); k.line(Array.from({ length: n + 1 }, (_, j) => [x0 + (x1 - x0) * j / n, y0 + (y1 - y0) * j / n + (j && j < n ? Math.sin(j * 7.3 + s * 3.1) * a : 0)]), 3.5); },
      field(n) { for (let j = 0; j < n; j++) for (let d = 0; d < 9; d++) { const u = (d / 9 + t * 0.9) % 1; k.ink(u < 0.5 ? st.poles[0] : st.poles[1]); k.dot(ex[0] + (ex[1] - ex[0]) * u, 18 - Math.sin(u * Math.PI) * (4 + j * 5) + j * 2, 2.4); } },
      spark(x, y, r) { k.ink('#ffd23f'); k.star(x, y, 6, r + Math.sin(t * 50) * 2, r * 0.4, t * 9); k.ink('#fff6d0'); k.dot(x, y, r * 0.3); k.ink(col); },
      steam(x, y, s) { g.save(); g.shadowBlur = 0; for (let j = 0; j < 3; j++) { const p = (t * 1.6 + j / 3) % 1; g.globalAlpha = 0.7 * (1 - p); k.dot(x + s * p * 16, y - p * 10, 3 + p * 5); } g.restore(); },
      vein(x, y) { g.save(); k.ink('#ff2a2a'); for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2 + Math.PI / 4; g.lineWidth = 3; g.beginPath(); g.arc(x + Math.cos(a) * 9, y + Math.sin(a) * 9, 6, a + Math.PI * 0.75, a + Math.PI * 1.25); g.stroke(); } g.restore(); },
      sweat(x = W - 20) { g.save(); k.ink('#9fd8ff'); const y = 16 + (t * 26) % 30; g.beginPath(); g.moveTo(x, y - 8); g.quadraticCurveTo(x + 7, y + 3, x, y + 5); g.quadraticCurveTo(x - 7, y + 3, x, y - 8); g.fill(); g.restore(); },
      warn(x, y) { if (Math.sin(t * 9) < -0.3) return; g.save(); k.ink('#ffb020'); g.beginPath(); g.moveTo(x, y - 14); g.lineTo(x + 15, y + 11); g.lineTo(x - 15, y + 11); g.closePath(); g.fill(); g.shadowBlur = 0; g.fillStyle = bg; g.fillRect(x - 2, y - 6, 4, 9); g.fillRect(x - 2, y + 5, 4, 3); g.restore(); },
      frost(lines) { g.save(); g.shadowBlur = 3; k.ink(ice); g.globalAlpha = 0.8; for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]]) for (const a of lines ? [0.25, 0.55, 0.9, 1.25] : [0.4, 0.8, 1.15]) { const L = 20 + (a * 37) % 9, x = cx + sx * Math.cos(a) * L, y = cy + sy * Math.sin(a) * L; k.line([[cx, cy], [x, y]], 2); k.line([[cx + (x - cx) * 0.6, cy + (y - cy) * 0.6], [cx + (x - cx) * 0.6 + sx * 6, cy + (y - cy) * 0.6]], 2); } g.restore(); },
      cracks() { g.save(); g.shadowBlur = 0; g.strokeStyle = 'rgba(230,245,255,0.75)'; for (let j = 0; j < 8; j++) { const a = j * 0.8 + 0.3; k.line([[118, 30], [118 + Math.cos(a) * 24, 30 + Math.sin(a) * 18], [118 + Math.cos(a + 0.2) * 70, 30 + Math.sin(a + 0.2) * 50]], 2); } g.restore(); },
    };
    return k;
  },

  // The face's mood from the match: hit (X eyes), scored (a grin), stunned (dizzy), frozen, boosting (gritted
  // teeth), out (static), nearly out (worried), else calm, glancing toward the bolt it watches and blinking.
  paintFace(f, p, t, look, win) {
    let mood = !p ? 'calm' : !p.alive ? 'out' : win ? 'joy' : p.ouch > 0 ? 'ouch' : p.joy > 0 ? 'joy'
      : p.stun > 0 ? 'dizzy' : p.freeze > 0 ? 'cold' : p.boostT > 0 || p.pushT > 0 ? 'focus'
      : p.lives <= 2 && p.maxLives > 3 ? 'worried' : 'calm';
    if (f.style.medic && p) { // (Patch: Duct Tape used, his emergency face for as long as the siren wails)
      if ((p.fixN || 0) !== (f.fixN || 0)) { f.fixN = p.fixN || 0; f.fixT = f.fixN ? t + 3.5 : 0; }
      if (t < (f.fixT || 0) && /^(calm|worried|focus|cold)$/.test(mood)) mood = 'tape';
    }
    if (f.style.clock && p) { // (Tick: Rewind used, his arrows for as long as the clocks run backwards)
      if ((p.rewN || 0) !== (f.rewN || 0)) { f.rewN = p.rewN || 0; f.rewT = f.rewN ? t + 2 : 0; }
      if (t < (f.rewT || 0) && /^(calm|worried|focus)$/.test(mood)) mood = 'rewind';
    }
    const own = this.FACE_OWN[f.id] || {};
    let quirk = 0;
    if (f.huff && own.huff && mood === 'calm') mood = 'huff';
    if (f.toy && mood === 'out') mood = 'rundown';
    if (own.ability && p) { // (its ability's own face, for a couple of seconds after using it)
      if (p.abilityAt !== f.abAt) { f.abAt = p.abilityAt; f.abT = p.abilityAt == null ? -9 : t; }
      if (t - (f.abT == null ? -9 : f.abT) < 2.2 && /^(calm|worried|focus)$/.test(mood)) mood = 'ability';
    }
    if (mood === 'calm' && own.idle) { // (a little quirk of its own every so often)
      if (f.quirkT == null || t > f.quirkT + 1.4) f.quirkT = t + 5 + Math.random() * 6;
      if (t >= f.quirkT) { mood = 'idle'; quirk = (t - f.quirkT) / 1.4; }
    }
    // powered down (a while after it's knocked out): the screen goes dark but for a red empty battery, blinking
    if (p && !p.alive && p.koAt != null && !win && t - p.koAt > 1.4) {
      const on = !f.style.light && Math.floor(performance.now() / 550) % 2 === 0, key = 'off|' + on;
      if (key === f.key) return;
      f.key = key;
      const W = 192, H = 100, g = f.g;
      g.setTransform(1, 0, 0, 1, 0, 0); g.shadowBlur = 0; g.globalAlpha = 1;
      g.fillStyle = '#020306'; g.fillRect(0, 0, W, H);
      if (on) {
        g.strokeStyle = '#ff3b4e'; g.fillStyle = '#ff3b4e'; g.lineWidth = 5; g.shadowColor = '#ff3b4e'; g.shadowBlur = 10;
        g.beginPath(); g.roundRect(W / 2 - 34, H / 2 - 18, 62, 36, 6); g.stroke();
        g.fillRect(W / 2 + 30, H / 2 - 8, 7, 16); // (its + nub)
        g.fillRect(W / 2 - 27, H / 2 - 11, 9, 22); // (one last sliver of charge)
        g.shadowBlur = 0;
      }
      f.tex.needsUpdate = true;
      return;
    }
    // blinks: every few seconds, an eighth of a second shut
    if (t > f.blink + 0.13) f.blink = t + 2 + Math.random() * 3.5;
    const shut = t > f.blink && (mood === 'calm' || mood === 'worried' || mood === 'focus');
    const lx = Math.round(look * 10) / 10;
    const key = `${mood}|${shut}|${lx}|${mood === 'dizzy' || mood === 'out' || mood === 'ouch' || mood === 'joy' || (f.style && f.style.eyes && f.style.eyes[mood]) ? Math.floor(t * 12) : 0}|${f.style && (f.style.deadEye || f.style.glitch || f.style.stars) ? Math.floor(t * 8) : ''}${f.style.medic || f.style.clock || own[mood] ? '|' + Math.floor(t * 15) : ''}`;
    if (key === f.key) return;
    f.key = key;
    const W = 192, H = 100, pix = f.style && f.style.pixel;
    let g = f.g;
    if (pix) { // pixel art: draw at a quarter of the size (no glow), then blow it up with hard pixel edges
      if (!f.lo) {
        const c = document.createElement('canvas'); c.width = W / 4; c.height = H / 4;
        f.lo = c.getContext('2d');
        Object.defineProperty(f.lo, 'shadowBlur', { get: () => 0, set: () => {} });
      }
      g = f.lo; g.setTransform(0.25, 0, 0, 0.25, 0, 0);
    }
    const st = f.style || {}, col = mood === 'cold' ? '#bfe6ff' : mood === 'ouch' && !(st.eyes && st.eyes.ouch) ? '#ff6b5e' : st.col || '#7ff3ff';
    const bg = st.bg || '#03101a';
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    if (st.stars) for (let k = 0; k < 22; k++) { // Nova: a window into space, stars twinkling behind her face
      const sx = (k * 73.1) % W, sy = (k * 41.7 + 7) % H, tw = 0.25 + 0.6 * Math.abs(Math.sin(t * 2 + k * 1.7));
      g.fillStyle = `rgba(255,250,225,${tw})`; g.fillRect(sx, sy, k % 4 ? 2 : 3, k % 4 ? 2 : 3);
    }
    g.save();
    if (mood === 'ouch') g.translate(Math.sin(t * 60) * 3, 0); // the screen judders when hit
    g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
    g.shadowColor = col; g.shadowBlur = 10;
    const ex = [W / 2 - 38 - lx * 10, W / 2 + 38 - lx * 10], ey = 38;
    const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, r); g.fill(); };
    const special = st.eyes && st.eyes[mood];
    // villains' mouths: a lopsided sneer, a wide grin (each in his own style), or a snarl of bared teeth
    const vMouth = kind => {
      const mx = W / 2 - lx * 6;
      if (kind === 'grin' && st.smirk) { // (no teeth for him: a wide, lopsided, smug smirk)
        g.beginPath(); g.moveTo(mx - 32, 70); g.quadraticCurveTo(mx - 4, 94, mx + 32, 60); g.quadraticCurveTo(mx, 80, mx - 32, 70); g.fill(); return;
      }
      if (kind === 'snarl' && st.smirk) { // (and no bared teeth: a tight, offended frown)
        g.lineWidth = 5; g.beginPath(); g.moveTo(mx - 24, 84); g.quadraticCurveTo(mx - 2, 70, mx + 24, 80); g.stroke(); return;
      }
      if (kind === 'sneer') { g.lineWidth = 4; g.beginPath(); g.moveTo(mx - 22, 80); g.quadraticCurveTo(mx, 84, mx + 14, 76); g.lineTo(mx + 24, 68); g.stroke(); return; }
      if (kind === 'grin' && f.id === 'spinner') { // (a jester's grin: wide, its ends curling up into spirals; wide open when he laughs)
        if (mood === 'joy') { // (laughing out loud: an open mouth, no curls, so the HA HA has room)
          const h = 24 + Math.abs(Math.sin(t * 14)) * 9; g.beginPath(); g.moveTo(mx - 25, 66); g.quadraticCurveTo(mx, 70, mx + 25, 66); g.quadraticCurveTo(mx + 14, 66 + h, mx, 66 + h); g.quadraticCurveTo(mx - 14, 66 + h, mx - 25, 66); g.fill(); return;
        }
        const y = 68;
        g.beginPath(); g.moveTo(mx - 32, y); g.quadraticCurveTo(mx, y + 34, mx + 32, y); g.quadraticCurveTo(mx, y + 17, mx - 32, y); g.fill();
        g.lineWidth = 3.5;
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(mx + s * 29, y + 3); for (let k = 0; k <= 14; k++) { const a = 0.9 - k * 0.42, r = 8 - k * 0.42; g.lineTo(mx + s * (34 + Math.cos(a) * r), y - 6 + Math.sin(a) * r); } g.stroke(); }
        return;
      }
      if (kind === 'grin') { // (the miser's: a smug, closed grin with one gold tooth, glinting now and then)
        g.beginPath(); g.moveTo(mx - 34, 67); g.quadraticCurveTo(mx, 104, mx + 34, 63); g.quadraticCurveTo(mx, 74, mx - 34, 67); g.fill();
        g.save(); g.shadowBlur = 0; g.save(); g.clip(); g.fillStyle = bg; g.beginPath(); g.roundRect(mx + 4, 60, 15, 21, 3); g.fill();
        g.fillStyle = '#fff2b8'; g.beginPath(); g.roundRect(mx + 6.5, 60, 10, 18.5, 2.5); g.fill(); g.restore();
        const s = Math.max(0, Math.sin(t * 2.6)) ** 6 * 9; // (the glint)
        if (s > 0.5) { g.fillStyle = '#ffffff'; g.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, r = k % 2 ? s * 0.25 : s; g.lineTo(mx + 15 + Math.cos(a) * r, 71 + Math.sin(a) * r); } g.closePath(); g.fill(); }
        g.restore(); return;
      }
      g.lineWidth = 3; g.beginPath(); g.moveTo(mx - 30, 74); g.lineTo(mx - 20, 70); g.lineTo(mx + 20, 70); g.lineTo(mx + 30, 74); // snarl: bared teeth
      g.lineTo(mx + 26, 86); g.lineTo(mx - 26, 86); g.closePath(); g.stroke();
      g.beginPath(); for (let k = 1; k < 6; k++) { const x0 = mx - 26 + k * 8.7; g.moveTo(x0, 70); g.lineTo(x0, 86); } g.moveTo(mx - 28, 78); g.lineTo(mx + 28, 78); g.stroke();
    };
    const mouth = () => { // the mood's usual mouth (used under a robot's own eyes)
      g.fillStyle = col; g.strokeStyle = col; g.shadowColor = col; g.shadowBlur = 10;
      if (st.villain) return vMouth(mood === 'joy' || mood === 'focus' ? 'grin' : mood === 'calm' ? 'sneer' : 'snarl');
      if (mood === 'ouch' && special !== 'tears') { g.lineWidth = 5; g.beginPath(); for (let k = 0; k <= 6; k++) g.lineTo(W / 2 - 30 + k * 10, 78 + (k % 2 ? -6 : 6)); g.stroke(); }
      else if (mood === 'joy') { g.beginPath(); g.moveTo(W / 2 - 30, 66); g.quadraticCurveTo(W / 2, 98, W / 2 + 30, 66); g.closePath(); g.fill(); }
      else if (mood === 'dizzy') { g.lineWidth = 4; g.beginPath(); for (let k = 0; k <= 12; k++) g.lineTo(W / 2 - 30 + k * 5, 78 + Math.sin(k * 1.3 + t * 10) * 4); g.stroke(); }
      else if (mood === 'focus') { g.lineWidth = 3; g.beginPath(); g.roundRect(W / 2 - 26, 70, 52, 16, 4); g.stroke(); for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(W / 2 - 26 + k * 10.4, 70); g.lineTo(W / 2 - 26 + k * 10.4, 86); g.stroke(); } }
      else { g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2 - 18, 82); g.quadraticCurveTo(W / 2, 70, W / 2 + 18, 82); g.stroke(); }
    };
    if (st.medic && !own[mood]) this.medicFace(g, mood, ex, ey, t, shut, lx, W, H);
    else if (st.clock && !own[mood]) this.clockFace(g, mood, ex, ey, t, shut, lx, W, H);
    else if (own[mood]) {
      const kit = this.faceKit(g, st, col, bg, ex, ey, t, lx, W, H, vMouth, t - (f.abT || 0), quirk);
      if (p && !p.alive && p.koAt != null) kit.koU = (t - p.koAt) / 1.2;
      kit.shut = shut; own[mood](kit);
    }
    else if (special) {
      if (mood === 'out') g.globalAlpha = special === 'deadclock' ? 0.85 : 0.55;
      this.specialEyes(g, special, ex, ey, t, col, W);
      if (special !== 'deadclock') mouth(); // (the dead clock is the whole face: no mouth)
      g.globalAlpha = 1;
    }
    else if (st.villain && mood !== 'out') { // villains: their own, nastier set of faces
      const slit = (x, o, h) => { // a narrow, angry eye: low at the inside (o: +1 = the outside is to the right)
        g.beginPath(); g.moveTo(x + o * 17, ey - h); g.lineTo(x - o * 17, ey - h * 0.15); g.lineTo(x - o * 14, ey + h * 0.75); g.lineTo(x + o * 15, ey + h * 0.55); g.closePath(); g.fill();
      };
      const vein = (x, y) => { // the cartoon anger mark: four little curved strokes
        g.save(); g.strokeStyle = g.shadowColor = '#ff2a2a'; g.lineWidth = 3;
        for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(x + Math.cos(a) * 9, y + Math.sin(a) * 9, 6, a + Math.PI * 0.75, a + Math.PI * 1.25); g.stroke(); }
        g.restore();
      };
      if (mood === 'ouch') { // furious: eyes squeezed into sharp chevrons, an anger mark
        g.lineWidth = 6;
        for (const [i, x] of ex.entries()) { const o = i ? -1 : 1; g.beginPath(); g.moveTo(x - o * 12, ey - 12); g.lineTo(x + o * 10, ey); g.lineTo(x - o * 12, ey + 12); g.stroke(); }
        vein(W - 40, 22);
      } else if (mood === 'joy') { // wicked delight: upturned slits under hard brows
        g.lineWidth = 7;
        for (const [i, x] of ex.entries()) { g.beginPath(); g.arc(x, ey + 10, 15, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
        g.lineWidth = 4;
        for (const [i, x] of ex.entries()) { const o = i ? 1 : -1; g.beginPath(); g.moveTo(x + o * 18, ey - 20); g.lineTo(x - o * 14, ey - 10); g.stroke(); }
      } else if (mood === 'dizzy') { // dazed but still mean: spirals under angry brows
        g.lineWidth = 4;
        for (const [i, x] of ex.entries()) {
          g.beginPath(); for (let a = 0; a < 12; a += 0.3) { const rr2 = a * 1.1, s = (i ? 1 : -1) * (a + t * 9); g.lineTo(x + Math.cos(s) * rr2, ey + 2 + Math.sin(s) * rr2); } g.stroke();
          const o = i ? 1 : -1; g.beginPath(); g.moveTo(x + o * 18, ey - 20); g.lineTo(x - o * 14, ey - 12); g.stroke();
        }
      } else { // calm: cold slits; boosting: blazing wide slits; nearly out: not scared, enraged (an anger mark)
        const h = shut ? 3 : mood === 'focus' ? 15 : mood === 'cold' ? 8 : 11;
        if (mood === 'focus') g.shadowBlur = 22;
        for (const [i, x] of ex.entries()) slit(x, i ? 1 : -1, h);
        g.shadowBlur = 10;
        if (mood === 'worried') vein(W - 40, 22);
      }
      mouth();
    }
    else if (mood === 'out') { // static and a flat line
      g.shadowBlur = 0;
      for (let k = 0; k < 260; k++) { g.fillStyle = `rgba(127,243,255,${Math.random() * 0.35})`; g.fillRect(Math.random() * W, Math.random() * H, 3, 3); }
      g.fillStyle = col; g.globalAlpha = 0.6; g.fillRect(30, 50, W - 60, 3);
    } else if (mood === 'ouch') { // X eyes, a zigzag mouth
      g.lineWidth = 7;
      for (const x of ex) { g.beginPath(); g.moveTo(x - 13, ey - 13); g.lineTo(x + 13, ey + 13); g.moveTo(x + 13, ey - 13); g.lineTo(x - 13, ey + 13); g.stroke(); }
      g.lineWidth = 5; g.beginPath();
      for (let k = 0; k <= 6; k++) g.lineTo(W / 2 - 30 + k * 10, 78 + (k % 2 ? -6 : 6));
      g.stroke();
    } else if (mood === 'joy') { // happy arcs and a big grin
      g.lineWidth = 7;
      for (const x of ex) { g.beginPath(); g.arc(x, ey + 8, 15, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
      g.beginPath(); g.moveTo(W / 2 - 30, 66); g.quadraticCurveTo(W / 2, 98, W / 2 + 30, 66); g.closePath(); g.fill();
    } else if (mood === 'dizzy') { // turning spirals, a wavy mouth
      g.lineWidth = 4;
      for (const [i, x] of ex.entries()) {
        g.beginPath();
        for (let a = 0; a < 14; a += 0.3) { const r = a * 1.2, s = (i ? 1 : -1) * (a + t * 9); g.lineTo(x + Math.cos(s) * r, ey + Math.sin(s) * r); }
        g.stroke();
      }
      g.lineWidth = 4; g.beginPath();
      for (let k = 0; k <= 12; k++) g.lineTo(W / 2 - 30 + k * 5, 78 + Math.sin(k * 1.3 + t * 10) * 4);
      g.stroke();
    } else {
      // calm / worried / focus / cold: solid digital eyes, the lids give the mood
      const h = shut ? 5 : mood === 'cold' ? 22 : 34, w = mood === 'cold' ? 22 : 30;
      for (const [i, x] of ex.entries()) {
        if (st.poles) { g.fillStyle = g.shadowColor = st.poles[i]; } // Magna: a red eye and a blue one, like a magnet's poles
        if (st.round) { g.beginPath(); g.ellipse(x, ey, w / 2 + 2, h / 2 + 1, 0, 0, Math.PI * 2); g.fill(); }
        else if (st.slant) { // speed eyes: wide bars leaning forward
          g.save(); g.translate(x, ey); g.transform(1, 0, -0.45, 1, 0, 0); rr(0, 0, w + 10, Math.max(5, h - 8), 4); g.restore();
        }
        else rr(x, ey, w, h, 7);
      }
      g.fillStyle = g.shadowColor = col;
      if (st.lash && !shut) for (const [i, x] of ex.entries()) { // three lashes off the outer top of each eye
        const s = i ? 1 : -1; g.lineWidth = 3;
        for (let k = 0; k < 3; k++) {
          const a = -Math.PI / 2 + s * (0.5 + k * 0.35), x0 = x + Math.cos(a) * (w / 2 + 2), y0 = ey + Math.sin(a) * (h / 2 + 1);
          g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * 8 + s * 2, y0 + Math.sin(a) * 8); g.stroke();
        }
      }
      g.shadowBlur = 0; g.fillStyle = bg;
      if (st.lids && !shut && (mood === 'calm' || mood === 'cold')) for (const x of ex) g.fillRect(x - 22, ey - h / 2 - 4, 44, h * 0.42 + 4); // heavy, sleepy lids
      // brows: a triangle cut off the top of each eye, down toward the middle (angry) or the outside (worried)
      if (!shut && (mood === 'focus' || mood === 'worried' || (st.angry && mood === 'calm'))) for (const [i, x] of ex.entries()) {
        const toMid = i ? -1 : 1, low = mood === 'worried' ? -toMid : toMid; // (a hothead scowls even when calm)
        g.beginPath(); g.moveTo(x - 20, ey - 22); g.lineTo(x + 20, ey - 22); g.lineTo(x + 20 * low, ey - 22 + 16); g.fill();
      }
      g.fillStyle = col; g.shadowBlur = 10;
      if (mood === 'focus') { // gritted teeth
        g.lineWidth = 3; g.beginPath(); g.roundRect(W / 2 - 26, 70, 52, 16, 4); g.stroke();
        for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(W / 2 - 26 + k * 10.4, 70); g.lineTo(W / 2 - 26 + k * 10.4, 86); g.stroke(); }
      } else if (mood === 'worried' || mood === 'cold') { // a wobbly frown
        g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2 - 18, 82); g.quadraticCurveTo(W / 2, 70, W / 2 + 18, 82); g.stroke();
      } else if (st.grin) { // calm, for a villain: a wide jagged grin full of teeth
        const x0 = W / 2 - 40 - lx * 6, x1 = W / 2 + 40 - lx * 6;
        g.beginPath(); g.moveTo(x0, 66); g.quadraticCurveTo(W / 2 - lx * 6, 96, x1, 66); g.quadraticCurveTo(W / 2 - lx * 6, 80, x0, 66); g.fill();
        g.save(); g.shadowBlur = 0; g.strokeStyle = bg; g.lineWidth = 2; g.beginPath();
        for (let k = 1; k < 8; k++) { const x = x0 + (x1 - x0) * k / 8; g.moveTo(x, 66); g.lineTo(x, 92); } // (teeth)
        g.stroke(); g.restore();
      } else if (st.smile) { // calm: a small soft smile
        g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2 - 14 - lx * 6, 74); g.quadraticCurveTo(W / 2 - lx * 6, 84, W / 2 + 14 - lx * 6, 74); g.stroke();
      } else { // calm: a short level line, a little smirk at one end
        g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2 - 16 - lx * 6, 78); g.lineTo(W / 2 + 10 - lx * 6, 78); g.quadraticCurveTo(W / 2 + 18 - lx * 6, 78, W / 2 + 20 - lx * 6, 73); g.stroke();
      }
    }
    if (st.deadEye && mood !== 'out' && !(special === 'revive' && Math.sin(t * 23) >= -0.6)) { // his left eye is dead: black, a crack across the glass, a pixel now and then
      const x = ex[1];
      g.shadowBlur = 0; g.fillStyle = bg; g.fillRect(x - 26, 6, 52, 58);
      g.strokeStyle = 'rgba(200,170,140,0.45)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x - 20, 8); g.lineTo(x - 4, 26); g.lineTo(x - 12, 38); g.lineTo(x + 6, 52); g.lineTo(x + 2, 64);
      g.moveTo(x - 4, 26); g.lineTo(x + 16, 20); g.moveTo(x - 12, 38); g.lineTo(x - 24, 46); g.stroke();
      if (Math.sin(t * 7.3) > 0.8) { g.fillStyle = col; g.globalAlpha = 0.5; g.fillRect(x + 4, 30, 5, 5); g.globalAlpha = 1; }
    }
    if (st.blush && /^(calm|idle|joy|worried|focus|ouch)$/.test(mood)) { // soft blush lights under the eyes
      g.shadowBlur = 0; g.fillStyle = st.blushCol || 'rgba(255,120,170,0.45)';
      for (const x of ex) { g.beginPath(); g.ellipse(x + (x < W / 2 ? -8 : 8), 64, 13, 6, 0, 0, Math.PI * 2); g.fill(); }
    }
    g.restore();
    if (pix) {
      g = f.g; g.imageSmoothingEnabled = false;
      g.drawImage(f.lo.canvas, 0, 0, W, H);
      if (st.glitch && (mood === 'ouch' || mood === 'dizzy')) { // hit or stunned: the whole picture breaks up
        const r = k => (Math.sin(t * 97 + k * 12.9898) * 43758.5453) % 1, rnd = k => Math.abs(r(k));
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.55; // the colors split apart
        g.drawImage(f.lo.canvas, -5, 0, W, H); g.drawImage(f.lo.canvas, 5, 2, W, H);
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        for (let k = 0; k < 5; k++) { // bands torn sideways
          const y = Math.floor(rnd(k) * (H - 14)), h = 4 + Math.floor(rnd(k + 9) * 12), dx = Math.round((rnd(k + 3) - 0.5) * 40);
          g.drawImage(f.g.canvas, 0, y, W, h, dx, y, W, h);
          g.fillStyle = k % 2 ? 'rgba(255,61,240,0.35)' : 'rgba(61,252,255,0.35)'; g.fillRect(0, y, W, h);
        }
        for (let k = 0; k < 9; k++) { // corrupted blocks
          g.fillStyle = ['#ff3df0', '#3dfcff', col, '#ffffff'][k % 4]; g.globalAlpha = 0.7;
          g.fillRect(Math.floor(rnd(k + 20) * 46) * 4, Math.floor(rnd(k + 40) * 24) * 4, 4 + Math.floor(rnd(k + 60) * 3) * 4, 4);
        }
        g.globalAlpha = 1;
      }
      else if (st.glitch && (t % 2.6) < 0.22) { // a glitch: bands of the picture jump sideways, the colors split
        for (let k = 0; k < 3; k++) {
          const y = Math.floor(((Math.sin(t * 91 + k * 7) + 1) / 2) * (H - 16)), h = 6 + k * 4, dx = Math.round(Math.sin(t * 53 + k) * 14);
          g.drawImage(f.g.canvas, 0, y, W, h, dx, y, W, h);
          g.fillStyle = k % 2 ? 'rgba(255,61,240,0.3)' : 'rgba(61,252,255,0.3)'; g.fillRect(0, y, W, h);
        }
      }
    }
    g.fillStyle = 'rgba(0,0,0,0.25)'; // scanlines
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    f.tex.needsUpdate = true;
  },

  // The vault sign: the number of bolts the hole still needs, or a tick while it refills.
  paintSign(mo, pl) {
    const open = pl.need > 0, key = `${pl.need}|${pl.flash > 0}`;
    if (mo.key === key) return;
    mo.key = key;
    const g = mo.signCanvas.getContext('2d');
    g.clearRect(0, 0, 128, 112);
    g.fillStyle = pl.flash > 0 ? '#3a3010' : '#10142e';
    roundRect(g, 4, 4, 120, 104, 18); g.fill();
    g.strokeStyle = open ? '#ffd700' : '#7CFC9A';
    g.lineWidth = 6;
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = open ? '#ffd700' : '#7CFC9A';
    g.font = 'bold 64px system-ui, sans-serif';
    g.fillText(open ? pl.need : '✓', 64, 48);
    g.font = 'bold 18px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(open ? 'BOLTS' : 'CLEARED', 64, 92);
    mo.signTex.needsUpdate = true;
  },

  dispose() {
    if (!this.scene) return;
    const keep = new Set([this.floorTex, ...(this.wear ? [this.wear.map, this.wear.bump, this.wear.rough] : [])]); // (shared ones)
    this.scene.traverse(o => {
      if (o.isLight && o.shadow && o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; } // (a 2048 px shadow map: ~16 MB of video memory each)
      if (o.userData.shared) { // a loaded model's parts: kept for the next match, except what was made for this one
        if (o.userData.ownGeo && o.geometry) o.geometry.dispose(); // (a rider's copy with its own UVs)
        for (const mt of [].concat(o.material || [])) {
          if (mt.userData.shared) continue;
          if (mt.userData.ownMap && mt.map) mt.map.dispose(); // (a face screen)
          mt.dispose();
        }
        return;
      }
      if (o.geometry) o.geometry.dispose();
      for (const mt of [].concat(o.material || [])) {
        for (const k of ['map', 'normalMap', 'bumpMap', 'emissiveMap']) { // (the floor's bump map is made per match, so it goes too)
          const t = mt[k];
          if (t && !keep.has(t) && !this.sharedMaps.has(t)) t.dispose();
        }
        mt.dispose();
      }
    });
    if (this.floorTex) this.floorTex.dispose();
    if (this.scene.background && this.scene.background.dispose) this.scene.background.dispose();
    this.scene = null;
  },
};
