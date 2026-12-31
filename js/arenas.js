// The later home arenas, on top of Render3D: what each is made of (HOMES), the kit they're all built with (homeKit), and each one's
// build<Name> (once per match) and update<Name> (every frame). The first six (Tick, Patch, Boomer, Rivet, Volt, Nova) are in render3d.js.
// Models: tools/blender/<model>.py. In these, whenever somebody scores the arena celebrates (homeHeat).

// By stage theme: model (its key in MODELS and WORLDS), surfaces (the photo textures it needs), pillar (the corner pillars' prop), make (the
// name after build and update), tile (game units per texture tile on the platform), base / wall (the platform's side and the walls by the goals:
// [surface, tint, roughness, metalness]), core (the power cores' housing and caps, JUNGLE_SURFACES names), strip (a light strip on the walls).
Object.assign(Render3D, {
  HOMES: {
    egypt: { model: 'digsite', surfaces: ['rock_face_03', 'coast_sand_01', 'rusty_metal_02', 'rusty_corrugated_iron', 'metal_plate_02', 'wood_planks', 'weathered_planks'], pillar: 'DgPillar', make: 'Digsite', tile: 150,
      base: ['rusty_corrugated_iron', '#d8a884', 0.85, 0.05], wall: ['rusty_metal_02', '#f0b890', 0.75, 0.1], core: ['DgRust', 'DgIron'] },
    neon: { model: 'arcade', surfaces: ['metal_plate_02'], pillar: 'AxPillar', make: 'Arcade', tile: 300, core: ['CoreGun', 'CoreGunDark'] }, // (its platform is the neon arena's own: dark glass and strips of light)
    gold: { model: 'lab', surfaces: ['metal_plate_02'], pillar: 'LbPillar', make: 'SecretLab', tile: 300, base: ['@hull', '#4c4f60', 0.5, 0.2], wall: ['metal_plate_02', '#f0b83c', 0.35, 0.75], core: ['GGold', 'GGoldDark'] },
    garden: { model: 'garden', surfaces: ['leafy_grass', 'rock_face_03', 'snow_02', 'metal_plate_02', 'wood_planks', 'bark_brown_02', 'forest_leaves_02'], pillar: 'HgPillar', bud: ['HgBud', 'HgCalyx'], make: 'Garden', tile: 260, base: ['snow_02', '#e8d8dc', 0.9, 0], wall: ['snow_02', '#fff4f2', 0.85, 0], core: ['HgWall', 'HgGold'] },
    mirror: { model: 'mirrors', surfaces: ['rock_face_03', 'snow_02', 'metal_plate_02', 'leafy_grass'], pillar: 'MhPillar', make: 'Mirrors', tile: 260, strip: true, base: ['snow_02', '#3c4054', 0.4, 0.1], wall: ['snow_02', '#c8d0e6', 0.4, 0.05], core: ['MhSilver', 'MhMarble'] },
    scrap: { model: 'magyard', surfaces: ['coast_sand_01', 'rock_face_03', 'rusty_metal_02', 'metal_plate_02', 'rusty_corrugated_iron', 'snow_02'], pillar: 'MgPillar', make: 'Magyard', tile: 200, base: ['rusty_metal_02', '#a8a0ac', 0.6, 0.15], wall: ['@hull', '#d8454a', 0.5, 0], core: ['MgSteel', 'MgCopper'] },
    toybox: { model: 'toybox', surfaces: ['wood_planks', 'coast_sand_01', 'metal_plate_02', 'weathered_planks'], pillar: 'TbPillar', portal: 'TbPortal', make: 'Toybox', tile: 160, base: ['wood_planks', '#e8b070', 0.75, 0], wall: ['@soft', '#ffc83c', 0.5, 0], core: ['TbRed', 'TbGold'] },
  },
  // The home a match is played in, once its model's in; null for every other arena.
  homeOf(m) { const H = m && m.stage && this.HOMES[m.stage.theme]; return H && (m.stage.home || H.boss) && this.models[H.model] ? H : null; },
  homeMat([tex, tint, roughness, metalness]) {
    return mat3(tint, { roughness, metalness, ...(metalness > 0.4 ? { envMap: this.metalEnv(), envMapIntensity: 1 } : {}), ...this.surfaceOf(tex) });
  },
  surfaceOf(tex) { return tex === '@hull' ? this.hullSurface() : tex === '@soft' ? this.softSurface() : tex === '@ashlar' || tex === '@flags' ? this.stoneSurface(tex.slice(1)) : this.surface(tex); },
  // Painted wood, plastic, polished stone: next to nothing to see, a soft unevenness and a few fine scuffs that catch the light. Tiles.
  softSurface() {
    if (this.softTex) return this.softTex; const S = 256, rnd = this.seeded(66), G = 32, L = [8, 16, 32].map(n => ({ n, v: Float32Array.from({ length: n * n }, () => rnd()) })), at = ({ n, v }, x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, p = f * f * (3 - 2 * f), q = g * g * (3 - 2 * g), w = (a, b) => v[(b % n) * n + a % n]; return (w(i, j) * (1 - p) + w(i + 1, j) * p) * (1 - q) + (w(i, j + 1) * (1 - p) + w(i + 1, j + 1) * p) * q; };
    const H = new Float32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) H[y * S + x] = at(L[0], x / S * 8, y / S * 8) * 0.5 + at(L[1], x / S * 16, y / S * 16) * 0.3 + at(L[2], x / S * G, y / S * G) * 0.2;
    const mk = f => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), im = g.createImageData(S, S); for (let k = 0; k < S * S; k++) { const p = f(k % S, Math.floor(k / S)); im.data.set([p[0], p[1], p[2], 255], k * 4); } g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; this.sharedMaps.add(t); return t; }, h = (x, y) => H[((y + S) % S) * S + (x + S) % S];
    return this.softTex = { map: mk((x, y) => { const v = 226 + 29 * h(x, y); return [v, v, v]; }), normalMap: mk((x, y) => [128 + (h(x - 1, y) - h(x + 1, y)) * 260, 128 + (h(x, y - 1) - h(x, y + 1)) * 260, 255]) };
  },
  // Materials that aren't a photo surface, by name: glass, mirrors (they show mirrorCube: the arena all round, see updateMirrors).
  HOME_MATS: {
    LbGlass() { const m = new THREE.MeshStandardMaterial({ name: 'LbGlass', color: '#a8ffd8', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide, envMap: this.metalEnv(), envMapIntensity: 0.9 }); m.userData.shared = true; return m; },
    MhGlass() { const m = this.mirrorMat = new THREE.MeshBasicMaterial({ name: 'MhGlass', envMap: this.mirrors().renderTarget.texture, color: '#e4ecff', side: THREE.DoubleSide }); m.userData.shared = true; return m; },
    MhFacet() { const m = this.facetMat = new THREE.MeshStandardMaterial({ name: 'MhFacet', envMap: this.mirrors().renderTarget.texture, color: '#ffffff', metalness: 1, roughness: 0.04, flatShading: true, emissive: '#8aa4ff', emissiveIntensity: 0.12 }); m.userData.shared = true; return m; },
  },
  mirrors() { return this.mirrorCube || (this.mirrorCube = new THREE.CubeCamera(20, 9000, new THREE.WebGLCubeRenderTarget(512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }))); },

  // What every home is put together with. o: { sky, ground, sun (light colours), fog: [near, far], seed, G }.
  homeKit(bd, group, o) {
    const self = this, H = this.HOMES[this.match.stage.theme], key = H.model, rnd = this.seeded(o.seed || 1), G = o.G === undefined ? -60 : o.G;
    const C = this.backdrop.home = { update: 'update' + H.make, lamps: [], islets: [], falls: [], joy: 0, call: -9, t: null, heat: 0 };
    if (o.sky) this.sky.color.set(o.sky); if (o.ground) this.sky.groundColor.set(o.ground); if (o.sun) this.sun.color.set(o.sun);
    if (o.fog) Object.assign(this.scene.fog, { near: o.fog[0], far: o.fog[1] });
    const inst = {}, Y = new THREE.Vector3(0, 1, 0), taken = [], V = (x, y, z) => new THREE.Vector3(x, y, z), rot = () => rnd() * Math.PI * 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) taken.push([sx * ARENA.S / 2, sz * ARENA.S / 2, 215]);
    const K = {
      C, G, rnd, V, rot, taken, group, y: () => G, edge: () => 1000,
      clear: (x, z, r) => taken.every(([a, b, q]) => Math.hypot(x - a, z - b) > q + r),
      take: (x, z, r) => taken.push([x, z, r]),
      // a prop put down many times (instanced); r: the room it takes
      put(n, x, z, s = 1, a = rot(), y = K.y(x, z), r = 60 * s) { (inst[n] = inst[n] || []).push(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, a), V(s, s, s))); taken.push([x, z, r]); },
      // one of a kind, or one that moves
      own(n, x, y, z, s = 1, a = 0, to = group) { const p = self.modelPiece(key, n); p.position.set(x, y, z); p.rotation.y = a; p.scale.multiplyScalar(s); to.add(p); return p; },
      ride: p => self.rideSurface(p),
      lamp(col, size, x, y, z, list = C.lamps) { const l = self.halo(col, size); l.position.set(x, y, z); group.add(l); if (list) list.push(l); return l; },
      // whether a prop put down there stays in the title's view (instanceProps leaves out what's in its way: no glow without its prop)
      seen(n, x, z, s = 1) { if (!self.cinematic) return true; const q = new THREE.Box3().setFromObject(self.models[key].getObjectByName(n)).getSize(V(0, 0, 0)); return !self.cineBlocks(x, z, Math.hypot(q.x, q.z) * 50 * s, K.y(x, z) + q.y * 100 * s); },
      sprite(tex, col, add = true) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: col, transparent: true, opacity: 0, depthWrite: false, fog: false, ...(add ? { blending: THREE.AdditiveBlending } : {}) })); s.visible = false; group.add(s); return s; },
      smoke(x, y, z, size, color, rise, n, spread) { self.backdrop.smoke = self.backdrop.smoke || []; for (let k = 0; k < n; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: self.haloMap(), color, transparent: true, depthWrite: false, opacity: 0 })); group.add(s); self.backdrop.smoke.push({ s, x, y, z, size, rise, spread, ph: k / n, sway: rnd() * 6 }); } },
      scatter(list, n, r, a, b, inner = 490) { for (let j = 0, q = 0; j < n * 14 && q < n; j++) { const w = rot(), e = K.edge(w) * 0.92, d = 500 + (e - 500) * Math.sqrt(rnd()), x = Math.sin(w) * d, z = Math.cos(w) * d, s = a + rnd() * (b - a); if (Math.max(Math.abs(x), Math.abs(z)) < inner || !K.clear(x, z, r * s)) continue; K.put(list[q % list.length], x, z, s); q++; } },
      // the ground: an island (o: see Render3D.island), its broken edge and what hangs under it; skip(a): no edge pieces there
      island(io, p, skip = () => false) {
        K.io = io; const I = self.island(group, { R: 1010, G, depth: 900, seed: 1, ...io }); K.y = I.y; K.edge = I.edge; if (!self.models[key]) return I;
        for (let j = 0; j < 40; j++) { const a = (j + rnd() * 0.5) / 40 * Math.PI * 2, e = I.edge(a); if (!skip(a)) (inst[p + 'Lip'] = inst[p + 'Lip'] || []).push(new THREE.Matrix4().compose(V(Math.sin(a) * e * 0.98, G - 32, Math.cos(a) * e * 0.98), new THREE.Quaternion().setFromAxisAngle(Y, a), V(1, 1, 1).multiplyScalar(0.9 + rnd() * 0.45))); }
        for (let j = 0; j < 15; j++) { const a = (j + rnd() * 0.7) / 15 * Math.PI * 2, e = I.edge(a) * (0.85 - rnd() * 0.13); (inst[p + 'Root'] = inst[p + 'Root'] || []).push(new THREE.Matrix4().compose(V(Math.sin(a) * e, G - 180 - rnd() * 90, Math.cos(a) * e), new THREE.Quaternion().setFromAxisAngle(Y, a), V(1, 1, 1).multiplyScalar(1.1 + rnd() * 0.8))); }
        return I;
      },
      // smaller islands further off, bobbing: [x, y, z, radius, prop, its size]
      islets(list) { for (const [x, y, z, r, n, s] of list) { const g = new THREE.Group(); g.position.set(x, y, z); group.add(g); self.island(g, { ...K.io, paths: null, R: r, G: 0, depth: r * 1.35, seed: x * 0.01, rock: [K.io.rock[0], K.io.rock[1], 210] }); if (n) K.own(n, 0, -8, 0, s, x, g); C.islets.push({ g, y, k: x }); } },
      arcs(col, n = 6) { const am = self.fxMat('fx_arc', col, 1); am.fog = false; C.arcs = { next: 1, list: Array.from({ length: n }, () => ({ ...self.makeArc(group, V(0, 0, 0), V(1, 0, 0), 70, am), until: -1 })) }; },
      done() { self.instanceProps(key, inst, group); },
    };
    return K;
  },
  // Every frame: whether somebody just scored (C.call: when), C.heat rising to 1 and dying away; gives { t, dt, h, u } (u: seconds since).
  homeHeat(m, C, hold = 1.8, up = 9, down = 1.7) {
    const t = m.time, dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05); C.t = t;
    let joy = 0; for (const p of m.players) joy = Math.max(joy, p.joy || 0); if (joy > C.joy + 0.3 && t - C.call > 3) { C.call = t; C.calls = (C.calls || 0) + 1; } C.joy = joy;
    const u = t - C.call, on = u < hold; C.heat += ((on ? 1 : 0) - C.heat) * Math.min(1, dt * (on ? up : down));
    for (const i of C.islets) i.g.position.y = i.y + 13 * Math.sin(t * 0.32 + i.k);
    for (const f of C.falls) f.offset.y = t * f.userData.v;
    return { t, dt, h: C.heat, u, on };
  },
  // Lightning between two points now and then, a storm of it while busy: K.arcs makes the pool, homeArcs throws them; ends(big) gives [A, B].
  homeArcs(C, t, dt, busy, ends, w = 70) {
    const S = C.arcs, cam = this.camera.position; if (busy) S.next = Math.min(S.next, 0.05);
    if ((S.next -= dt) <= 0) { S.next = busy ? 0.05 + Math.random() * 0.08 : 0.5 + Math.random() * 1.2; const a = S.list.find(a => a.until < t); if (a) { const [A, B] = ends(); a.A.copy(A); a.B.copy(B); a.w = w; a.until = t + 0.12 + Math.random() * 0.2; } }
    for (const a of S.list) { a.mesh.visible = a.until > t; if (a.mesh.visible) { a.frame(Math.floor(t * 24) % 8); a.face(cam); } }
  },
  // Things that move keep their photo surface: it's laid on in the piece's own space, not the world's (it would slide over them).
  rideSurface(o) {
    const inv = { value: new THREE.Matrix4() }, rot = { value: new THREE.Matrix4() }, made = {}, sync = () => { inv.value.copy(o.matrixWorld).invert(); rot.value.extractRotation(o.matrixWorld); };
    o.traverse(n => {
      if (!n.isMesh) return; const src = n.material, spec = this.JUNGLE_SURFACES[src.name]; if (!spec) return;
      if (!made[src.name]) {
        const s = this.surfaceOf(spec[0]), m = made[src.name] = new THREE.MeshStandardMaterial({ name: src.name, color: src.color, roughness: spec[2], metalness: spec[3], side: THREE.DoubleSide, ...(spec[3] > 0.3 ? { envMap: this.metalEnv(), envMapIntensity: 1.1 } : {}) });
        m.onBeforeCompile = sh => this.triplanarLocal(sh, s.map, s.normalMap, spec[4] / 100, inv, rot, 1); m.customProgramCacheKey = () => 'triLocal';
      }
      n.material = made[src.name]; n.onBeforeRender = sync;
    });
    return o;
  },
  // Something pouring off the edge (sand, water, light): a ribbon from the top points curving over and down, its texture running. o: { x, z
  // (on the rim), a (the way it falls), w (wide), y (from), drop, out (how far it leaps), tex, color, v (speed), glow }.
  pour(K, o) {
    const n = 22, P = [], U = [], A = [], I = [], sx = Math.cos(o.a), sz = -Math.sin(o.a), dx = Math.sin(o.a), dz = Math.cos(o.a), back = o.back || 90;
    for (let k = 0; k <= n; k++) {
      const f = k / n, L = back + o.drop, s = f * L, over = Math.max(0, s - back), out = s < back ? s - back : o.out * (1 - Math.exp(-over / (o.out * 1.4))), y = o.y - (s < back ? 0 : over - o.out * 0.35 * (1 - Math.exp(-over / o.out))), w = o.w * (0.5 + 0.12 * Math.min(1, over / 500));
      for (const e of [-1, -0.4, 0.4, 1]) { P.push(o.x + dx * out + sx * e * w, y + (1 - Math.abs(e)) * 5, o.z + dz * out + sz * e * w); U.push(e * 0.5 + 0.5, f * L / 260); const a = Math.min(1, f * 8) * Math.min(1, (1 - f) * 1.7) * (Math.abs(e) === 1 ? 0 : 1); A.push(1, 1, 1, a); }
    }
    for (let k = 0; k < n; k++) for (let e = 0; e < 3; e++) { const a = k * 4 + e; I.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(A, 4)); g.setIndex(I); g.computeVertexNormals();
    const tex = o.tex.clone(); tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.userData = { v: o.v || 1 }; K.C.falls.push(tex);
    const M = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, color: o.color, transparent: true, vertexColors: true, depthWrite: false, side: THREE.DoubleSide, ...(o.glow ? { blending: THREE.AdditiveBlending } : {}) })); M.userData.low = true; M.renderOrder = 1; K.group.add(M); return M;
  },
  // Streaks running down, for what pours: grains or water, see-through between them.
  streakTexture() {
    return this.canvasTex('streaks', 256, 256, (g, w, h, rnd) => {
      g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.72)'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 420; k++) { const x = rnd() * w, y = rnd() * h, l = 20 + rnd() * 90, a = 0.1 + rnd() * 0.45, c = rnd() < 0.35 ? '190,190,190' : '255,255,255', t = 0.6 + rnd() * 2.2; g.fillStyle = `rgba(${c},${a})`; for (const q of [0, -h]) g.fillRect(x, y + q, t, l); }
    });
  },

  // ---------- the Scrap Dig (stage 8): Rusty's home ----------

  // A dig in the desert (tools/blender/digsite.py), on an island of sand with more of it pouring off the rim: a colossal old robot, half
  // dug out, behind the far goal; a digger at work in one back corner, the conveyor that sorts its finds in the other; Rusty's shack and
  // his wind pump at the sides, heaps of scrap, dug squares, a table of finds under an awning. Whenever somebody scores, the colossus
  // stirs: its eyes light up, sand runs off its crown and the wind pump races (updateDigsite). Nothing tall in front.
  buildDigsite(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#ffe9cc', ground: '#c08a54', sun: '#ffd9a0', fog: [2500, 6000], seed: 1849 }), { C, V, rnd, G } = K;
    this.cloudSea(group, bd, rnd);
    const sun = this.halo('#ffedb8', 2600); sun.material.fog = false; sun.material.opacity = 0.7; sun.position.set(-2100, -250, -4300); group.add(sun);
    const home = [0, -790], digAt = [-700, -600], beltAt = [735, -570], falls = [-1.95, 0.62, 2.0];
    const I = K.island({ depth: 880, seed: 4.4, top: ['coast_sand_01', '#ffd08a', 300, 1.12], path: ['rock_face_03', '#e0ac70', 280, 1.05], rock: ['rock_face_03', '#d8a066', 250], paths: [home, digAt, beltAt] }, 'Dg', a => falls.some(q => Math.abs(Math.atan2(Math.sin(a - q), Math.cos(a - q))) < 0.1));
    const streak = this.streakTexture();
    for (const a of falls) { const e = I.edge(a) * 0.985; this.pour(K, { x: Math.sin(a) * e, z: Math.cos(a) * e, a, w: 210, y: G - 26, drop: 800, out: 60, tex: streak, color: '#ffdc98', v: 1.5 }); }
    if (!this.models.digsite) return;
    const { put, own, lamp, take, seen, y } = K;
    // the colossus: his eyes (his own copy of the glowing material), the sand that runs off him
    const cy = y(...home) - 6; own('DgColossus', home[0], cy, home[1], 0.98).traverse(n => { if (n.isMesh && n.material.name === 'DgEye') n.material = C.eye = C.eye || n.material.clone(); }); if (C.eye) { C.eye.userData = {}; C.eye.emissive.set('#ff9a20'); } take(home[0], home[1], 400);
    C.eyes = [-42, 62].map(x => lamp('#ffb040', 260, home[0] + x, cy + 200, home[1] + 185, null));
    C.dust = []; const puff = this.puffTexture(); for (let k = 0; k < 34; k++) { const s = K.sprite(puff, '#ecc88c', false); s.material.fog = true; C.dust.push({ s, ph: (k % 17) / 17, x: home[0] - 170 + rnd() * 350, z: home[1] + 60 + rnd() * 120, y: cy + 385 - rnd() * 60, v: rnd() }); }
    // the digger: its cab swings from the dig to the heap beside it
    const dy = y(...digAt); own('DgTracks', digAt[0], dy, digAt[1], 1.0, 0.1); C.cab = K.ride(own('DgCab', digAt[0], dy + 71, digAt[1], 1.0)); take(...digAt, 190); take(-700, -330, 130); K.smoke(digAt[0], dy + 260, digAt[1] - 60, 46, '#8a7a6a', 210, 6, 26);
    // the conveyor and what's on it
    const ba = -0.785, by = y(...beltAt), bs = 0.92; own('DgBelt', beltAt[0], by, beltAt[1], bs, ba); C.finds = [0, 1, 2, 3, 4].map(k => ({ o: K.ride(own('DgFind' + k % 3, 0, 0, 0, bs * 1.1)), k })); C.onBelt = (x, h) => V(x * 100 * bs * Math.cos(ba) + beltAt[0], by + (1.05 + x * 1.4 / 3.8 + h) * 100 * bs, beltAt[1] - x * 100 * bs * Math.sin(ba)); C.ba = ba; for (const x of [-190, 0, 190]) take(beltAt[0] + x * Math.cos(ba), beltAt[1] - x * Math.sin(ba), 110);
    // the shack on the left, the wind pump on the right
    const sh = [-840, -60], sa = 1.05; own('DgShack', sh[0], y(...sh), sh[1], 0.98, sa); take(...sh, 210); lamp('#ffcf70', 210, sh[0] + Math.sin(sa) * 90 + 60, y(...sh) + 135, sh[1] + Math.cos(sa) * 90 - 55); lamp('#ffcf70', 120, sh[0] + 145 * Math.cos(sa) + 160 * Math.sin(sa), y(...sh) + 168, sh[1] - 145 * Math.sin(sa) + 160 * Math.cos(sa)); K.smoke(sh[0] + 95 * Math.cos(sa) - 75 * Math.sin(sa), y(...sh) + 325, sh[1] - 95 * Math.sin(sa) - 75 * Math.cos(sa), 40, '#d8c8b4', 230, 6, 22);
    const wp = [840, -170], wa = -0.7; own('DgPump', wp[0], y(...wp), wp[1], 1.0, wa); take(...wp, 130); C.fan = own('DgFan', wp[0] + Math.sin(wa) * 34, y(...wp) + 370, wp[1] + Math.cos(wa) * 34, 1.15); C.fan.rotation.order = 'YXZ'; C.fan.rotation.y = wa; C.spin = 0;
    // the finds and the camp
    for (const [n, x, z, s, a, r] of [['DgHeap', -505, -700, 0.9, 0.5, 90], ['DgHeap', 700, 105, 0.85, 1.2, 90], ['DgCog', -890, 270, 1.05, 0.9, 110], ['DgCog', 890, 215, 1.0, -0.7, 110], ['DgRibs', -715, 300, 0.85, 0.35, 120], ['DgTent', 690, 330, 0.95, -0.7, 120], ['DgPegs', -600, 75, 1.0, 0.4, 90], ['DgPegs', 520, 720, 1.0, 0.2, 90], ['DgCrate', -560, -165, 0.85, 0.7, 80], ['DgCrate', 590, -230, 0.95, -0.5, 80], ['DgCrate', -440, 760, 0.8, 0.3, 75], ['DgMesa', -940, -430, 0.8, 1, 110], ['DgMesa', -560, -835, 0.6, 5, 100]]) put(n, x, z, s, a, y(x, z) - 3, r);
    for (const [x, z, a] of [[-270, -545, 0.2], [275, -545, Math.PI - 0.2], [-560, 200, 0.3], [560, 190, Math.PI - 0.3]]) { put('DgLamp', x, z, 1.05, a, y(x, z), 50); if (seen('DgLamp', x, z, 1.05)) lamp('#ffc860', 150, x + Math.cos(a) * 32, y(x, z) + 131, z - Math.sin(a) * 32); }
    for (const [x, z, s] of [[-730, 200, 0.95], [880, 40, 1.0], [-780, 480, 0.75], [800, 470, 0.7]]) put('DgCactus', x, z, s, undefined, y(x, z), 50);
    K.scatter(['DgRocks'], 15, 70, 0.55, 1.2); K.done();
    K.islets([[-1580, -200, -1150, 250, 'DgMesa', 1.3], [1660, -70, -1400, 290, 'DgCog', 1.7], [-1290, -430, 220, 140, 'DgCactus', 1.0], [-480, 40, -2400, 320, 'DgMesa', 1.9]]);
    this.backdrop.sand = []; for (let k = 0; k < 10; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: '#f7ddb0', transparent: true, depthWrite: false, opacity: 0 })), side = k % 3 ? -1 : 1; s.scale.set(330 + rnd() * 240, 60 + rnd() * 40, 1); group.add(s); this.backdrop.sand.push({ s, x: -2200 + rnd() * 4400, y: G + 20 + rnd() * 40, z: side * (600 + rnd() * 330), v: 110 + rnd() * 90, ph: rnd() * 6 }); }
  },
  updateDigsite(m, C) {
    const { t, dt, h, u } = this.homeHeat(m, C, 2.0); if (!C.cab) return;
    const blink = (t * 0.23) % 1 < 0.02 && h < 0.1 ? 0.1 : 1, low = 0.1 + 0.05 * Math.sin(t * 1.3); C.eye.emissiveIntensity = (low + 1.35 * h) * blink; C.eyes.forEach(l => { l.material.opacity = (0.05 + 0.75 * h) * blink; l.scale.setScalar(200 + 130 * h); });
    for (const d of C.dust) { const f = (u - d.ph * 1.7) / 1.1; d.s.visible = f > 0 && f < 1; if (!d.s.visible) continue; d.s.position.set(d.x + 14 * Math.sin(d.v * 9 + f * 3), d.y - 330 * f * f - 20 * f, d.z + 70 * f); d.s.scale.setScalar(50 + 110 * f); d.s.material.opacity = 0.8 * Math.min(1, f * 6) * (1 - f); }
    C.cab.rotation.y = -0.09 + 0.24 * Math.sin(t * 0.33) * Math.min(1, 1.3 * Math.abs(Math.sin(t * 0.33)) + 0.2); // (clear of the corner, the shack and the mesa)
    C.spin += dt * (1.1 + 9 * h); C.fan.rotation.z = C.spin;
    for (const f of C.finds) { const q = ((t * 0.17 + f.k / 5) % 1) * 4.5 - 1.9, fall = Math.max(0, q - 2.0), p = C.onBelt(Math.min(q, 2.0) + Math.min(0.42, fall * 1.1), 0.1 - fall * fall * 2.4); f.o.visible = fall < 0.6; f.o.position.copy(p); f.o.rotation.set(0, C.ba + f.k * 1.7, 0.35 - fall * 3); }
    C.lamps.forEach((l, k) => { l.material.opacity = Math.min(1, 0.55 + 0.06 * Math.sin(t * 9 + k * 2) + 0.35 * h); });
  },

  // ---------- Inside the Arcade (stage 9): Pixel's home ----------

  // The inside of an arcade machine (tools/blender/arcade.py): the arena stands on its circuit board, afloat in the dark cabinet, the
  // machine's own screen behind the far goal playing a little pixel game; a fan in one back corner, the coin box in the other, the back of
  // the control panel (its joystick and buttons working), chips, capacitors, memory boards, lamps, pixel creatures drifting. Every light
  // follows the neon's power (SkyNeon), so a power cut puts the whole machine out. Whenever somebody scores, the screen shouts GOAL,
  // coins burst out of the coin box and the creatures dance (updateArcade).
  neonHome(m) {
    const group = new THREE.Group(), bd = {}; this.scene.add(group); this.backdrop = { bd, group, clouds: [], flames: [], motes: [], pods: [], trees: [] };
    this.scene.background = new THREE.Color('#05030c'); this.scene.fog = new THREE.Fog('#0a0518', 2600, 7000); this.camera.far = 9000; this.camera.updateProjectionMatrix();
    this.buildArcade(bd, group); if (this.cinematic) this.clearCineView(group);
  },
  // The circuit board's print: solder-green, traces fanning out from the arena, pads, holes; lit: only the traces, to glow.
  boardTexture(lit) {
    return this.canvasTex(lit ? 'pcbLit' : 'pcb', 2048, 2048, (g, w, h) => {
      const rnd = this.seeded(1983), q = w / 2060, X = v => (v + 1030) * q; if (lit) { g.fillStyle = '#000000'; g.fillRect(0, 0, w, h); } else { g.fillStyle = '#0d4a40'; g.fillRect(0, 0, w, h); for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${k % 2 ? '30,120,96' : '4,30,28'},${0.05 + rnd() * 0.08})`; const s = 20 + rnd() * 120; g.fillRect(rnd() * w, rnd() * h, s, s); } }
      const cols = ['#2ff0ff', '#ff48d8', '#ffc040', '#7dff8a'], line = (pts, wd, c) => { g.strokeStyle = c; g.lineWidth = wd * q; g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath(); pts.forEach(([x, z], k) => k ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z))); g.stroke(); };
      for (let side = 0; side < 4; side++) for (let k = 0; k < 34; k++) { // buses of traces: out from the platform, a jog at 45 degrees, on to the rim
        const u = -620 + k * 37.6, j = Math.floor(k / 5) % 2 ? 90 : -70, d1 = 470 + (k % 5) * 16 + (Math.floor(k / 5) % 3) * 70, end = 760 + rnd() * 230, P = [[u, 415], [u, d1], [u + j, d1 + Math.abs(j)], [u + j, end]].map(([x, z]) => { for (let s = 0; s < side; s++) [x, z] = [z, -x]; return [x, z]; }), glow = k % 5 === 2;
        if (lit) { if (glow) line(P, 5, cols[(Math.floor(k / 5) + side) % 4]); } else { line(P, 13, 'rgba(3,26,24,0.8)'); line(P, 7, glow ? '#5fd8c4' : '#1f8a70'); }
        const [ex, ez] = P[3]; g.fillStyle = lit ? (glow ? cols[(Math.floor(k / 5) + side) % 4] : '#000000') : '#d8a850'; g.beginPath(); g.arc(X(ex), X(ez), 9 * q, 0, 7); g.fill(); g.fillStyle = lit ? '#000000' : '#04201c'; g.beginPath(); g.arc(X(ex), X(ez), 4 * q, 0, 7); g.fill();
      }
      if (!lit) { for (let k = 0; k < 420; k++) { const x = rnd() * w, y = rnd() * h; g.fillStyle = k % 3 ? '#c89c48' : '#e4e9ee'; if (k % 4) { g.beginPath(); g.arc(x, y, 4 * q, 0, 7); g.fill(); } else { g.fillRect(x, y, 16 * q, 9 * q); g.fillRect(x + 24 * q, y, 16 * q, 9 * q); } } g.strokeStyle = '#e8c060'; g.lineWidth = 10 * q; g.strokeRect(16 * q, 16 * q, w - 32 * q, h - 32 * q); }
    });
  },
  buildArcade(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#a8c8ff', ground: '#8a3cc0', sun: '#e4dcff', seed: 1980 }), { C, V, rnd, G, put, own, lamp, take } = K, L = 1030; K.edge = a => L / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
    // the cabinet round it all: dark panels, seams of light
    const wall = this.canvasTex('cabinet', 1024, 1024, (g, w, h, r) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0a0616'); gr.addColorStop(0.55, '#1c0e38'); gr.addColorStop(1, '#0a0616'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(130,90,230,0.16)'; g.lineWidth = 2; for (let k = 0; k <= 16; k++) { g.strokeRect(k * 64, -4, 64, h + 8); g.strokeRect(-4, k * 64, w + 8, 64); }
      for (let k = 0; k < 46; k++) { const x = Math.floor(r() * 16) * 64, y = Math.floor(r() * 16) * 64; g.fillStyle = `rgba(${r() < 0.5 ? '60,220,255' : '255,70,215'},${0.05 + r() * 0.13})`; g.fillRect(x + 6, y + 6, 52, 52); }
      for (const [y, c] of [[250, '#ff3fd0'], [774, '#24e4ff']]) { g.fillStyle = c; g.globalAlpha = 0.18; g.fillRect(0, y - 14, w, 34); g.globalAlpha = 0.9; g.fillRect(0, y, w, 6); g.globalAlpha = 1; }
    });
    C.room = new THREE.Mesh(new THREE.BoxGeometry(9000, 5200, 9000), new THREE.MeshBasicMaterial({ map: wall, side: THREE.BackSide, fog: false })); C.room.position.y = -300; group.add(C.room);
    // the board: its print, its glowing traces, gold fingers along the front, standoffs down to the board below
    const pcb = C.pcb = new THREE.MeshStandardMaterial({ map: this.boardTexture(false), emissiveMap: this.boardTexture(true), emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.55, metalness: 0.1 }), edge = mat3('#0a3a34', { roughness: 0.6 }), brass = mat3('#e8b84a', { roughness: 0.35, metalness: 0.7, envMap: this.metalEnv(), envMapIntensity: 1 }); C.brass = brass;
    const board = (w, y, to, x = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 34, w), [edge, edge, pcb, edge, edge, edge]); b.position.set(x, y - 17, z); b.receiveShadow = true; b.userData.low = true; to.add(b); return b; };
    board(2 * L, G, group); board(1700, G - 430, group, 60, -40); for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 400, 6), brass); p.position.set(sx * 760, G - 232, sz * 760); p.userData.low = true; group.add(p); const c = new THREE.Mesh(new THREE.CylinderGeometry(46, 50, 26, 6), brass); c.position.set(sx * 965, G + 12, sz * 965); c.userData.low = true; group.add(c); }
    { const f = new THREE.InstancedMesh(new THREE.BoxGeometry(44, 38, 120), brass, 56), M = new THREE.Matrix4(); for (let k = 0; k < 28; k++) for (const s of [0, 1]) f.setMatrixAt(k * 2 + s, M.makeTranslation(-864 + k * 64, G - 16, s ? L - 42 : -L + 42)); f.frustumCulled = false; group.add(f); }
    // the screen, and its picture (drawn as it goes: arcadePicture)
    const home = [0, -800], k = 1.0; own('AxTube', home[0], G, home[1], k); take(home[0], home[1], 430);
    const cv = document.createElement('canvas'); cv.width = 108; cv.height = 72; const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    const sg = new THREE.PlaneGeometry(552, 372, 20, 14), sp = sg.attributes.position; for (let j = 0; j < sp.count; j++) { const x = sp.getX(j) / 276, y = sp.getY(j) / 186; sp.setZ(j, 34 * (1 - x * x) * (1 - y * y)); }
    C.screen = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: tex, fog: false })); C.screen.position.set(home[0], G + 320 * k, home[1] + 62); C.screen.userData.low = true; group.add(C.screen); Object.assign(C, { cv, tex, frame: -1, stars: Array.from({ length: 26 }, () => [rnd() * 108, rnd() * 72, 3 + rnd() * 14]) });
    C.glow = lamp('#7a6cff', 900, home[0], G + 320, home[1] + 40, null); C.light = new THREE.PointLight('#8a7cff', 0, 900, 1.5); C.light.position.set(home[0], G + 260, home[1] + 260); group.add(C.light);
    // the fan, the coin box, the control panel
    const fa = 0.62, fan = [-680, -600]; own('AxFan', fan[0], G, fan[1], 1.05, fa); C.blades = own('AxBlades', fan[0], G + 184, fan[1], 1.05, fa); C.blades.rotation.order = 'YXZ'; take(...fan, 190); C.spin = 0;
    const cb = [690, -590], ca = -0.62; own('AxChute', cb[0], G, cb[1], 1.05, ca); take(...cb, 170); C.coinAt = V(cb[0], G + 125, cb[1]); C.slide = own('AxCoin', 0, 0, 0, 1.05); C.ca = ca;
    C.coins = Array.from({ length: 22 }, () => ({ o: own('AxCoin', 0, -900, 0, 1.0), a: rnd() * 6.28, r: 50 + rnd() * 170, h: 260 + rnd() * 240, ph: rnd() * 0.5, w: 5 + rnd() * 9 }));
    const cp = [-815, -90], pa = 1.2, at = (x, y, z) => V(x * 105, y * 105, -z * 105).applyAxisAngle(V(0, 1, 0), pa).add(V(cp[0], G, cp[1])); own('AxPanel', cp[0], G, cp[1], 1.05, pa); take(...cp, 230); C.stick = own('AxStick', ...at(-0.95, 0.62, 0).toArray(), 1.05, pa); C.caps = [[0.35, -0.3], [1, -0.42], [0.55, 0.45], [1.2, 0.33]].map(([x, z], j) => { const p = at(x, 0.5, z); return { o: own('AxCap' + j, ...p.toArray(), 1.05, pa), y: p.y }; });
    // the components
    for (const [n, x, z, s, a, r] of [['AxCpu', 800, -150, 1.0, 0.1, 130], ['AxChip8', 815, 180, 0.95, 1.45, 130], ['AxRam', -470, -920, 0.75, 0.1, 110], ['AxRam', 480, -930, 0.75, -0.1, 110], ['AxChip8', -790, 330, 0.9, 0.1, 130], ['AxCaps', -930, -410, 1.0, 0.5, 100], ['AxCaps', 900, -340, 1.0, 2.3, 100], ['AxStack', 560, -300, 1.0, 0.6, 80], ['AxStack', 640, 40, 0.9, 2.0, 70], ['AxRes', -590, 60, 0.8, 0.3, 70], ['AxRes', 610, 395, 0.8, -0.4, 70], ['AxRibbon', -560, 700, 0.85, 0.35, 150], ['AxChip8', 380, 760, 0.7, -0.1, 110], ['AxCaps', 830, 640, 0.7, 1, 80], ['AxStack', -860, 640, 0.8, 1, 70], ['AxRes', 60, 830, 0.7, 1.5, 60]]) put(n, x, z, s, a, G, r);
    for (const [n, x, z] of [['AxLed', -300, -560], ['AxLed2', 300, -560], ['AxLed2', -565, -180], ['AxLed', 565, -110], ['AxLed', -565, 250], ['AxLed2', 565, 250], ['AxLed2', -250, 600], ['AxLed', 250, 600]]) { put(n, x, z, 0.95, 0, G, 40); if (K.seen(n, x, z, 0.95)) lamp(n === 'AxLed' ? '#ff48d8' : '#2ff0ff', 190, x, G + 76, z); }
    K.done();
    C.pals = [['AxPalA', -560, 215, -760, 1.25], ['AxPalB', 545, 225, -745, 1.15], ['AxPalC', -980, 190, -160, 1.2], ['AxPalA', 1010, 230, -30, 1.2], ['AxPalB', -1090, 60, 480, 1.0], ['AxPalC', 1120, 40, 430, 1.1], ['AxPalB', -1500, 330, -1300, 2.2], ['AxPalA', 1450, 420, -1500, 2.4]].map(([n, x, y, z, s], j) => ({ o: own(n, x, y, z, s, -x * 0.0006), x, y, j }));
    for (const [x, y, z, w, n, s] of [[-1500, -230, -900, 440, 'AxCpu', 1.4], [1580, -120, -1150, 500, 'AxCaps', 1.8], [-1330, -420, 500, 300, 'AxChip8', 0.9], [1390, -380, 520, 300, 'AxStack', 1.3]]) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = x; group.add(g); board(w, 0, g); own(n, 0, 0, 0, s, 0, g); C.islets.push({ g, y, k: x }); }
    // lights running along the traces
    C.runs = []; for (let j = 0; j < 14; j++) { const side = j % 4, u = -470 + ((j * 7) % 11) * 94, P = [[u, 415], [u, 940]].map(([x, z]) => { for (let s = 0; s < side; s++) [x, z] = [z, -x]; return V(x, G + 8, z); }), s = K.sprite(this.haloMap(), j % 2 ? '#ff6ae0' : '#6af4ff'); s.scale.setScalar(70); C.runs.push({ s, P, ph: rnd(), w: 0.35 + rnd() * 0.3 }); }
    C.lit = []; this.models.arcade.traverse(n => { const q = n.isMesh && n.material; if (q && /^Ax(Cyan|Pink|Amber|Lime)$/.test(q.name) && !C.lit.includes(q)) { q.userData.c = q.userData.c || q.emissive.clone(); C.lit.push(q); } });
  },
  // The screen's picture, 108 x 72: little TV-bots, nuts and cogs marching over a starry night, a little ship dodging and firing; GOAL! when somebody scores.
  arcadePicture(C, t, u) {
    const g = C.cv.getContext('2d'), W = 108, H = 72, R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); }, art = (rows, x, y, c) => rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') R(c, x + i, y + j, 1, 1); });
    if (u < 2.2) { // the big moment: rings of colour, the word in big pixels
      const F = Math.floor(t * 9), cs = ['#ff3fd0', '#24e4ff', '#ffb52e', '#7dff6a']; R('#12062a', 0, 0, W, H); for (let k = 0; k < 9; k++) { const r = ((k * 9 + u * 40) % 80); g.strokeStyle = cs[k % 4]; g.lineWidth = 3; g.globalAlpha = 0.65; g.strokeRect(Math.round(W / 2 - r * 1.2) + 0.5, Math.round(H / 2 - r * 0.8) + 0.5, Math.round(r * 2.4), Math.round(r * 1.6)); } g.globalAlpha = 1;
      const word = [['01110', '10000', '10110', '10010', '01110'], ['01110', '10001', '10001', '10001', '01110'], ['01110', '10001', '11111', '10001', '10001'], ['10000', '10000', '10000', '10000', '11110'], ['1', '1', '1', '0', '1']]; R('#12062a', 5, 23, 98, 27);
      let x = 8; word.forEach((l, k) => { const dy = Math.round(2 * Math.sin(t * 9 + k)); l.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') R(cs[(k + (F >> 1)) % 4], x + i * 4, 27 + j * 4 + dy, 4, 4); }); x += (l[0].length + 0.4) * 4; }); C.tex.needsUpdate = true; return;
    }
    R('#0b0726', 0, 0, W, H); for (const [x, y, v] of C.stars) R(v > 9 ? '#8f8ad8' : '#4a4596', x, (y + t * v) % H, 1, 1);
    const st = Math.floor(t * 2), dx = [0, 2, 4, 6, 8, 6, 4, 2][st % 8], A = [['1111111', '1000001', '1010101', '1000001', '1111111', '0010100', st % 2 ? '0110100' : '0010110'], ['0011100', '0111110', '1110111', '1100011', '1110111', '0111110', '0011100'], st % 2 ? ['0011100', '1011101', '0111110', '1110111', '0111110', '1011101', '0011100'] : ['0101010', '1111111', '0110110', '1110111', '0110110', '1111111', '0101010']];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 7; i++) if ((i * 5 + j * 3 + Math.floor(t / 7)) % 9) art(A[j], 8 + i * 13 + dx, 11 + j * 11, ['#7dff6a', '#ff48d8', '#ffb52e'][j]);
    const px = 48 + 34 * Math.sin(t * 0.9) * Math.cos(t * 0.37), sh = (t * 1.6) % 1; art(['0001000', '0011100', '0111110', '1111111', '1101011'], px, 63, '#24e4ff'); R('#ffffff', px + 3, 60 - sh * 50, 1, 4); const bx = 20 + 60 * Math.abs(Math.sin(Math.floor(t * 0.7) * 2.3)), bf = (t * 0.7) % 1; R('#ff5a5a', bx, 40 + bf * 30, 1, 3);
    for (let k = 0; k < 3; k++) R('#ff3f5f', 3 + k * 6, 3, 4, 3); R('#ffd24a', W - 6 - ((Math.floor(t * 3) * 7) % 34), 3, 3 + ((Math.floor(t * 3) * 7) % 34), 3); R('rgba(120,140,255,0.10)', 0, (t * 26) % H, W, 5); C.tex.needsUpdate = true;
  },
  updateArcade(m, C) {
    const { t, dt, h, u } = this.homeHeat(m, C, 2.1), N = m.neonGlow, lv = N ? N.level : 1; this.sky.intensity = 0.04 + 0.62 * lv; this.sun.intensity = 0.55 * lv; if (!C.screen) return;
    const F = Math.floor(t * 14); if (F !== C.frame) { C.frame = F; this.arcadePicture(C, t, u); } C.screen.material.color.setScalar(0.03 + 0.97 * lv); C.glow.material.opacity = (0.2 + 0.03 * Math.sin(t * 7) + 0.22 * h) * lv; C.light.intensity = (0.9 + 1.4 * h) * lv; C.light.color.set(h > 0.2 ? ['#ff6ae0', '#6af4ff', '#ffc860'][Math.floor(t * 3) % 3] : '#8a7cff');
    C.brass.envMapIntensity = lv; for (const q of ['AxGold']) if (this.jungleMats[q]) this.jungleMats[q].envMapIntensity = 1.1 * lv; // (metal shines by what it reflects: dark in the dark)
    C.room.material.color.setScalar(0.1 + 0.9 * lv); C.pcb.emissiveIntensity = (0.55 + 0.1 * Math.sin(t * 1.7) + 0.6 * h) * lv; for (const q of C.lit) { q.color.copy(q.userData.c).multiplyScalar(0.12 + 0.5 * lv); q.emissive.copy(q.userData.c).multiplyScalar((0.75 + 0.35 * h) * lv); }
    C.lamps.forEach((l, k) => { l.material.opacity = Math.min(1, 0.5 + 0.1 * Math.sin(t * 2 + k * 1.9) + 0.45 * h * (0.5 + 0.5 * Math.sin(t * 13 + k * 2))) * lv; });
    C.spin += dt * (4 + 11 * h) * (0.1 + 0.9 * lv); C.blades.rotation.z = -C.spin;
    const j = t * 1.4, sx = Math.sin(Math.floor(j) * 2.7), sz = Math.cos(Math.floor(j) * 1.9), e = Math.min(1, (j % 1) * 6); C.sx = (C.sx || 0) + (sx * 0.32 * e - (C.sx || 0)) * Math.min(1, dt * 14); C.sz = (C.sz || 0) + (sz * 0.32 * e - (C.sz || 0)) * Math.min(1, dt * 14); C.stick.rotation.set(C.sx, 1.2, C.sz, 'YXZ'); C.caps.forEach((c, k) => { const q = Math.sin(t * (2.1 + k * 0.7) + k * 2) > 0.72 || (h > 0.3 && Math.sin(t * 16 + k * 1.6) > 0) ? 1 : 0; c.k = (c.k || 0) + (q - (c.k || 0)) * Math.min(1, dt * 25); c.o.position.y = c.y - 9 * c.k; });
    const f = (t * 0.45) % 1, sl = Math.min(1, f * 1.5), y = 1.55 + 2.0 * Math.pow(1 - sl, 1.4), z = 1.25 - sl; C.slide.visible = f < 0.72; C.slide.position.set(C.coinAt.x - Math.sin(C.ca) * z * 105, C.G0 = -60 + (y + 0.04) * 105 - Math.max(0, f - 0.667) * 400, C.coinAt.z - Math.cos(C.ca) * z * 105); C.slide.rotation.set(0.7 + 0.4 * (1 - sl), C.ca, 0, 'YXZ');
    for (const c of C.coins) { const q = (u - c.ph) / 1.5; c.o.visible = q > 0 && q < 1; if (!c.o.visible) continue; c.o.position.set(C.coinAt.x + Math.cos(c.a) * c.r * q, C.coinAt.y + c.h * 4 * q * (1 - q) - 70 * q * q, C.coinAt.z + Math.sin(c.a) * c.r * q); c.o.rotation.set(t * c.w, c.a, t * c.w * 0.6); }
    for (const p of C.pals) { const q = Math.floor(t * 3 + p.j) % 4; p.o.position.y = p.y + [0, 7, 14, 7][q] + h * 46 * Math.abs(Math.sin(t * 8 + p.j)); p.o.position.x = p.x + [0, 7, 0, -7][Math.floor(t * 1.5 + p.j) % 4]; p.o.rotation.z = h * 0.35 * Math.sin(t * 8 + p.j); }
    for (const r of C.runs) { const q = (t * r.w * (1 + h) + r.ph) % 1; r.s.visible = lv > 0.2; r.s.position.lerpVectors(r.P[0], r.P[1], q); r.s.material.opacity = 0.9 * Math.sin(Math.PI * q) * lv; }
  },

  // ---------- the Secret Lab (the Gold Vault): Nugget's home ----------

  // His laboratory, moved into the treasure cave (tools/blender/lab.py; the cave: buildVault): steel decking laid over the sand; the great
  // jar with his spare mechanical brain in one back corner, his control desk with its bank of screens and the big red button in the other;
  // tesla coils by the cave gate, the doomsday ray, vats, a radar dish. When somebody scores the coils go off, the brain blazes and the
  // ray fires at the cave's roof; once Nugget's in a rage the lamps go red (updateSecretLab).
  buildSecretLab(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#e6e4c8', ground: '#40364a', sun: '#ffe0b0', seed: 1964 }), { C, V, rnd, G, put, own, lamp } = K;
    // the decking: steel plates round the platform, a striped edge
    const deck = mat3('#6a6e80', { roughness: 0.5, metalness: 0.15, ...this.hullSurface() }), stripe = new THREE.MeshStandardMaterial({ map: this.stripeTexture(), roughness: 0.7 }), W = 1960, D = 1500, dz = -130;
    for (const [w, d, x, z] of [[W, D / 2 - 400, 0, dz - D / 4 - 200], [W, D / 2 - 400, 0, dz + D / 4 + 200], [W / 2 - 400, 800, -W / 4 - 200, dz], [W / 2 - 400, 800, W / 4 + 200, dz]]) { const b = box3(w, 14, d, deck); worldUV(b, 300); b.position.set(x, G + 7, z); b.receiveShadow = true; b.castShadow = false; b.userData.low = true; group.add(b); }
    for (const [w, d, x, z] of [[W + 24, 24, 0, dz - D / 2], [W + 24, 24, 0, dz + D / 2], [24, D, -W / 2, dz], [24, D, W / 2, dz]]) { const b = box3(w, 20, d, stripe); worldUV(b, 90); b.position.set(x, G + 9, z); b.castShadow = false; b.userData.low = true; group.add(b); }
    const F = G + 14;
    // the brain in its jar, bubbles rising round it
    const T = [-622, -568], k = 0.85; own('LbTank', T[0], F, T[1], k, 0.25); C.brain = K.ride(own('LbBrain', T[0], F + 197, T[1], 0.81, 0.35)); C.by = F + 197; C.halo = lamp('#5affa8', 620, T[0], F + 225, T[1] + 40, null); C.light = new THREE.PointLight('#5affa8', 1.2, 900, 1.6); C.light.position.set(T[0] + 40, F + 260, T[1] + 230); group.add(C.light);
    C.bub = Array.from({ length: 16 }, () => { const s = K.sprite(this.haloMap(), '#c8ffe4'), a = rnd() * 6.28, r = 60 + rnd() * 38; s.scale.setScalar(9 + rnd() * 12); return { s, x: T[0] + Math.cos(a) * r, z: T[1] + Math.sin(a) * r, y: F + 120, w: 0.18 + rnd() * 0.25, ph: rnd() }; });
    // the desk: his screens (one picture across the five), the chair in front of them
    const Q = [680, -455], qa = Math.PI - 0.22, S1 = 0.9; own('LbDesk', Q[0], F, Q[1], S1, qa); own('LbChair', Q[0], F, Q[1] + 20, S1, qa);
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 90; C.cv = cv; C.tex = new THREE.CanvasTexture(cv); C.tex.minFilter = THREE.LinearFilter; C.tex.generateMipmaps = false; const sm = C.sm = new THREE.MeshBasicMaterial({ map: C.tex });
    for (let j = 0; j < 5; j++) { const g = new THREE.PlaneGeometry(100 * S1, 68 * S1), uv = g.attributes.uv, a = qa + (2 - j) * 0.42 * -1, R = 251 * S1; for (let q = 0; q < 4; q++) uv.setX(q, (j + uv.getX(q)) / 5); const o = new THREE.Mesh(g, sm); o.position.set(Q[0] + Math.sin(a) * R, F + 200 * S1, Q[1] + Math.cos(a) * R); o.rotation.y = a + Math.PI; group.add(o); }
    lamp('#5ad8ff', 460, Q[0], F + 190, Q[1] - 160, C.lamps); C.frame = -1;
    // the coils by the gate, the ray, the vats, the radar, the bench
    C.tips = [[-256, -488, 0.76], [256, -488, 0.76], [-795, -290, 0.95], [890, -340, 0.95]].map(([x, z, s]) => { own('LbCoil', x, F, z, s); const p = V(x, F + 262 * s, z); lamp('#9fe8ff', 130, p.x, p.y, p.z); return p; }); K.arcs('#c8fff0', 7);
    const r = [-775, -75], ra = 1.15; own('LbMount', r[0], F, r[1], 0.95, ra); C.ray = own('LbRay', r[0], F + 166, r[1], 0.95, ra); C.ray.rotation.order = 'YXZ'; C.ra = ra; K.ride(C.ray); C.beam = new THREE.Mesh(new THREE.CylinderGeometry(9, 26, 2600, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 1300 + 285), new THREE.MeshBasicMaterial({ color: '#7dffc0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); C.beam.scale.setScalar(0.01); C.beam.userData.low = true; C.ray.add(C.beam); C.muz = lamp('#7dffc0', 200, 0, 0, 0, null);
    const rd = [820, -165]; own('LbRadar', rd[0], F, rd[1], 1); C.dish = own('LbDish', rd[0], F + 160, rd[1], 1); own('LbVat', 770, F, 60, 0.95, -1.2); lamp('#5af08a', 230, 770, F + 110, 60); own('LbVat', -810, F, 450, 0.9, 1.2); lamp('#5af08a', 200, -800, F + 110, 450); own('LbBench', 800, F, 340, 0.95, -1.3); own('LbBench', -760, F, 220, 0.95, 1.2);
    for (const [x, z, a] of [[-910, 200, 0.4], [930, 190, 2], [-690, 545, 1], [700, 520, 0]]) own('LbCrate', x, F, z, 0.95, a);
    for (const [x, z] of [[-590, -300], [600, -290], [-610, 330], [620, 330]]) { put('LbLamp', x, z, 1, 0, F); lamp('#6affa8', 170, x, F + 184, z); } K.done();
  },
  updateSecretLab(m, C) {
    const { t, dt, h, u } = this.homeHeat(m, C, 1.7); if (!C.brain) return; const rage = m.keeper && m.keeper.rage, red = rage ? 0.5 + 0.5 * Math.sin(t * 5) : 0;
    C.brain.position.y = C.by + 7 * Math.sin(t * 1.1); C.brain.rotation.y = 0.35 + 0.25 * Math.sin(t * 0.4); C.halo.material.opacity = 0.42 + 0.06 * Math.sin(t * 2) + 0.5 * h; C.halo.scale.setScalar(560 * (1 + 0.35 * h)); C.light.intensity = 1.1 + 2.6 * h;
    for (const b of C.bub) { const f = (t * b.w * (1 + h) + b.ph) % 1; b.s.visible = true; b.s.position.set(b.x + 5 * Math.sin(t * 3 + b.ph * 9), b.y + 165 * f, b.z); b.s.material.opacity = 0.8 * Math.sin(Math.PI * f); }
    C.lamps.forEach((l, k) => { if (!l.userData.c) l.userData.c = l.material.color.clone(); l.material.color.copy(l.userData.c).lerp(this.labRed || (this.labRed = new THREE.Color('#ff3a3a')), red * 0.85); l.material.opacity = Math.min(1, 0.55 + 0.07 * Math.sin(t * 2.4 + k * 2) + 0.4 * h); });
    this.homeArcs(C, t, dt, h > 0.3, () => { const T = C.tips, i = Math.floor(Math.random() * T.length), j = Math.random(); this.lbV = this.lbV || new THREE.Vector3(); return [T[i], j < 0.45 ? T[(i + 2) % 4] : this.lbV.copy(T[i]).add({ x: rand(-110, 110), y: rand(-60, 100), z: rand(-60, 110) })]; }, 46);
    // the ray: idling round, then up at the roof and a long shot
    const aim = u >= 0 && u < 2.2 ? 1 : 0; C.up = (C.up || 0) + (aim - (C.up || 0)) * Math.min(1, dt * (aim ? 7 : 1.6)); C.ray.rotation.y = C.ra + 0.3 * Math.sin(t * 0.5) * (1 - C.up); C.ray.rotation.x = -0.12 - 0.75 * C.up + 0.05 * Math.sin(t * 0.8); const fire = u > 0.35 && u < 1.6 ? Math.min(1, (u - 0.35) * 12) * Math.min(1, (1.6 - u) * 4) : 0; C.beam.visible = fire > 0; C.beam.material.opacity = fire * (0.55 + 0.2 * Math.sin(t * 60)); C.beam.scale.set(0.01 * (0.8 + 0.2 * Math.sin(t * 45)), 0.01 * (0.8 + 0.2 * Math.sin(t * 45)), 0.01);
    C.ray.updateMatrixWorld(); C.muz.position.set(0, 0, 2.72).applyMatrix4(C.ray.matrixWorld); C.muz.material.opacity = 0.35 + 0.1 * Math.sin(t * 6) + 0.6 * Math.max(fire, h * 0.5); C.muz.scale.setScalar(120 + 260 * fire); C.dish.rotation.y = t * 0.9;
    const F = Math.floor(t * 12); if (F !== C.frame) { C.frame = F; this.labScreens(C, t, h, rage); }
  },
  // His five screens: a brainwave, a radar sweep, the brain's outline, bars, a plan of the ray; all alarm when somebody scores.
  labScreens(C, t, h, rage) {
    const g = C.cv.getContext('2d'), c = rage ? '#ff6a5a' : '#5affb0', d = rage ? '#38100e' : '#06241c'; g.fillStyle = h > 0.3 && Math.sin(t * 12) > 0 ? (rage ? '#7a1c18' : '#0f5c44') : d; g.fillRect(0, 0, 640, 90); g.strokeStyle = g.fillStyle = c; g.lineWidth = 2;
    g.globalAlpha = 0.18; for (let x = 0; x < 640; x += 16) g.fillRect(x, 0, 1, 90); for (let y = 5; y < 90; y += 16) g.fillRect(0, y, 640, 1); g.globalAlpha = 1;
    g.beginPath(); for (let x = 6; x < 122; x += 2) { const q = x * 0.16 + t * 7, y = 45 + Math.sin(q) * 8 * (1 + 2 * h) * Math.sin(x * 0.05 + t) + (Math.abs((x + t * 50) % 58 - 29) < 5 ? 20 * Math.sin(x) : 0); x === 6 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke();
    for (const r of [12, 24, 36]) { g.beginPath(); g.arc(192, 45, r, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(192, 45); g.lineTo(192 + 36 * Math.cos(t * 2), 45 + 36 * Math.sin(t * 2)); g.stroke(); g.fillRect(205, 30, 5, 5); g.fillRect(176, 56, 5, 5);
    for (const s of [-1, 1]) { g.beginPath(); for (let k = 0; k <= 24; k++) { const a = k / 24 * Math.PI * 2, r = 27 + 3 * Math.sin(a * 7 + t); g.lineTo(320 + s * 14 + Math.cos(a) * r * 0.55, 45 + Math.sin(a) * r); } g.stroke(); for (let q = -2; q < 3; q++) { g.beginPath(); g.arc(320 + s * 14, 45 + q * 9, 7, s > 0 ? 0 : Math.PI, s > 0 ? Math.PI : 0); g.stroke(); } }
    for (let k = 0; k < 9; k++) { const v = 14 + 44 * Math.abs(Math.sin(t * (1.2 + k * 0.23) + k * 2)) * (0.6 + 0.4 * h); g.fillRect(396 + k * 12, 78 - v, 8, v); }
    g.save(); g.translate(576, 50); g.rotate(-0.35 - 0.2 * Math.sin(t)); g.strokeRect(-34, -9, 30, 18); g.strokeRect(-4, -4, 34, 8); for (const x of [4, 13, 22]) g.strokeRect(x, -9, 3, 18); g.beginPath(); g.arc(35, 0, 4, 0, 7); g.fill(); g.restore(); C.tex.needsUpdate = true;
  },

  // ---------- the Blossom Castle (Quick Match, Versus): Haru's home ----------

  // Her white castle in the sky (tools/blender/garden.py), its garden in cherry blossom: the castle behind the far goal, a pond with swans
  // and a red bridge in one back corner, spilling over the rim, a rose arbour in the other; a fountain, blossom trees, lanterns, hedges,
  // butterflies, petals on the wind. Whenever somebody scores, the castle's windows blaze, hearts float up out of it and the
  // fountain leaps (updateGarden).
  buildGarden(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#fff2f8', ground: '#c89ab0', sun: '#fff0dc', fog: [2700, 6400], seed: 303 }), { C, V, rnd, G, put, own, lamp, take } = K; this.cloudSea(group, bd, rnd); if (bd.mid) this.cloudSea(group, bd, rnd, -700, -420, 10);
    const home = [0, -800], pond = [-655, -520], arb = [695, -560], fa = -2.24, fnt = [835, -60];
    const I = K.island({ depth: 860, seed: 5.3, top: ['leafy_grass', '#b4e07c', 300, 1.25], path: ['snow_02', '#f0d8dc', 260, 1.0], rock: ['rock_face_03', '#f0d8d6', 260], paths: [home, arb, fnt] }, 'Hg', a => Math.abs(Math.atan2(Math.sin(a - fa), Math.cos(a - fa))) < 0.12); const y = K.y;
    // the pond: still water, a stream out of it to the rim and over
    const water = C.water = new THREE.MeshStandardMaterial({ color: '#58c4e4', roughness: 0.06, metalness: 0.25, envMap: this.metalEnv(), envMapIntensity: 0.8 }), PY = G + 9, blob = (r, n, k) => new THREE.Shape(Array.from({ length: n }, (_, j) => { const a = j / n * Math.PI * 2, q = r * (1 + 0.09 * Math.sin(a * 3 + k) + 0.05 * Math.sin(a * 5 + k * 2)); return new THREE.Vector2(Math.cos(a) * q * 1.22, Math.sin(a) * q * 0.88); }));
    const flat = (g, m, yy, x, z) => { const o = new THREE.Mesh(g, m); o.rotation.x = -Math.PI / 2; o.position.set(x, yy, z); o.receiveShadow = true; o.userData.low = true; group.add(o); return o; }, bank = mat3('#e6d2cc', { roughness: 0.95, metalness: 0, ...this.surface('snow_02', 1 / 220, 1 / 220) });
    flat(new THREE.ShapeGeometry(blob(190, 48, 1.0)), bank, PY - 3, ...pond); flat(new THREE.ShapeGeometry(blob(168, 48, 1.0)), water, PY, ...pond); take(pond[0], pond[1], 235);
    const e = I.edge(fa) * 0.985, rim = [Math.sin(fa) * e, Math.cos(fa) * e], sl = Math.hypot(rim[0] - pond[0], rim[1] - pond[1]), sa = Math.atan2(rim[0] - pond[0], rim[1] - pond[1]);
    for (const [w, m, q] of [[130, bank, -4], [96, water, -1]]) { const s = flat(new THREE.PlaneGeometry(w, sl), m, 0, 0, 0); s.rotation.order = 'YXZ'; s.rotation.set(-Math.PI / 2 + Math.atan2(24, sl), sa, 0); s.position.set((rim[0] + pond[0]) / 2, PY - 12 + q, (rim[1] + pond[1]) / 2); }
    this.pour(K, { x: rim[0], z: rim[1], a: fa, w: 150, y: G - 16, drop: 820, out: 70, tex: this.streakTexture(), color: '#c4f0ff', v: 1.3 });
    if (!this.models.garden) return;
    // the castle: its lit windows, its light
    const cy = y(...home) - 4; own('HgCastle', home[0], cy, home[1], 1.0); take(home[0], home[1], 430); C.win = []; this.models.garden.traverse(n => { const m = n.isMesh && n.material; if (m && /^Hg(Glow|Heart)$/.test(m.name) && !C.win.includes(m)) C.win.push(m); });
    C.halo = lamp('#ff9ac8', 700, home[0], cy + 250, home[1] + 60, null); C.hearts = []; const ht = this.canvasTex('heartpuff', 128, 128, g => { g.clearRect(0, 0, 128, 128); g.translate(64, 60); g.beginPath(); g.moveTo(0, 48); g.bezierCurveTo(-82, -6, -46, -62, 0, -20); g.bezierCurveTo(46, -62, 82, -6, 0, 48); g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 8; g.stroke(); });
    for (let j = 0; j < 22; j++) { const s = K.sprite(ht, ['#ff5a98', '#ff9ac4', '#ffffff'][j % 3], false); C.hearts.push({ s, x: home[0] - 330 + rnd() * 660, z: home[1] + 20 + rnd() * 90, y: cy + 200 + rnd() * 330, ph: rnd(), w: rnd() * 6, k: 34 + rnd() * 34 }); }
    // the bridge over the stream, swans, lilies
    own('HgBridge', pond[0] - 95, PY - 6, pond[1] - 118, 0.86, sa + 0.05); C.swans = [0, 1].map(j => ({ o: own('HgSwan', 0, PY - 3, 0, 1.0 - 0.15 * j), k: j })); C.pond = [...pond, PY]; for (const [x, z, a] of [[-110, 85, 0], [8, 124, 2], [95, -80, 4]]) put('HgLily', pond[0] + x, pond[1] + z, 1, a, PY + 1, 0);
    own('HgGazebo', arb[0], y(...arb), arb[1], 1.0, 0.3); take(...arb, 180); lamp('#ffd8a0', 200, arb[0], y(...arb) + 170, arb[1]);
    const fy = y(...fnt); own('HgFount', fnt[0], fy, fnt[1], 0.95); take(...fnt, 140); const pool = flat(new THREE.CircleGeometry(104, 32), water, fy + 27, ...fnt); C.jets = Array.from({ length: 26 }, (_, j) => { const s = K.sprite(this.haloMap(), '#d8f6ff', false); return { s, a: j / 26 * 6.283 * 5, ph: (j * 7 % 26) / 26, top: j % 2 }; }); C.fnt = [fnt[0], fy, fnt[1]];
    for (const [n, x, z, s] of [['HgTreeA', -545, -835, 0.95], ['HgTreeB', 530, -835, 0.9], ['HgTreeA', -865, -270, 1.0], ['HgTreeC', 900, -330, 1.15], ['HgTreeB', -865, 110, 1.0], ['HgTreeC', 850, 260, 1.0],  ['HgTreeC', -640, 560, 0.75], ['HgTreeC', 690, 610, 0.72]]) put(n, x, z, s, undefined, undefined, 120 * s);
    for (const [x, z, a] of [[-255, -555, 0.2], [255, -555, Math.PI - 0.2], [-565, -160, 0.3], [565, -170, Math.PI - 0.3], [-560, 210, 0.3], [565, 210, Math.PI - 0.3]]) { put('HgLamp', x, z, 1, a, undefined, 45); if (K.seen('HgLamp', x, z)) lamp('#ffd8a0', 140, x + Math.cos(a) * 36, y(x, z) + 136, z - Math.sin(a) * 36); }
    for (const [x, z, a] of [[-330, -640, 0.5], [335, -640, -0.5], [-600, 25, 1.45], [605, 25, -1.45], [-290, 625, 0], [290, 625, 0], [0, 655, 0]]) put('HgHedge', x, z, 1, a, undefined, 85);
    K.scatter(['HgFlowers', 'HgFlowers', 'HgRocks', 'HgFlowers'], 34, 46, 0.75, 1.35);
    for (let j = 0; j < 26; j++) { const a = (j + rnd()) / 26 * 6.283, q = I.edge(a) * 0.95; if (Math.abs(Math.atan2(Math.sin(a - fa), Math.cos(a - fa))) > 0.14) put('HgFlowers', Math.sin(a) * q, Math.cos(a) * q, 0.9 + rnd() * 0.5); } K.done();
    K.islets([[-1580, -170, -1150, 250, 'HgTreeA', 1.4], [1650, -60, -1400, 300, 'HgGazebo', 1.3], [-1290, -430, 220, 140, 'HgTreeC', 0.9], [-520, 60, -2400, 320, 'HgTreeB', 2.0]]);
    // butterflies, petals on the wind
    C.flies = Array.from({ length: 7 }, (_, j) => { const g = new THREE.Group(); group.add(g); const W = [0, 1].map(k => { const o = own('HgWing', 0, 0, 0, 0.9, 0, g); o.scale.x *= k ? -1 : 1; if (j % 2) o.traverse(n => { if (n.isMesh) { n.material = this.flyMat || (this.flyMat = n.material.clone()); n.material.color.set('#7ad0ff'); n.material.userData.shared = true; } }); return o; }); const [x, z] = [[-645, 110], [690, 180], [-480, 680], [480, 690], [60, 760], [-720, 330], [650, 440]][j]; g.userData.low = true; return { g, W, x, z, k: j }; });
    const pt = this.canvasTex('petal', 64, 64, g => { g.clearRect(0, 0, 64, 64); g.beginPath(); g.moveTo(32, 60); g.bezierCurveTo(66, 40, 54, 4, 37, 5); g.lineTo(32, 13); g.lineTo(27, 5); g.bezierCurveTo(10, 4, -2, 40, 32, 60); g.fillStyle = '#ffffff'; g.fill(); });
    C.petals = Array.from({ length: 60 }, (_, j) => { const s = K.sprite(pt, ['#ffb0d0', '#ff8ebc', '#ffe0ec'][j % 3], false); s.visible = true; s.scale.setScalar(12 + rnd() * 13); s.material.opacity = 0.95; return { s, x: rnd() * 2600 - 1300, y: rnd() * 640 - 120, z: rnd() * 2000 - 1300, v: 40 + rnd() * 50, k: rnd() * 6 }; });
  },
  // The bud round a pillar's chute: shut while nothing's coming, it opens as a bolt is on its way (its warning) and springs wide as it flies out.
  // All four are drawn in one go: the petals' groups here only work out where each one is.
  addBud(mo, mouth, home) {
    const n = this.mouths.length, many = (name, count) => { const src = this.modelPiece(home.model, name), L = []; src.updateMatrixWorld(true); src.traverse(q => { if (!q.isMesh) return; const im = new THREE.InstancedMesh(q.geometry, this.plainMat(q.material), count); im.frustumCulled = false; im.receiveShadow = true; this.root.add(im); L.push({ im, rel: q.matrixWorld.clone() }); }); return L; };
    if (!n) this.buds = { petal: many(home.bud[0], 24), calyx: many(home.bud[1], 4) };
    mo.ring.visible = false; mouth.children[0].material.color.set('#7c1440');
    mo.bud = Array.from({ length: 6 }, (_, k) => { const arm = new THREE.Group(), hinge = new THREE.Group(), o = new THREE.Object3D(); arm.rotation.z = k * Math.PI / 3; hinge.position.y = 19; o.rotation.order = 'YXZ'; o.rotation.set(-Math.PI / 2, Math.PI, 0); hinge.add(o); arm.add(hinge); mouth.add(arm); return { hinge, o, n: n * 6 + k }; }); mo.open = 0; mo.budV = 0;
    const c = new THREE.Object3D(); c.rotation.x = Math.PI / 2; mouth.add(c); mo.calyx = { o: c, n };
    mo.budGlow = this.halo('#ff8fbe', 90); mo.budGlow.position.z = 14; mouth.add(mo.budGlow);
  },
  placeBud(mo, lit, t) {
    const dt = mo.budT == null ? 0 : clamp(t - mo.budT, 0, 0.05), want = mo.pl.flash > 0 ? 1.15 : lit ? 0.72 : 0, M = this.budM || (this.budM = new THREE.Matrix4()); mo.budV += ((want - mo.open) * 150 - mo.budV * 14) * dt; mo.open += mo.budV * dt;
    const put = (list, q) => { q.o.updateWorldMatrix(true, false); for (const { im, rel } of list) { im.setMatrixAt(q.n, M.multiplyMatrices(q.o.matrixWorld, rel)); im.instanceMatrix.needsUpdate = true; } };
    if (mo.budT == null) put(this.buds.calyx, mo.calyx); mo.budT = t;
    for (const q of mo.bud) { q.hinge.rotation.x = 2.15 - 1.75 * mo.open + 0.03 * Math.sin(t * 2 + q.n); put(this.buds.petal, q); } mo.budGlow.material.opacity = 0.75 * clamp(mo.open, 0, 1);
  },
  updateGarden(m, C) {
    const { t, dt, h, u } = this.homeHeat(m, C, 2.0); if (!C.win) return;
    C.win.forEach(q => { q.emissiveIntensity = 0.75 + 0.1 * Math.sin(t * 2) + 0.9 * h; }); C.halo.material.opacity = 0.12 + 0.5 * h; C.halo.scale.setScalar(760 + 260 * h); C.lamps.forEach((l, k) => { l.material.opacity = 0.42 + 0.06 * Math.sin(t * 2 + k) + 0.45 * h; });
    for (const q of C.hearts) { const f = (u - q.ph * 1.6) / 2.2; q.s.visible = f > 0 && f < 1; if (!q.s.visible) continue; q.s.position.set(q.x + 26 * Math.sin(f * 5 + q.w), q.y + 330 * f, q.z + 70 * f); q.s.scale.setScalar(q.k * Math.min(1, f * 6) * (1 + 0.12 * Math.sin(t * 9 + q.w))); q.s.material.opacity = Math.min(1, (1 - f) * 2); }
    for (const w of C.swans) { const a = t * 0.16 + w.k * 3.4, x = C.pond[0] + Math.cos(a) * 58, z = C.pond[1] + 14 + Math.sin(a) * 42; w.o.rotation.y = Math.atan2(-Math.sin(a) * 58, Math.cos(a) * 42); // (clear of the bridge, the lilies and the corner)
      w.o.position.set(x, C.pond[2] - 3 + 1.5 * Math.sin(t * 1.7 + w.k), z); }
    for (const j of C.jets) { const f = (t * 0.75 + j.ph) % 1, r = (j.top ? 26 : 58) * (0.5 + f) * (1 + 0.45 * h), y0 = j.top ? 148 : 98, up = (j.top ? 64 : 34) * (1 + 1.5 * h); j.s.visible = true; j.s.position.set(C.fnt[0] + Math.cos(j.a) * r, C.fnt[1] + y0 + up * 4 * f * (1 - f) * 0.7 - (y0 - 26) * f * f, C.fnt[2] + Math.sin(j.a) * r); j.s.scale.setScalar(15 + 8 * f); j.s.material.opacity = 0.75 * Math.sin(Math.PI * Math.min(1, f * 1.02)); }
    for (const f of C.flies) { const a = t * (0.5 + 0.06 * f.k) + f.k * 2; f.g.position.set(f.x + 60 * Math.sin(a) + 24 * Math.sin(a * 2.7), 66 + 24 * Math.sin(a * 1.9) + 60 * h, f.z + 50 * Math.cos(a * 0.8)); f.g.rotation.set(0.3, a * 0.9, 0); const w = 0.9 * Math.sin(t * 14 + f.k); f.W[0].rotation.z = w; f.W[1].rotation.z = -w; }
    for (const p of C.petals) { p.x += (p.v + 60 * h) * dt; p.y -= p.v * 0.55 * dt; if (p.y < -160) { p.y = 480; } if (p.x > 1300) p.x -= 2600; p.s.position.set(p.x + 30 * Math.sin(t * 0.9 + p.k), p.y, p.z + 24 * Math.cos(t * 0.7 + p.k)); p.s.material.rotation = t * 1.2 + p.k * 3; }
  },

  // ---------- the Hall of Mirrors (Quick Match, Versus): Chrome's home ----------

  // A ballroom under the stars (tools/blender/mirrors.py): a round marble terrace on its rock in the clouds, a balustrade round it; the great
  // mirror between its curtains behind the far goal, a grand piano in one back corner, a mirror ball in the other, throwing flecks of light
  // round the floor; mirrors, candelabra, chandeliers hanging on nothing, a bust of the owner. Every mirror shows the arena for real: a
  // picture of it all round, taken once a match. Whenever somebody scores, the mirror ball blazes and spins up, beams sweep out of it and
  // every bulb flares (updateMirrors).
  buildMirrors(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#dbe3ff', ground: '#56608c', sun: '#f4f6ff', fog: [2700, 6800], seed: 777 }), { C, V, rnd, G, put, own, lamp, take } = K; this.cloudSea(group, bd, rnd);
    const stars = new Float32Array(900 * 3); for (let k = 0; k < 900; k++) { const a = rnd() * 6.283, h = -0.12 + rnd() * 1.1, r = 5200; stars.set([Math.cos(a) * r * Math.cos(h), Math.sin(h) * r, Math.sin(a) * r * Math.cos(h)], k * 3); }
    { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(stars, 3)); const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#e8eeff', size: 2.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false })); group.add(p); C.stars = p; this.camera.far = 9000; this.camera.updateProjectionMatrix(); }
    const moon = lamp('#dfe8ff', 1500, -2300, 700, -4600, null); moon.material.fog = false; moon.material.opacity = 0.55; const disc = new THREE.Mesh(new THREE.CircleGeometry(250, 48), new THREE.MeshBasicMaterial({ color: '#f2f5ff', fog: false })); disc.position.set(-2300, 700, -4590); group.add(disc);
    const home = [0, -735], pno = [-685, -520], bal = [640, -520], R0 = 885, T = G + 16; K.island({ R: 1010, depth: 880, seed: 7.7, top: ['snow_02', '#8c96b8', 300, 0.9], path: ['rock_face_03', '#6a7290', 260, 1.1], rock: ['rock_face_03', '#7a84a4', 260], paths: null }, 'Mh');
    // the terrace: marble in rings and rays, a silver edge
    const tex = this.canvasTex('terrace', 2048, 2048, (g, w, h, r) => {
      const c = w / 2, q = c / R0; g.fillStyle = '#2c2f3e'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 11; i++) { const r0 = (300 + i * 54) * q, r1 = r0 + 54 * q, n = 56; for (let j = 0; j < n; j++) { const a0 = j / n * 6.2832, a1 = a0 + 6.2832 / n, v = r() * 10; g.beginPath(); g.arc(c, c, r1, a0, a1); g.arc(c, c, r0, a1, a0, true); g.closePath(); g.fillStyle = (i + j) % 2 ? `rgb(${40 + v},${43 + v},${58 + v})` : `rgb(${134 + v},${142 + v},${170 + v})`; g.fill(); } }
      g.lineWidth = 7 * q; g.strokeStyle = 'rgba(224,232,255,0.85)'; for (const k of [560, 850]) { g.beginPath(); g.arc(c, c, k * q, 0, 7); g.stroke(); }
      for (let k = 0; k < 130; k++) { let x = r() * w, y = r() * h, a = r() * 7; g.strokeStyle = `rgba(230,236,255,${0.05 + r() * 0.12})`; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 12; j++) { a += (r() - 0.5); x += Math.cos(a) * 22; y += Math.sin(a) * 22; g.lineTo(x, y); } g.stroke(); }
    });
    const ter = new THREE.Mesh(new THREE.CylinderGeometry(R0, R0, 40, 96), [mat3('#c4cce2', { roughness: 0.35, metalness: 0.2 }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.22, metalness: 0.12 }), mat3('#2c2f3e')]); ter.position.y = T - 20; ter.receiveShadow = true; ter.userData.low = true; group.add(ter); const y0 = K.y; K.y = (x, z) => Math.hypot(x, z) < R0 + 10 ? T : y0(x, z);
    if (!this.models.mirrors) return;
    // the mirrors' glass: the arena all round, reflected (its picture's taken in updateMirrors, once everything stands)
    C.shot = 0;
    C.bulbs = []; this.models.mirrors.traverse(n => { const m = n.isMesh && n.material; if (m && m.name === 'MhBulb' && !C.bulbs.includes(m)) C.bulbs.push(m); });
    own('MhGrand', home[0], T, home[1], 0.98); take(home[0], home[1], 340); C.halo = lamp('#a8c4ff', 760, home[0], T + 300, home[1] - 60, null); C.light = new THREE.PointLight('#c8d8ff', 0.9, 850, 1.6); C.light.position.set(0, T + 330, home[1] + 300); group.add(C.light);
    own('MhPiano', pno[0], T, pno[1], 1.0, 0.1); take(...pno, 190);
    const ba = -0.75; own('MhStand', bal[0], T, bal[1], 1.0, ba); take(...bal, 150); C.ball = own('MhBall', bal[0] + Math.sin(ba) * 105, T + 295, bal[1] + Math.cos(ba) * 105, 1.0); C.bp = C.ball.position; C.shine = lamp('#dfe8ff', 420, C.bp.x, C.bp.y, C.bp.z, null);
    for (const [n, x, z, s, a, r] of [['MhTall', -780, -60, 1, 1.4, 90], ['MhTall', -760, 130, 1, 1.75, 90], ['MhOval', 790, -110, 1, -1.35, 100], ['MhOval', 750, 170, 0.95, -1.8, 100], ['MhBust', -620, 330, 0.95, 0.9, 70], ['MhTall', -430, -700, 0.95, 0.4, 80], ['MhOval', 435, -705, 0.95, -0.4, 80], ['MhFlower', -350, -620, 1, 0, 40], ['MhFlower', 350, -620, 1, 0, 40], ['MhFlower', 640, 330, 1, 0, 40]]) put(n, x, z, s, a, T, r);
    for (const [x, z] of [[-265, -560], [265, -560], [-565, -190], [565, -190], [-565, 160], [565, 160]]) { put('MhCand', x, z, 1.05, 0.4, T, 45); if (K.seen('MhCand', x, z)) lamp('#ffdfa8', 170, x, T + 172, z); }
    for (const [x, z] of [[-815, -190], [700, -330], [-560, 500], [560, 500], [-230, 700], [230, 700]]) put('MhTopi', x, z, 1, 0, T, 45); for (const [x, z, a] of [[-420, 620, 0.55], [420, 620, -0.55], [0, 760, 0], [-560, -20, 1.57], [560, -20, 1.57]]) put('MhRope', x, z, 1, a, T, 70);
    for (let k = 0; k < 28; k++) { const a = k / 28 * 6.2832, b = a + 0.1122, r = 866; put('MhPost', Math.sin(a) * r, Math.cos(a) * r, 1, a, T, 0); put('MhRail', Math.sin(b) * r * 0.994, Math.cos(b) * r * 0.994, 0.93, b, T, 0); } K.done();
    C.chand = [[-470, 330, -470, 1], [420, 385, -610, 1], [-860, 345, 60, 0.9], [870, 330, 60, 0.9]].map(([x, y, z, s], k) => ({ o: own('MhChand', x, y, z, s, k), y, k, l: lamp('#ffe2b0', 330 * s, x, y + 20, z) }));
    K.islets([[-1580, -190, -1150, 240, 'MhTall', 1.8], [1650, -60, -1400, 280, 'MhBust', 1.9], [-1300, -430, 230, 140, 'MhTopi', 1.3], [-520, 50, -2400, 310, 'MhOval', 2.4]]);
    // the flecks of light and the beams
    const hm = this.haloMap(); C.flecks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: hm, color: '#cfe0ff', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }), 70); C.flecks.frustumCulled = false; group.add(C.flecks); C.fk = Array.from({ length: 70 }, () => ({ a: rnd() * 6.283, r: 90 + Math.sqrt(rnd()) * 1350, s: 26 + rnd() * 34 }));
    C.beams = Array.from({ length: 6 }, (_, k) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(6, 70, 900, 14, 1, true).translate(0, -450, 0), new THREE.MeshBasicMaterial({ color: ['#ff9ad8', '#9ad4ff', '#ffe49a'][k % 3], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); b.position.copy(C.bp); b.rotation.order = 'YXZ'; b.userData.low = true; group.add(b); return b; });
  },
  updateMirrors(m, C) {
    const { t, dt, h } = this.homeHeat(m, C, 2.0, 7, 1.5); if (!C.ball) return;
    if (!C.shot && (this.texDone || 0) >= (this.texAsked || 0) && ++C.wait > 3) { C.shot = 1; const hid = []; for (const o of [...(this.sleds || []).map(s => s.g), ...(this.dancers || []), C.stars, C.flecks, C.halo, C.shine]) if (o && o.visible) { o.visible = false; hid.push(o); } this.mirrorCube.position.set(0, 210, -60); this.mirrorCube.update(this.renderer, this.scene); hid.forEach(o => { o.visible = true; }); } else if (!C.shot) C.wait = C.wait || 0;
    C.spin = (C.spin || 0) + dt * (0.5 + 2.6 * h); C.ball.rotation.y = C.spin; C.shine.material.opacity = 0.25 + 0.65 * h; C.shine.scale.setScalar(380 + 360 * h); this.facetMat.emissiveIntensity = 0.12 + 0.6 * h; C.halo.material.opacity = 0.2 + 0.03 * Math.sin(t) + 0.25 * h; C.light.intensity = 0.9 + 1.2 * h;
    C.bulbs.forEach(b => { b.emissiveIntensity = 0.95 + 0.08 * Math.sin(t * 3) + 0.6 * h; }); C.lamps.forEach((l, k) => { l.material.opacity = 0.42 + 0.05 * Math.sin(t * 8 + k * 2) + 0.4 * h; });
    const M = this.mhM || (this.mhM = new THREE.Matrix4()); C.fk.forEach((f, k) => { const a = f.a + C.spin * 0.55, x = C.bp.x + Math.cos(a) * f.r, z = C.bp.z + Math.sin(a) * f.r, on = Math.max(Math.abs(x), Math.abs(z)) > 425 && Math.hypot(x, z) < 845, s = on ? f.s * (1 + 0.5 * h) : 0.001; M.makeScale(s, 1, s); M.setPosition(x, -41, z); C.flecks.setMatrixAt(k, M); }); C.flecks.instanceMatrix.needsUpdate = true; C.flecks.material.opacity = 0.42 + 0.5 * h;
    C.beams.forEach((b, k) => { b.visible = h > 0.02; b.material.opacity = 0.16 * h; b.rotation.set(1.0 + 0.45 * Math.sin(t * 1.3 + k * 1.7), k * 1.047 + C.spin * 0.8, 0); });
    for (const c of C.chand) { c.o.position.y = c.y + 9 * Math.sin(t * 0.7 + c.k * 1.6); c.l.position.y = c.o.position.y + 20; c.o.rotation.y = c.k + t * 0.12; }
  },

  // ---------- the Magnet Yard (Quick Match, Versus): Magna's home ----------

  // A scrapyard on its rock at sundown (tools/blender/magyard.py): a giant horseshoe magnet behind the far goal, a ball of scrap hanging
  // between its poles in a crackle of lightning; a crane with a lifting magnet and a car on it in one back corner, the crusher making bales
  // in the other; her hut, wrecks, heaps, tyres, coils, scrap circling in the air. Whenever somebody scores, the great magnet surges: the
  // scrap in the air is snatched in and flung out again, the crane drops its car and catches it (updateMagyard).
  buildMagyard(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#ffd8d0', ground: '#6a4a60', sun: '#ffd0a4', fog: [2500, 6000], seed: 1820 }), { C, V, rnd, G, put, own, lamp, take, y } = K; this.cloudSea(group, bd, rnd);
    const home = [0, -790], cr = [-700, -630], pr = [650, -545]; K.island({ depth: 880, seed: 9.1, top: ['coast_sand_01', '#c89a8c', 300, 0.95], path: ['rock_face_03', '#b89088', 270, 1.0], rock: ['rock_face_03', '#b08c88', 260], paths: [home, cr, pr] }, 'Mg'); if (!this.models.magyard) return; const Y = K.y;
    const my = Y(...home) - 2, k = 0.98; own('MgMagnet', home[0], my, home[1], k); take(home[0], home[1], 330); C.top = V(home[0], my + 545 * k, home[1]); C.clump = K.ride(own('MgClump', C.top.x, C.top.y, C.top.z, 1.05));
    C.poles = [[-120, '#ff6a58'], [120, '#5ab8ff']].map(([x, c]) => ({ p: V(home[0] + x, C.top.y, home[1]), l: lamp(c, 380, home[0] + x * 1.3, C.top.y, home[1] + 40, null) })); C.light = new THREE.PointLight('#ffb0a0', 0.8, 900, 1.6); C.light.position.set(0, my + 420, home[1] + 280); group.add(C.light); K.arcs('#e8dcff', 7);
    const cy = Y(...cr); own('MgCrane', cr[0], cy, cr[1], 1.05, 0.3); take(...cr, 150); take(-700, -325, 150); C.jib = own('MgJib', cr[0], cy + 368 * 1.05, cr[1], 1.05); C.lift = own('MgLifter', 0, -0.1, 2.9, 0.01, 0, C.jib); C.car = own('MgCar', 0, -1.62, 0, 0.01, 0.4, C.lift); C.drop = 0; C.dv = 0;
    const by = Y(...pr) + 2, ba = -0.72, bs = 1.02, Bt = own('MgPress', pr[0], by, pr[1], bs, ba); C.ram = own('MgRam', 0, 2, 0, 0.01, 0, Bt); take(...pr, 200); C.jobs = [0, 1, 2, 3, 4].map(j => ({ raw: own('MgBit' + [0, 5, 1, 3, 4][j], 0, 0, 0, 0.0085, j, Bt), bale: own('MgCube' + j % 3, 0, 0, 0, 0.01, j * 0.3, Bt) })); C.dust = lamp('#ffd0a0', 200, pr[0], by + 110, pr[1] + 40, null);
    const hu = [-830, -25], ha = 1.05; own('MgHut', hu[0], Y(...hu), hu[1], 1.0, ha); take(...hu, 180); lamp('#ffd890', 210, hu[0] + Math.sin(ha) * 110 + 56 * Math.cos(ha), Y(...hu) + 112, hu[1] + Math.cos(ha) * 110 - 56 * Math.sin(ha));
    for (const [n, x, z, s, a, r] of [['MgWreck', 815, -150, 1.0, 0.5, 120], ['MgWreck', -430, -900, 0.95, 1.9, 120], ['MgStack', 425, -900, 1.0, 0.3, 110], ['MgStack', 905, 90, 0.95, 1.1, 110], ['MgStack', -900, 210, 0.9, 2.2, 110], ['MgHeap', -660, 90, 0.85, 0.4, 100], ['MgHeap', 680, 90, 0.85, 1.4, 100], ['MgHeap', 910, -380, 1.05, 2.5, 110], ['MgTyres', -765, 235, 0.95, 0.4, 70], ['MgTyres', 610, 360, 0.95, 1.7, 70], ['MgSpool', 600, -290, 0.95, -0.6, 80], ['MgSpool', -640, 370, 0.9, 0.7, 80], ['MgHeap', -480, 760, 0.75, 1, 90], ['MgTyres', 420, 770, 0.9, 2, 70]]) put(n, x, z, s, a, undefined, r);
    for (const [x, z, a] of [[-265, -560, 0.2], [265, -560, Math.PI - 0.2], [-562, -130, 0.3], [562, -120, Math.PI - 0.3], [-560, 235, 0.3], [560, 235, Math.PI - 0.3]]) { put('MgLampP', x, z, 1.05, a, undefined, 45); if (K.seen('MgLampP', x, z)) lamp('#ffd890', 160, x + 34 * Math.cos(a), Y(x, z) + 166, z - 34 * Math.sin(a)); }
    K.scatter(['MgRocks'], 14, 70, 0.55, 1.15); K.done(); K.islets([[-1580, -190, -1150, 250, 'MgWreck', 1.4], [1660, -60, -1400, 290, 'MgStack', 1.7], [-1290, -430, 220, 140, 'MgTyres', 1.2], [-500, 50, -2400, 320, 'MgHeap', 2.2]]);
    C.bits = Array.from({ length: 13 }, (_, j) => ({ o: K.ride(own('MgBit' + j % 6, 0, 0, 0, j % 6 === 2 ? 0.55 : 0.7 + rnd() * 0.45)), a: j / 13 * 6.283, r: 380 + (j % 3) * 85 + rnd() * 50, y: 250 + rnd() * 270, w: 0.13 + rnd() * 0.08, k: rnd() * 6 }));
  },
  updateMagyard(m, C) {
    const { t, dt, h, u } = this.homeHeat(m, C, 1.6, 8, 1.6); if (!C.clump) return; const cam = C.top;
    C.clump.rotation.set(t * 0.4, t * 0.7 + 3 * h * Math.sin(t * 2), 0); C.clump.position.y = C.top.y + 8 * Math.sin(t * 1.3); C.clump.scale.setScalar(105 * (1 + 0.14 * h + 0.05 * h * Math.sin(t * 40))); C.poles.forEach((p, k) => { p.l.material.opacity = 0.3 + 0.05 * Math.sin(t * 3 + k * 2) + 0.55 * h; p.l.scale.setScalar(330 + 280 * h); }); C.light.intensity = 0.8 + 2.2 * h;
    this.homeArcs(C, t, dt, h > 0.3, () => { const p = C.poles[Math.floor(Math.random() * 2)].p, v = this.mgV || (this.mgV = new THREE.Vector3()); return [p, v.copy(C.clump.position).add({ x: rand(-30, 30), y: rand(-40, 40), z: 40 })]; }, 62);
    // the scrap in the air: circling the magnet, snatched in when it surges, flung out again
    const pull = u >= 0 && u < 3.4 ? (u < 0.75 ? Math.pow(u / 0.75, 2) : u < 1.5 ? 1 : 1 - (e => e * e * (3 - 2 * e))((u - 1.5) / 1.9)) : 0;
    for (const b of C.bits) { const a = b.a + t * b.w + pull * 1.5, r = b.r * (1 - 0.88 * pull), x = Math.cos(a) * r, z = Math.sin(a) * r * 0.55, y0 = b.y + 16 * Math.sin(t * 0.9 + b.k); b.o.position.set(cam.x + x, y0 + (cam.y - y0) * pull + 250 * Math.sin(Math.PI * pull), cam.z + z - 20); b.o.rotation.set(t * 0.4 + b.k, t * 0.5 + b.k * 2, t * (0.3 + 3 * pull)); }
    // the crane: swinging over; on a goal it lets the car go, and catches it again
    C.jib.rotation.y = -0.03 + 0.2 * Math.sin(t * 0.2); // (clear of the corner's magnet and her hut)
    C.lift.rotation.set(0.05 * Math.sin(t * 1.4), 0.2 * Math.sin(t * 0.4), 0.06 * Math.sin(t * 1.1 + 1)); const off = u > 0.1 && u < 1.9; for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); if (off) { C.dv += 9 * s; C.drop += C.dv * s; if (C.drop > 1.02) { C.drop = 1.02; C.dv *= -0.3; } } else if (C.drop > 0) { C.dv = Math.max(-5, Math.min(C.dv, 0) - 12 * s); C.drop = Math.max(0, C.drop + C.dv * s); if (C.drop === 0) C.dv = 0; } } C.car.position.y = -1.62 - C.drop;
    // the crusher: a step along the belt, a stop, the ram comes down on the piece under it
    const Q = t / 1.7, n = Math.floor(Q), f = Q - n, go = clamp(f / 0.5, 0, 1), s = go * go * (3 - 2 * go), down = clamp((f - 0.56) / 0.09, 0, 1) * (1 - clamp((f - 0.78) / 0.18, 0, 1)), hit = f > 0.63; C.ram.position.y = 2.0 - 0.86 * down * down; C.dust.material.opacity = hit ? Math.max(0, 0.7 - (f - 0.63) / 0.25) : 0;
    C.jobs.forEach((o, j) => { const slot = (j + n) % 5, x = -1.8 + (slot + s) * 0.9, bale = x > 0.01 || (Math.abs(x) < 0.02 && hit), fall = Math.max(0, x - 2.2); o.raw.position.set(x, 0.82, 0); o.bale.position.set(x, 0.61 - fall * fall * 0.9, 0); o.bale.rotation.z = -fall; o.raw.visible = !bale && x > -1.75; o.bale.visible = bale && fall < 0.75; });
    C.lamps.forEach((l, k) => { l.material.opacity = 0.48 + 0.05 * Math.sin(t * 5 + k * 2) + 0.35 * h * (0.6 + 0.4 * Math.sin(t * 30 + k * 3)); });
  },

  // ---------- the Giant Toy Box (Quick Match, Versus): Spinner's home ----------

  // The lid of a toy box as big as a house, afloat in a bright sky (tools/blender/toybox.py): a jack-in-the-box behind the far goal, a castle of
  // blocks and a teddy bear in the back corners, a toy train running round the arena on its track; stacking rings, a beach ball, a duck,
  // crayons, spinning tops, balloons. Whenever somebody scores the jack pops out, confetti flies, the train whistles and the tops race
  // (updateToybox).
  buildToybox(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#fff4e4', ground: '#b48a90', sun: '#fff0d0', fog: [2700, 6400], seed: 88 }), { C, V, rnd, G, put, own, lamp, take } = K, L = 1000, H = 520; this.cloudSea(group, bd, rnd); K.edge = a => L / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
    // the box: a planked lid, painted sides
    const side = this.canvasTex('toyside', 1024, 512, (g, w, h) => { g.fillStyle = '#c8303c'; g.fillRect(0, 0, w, h); for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? 'rgba(255,220,200,0.05)' : 'rgba(40,0,10,0.08)'; g.fillRect(0, k * h / 6, w, h / 6); g.fillStyle = 'rgba(60,0,16,0.35)'; g.fillRect(0, k * h / 6, w, 3); } g.fillStyle = '#ffc83c'; g.fillRect(0, 26, w, 16); g.fillRect(0, h - 42, w, 16); const st = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); for (let k = 0; k < 10; k++) g.lineTo(x + Math.sin(k * Math.PI / 5) * r * (k % 2 ? 0.45 : 1), y - Math.cos(k * Math.PI / 5) * r * (k % 2 ? 0.45 : 1)); g.fill(); }; for (let k = 0; k < 5; k++) { const x = (k + 0.5) * w / 5; if (k % 2) { g.fillStyle = '#3a7ad8'; g.beginPath(); g.arc(x, h / 2, 78, 0, 7); g.fill(); g.fillStyle = '#fff0d2'; g.beginPath(); g.arc(x, h / 2, 56, 0, 7); g.fill(); st(x, h / 2 + 3, 44, '#c8303c'); } else st(x, h / 2 + 8, 92, '#ffc83c'); } });
    const sm = new THREE.MeshStandardMaterial({ map: side, roughness: 0.6 }), lid = mat3('#ffcf94', { roughness: 0.8, metalness: 0, ...this.surface('wood_planks', 7, 7) }), box = new THREE.Mesh(new THREE.BoxGeometry(2 * L, H, 2 * L), [sm, sm, lid, mat3('#6a2030'), sm, sm]); box.position.y = G - H / 2; box.receiveShadow = true; box.userData.low = true; group.add(box);
    const rug = this.canvasTex('toyrug', 1024, 1024, (g, w, h) => { g.clearRect(0, 0, w, h); const rr = (m, r, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(m, m, w - 2 * m, h - 2 * m, r); g.fill(); }; rr(4, 120, '#e8d4ae'); rr(30, 100, '#b83e54'); rr(50, 88, '#e8d4ae'); rr(62, 80, '#2c6f78'); for (let i = 0; i < 17; i++) for (let j = 0; j < 17; j++) { g.fillStyle = ['#38828a', '#25626c', '#438e90'][(i * 2 + j) % 3]; g.beginPath(); g.arc(98 + (i + (j % 2) * 0.5) * 50, 98 + j * 51.5, 13, 0, 7); g.fill(); } });
    const rg = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), new THREE.MeshStandardMaterial({ map: rug, transparent: true, roughness: 0.95 })); rg.rotation.x = -Math.PI / 2; rg.position.y = G + 2; rg.receiveShadow = true; rg.userData.low = true; group.add(rg); if (!this.models.toybox) return;
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, v = V(L, 0, L).applyAxisAngle(V(0, 1, 0), a); own('TbCorner', v.x, G, v.z, 1.05, a).userData.low = true; }
    // the train and its track: a rounded square round the arena, laid out by length
    const R = 580, at = a => { const c = Math.cos(a), s = Math.sin(a), q = R / Math.pow(Math.pow(Math.abs(c), 7) + Math.pow(Math.abs(s), 7), 1 / 7); return [c * q, s * q]; }, P = []; let len = 0; for (let j = 0; j <= 720; j++) { const p = at(j / 720 * 6.28318); if (j) len += Math.hypot(p[0] - P[j - 1][0], p[1] - P[j - 1][1]); P.push([p[0], p[1], len]); }
    C.len = len; C.along = d => { d = ((d % len) + len) % len; let a = 0, b = 720; while (b - a > 1) { const q = (a + b) >> 1; if (P[q][2] > d) b = q; else a = q; } const f = (d - P[a][2]) / (P[b][2] - P[a][2]); return [P[a][0] + (P[b][0] - P[a][0]) * f, P[a][1] + (P[b][1] - P[a][1]) * f, Math.atan2(P[b][0] - P[a][0], P[b][1] - P[a][1])]; };
    const n = Math.round(len / 100); for (let j = 0; j < n; j++) { const [x, z, a] = C.along(j * len / n); put('TbTrack', x, z, len / n / 100, a, G + 3, 0); } C.train = ['TbEngine', 'TbWagon', 'TbWagon'].map((q, j) => ({ o: own(q, 0, 0, 0, 1.0), d: [0, 142, 262][j] })); C.go = 0; C.puffs = Array.from({ length: 12 }, () => ({ s: K.sprite(this.puffTexture(), '#ffffff', false), t: -9, x: 0, z: 0 })); C.pn = 0;
    // the jack
    const J = [0, -835], js = 1.05; own('TbJack', J[0], G, J[1], js); take(J[0], J[1], 240); C.spring = own('TbSpring', J[0], G + 215 * js, J[1], js); C.head = own('TbHead', J[0], 0, J[1], js); C.crank = own('TbCrank', J[0] + 165 * js, G + 115 * js, J[1], js); Object.assign(C, { jy: G + 215 * js, js, up: 0.16, uv: 0, cr: 0 });
    const conf = this.canvasTex('confetti', 32, 32, g => { g.fillStyle = '#ffffff'; g.fillRect(5, 9, 22, 14); }); C.conf = Array.from({ length: 46 }, (_, j) => ({ s: K.sprite(conf, ['#ff4a5a', '#ffc83c', '#4ab0ff', '#5ad07a', '#b06aff'][j % 5], false), a: rnd() * 6.283, r: 120 + rnd() * 430, h: 260 + rnd() * 330, ph: rnd() * 0.25, w: 3 + rnd() * 7, k: 15 + rnd() * 14 }));
    own('TbCastle', -745, G, -760, 1.02, 0.55); take(-745, -760, 230); own('TbBear', 735, G, -745, 1.15, -0.62); take(735, -745, 190);
    for (const [q, x, z, s, a, r] of [['TbRings', -790, -250, 1.1, 0, 110], ['TbBall', 800, -330, 1.05, 0.4, 100], ['TbDuck', 790, 60, 1.05, -1.2, 100], ['TbBlocks', -780, 60, 1.05, 0.5, 100], ['TbCrayons', -800, 360, 0.95, 0.6, 110], ['TbDice', 740, 340, 1.0, 0.4, 70], ['TbDice', 830, 430, 0.85, 1.1, 60], ['TbBlocks', 420, 800, 0.9, 1.2, 100], ['TbCrayons', -300, 800, 0.85, 1.8, 110], ['TbBlocks', 440, -800, 0.95, 0.2, 100], ['TbRings', -400, -830, 0.95, 0, 90]]) put(q, x, z, s, a, G + 3, r);
    for (const [x, z] of [[-265, -690], [265, -690], [-690, -470], [690, -470], [-690, 220], [690, 220]]) { put('TbLamp', x, z, 1.05, 0, G + 3, 45); if (K.seen('TbLamp', x, z)) lamp('#ffd890', 190, x, G + 135, z); } K.done();
    C.tops = [[-895, -430, 0.95], [880, -560, 0.9], [-660, 620, 0.8]].map(([x, z, s], k) => { const o = own('TbTop', x, G + 3, z, s); o.userData.low = z > 0; return { o, x, z, k, r: 0 }; });
    C.ball = [[-1350, 60, -900, 1.4], [1400, 140, -950, 1.6], [-1200, -120, 200, 1.0], [1230, -60, 120, 1.1], [-350, 330, -2100, 2.2]].map(([x, y, z, s], k) => { const o = own('TbBalloon', x, y, z, s, k); return { o, y, k }; });
    for (const [x, y, z, w, q, s] of [[-1620, -260, -1350, 330, 'TbDuck', 1.9], [1650, -180, -1500, 360, 'TbRings', 1.9]]) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = x * 0.001; group.add(g); const b = new THREE.Mesh(new THREE.BoxGeometry(w, w * 0.55, w), [sm, sm, lid, sm, sm, sm]); b.position.y = -w * 0.275; g.add(b); own(q, 0, 0, 0, s, 0, g); C.islets.push({ g, y, k: x }); }
  },
  // A tunnel of building blocks round a drum's chute: bolts are shot out of it, and the toy train drives through it (SkyTrain works its lights).
  addPortal(mo, mouth, home) {
    const o = this.rideSurface(this.modelPiece(home.model, home.portal)); o.position.set(0, -22, -5); mouth.add(o); mo.ring.visible = false; mouth.children[0].visible = false;
    mo.lights = [-1, 1].map(s => { const lamp = new THREE.MeshBasicMaterial({ color: '#4a3410' }), l = new THREE.Mesh(new THREE.SphereGeometry(6, 14, 10), lamp), halo = this.halo('#ffc030', 84); l.position.set(s * 12, 68, 2); halo.position.set(s * 12, 68, 10); halo.material.opacity = 0; mouth.add(l, halo); return { lamp, halo }; });
  },
  updateToybox(m, C) {
    const { t, dt, h, u } = this.homeHeat(m, C, 2.4, 9, 1.3); if (!C.train) return;
    // the train, its puffs of steam
    C.go += dt * (120 + 190 * h); for (const w of C.train) { const [x, z, a] = C.along(C.go - w.d); w.o.position.set(x, -47 + 0.8 * Math.abs(Math.sin(C.go * 0.09 + w.d)), z); w.o.rotation.y = a; }
    if ((C.pt = (C.pt || 0) - dt) <= 0) { C.pt = h > 0.3 ? 0.1 : 0.34; const p = C.puffs[C.pn++ % 12], [x, z] = C.along(C.go + 50); Object.assign(p, { t, x, z }); } for (const p of C.puffs) { const f = (t - p.t) / 1.4; p.s.visible = f >= 0 && f < 1; if (p.s.visible) { p.s.position.set(p.x, 82 + 95 * f, p.z); p.s.scale.setScalar(34 + 80 * f); p.s.material.opacity = 0.8 * (1 - f); } }
    // the jack: peeping over the edge, wound up, then out on his spring
    const out = u >= 0 && u < 2.6, want = out ? 1.55 : 0.1 + 0.05 * Math.sin(t * 1.4); for (let r = dt; r > 1e-5; r -= 0.012) { const s = Math.min(0.012, r); C.uv = (C.uv + (want - C.up) * (out ? 95 : 26) * s) * Math.max(0, 1 - (out ? 4.2 : 7) * s); C.up = Math.max(0.05, C.up + C.uv * s); }
    C.spring.scale.y = 100 * C.js * C.up; const sw = (out ? 0.16 : 0.04) * Math.sin(t * (out ? 7 : 1.1)); C.head.position.set(sw * 60 * C.up, C.jy + (C.up * 100 + 8) * C.js, -835); C.head.rotation.set(0.06 * Math.sin(t * 2.3), 0.25 * Math.sin(t * 0.8), -sw); C.spring.rotation.z = -sw * 0.5; C.cr += dt * (0.7 + 9 * h); C.crank.rotation.x = C.cr;
    for (const c of C.conf) { const f = (u - c.ph) / 2.3; c.s.visible = f > 0 && f < 1; if (!c.s.visible) continue; const e = 1 - Math.pow(1 - f, 3); c.s.position.set(Math.cos(c.a) * c.r * e + 14 * Math.sin(t * c.w), C.jy + 160 + c.h * e - 640 * f * f, -835 + 90 + Math.sin(c.a) * c.r * 0.6 * e); c.s.scale.set(c.k, c.k * (0.35 + 0.65 * Math.abs(Math.sin(t * c.w + c.a))), 1); c.s.material.rotation = c.a + t * c.w * 0.4; c.s.material.opacity = Math.min(1, (1 - f) * 4); }
    for (const p of C.tops) { p.r += dt * (7 + 13 * h); const a = t * 0.7 + p.k * 2; p.o.position.x = p.x + 26 * Math.cos(a); p.o.position.z = p.z + 26 * Math.sin(a); p.o.rotation.set(0.12 * Math.sin(a * 2.3), p.r, 0.12 * Math.cos(a * 2.3), 'XZY'); }
    for (const b of C.ball) { b.o.position.y = b.y + 22 * Math.sin(t * 0.6 + b.k * 1.9); b.o.rotation.z = 0.05 * Math.sin(t * 0.5 + b.k); } C.lamps.forEach((l, k) => { l.material.opacity = 0.35 + 0.05 * Math.sin(t * 2 + k) + 0.4 * h; });
  },
});

// The homes' models and surfaces join the loading lists (each only fetched when its arena is about to be played).
for (const [theme, H] of Object.entries(Render3D.HOMES)) {
  Render3D.MODELS[H.model] = H.model;
  const W = Render3D.WORLDS[theme] || (Render3D.WORLDS[theme] = [[], []]); W[0] = [...new Set([...W[0], H.model])]; W[1] = [...new Set([...W[1], ...H.surfaces])];
  Render3D.CORE_LOOK[theme] = H.core;
}
// [Poly Haven surface or '@hull', tint, roughness, metalness, units per tile, gain] (see JUNGLE_SURFACES)
Object.assign(Render3D.JUNGLE_SURFACES, {
  DgRust: ['rusty_metal_02', '#e89a68', 0.75, 0.12, 170, 1.35], DgRustDark: ['rusty_metal_02', '#9a6248', 0.8, 0.12, 150, 1.15], DgIron: ['metal_plate_02', '#a09a92', 0.5, 0.35, 120, 1.1], DgPaint: ['@hull', '#eaa02a', 0.6, 0, 300, 1.12], DgTeal: ['@hull', '#4fa69e', 0.6, 0, 300, 1.12], DgTin: ['rusty_corrugated_iron', '#ffd8b0', 0.8, 0, 110, 1.5],
  MhSilver: ['metal_plate_02', '#dfe6fa', 0.2, 0.8, 130, 1.4], MhBlack: ['@soft', '#23252f', 0.22, 0.15, 260], MhMarble: ['snow_02', '#4a4e64', 0.3, 0.1, 260], MhWhite: ['@soft', '#f2f4ff', 0.35, 0, 260, 1.08], MhVelvet: ['@soft', '#3a4cc8', 0.95, 0, 120, 1.1], MhGold: ['metal_plate_02', '#ffd080', 0.3, 0.75, 120, 1.25], MhRock: ['rock_face_03', '#8c96b8', 0.95, 0, 170, 1.15], MhRockDark: ['rock_face_03', '#646c8c', 0.95, 0, 170], MhLeaf: ['leafy_grass', '#58b494', 1, 0, 110, 1.2],
  MgPaint: ['@hull', '#ffffff', 0.42, 0, 300, 1.12], MgRed: ['@hull', '#e23c46', 0.42, 0, 300, 1.12], MgBlue: ['@hull', '#3478e0', 0.42, 0, 300, 1.12], MgSilver: ['metal_plate_02', '#e8ecf8', 0.28, 0.7, 130, 1.35], MgSteel: ['@hull', '#a0a8ba', 0.42, 0.25, 300], MgDark: ['@hull', '#3c3e4c', 0.5, 0.15, 300], MgYellow: ['@hull', '#ffc434', 0.5, 0, 300, 1.12], MgCopper: ['metal_plate_02', '#ff9a50', 0.34, 0.7, 110, 1.25], MgRust: ['rusty_metal_02', '#e89a70', 0.8, 0.05, 130, 1.2], MgTin: ['rusty_corrugated_iron', '#ffd8b8', 0.8, 0, 110, 1.5], MgTeal: ['@hull', '#42aaa6', 0.5, 0, 300, 1.12], MgCream: ['@hull', '#ffeecc', 0.55, 0, 300, 1.1], MgRubber: ['@soft', '#4a4a54', 0.9, 0, 120], MgConc: ['snow_02', '#a49ca4', 0.9, 0, 150], MgRock: ['rock_face_03', '#c4a09c', 0.95, 0, 170, 1.1], MgRockDark: ['rock_face_03', '#8c7078', 0.95, 0, 170],
  TbRed: ['@soft', '#e2343f', 0.4, 0, 300, 1.12], TbBlue: ['@soft', '#3482e6', 0.4, 0, 300, 1.12], TbYellow: ['@soft', '#ffc832', 0.4, 0, 300, 1.12], TbGreen: ['@soft', '#40b862', 0.4, 0, 300, 1.12], TbPurple: ['@soft', '#824ad0', 0.4, 0, 300, 1.12], TbOrange: ['@soft', '#ff8c38', 0.4, 0, 300, 1.12], TbCream: ['@soft', '#fff0d4', 0.5, 0, 300, 1.08], TbGold: ['metal_plate_02', '#ffc850', 0.32, 0.7, 120, 1.25], TbSteel: ['metal_plate_02', '#dce2f0', 0.3, 0.6, 120, 1.25], TbWood: ['wood_planks', '#ffd09a', 0.75, 0, 110, 1.25], TbWoodDark: ['weathered_planks', '#d09468', 0.8, 0, 90, 1.1], TbFur: ['coast_sand_01', '#c08450', 1, 0, 120, 1.3], TbFurLight: ['coast_sand_01', '#eec698', 1, 0, 120, 1.3],
  HgWall: ['snow_02', '#fffaf8', 0.8, 0, 420, 1.24], HgStone: ['rock_face_03', '#ecdde4', 0.9, 0, 190, 1.4], HgRoof: ['weathered_planks', '#ff74a8', 0.75, 0, 80, 2.5], HgGold: ['metal_plate_02', '#ffcc58', 0.34, 0.7, 120, 1.25], HgWood: ['wood_planks', '#d88474', 0.8, 0, 90, 1.1], HgBark: ['bark_brown_02', '#c8a090', 0.95, 0, 120],
  HgBloomPink: ['@soft', '#f06ca6', 0.7, 0, 300, 1], HgBloomRim: ['@soft', '#d02a68', 0.42, 0, 300, 1.1],
  HgPink: ['snow_02', '#ff9cc8', 1, 0, 110, 1.12], HgRose: ['snow_02', '#ff72ae', 1, 0, 110, 1.12], HgPale: ['snow_02', '#ffd2e6', 1, 0, 110, 1.12], HgLeaf: ['leafy_grass', '#9ae070', 1, 0, 120, 1.35], HgLeafDark: ['leafy_grass', '#6cc46c', 1, 0, 120, 1.15], HgRock: ['rock_face_03', '#f0d8d4', 0.95, 0, 170, 1.35], HgRockDark: ['rock_face_03', '#c4acb0', 0.95, 0, 170, 1.15],
  LbSteel: ['@hull', '#aab2c2', 0.42, 0.25, 300, 1.05], LbDark: ['@hull', '#3c3e4e', 0.45, 0.2, 300], LbGold: ['metal_plate_02', '#ffc83c', 0.3, 0.75, 120, 1.2], LbSilver: ['metal_plate_02', '#e8ecfa', 0.24, 0.75, 120, 1.35], LbCopper: ['metal_plate_02', '#ff9a50', 0.34, 0.7, 110, 1.25],
  AxBlack: ['@hull', '#2c2c40', 0.45, 0.1, 300], AxPlum: ['@hull', '#6a3cb0', 0.45, 0, 300, 1.1], AxSteel: ['@hull', '#a8b0c8', 0.4, 0.25, 300], AxGold: ['metal_plate_02', '#ffc850', 0.32, 0.7, 120, 1.25],
  DgBrass: ['metal_plate_02', '#ffc458', 0.36, 0.72, 110, 1.15], DgWood: ['wood_planks', '#e0a870', 0.85, 0, 90, 1.1], DgWoodDark: ['weathered_planks', '#b88458', 0.9, 0, 90], DgCloth: ['snow_02', '#f4e2ba', 0.95, 0, 170], DgSand: ['coast_sand_01', '#ffd08a', 1, 0, 200, 1.12], DgStone: ['rock_face_03', '#f0b878', 0.95, 0, 170, 1.1], DgStoneDark: ['rock_face_03', '#c08c58', 0.95, 0, 170],
});
