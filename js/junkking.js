// The Junk King, the King of Scrap (tools/blender/scrapking.py), brought to life. On top of Render3D, after rustbeard.js (it shares
// its smoke, sparks and flame cards). buildScrapKing makes the parts the fight's own drawing expects (placeBoss, placeHands and
// epicShow in render3d.js move his hands, mortars, crown and beam); scrapKing runs every frame after placeBoss: his face, wipers,
// jaw, spanners, the violet fire in his chest, his cape, and what falls off him. He's made of parts: they fly together for his
// entrance, his bonnet comes off as phase 2 starts, his door and tyre as phase 3 does, and beaten he falls apart, leaving an
// empty throne.
Object.assign(Render3D, {
  // ---------- setting him up (once per match) ----------
  buildScrapKing(B, src) {
    const d = B.def, W2 = d.w, depth = 2 * d.h + 22, g = new THREE.Group(), all = src.getObjectByName('ScrapKing') || src, get = n => src.getObjectByName(n);
    this.root.add(g);
    const P = { g, depth, v3: true, v5: true, torsoMat: mat3('#7a48c0'), colors: ['#7a48c0', '#8d3fb4'], mouthColor: '#ffcc33', heatMat: null, coreMat: mat3('#b46cff'), eyeMat: this.glow(d.color),
      mouthMat: this.hoardMat(), eyes: [], shoulderX: 126, shoulderY: 158, shoulderZ: 44, starY: 272, stars: [], drones: [], muzzles: [], guns: [] };
    const R = P.jk = { paints: [], lamps: [], U: { uT: { value: 0 }, uHeat: { value: 0 }, uShow: { value: 0 } }, t: null, heat: 0.05, roar: 0, joy: 0, ouch: 0, hp: B.hp, phase: 1, lives: null, lit: false, nod: 0, tip: 0, drops: [], junk: [], pose: null, die: 0, v: new THREE.Vector3(), q: new THREE.Quaternion() };
    const take = n => { const o = get(n).clone(true); o.position.multiplyScalar(100); o.scale.multiplyScalar(100); g.add(o); return o; };
    R.throne = take('Part_Throne'); R.body = take('Part_Body'); P.core = take('Part_Core'); P.head = take('Part_Head'); P.crown = P.head.getObjectByName('Part_Crown'); P.beamAt = P.head.getObjectByName('Fx_jkbeam');
    for (const o of [R.throne, R.body, P.core, P.head]) this.scrapDress(o, R, P);
    // his arms and hands: one of each in the file, the hand mirrored for his left (placeHands)
    P.hands = B.legs.map(l => {
      const upper = take('Part_ArmUpper'), fore = take('Part_ArmFore'), hand = take('Part_Hand'); upper.userData.unit = fore.userData.unit = 100;
      for (const o of [upper, fore, hand]) this.scrapDress(o, R, P);
      let handMat = null, ringMat = null; hand.traverse(o => { if (o.isMesh) { if (o.material.name === 'Hand') handMat = o.material; if (o.material.name === 'Ring') ringMat = o.material; } }); handMat.emissive.set('#ffffff'); handMat.emissiveIntensity = 0; ringMat.emissive.set('#ffd700'); ringMat.emissiveIntensity = 0;
      const elbow = new THREE.Group(), ball = new THREE.Mesh(new THREE.SphereGeometry(23, 20, 14), mat3('#4a4552', { metalness: 0.4, roughness: 0.45 })), cap = new THREE.Mesh(new THREE.TorusGeometry(22, 3.4, 8, 26), mat3('#d9a441', { metalness: 0.62, roughness: 0.3, envMap: this.metalEnv(), envMapIntensity: 1.2, emissive: '#d9a441', emissiveIntensity: 0.14 })); ball.castShadow = true; elbow.add(ball, cap); g.add(elbow);
      return { l, side: l.k ? 1 : -1, upper, fore, elbow, hand, handMat, ringMat, flipX: hand.scale.x };
    });
    // the mortars in the baled cars at both ends of his hoard
    const dark = mat3('#2b2830', { metalness: 0.5, roughness: 0.4 });
    for (const s of [-1, 1]) { const gun = new THREE.Group(); gun.position.set(s * (W2 - 16), 26, depth + 4); g.add(gun); for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3, bar = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 32, 12), dark); bar.rotation.x = Math.PI / 2; bar.position.set(Math.cos(a) * 7, Math.sin(a) * 7, 0); gun.add(bar); } const mz = mat3('#141018', { emissive: d.color, emissiveIntensity: 0 }), rim = new THREE.Mesh(new THREE.TorusGeometry(10, 3, 8, 20), mz); rim.position.z = 16; gun.add(rim); P.muzzles.push(mz); P.guns.push(gun); }
    for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(7), this.glow('#ffe066')); g.add(s); P.stars.push(s); }
    // what the game moves
    const at = o => o && { o, x: o.position.x, y: o.position.y, z: o.position.z, r: o.rotation.clone() }, list = (n, c) => Array.from({ length: c }, (_, k) => P.head.getObjectByName(n + k)).filter(Boolean);
    Object.assign(R, { head: at(P.head), crown: at(P.crown), brows: list('Part_Brow_', 2).map(at), jaw: at(P.head.getObjectByName('Part_Jaw')), bars: at(P.head.getObjectByName('Part_Bars')), strands: list('Part_Strand_', 7).map(o => ({ o, z: 0, zv: 0, x: 0, xv: 0 })), gear: R.throne.getObjectByName('Part_Gear') });
    for (const [n, ph] of [['Part_Drop_2_0', 2], ['Part_Drop_3_0', 3], ['Part_Drop_3_1', 3]]) { const o = R.body.getObjectByName(n); if (o) R.drops.push({ ...at(o), ph, k: R.drops.length, off: false }); }
    this.scrapFire(R, P); this.scrapCape(R, g); this.scrapGold(R, P, g);
    this.bossParts = P;
  },
  // Each piece's own materials: car paint gone to rust in patches (the photo rust, pinned to the piece), metal that catches the
  // sky, and the ones that burn.
  scrapDress(node, R, P) {
    const mats = {}, s = this.surface('rusty_metal_02'), inv = { value: new THREE.Matrix4() }, rot = { value: new THREE.Matrix4() }, sync = () => { inv.value.copy(node.matrixWorld).invert(); rot.value.extractRotation(node.matrixWorld); };
    // [how much of it has rusted, how bright the bare rust is, its paint]
    const PAINT = { JkPaint: [0.2, 1, '#7a48c0'], Hand: [0.16, 1, '#7a48c0'], JkRed: [0.28, 1, '#b8362e'], JkTeal: [0.3, 1, '#2f9a93'], JkYellow: [0.26, 1, '#dca02a'], JkIron: [0.4, 0.85, '#7d7686'], JkDark: [0.12, 0.6, '#47424f'], JkRust: [0.9, 0.95, '#8a4a2a'], JkWhite: [0.16, 1, '#e6e0d2'] };
    const METAL = { JkChrome: ['#c9cfda', 0.24], JkBrass: ['#d9a441', 0.3], JkGold: ['#f6c445', 0.26], Ring: ['#b08d2a', 0.28] };
    node.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name.split('.')[0]; o.castShadow = /^(JkPaint|JkTeal|JkYellow|JkRust|JkIron|JkRubber|JkGold|Hand)$/.test(n) && !/^Part_(Strand|Bars|Brow)/.test(o.parent.name); // (his bulk, not every bolt: phones draw the shadows too)
      if (n === 'JkFace') { this.rustFaceScreen(R, o, 212); return; }
      if (n === 'Mouth') { this.planarUV(o); o.material = P.mouthMat; o.castShadow = false; return; }
      if (n === 'JkCore') { o.material = this.heartMat(R); o.castShadow = false; return; }
      if (mats[n]) { o.material = mats[n]; if (PAINT[n]) o.onBeforeRender = sync; return; }
      const m = mats[n] = o.material = o.material.clone(); m.userData = {}; m.name = n;
      if (/^Jk(Glow|Lamp|Ruby)$/.test(n)) { R.lamps.push({ m, e: { JkGlow: 2.2, JkLamp: 1.3, JkRuby: 0.9 }[n], n }); o.castShadow = false; return; }
      if (METAL[n]) { m.color.set(METAL[n][0]); m.metalness = 0.62; m.roughness = METAL[n][1]; m.envMap = this.metalEnv(); m.envMapIntensity = 1.2; m.emissive.copy(m.color); m.emissiveIntensity = 0.14; return; }
      if (n === 'JkRubber') { m.color.set('#2e2b35'); m.roughness = 0.8; return; }
      if (!PAINT[n]) return;
      const [rust, gain, tint] = PAINT[n]; m.color.set(tint); m.metalness = 0.12; m.roughness = n === 'JkDark' ? 0.6 : 0.5; m.envMap = this.metalEnv(); m.envMapIntensity = 0.45; if (n === 'JkPaint') R.paints.push(m);
      o.onBeforeRender = sync;
      m.onBeforeCompile = sh => {
        this.triplanarLocal(sh, s.map, s.normalMap, 0.62, inv, rot, gain); sh.uniforms.uRust = { value: rust };
        const a = 'diffuseColor.rgb *= triGain * (', b = 'texture2D(triMap, triUZ) * triB.z).rgb;';
        sh.fragmentShader = 'uniform float uRust;\n' + sh.fragmentShader.replace(a, 'vec3 rT = triGain * (').replace(b, b + `
          float rL = dot(rT, vec3(0.333)), th = 0.56 - 0.48 * uRust; vec3 rB = (texture2D(triMap, triUX * 0.31 + 0.37) * triB.x + texture2D(triMap, triUY * 0.31 + 0.37) * triB.y + texture2D(triMap, triUZ * 0.31 + 0.37) * triB.z).rgb; // where it has gone: big patches, frayed by the fine grain
          float wear = rB.r - rB.b + (rT.r - rT.b - 0.33) * 0.4, gone = smoothstep(th, th + 0.05, wear);
          vec3 paint = diffuseColor.rgb * (0.7 + 0.55 * rL); diffuseColor.rgb = mix(paint * (1.0 - 0.5 * smoothstep(th - 0.07, th, wear)), rT * vec3(0.74, 0.46, 0.34), gone);`);
      };
      m.customProgramCacheKey = () => 'jkpaint'; m.needsUpdate = true;
    });
  },
  // A flat front-on layout for a mesh: 0..1 across it and up it.
  planarUV(mesh) {
    const pos = mesh.geometry.attributes.position, v = new THREE.Vector3(), P = [], uv = new Float32Array(pos.count * 2); let x0 = 99, x1 = -99, y0 = 99, y1 = -99; mesh.updateMatrix();
    for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrix); P.push(v.x, v.y); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    for (let k = 0; k < pos.count; k++) { uv[k * 2] = (P[k * 2] - x0) / (x1 - x0); uv[k * 2 + 1] = (P[k * 2 + 1] - y0) / (y1 - y0); }
    mesh.geometry = mesh.geometry.clone(); mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); mesh.userData.ownGeo = true;
  },
  // His hoard's front, his goal: heaped coins lit from within (placeBoss colours it and makes it pulse).
  // His gold: coins that burst out of the hoard as he's hit. Those that land by his wall stay lying there; the ones out on the field
  // are gone after a moment. The hoard itself sinks as his health does.
  scrapGold(R, P, g) {
    const N = 170, geo = new THREE.CylinderGeometry(7.4, 7.4, 2.2, 18), o = new THREE.InstancedMesh(geo, mat3('#ffc83c', { metalness: 0.7, roughness: 0.26, envMap: this.metalEnv(), envMapIntensity: 1.25, emissive: '#a86400', emissiveIntensity: 0.35 }), N); o.castShadow = true; o.frustumCulled = false; this.root.add(o);
    const M0 = new THREE.Matrix4().makeScale(0, 0, 0); for (let k = 0; k < N; k++) o.setMatrixAt(k, M0); let hoard = null; g.traverse(n => { if (n.isMesh && n.material === P.mouthMat) hoard = n; });
    R.gold = { o, next: 0, hoard: hoard && { o: hoard, y: hoard.position.y, s: hoard.scale.y, k: 1 }, m: new THREE.Matrix4(), e: new THREE.Euler(), q: new THREE.Quaternion(), s: new THREE.Vector3(), list: Array.from({ length: N }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: [0, 0, 0], w: [0, 0], n: 0, t: 0, still: false })) };
  },
  goldBurst(R, B, P, n, wild = 1) {
    const D = R.gold, z = ARENA.T - 22 - ARENA.CY + P.depth; for (let k = 0; k < n; k++) { const q = D.list[D.next]; D.next = (D.next + 1) % D.list.length; const side = Math.random() < 0.5 ? -1 : 1;
      Object.assign(q, { on: true, n: 0, t: 0, still: false, r: [Math.random() * 6, Math.random() * 6, 0], w: [(Math.random() - 0.5) * 26, (Math.random() - 0.5) * 14] }); q.p.set(B.x - ARENA.CX + (Math.random() - 0.5) * 190, 26 + Math.random() * 14, z + 4); q.v.set(side * (30 + Math.random() * 190) * wild, (170 + Math.random() * 260) * Math.sqrt(wild), 14 + Math.pow(Math.random(), 2.2) * (B.hp > 0 ? 120 : 260)); }
  },
  goldFly(R, B, dt, share) {
    const D = R.gold, wall = ARENA.T - ARENA.CY; let any = false; const h = D.hoard; if (h) { h.k += (0.5 + 0.5 * share - h.k) * Math.min(1, dt * 3); h.o.scale.y = h.s * h.k; h.o.position.y = h.y - h.s * (1 - h.k); }
    D.list.forEach((q, k) => {
      if (!q.on || q.still || dt <= 0) return; any = true; q.t += dt; let s = 1;
      if (q.n < 4) { q.v.y -= 780 * dt; q.p.addScaledVector(q.v, dt); q.r[0] += q.w[0] * dt; q.r[1] += q.w[1] * dt; q.p.x = clamp(q.p.x, -ARENA.S / 2 + 125, ARENA.S / 2 - 125); if (q.p.y < 2 && q.v.y < 0) { q.p.y = 2; q.v.y *= -0.42; q.v.x *= 0.66; q.v.z *= 0.6; q.w[0] *= 0.6; if (++q.n >= 4) { q.r[0] = 0.1 * Math.sin(k); q.rest = q.t; } } }
      else if (q.p.z < wall + 62) q.still = true; else { s = 1 - clamp((q.t - q.rest - (B.hp > 0 ? 0.1 : 0.9)) / 0.35, 0, 1); if (s <= 0) q.on = false; }
      D.m.compose(q.p, D.q.setFromEuler(D.e.set(q.r[0], q.r[1], 0)), D.s.set(s, s, s)); D.o.setMatrixAt(k, D.m);
    });
    if (any) D.o.instanceMatrix.needsUpdate = true;
  },
  hoardMat() {
    if (!this.coinTex) {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const g = c.getContext('2d'), rnd = this.seeded(77); const bg = g.createLinearGradient(0, 0, 0, 160); bg.addColorStop(0, '#8a5a10'); bg.addColorStop(1, '#4a2a06'); g.fillStyle = bg; g.fillRect(0, 0, 1024, 160);
      for (let k = 0; k < 520; k++) {
        const x = rnd() * 1024, y = (k / 520) * 190 - 14, r = 13 + rnd() * 9, sq = 0.35 + rnd() * 0.6, a = (rnd() - 0.5) * 1.4, l = 0.62 + rnd() * 0.38; g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = `rgb(${70 * l},${38 * l},${6 * l})`; g.beginPath(); g.ellipse(0, 4, r, r * sq, 0, 0, 7); g.fill(); g.fillStyle = `rgb(${255 * l},${196 * l},${58 * l})`; g.beginPath(); g.ellipse(0, 0, r, r * sq, 0, 0, 7); g.fill(); g.strokeStyle = `rgba(120,70,10,.75)`; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, r * 0.72, r * sq * 0.72, 0, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,246,190,.8)'; g.beginPath(); g.ellipse(0, 0, r * 0.95, r * sq * 0.95, 0, 3.4, 5.2); g.stroke(); g.restore();
      }
      const t = new THREE.CanvasTexture(c); t.anisotropy = 4; this.sharedMaps.add(t); this.coinTex = t;
    }
    return new THREE.MeshStandardMaterial({ map: this.coinTex, emissiveMap: this.coinTex, color: '#ffcc33', emissive: '#ffcc33', emissiveIntensity: 1, roughness: 0.5, metalness: 0.1 });
  },
  heartMat(R) { // the fire he runs on: a violet star, white in the middle, boiling harder as he rages
    return new THREE.ShaderMaterial({ uniforms: R.U, vertexShader: 'varying vec3 vO, vN; void main() { vO = normalize(normal); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uT, uHeat; varying vec3 vO, vN;\n' + this.SUN_NOISE + `void main() { vec3 o = normalize(vO) * 2.6; float n = fbm(o + vec3(fbm(o + uT * 0.35), fbm(o + 4.0 - uT * 0.3), 0.0) * 1.8 - vec3(0.0, uT * 0.5, 0.0)), f = clamp(normalize(vN).z, 0.0, 1.0);
        float h = clamp((n - 0.46 + 0.13 * min(uHeat, 1.2)) * 1.8 + f * f * 0.22 * uHeat, 0.0, 1.1) * smoothstep(0.02, 0.3, uHeat); vec3 c = mix(vec3(0.07, 0.02, 0.12), vec3(0.42, 0.08, 0.85), smoothstep(0.03, 0.35, h)); c = mix(c, vec3(0.86, 0.42, 1.0), smoothstep(0.3, 0.66, h)); c = mix(c, vec3(1.0, 0.8, 1.0), smoothstep(0.72, 1.15, h)); gl_FragColor = vec4(c, 1.0); }` });
  },
  // Violet flames on his crown's stacks and the organ of exhausts behind him; his smoke and sparks (rustPuff, rustSparks).
  scrapFire(R, P) {
    const frag = `uniform float uK, uS; varying vec2 vP; uniform float uT; void main() {
      float y = vP.y * 0.5 + 0.5, x = vP.x + 0.16 * sin(uT * 3.1 + uS * 7.0 + y * 3.0) * y, n = fbm(vec3(x * 2.6 + uS * 9.0, y * 2.3 - uT * 1.9, uT * 0.45 + uS * 3.0));
      float b = (1.0 - y * (1.75 - 0.75 * uK)) - abs(x) * (1.35 + 1.5 * y) + (n - 0.5) * (0.7 + 1.3 * y), f = smoothstep(0.02, 0.42, b) * smoothstep(0.0, 0.1, y);
      vec3 c = mix(vec3(0.36, 0.05, 0.8), vec3(0.82, 0.3, 1.0), smoothstep(0.1, 0.45, f * (0.55 + b * 0.7))); c = mix(c, vec3(1.0, 0.92, 1.0), smoothstep(0.42, 0.95, b)); gl_FragColor = vec4(c, f * min(1.0, uK * 1.6)); }`;
    R.flames = []; const card = (host, r, k, seed) => { const c = this.sunCard('FxKingFlame', frag, { uK: { value: 0 }, uS: { value: seed } }, 3); host.add(c); R.flames.push({ c, U: c.material.uniforms, r, k }); };
    P.crown.traverse(o => { const m = /^Fx_jkcrown_(\d)/.exec(o.name); if (m) card(o, 0.11, 0.5, +m[1] * 0.37); }); R.throne.traverse(o => { const m = /^Fx_jkpipe_(\d)/.exec(o.name); if (m) card(o, 0.17, 0.25 + 0.3 * (+m[1] % 2), +m[1] * 0.23); });
    R.stacks = []; P.crown.traverse(o => { if (/^Fx_jkcrown/.test(o.name)) R.stacks.push(o); });
    R.halo = this.halo('#a04cff', 1); R.halo.position.z = 0.3; P.core.add(R.halo); R.glow = P.core;
    R.puffs = Array.from({ length: 30 }, () => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap(), color: '#6a625c', transparent: true, depthWrite: false, opacity: 0 })); q.visible = false; this.root.add(q); return { s: q, life: 0, max: 1, v: new THREE.Vector3(), size: 1, a: 1 }; }); R.puffT = 0;
    const N = 48, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-9999), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    R.pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dotMap(), size: 7, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.02 })); R.pts.frustumCulled = false; this.root.add(R.pts); R.sparks = Array.from({ length: N }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3() })); R.sparkDue = 0; R.violet = true;
  },
  // His cape: patches of whatever cloth he found, sewn together, thrown over the back of his throne and hanging down behind it,
  // heavy, lifting in the storm.
  scrapCape(R, g) {
    const U = R.C = { uT: R.U.uT, uWind: { value: 0.5 }, uGone: { value: 0 } }, tex = this.capeMap();
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.22 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `uniform float uT, uWind;
        vec3 capeAt(vec2 q) { float u = q.x * 2.0 - 1.0, v = 1.0 - q.y, a = abs(u); // it runs along the throne's back, higher in the middle, and spreads as it falls
          float x = u * (196.0 + 62.0 * pow(v, 0.8)), top = 206.0 - 34.0 * a * a, y = top - v * (top - 8.0), hang = 0.25 + 0.75 * v;
          float fold = sin(u * 15.0 + 0.7 * sin(v * 3.0)) * (4.0 + 8.0 * v) + sin(u * 31.0 + v * 2.0) * 2.6 * v, gust = uWind * v * (7.0 * sin(uT * 1.7 + u * 3.0 - v * 2.4) + 4.0 * sin(uT * 3.4 - u * 6.0 - v * 4.0));
          return vec3(x + uWind * 5.0 * v * sin(uT * 1.3 + v * 2.0) * u, y + abs(gust) * 0.5 * a, -92.0 + 22.0 * a * a * a + fold * hang + gust + 150.0 * smoothstep(0.62, 1.0, a) * pow(v, 0.8)); }
        ` + sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 cP = capeAt(uv); vec3 objectNormal = normalize(cross(capeAt(uv + vec2(0.006, 0.0)) - cP, capeAt(uv + vec2(0.0, 0.01)) - cP));').replace('#include <begin_vertex>', 'vec3 transformed = cP;');
    };
    m.customProgramCacheKey = () => 'jkcape'; const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 60, 16), m); o.frustumCulled = false; g.add(o); R.cape = o;
  },
  capeMap() {
    if (this.kingCape) return this.kingCape; const W = 1024, H = 384, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), rnd = this.seeded(303), N = 9, M = 3;
    const cloth = [['#5a2a96', 0], ['#8f1f3c', 1], ['#3d2a78', 2], ['#a87322', 3], ['#6b2f8a', 0], ['#31506e', 4], ['#7a1b33', 0], ['#5b4a2c', 1], ['#4b2388', 5]];
    const X = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: M + 1 }, () => i === 0 ? -20 : i === N ? W + 20 : i * W / N + (rnd() - 0.5) * 46)), Y = Array.from({ length: N + 1 }, () => Array.from({ length: M + 1 }, (_, j) => j === 0 ? -20 : j === M ? H + 20 : j * H / M + (rnd() - 0.5) * 40));
    const seams = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const pts = [[X[i][j], Y[i][j]], [X[i + 1][j], Y[i + 1][j]], [X[i + 1][j + 1], Y[i + 1][j + 1]], [X[i][j + 1], Y[i][j + 1]]], [col, kind] = cloth[(i * 4 + j * 7 + ((i * j) % 3)) % 9]; g.save(); g.beginPath(); pts.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.clip(); g.fillStyle = col; g.fillRect(0, 0, W, H);
      const [bx, by] = pts[0]; g.globalAlpha = 0.35;
      if (kind === 1) for (let k = 0; k < 14; k++) { g.fillStyle = '#f0c060'; g.fillRect(bx - 30 + k * 26, by - 30, 6, H); g.fillStyle = '#1c0a14'; g.fillRect(bx - 40, by - 30 + k * 26, W, 6); } // plaid
      if (kind === 2) for (let k = 0; k < 12; k++) for (let q = 0; q < 12; q++) { g.fillStyle = '#e8d8ff'; g.beginPath(); g.arc(bx + k * 26 + (q % 2) * 13, by + q * 22, 4, 0, 7); g.fill(); } // dots
      if (kind === 3) for (let k = 0; k < 12; k++) { g.fillStyle = '#2c1a08'; g.beginPath(); g.moveTo(bx - 40 + k * 44, by - 40); g.lineTo(bx - 18 + k * 44, by - 40); g.lineTo(bx - 90 + k * 44, by + 220); g.lineTo(bx - 112 + k * 44, by + 220); g.fill(); } // a hazard tarp
      if (kind === 4) for (let k = 0; k < 90; k++) { g.fillStyle = k % 2 ? '#8fb0cc' : '#16283a'; g.fillRect(bx - 40 + k * 4, by - 40, 1.5, H); } // denim
      if (kind === 5) { g.fillStyle = '#f2c14a'; g.translate((pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2); g.globalAlpha = 0.9; g.beginPath(); for (const [k, [x, y]] of [[-32, 20], [32, 20], [38, -18], [18, 2], [0, -28], [-18, 2], [-38, -18]].entries()) g[k ? 'lineTo' : 'moveTo'](x, y); g.fill(); } // his crown
      g.restore(); seams.push(pts);
    }
    for (let k = 0; k < 500; k++) { const x = rnd() * W, y = rnd() * H, r = 8 + rnd() * 40, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${rnd() < 0.6 ? '14,6,16' : '230,200,170'},${0.05 + rnd() * 0.07})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    for (const pts of seams) { g.strokeStyle = 'rgba(12,5,14,.75)'; g.lineWidth = 5; g.beginPath(); pts.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.stroke(); g.strokeStyle = '#e6d3a4'; g.lineWidth = 3; g.setLineDash([10, 9]); g.stroke(); g.setLineDash([]); }
    const hem = g.createLinearGradient(0, H - 40, 0, H); hem.addColorStop(0, '#a8761c'); hem.addColorStop(0.5, '#ffd978'); hem.addColorStop(1, '#8a5a10'); g.fillStyle = hem; g.fillRect(0, H - 34, W, 16); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 14) g.lineTo(x, H - (Math.round(x / 14) % 2 ? 3 : 17)); g.lineTo(W, H); g.fill(); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#f0c050'; for (let x = 7; x < W; x += 28) g.fillRect(x, H - 18, 14, 14);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; this.sharedMaps.add(t); return (this.kingCape = t);
  },

  // ---------- his moods ----------
  kingMood(m, B, R) {
    if (B.hp <= 0) return 'out';
    if (!R.lit) return 'asleep';
    if (R.roar > 0) return 'roar';
    if (R.ouch > 0.25) return 'ouch';
    if (B.daze > 0) return 'dizzy';
    const mv = B.move, k = mv && mv.key;
    if (k === 'beam') return 'beam';
    if (R.joy > 0) return 'joy';
    if (k === 'hurl') return B.legs.some(l => l.reach && l.reach.st === 'hold') ? 'got' : 'grab';
    if (k === 'smash' || k === 'double' || k === 'clap') return 'smash';
    if (mv && mv.t < mv.def.warn) return 'focus';
    if (B.hp <= B.maxHp * 0.15) return 'worry';
    return B.phase >= 3 ? 'fury' : B.phase === 2 ? 'rage' : 'calm';
  },
  // eye [upper lid down, slant (+: scowling), lower lid up, pupil], mouth [half width, open, curve (+: a grin)], brow [height, slant],
  // heat added to the fire in his chest.
  KING_MOODS: {
    calm: { eye: [0.32, 0.25, 0.08, 1], mouth: [46, 0.04, 0.5], brow: [0, 0.12], heat: 0 },
    rage: { eye: [0.3, 0.5, 0.14, 0.8], mouth: [54, 0.4, -0.5], brow: [-0.02, 0.3], heat: 0.05 },
    fury: { eye: [0.22, 0.62, 0.1, 0.55], mouth: [62, 0.75, -0.6], brow: [-0.025, 0.42], heat: 0.15 },
    focus: { eye: [0.42, 0.32, 0.32, 0.7], mouth: [30, 0.03, -0.3], brow: [-0.02, 0.24], heat: 0.2 },
    smash: { eye: [0.2, 0.55, 0.3, 0.7], mouth: [58, 0.85, -0.25], brow: [-0.01, 0.38], heat: 0.3 },
    grab: { eye: [0.05, -0.05, 0.2, 1.15], mouth: [40, 0.5, 0.7], brow: [0.05, 0], heat: 0.1 },
    got: { eye: [0.3, 0.4, 0.45, 0.9], mouth: [60, 0.35, 1], brow: [0.01, 0.2], heat: 0.3 },
    beam: { eye: [0, 0.35, 0, 0], mouth: [60, 0.6, -0.4], brow: [0.02, 0.36], heat: 0.6 },
    joy: { eye: [0.1, 0.1, 0.6, 1], mouth: [66, 0.95, 0.9], brow: [0.05, 0.04], heat: 0.3 },
    ouch: { eye: [0, 0, 0, 0.4], mouth: [44, 0.75, -0.8], brow: [0.07, -0.24], heat: -0.25 },
    dizzy: { eye: [0.2, 0, 0.1, 0], mouth: [42, 0.25, 0], brow: [0.02, -0.1], heat: -0.3 },
    worry: { eye: [0.1, -0.35, 0.1, 0.6], mouth: [44, 0.22, -0.7], brow: [0.04, -0.26], heat: -0.15 },
    roar: { eye: [0.05, 0.5, 0, 0.5], mouth: [64, 1.2, -0.1], brow: [0.02, 0.4], heat: 1 },
    asleep: { eye: [0.97, 0, 0, 1], mouth: [30, 0, 0], brow: [-0.03, 0], heat: -1 },
    out: { eye: [0.5, -0.3, 0.2, 0], mouth: [34, 0, -0.6], brow: [0.02, -0.26], heat: -2 },
  },

  // ---------- every frame ----------
  scrapKing(m, B, P) {
    const R = P.jk, U = R.U, t = m.time + Math.min(m.cineT || 0, EPIC.rise) + B.introT + (m.winner ? m.victoryT : 0), real = 1 / 60, dt = R.t == null ? 0 : clamp(t - R.t, 0, 0.05), ease = k => 1 - Math.exp(-dt * k), out = B.hp <= 0; R.t = t; U.uT.value = t;
    // what just happened
    const lives = m.players.reduce((a, p) => a + (p.lives || 0), 0); if (R.lives != null && lives < R.lives && !out && m.countdown <= 0) R.joy = 1.3; R.lives = lives;
    if (B.hp < R.hp) { this.goldBurst(R, B, P, out ? 70 : 18 + 6 * (R.hp - B.hp), out ? 1.5 : 1); R.ouch = 1; R.jolt = 1; for (let k = 0; k < 4; k++) this.rustPuff(R, pick(R.stacks), '#4a4250', 20, 60); } R.hp = B.hp;
    if (!R.lit && !out && (B.introT > 1.35 || (!m.cine && m.countdown <= 0))) { R.lit = true; R.roar = 1.6; if (B.introT > 0) for (const o of R.stacks) for (let k = 0; k < 2; k++) this.rustPuff(R, o, '#3a3040', 24, 90); }
    this.goldFly(R, B, dt, Math.max(0, B.hp) / B.maxHp);
    if (B.phase > R.phase) { R.phase = B.phase; R.roar = 1.8; this.goldBurst(R, B, P, 45, 1.35); for (const q of R.drops) if (q.ph <= R.phase && !q.off) this.scrapOff(R, q.o, q.k); if (R.phase > 1 && !R.shaved) { R.shaved = true; R.strands.forEach((q, k) => this.scrapOff(R, q.o, 0, [(k % 2 ? 1 : -1) * (120 + 45 * k), 200 + 30 * k, 190 + 20 * k], false, true)); } } // (his beard of spanners goes with the bonnet: nothing in front of the fire)
    for (const k of ['roar', 'joy', 'ouch']) R[k] = Math.max(0, R[k] - dt); R.jolt = Math.max(0, (R.jolt || 0) - dt * 1.7);
    const mood = this.kingMood(m, B, R), M = this.KING_MOODS[mood], still = out ? 0 : 1, mv = B.move;
    const base = [0.45, 0.8, 1.05][Math.min(2, R.phase - 1)], want = out ? (B.dieT < 1.9 ? 1.5 + 0.4 * Math.sin(t * 40) : 0) : !R.lit ? 0 : Math.max(0.15, base + M.heat + 0.05 * Math.sin(t * 2.4)); R.heat += (want - R.heat) * ease(want > R.heat ? 7 : 3); const H = R.heat; U.uHeat.value = H;
    // ---- posture: his face
    if (!R.pose) R.pose = JSON.parse(JSON.stringify(M)); const Q = R.pose, e = ease(mood === 'ouch' || mood === 'roar' ? 22 : 12); for (const k of ['eye', 'mouth', 'brow']) Q[k].forEach((_, i) => { Q[k][i] += (M[k][i] - Q[k][i]) * e; });
    const laugh = mood === 'joy' ? Math.abs(Math.sin(t * 13)) : 0; let open = Q.mouth[1]; if (mood === 'joy') open *= 0.45 + 0.55 * laugh; if (mood === 'roar') open *= 0.92 + 0.08 * Math.sin(t * 40);
    const hd = P.head, nod = { calm: 0.02 * Math.sin(t * 1.3), rage: 0.04 + 0.03 * Math.sin(t * 2.4), fury: 0.05 + 0.04 * Math.sin(t * 4), focus: 0.1, smash: 0.08, grab: 0.06, got: -0.1, beam: 0.12, joy: -0.1 - 0.1 * laugh, ouch: -0.2 * R.jolt, dizzy: 0.04 + 0.05 * Math.sin(t * 2.5), worry: 0.06, roar: -0.2 + 0.03 * Math.sin(t * 9), asleep: 0.28, out: 0.3 }[mood], tip = { dizzy: 0.15 * Math.sin(t * 4.4), joy: 0.05 * Math.sin(t * 6.5), worry: 0.03 * Math.sin(t * 9), got: 0.07, fury: 0.02 * Math.sin(t * 31) }[mood] || 0;
    R.nod += (nod - R.nod) * ease(mood === 'joy' ? 24 : 12); R.tip += (tip - R.tip) * ease(12); const jolt = R.jolt > 0 && !out ? Math.sin(t * 50) * 0.08 * R.jolt : 0;
    const cine = m.cine > 0 || (m.countdown > 0 && B.introT < 1.45), yaw = R.lit ? hd.rotation.y : 0;
    if (!R.headOff) { hd.rotation.set(-0.13 + R.nod, yaw, R.tip + jolt); hd.position.set(R.head.x, R.head.y + (mood === 'roar' ? 3 : 0) + 1.2 * still * Math.sin(t * 1.6), R.head.z); }
    const heave = mood === 'joy' ? 0.018 * laugh : mood === 'roar' ? 0.03 : 0.007 * Math.max(0, Math.sin(t * 1.6)) * still; R.body.scale.set(100 * (1 + heave * 0.6), 100 * (1 + heave), 100 * (1 + heave));
    R.brows.forEach((b, k) => { const s = k ? 1 : -1; b.o.position.y = b.y + Q.brow[0]; b.o.rotation.z = s * Q.brow[1] + (mood === 'dizzy' ? 0.55 * Math.sin(t * 7) : mood === 'ouch' ? 0.2 * Math.sin(t * 38) * R.jolt : mood === 'fury' ? 0.025 * Math.sin(t * 33 + k) : 0); }); // (dazed, his wipers sweep to and fro)
    R.jaw.o.position.y = R.jaw.y - 0.11 * Math.max(0, open - 0.05); R.jaw.o.rotation.x = 0.16 * Math.max(0, open); R.bars.o.rotation.z = 0.05 * Q.mouth[2] * Math.sin(t * 1.4) + (mood === 'roar' || laugh ? 0.03 * Math.sin(t * 26) : 0) + jolt; R.bars.o.position.y = R.bars.y + 0.012 * open;
    if (R.turn == null) R.turn = yaw; const spin = dt > 0 ? clamp((yaw - R.turn) / dt, -4, 4) : 0; R.turn = yaw;
    if (!R.shaved) R.strands.forEach((q, k) => { for (let r = dt; r > 1e-5; r -= 0.012) { const h = Math.min(0.012, r); q.zv = (q.zv + (-q.z * 80 - spin * 7 + (laugh ? 16 * Math.cos(t * 13 + k) : 0) + jolt * 260) * h) * Math.max(0, 1 - 2.6 * h); q.z += q.zv * h; q.xv = (q.xv + (-q.x * 85 - (R.roar > 0 ? 18 + 14 * Math.sin(t * 21 + k * 2) : 0) - R.jolt * 16) * h) * Math.max(0, 1 - 3.4 * h); q.x += q.xv * h; } q.z = clamp(q.z, -0.4, 0.4); q.x = clamp(q.x, -0.45, 0.02); q.o.rotation.z = q.z - R.tip + 0.02 * still * Math.sin(t * 1.8 + k); q.o.rotation.x = q.x - R.jaw.o.rotation.x; });
    // ---- light and fire
    const flick = 1 + 0.16 * Math.sin(t * 23) * Math.sin(t * 13.1); for (const q of R.lamps) q.m.emissiveIntensity = q.e * (q.n === 'JkRuby' ? 0.5 + (mood === 'beam' ? 2.4 : 0.4) * Math.min(1, H * 2) : 0.06 + H * flick);
    const tint = P.torsoMat.color; for (const q of R.paints) q.color.copy(B.flash > 0 ? tint : tint); if (B.daze > 0 || out) for (const q of R.paints) q.color.set(P.colors[Math.min(1, R.phase - 1)]).multiplyScalar(0.72);
    for (const f of R.flames) { const k = clamp((H - f.k) / 0.5, 0, 1.15); f.c.visible = k > 0.03; if (!f.c.visible) continue; f.U.uT.value = t; f.U.uK.value = k; const r = f.r * (0.6 + 0.55 * k + (R.roar > 0 ? 0.35 : 0)); f.U.uR.value = r; f.c.position.y = r * 0.6; }
    R.halo.visible = H > 0.1 && P.core.visible; R.halo.scale.setScalar((R.phase > 1 ? 1.5 : 0.9) * (0.6 + 0.5 * H * flick)); R.halo.material.opacity = clamp((R.phase > 1 ? 0.6 : 0.25) * H, 0, 0.75); const beat = 1 + 0.05 * Math.sin(t * (5 + 5 * H)) + 0.12 * Math.max(0, R.roar - 1); P.core.scale.setScalar(100 * beat * (R.phase >= 3 ? 1.12 : 1)); P.core.rotation.x = 0.4 * Math.sin(t * 0.8);
    if (R.gear) R.gear.rotation.z = -t * (0.12 + 0.2 * H * still);
    if (t > R.puffT && (R.lit || out)) { R.puffT = t + (out ? 0.09 : H > 0.8 ? 0.16 : 0.34); this.rustPuff(R, out && Math.random() < 0.6 ? P.core : pick(R.stacks), out ? '#2a2230' : H > 0.8 ? '#453a4c' : '#81778a', out ? 26 : 8 + 6 * H, 36 + 26 * H); }
    for (const q of R.puffs) { if (q.life <= 0) { q.s.visible = false; continue; } q.life -= dt; const k = 1 - Math.max(0, q.life) / q.max; q.v.multiplyScalar(Math.max(0, 1 - 0.9 * dt)); q.s.position.addScaledVector(q.v, dt); q.s.scale.setScalar(q.size * (1 + 2 * k)); q.s.material.opacity = q.a * Math.min(1, k * 7) * Math.pow(1 - k, 0.8); }
    R.die = out ? B.dieT : 0; this.rustSparks(R, t, dt, R.phase > 1 || R.roar > 0 ? H : H * 0.3, out);
    R.C.uWind.value += ((out ? 0.7 : 0.35 + 0.35 * (R.phase - 1) + (R.roar > 0 ? 0.8 : 0)) - R.C.uWind.value) * ease(2);
    // ---- his entrance: a heap of scrap on a throne. The parts come flying in and clang onto him, then his head,
    // the crown down onto it, and he catches fire
    if (cine) this.scrapJoin(m, B, P, R, (m.cineT || 0) > 0 ? m.cineT : B.introT + 1); else if (R.joining) { R.joining = false; P.head.visible = P.crown.visible = true; for (const q of R.drops) if (!q.off) { q.o.position.set(q.x, q.y, q.z); q.o.rotation.copy(q.r); q.o.visible = true; } if (P.crown.parent === P.head) { P.crown.position.set(R.crown.x, R.crown.y, R.crown.z); P.crown.rotation.copy(R.crown.r); } }
    // ---- pieces in the air, and lying about
    for (const q of R.junk) this.scrapFall(m, q, dt);
    if (out) this.scrapEnd(m, B, P, R);
    if (R.face && !R.headDone && (this.frameNo % 2 || mood !== R.drawn)) { R.drawn = mood; this.kingFace(R, mood, Q, open, t, clamp(yaw / 0.5, -1, 1), H); }
  },
  scrapJoin(m, B, P, R, T) {
    R.joining = true; const land = (k, name) => { if (!R['hit' + name] && k >= 1) { R['hit' + name] = true; if (T < 5) { const v = this.root.worldToLocal((name === 'crown' ? P.crown : name === 'head' ? P.head : R.drops[+name].o).getWorldPosition(new THREE.Vector3())); m.burst(v.x + ARENA.CX, v.z + ARENA.CY, '#ffd9a0', 14, 200); Sound.wall(name === 'crown' ? 900 : 420); R.jolt = Math.max(R.jolt || 0, 0.35); } } };
    const FROM = [[0, 3.2, 3.4], [-4.2, 2.6, 1.6], [4.2, 2.8, 1.4]]; // (metres, from where each belongs)
    R.drops.forEach((q, i) => { if (q.off) return; const k = clamp((T - 0.75 - i * 0.3) / 0.55, 0, 1), w = 1 - k * k, f = FROM[i]; q.o.visible = k > 0; q.o.position.set(q.x + f[0] * w, q.y + f[1] * w + Math.sin(k * Math.PI) * 0.5, q.z + f[2] * w); q.o.rotation.set(q.r.x + w * 5, q.r.y + w * 3 * (i - 1), q.r.z + w * 4); land(k, String(i)); });
    const h = clamp((T - 1.4) / 0.55, 0, 1), up = 1 - h * h; P.head.visible = h > 0; P.head.position.set(R.head.x - 130 * up, R.head.y + 330 * up, R.head.z + 60 * up); P.head.rotation.z += 1.6 * up; P.head.rotation.y = 2.6 * up; land(h, 'head');
    const c = clamp((T - 1.95) / 0.42, 0, 1); P.crown.visible = c > 0; P.crown.position.set(R.crown.x, R.crown.y + 3.4 * (1 - c * c), R.crown.z); P.crown.rotation.set(0, (1 - c) * 5, (1 - c) * 0.5); land(c, 'crown');
  },
  // A part comes off: flung out over the field, it bounces, rattles to rest and is gone (it never gets in a bolt's way).
  scrapOff(R, o, k, v = null, stay = false, small = false) {
    const q = R.drops.find(d => d.o === o); if (q) q.off = true; o.updateWorldMatrix(true, true); this.root.attach(o); const V = v || [[Math.random() < 0.5 ? -300 : 300, 330, 300], [-330, 400, 130], [330, 420, 140]][k % 3];
    R.junk.push({ o, v: new THREE.Vector3(...V), w: new THREE.Vector3(3 + Math.random() * 4, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8), n: 0, t: 0, s: o.scale.clone(), stay, small, low: small ? 6 : 18 }); if (!small) for (let i = 0; i < 6; i++) this.rustPuff(R, o, '#5a4c58', 22, 50);
  },
  scrapFall(m, q, dt) {
    if (q.done || dt <= 0) return; q.t += dt; const o = q.o;
    if (q.n < 4) { q.v.y -= 900 * dt; o.position.addScaledVector(q.v, dt); o.rotation.x += q.w.x * dt; o.rotation.y += q.w.y * dt; o.rotation.z += q.w.z * dt; const lo = q.low || 18;
      if (o.position.y < lo && q.v.y < 0) { o.position.y = lo; q.n++; q.v.y *= -0.4; q.v.x *= 0.62; q.v.z *= 0.62; q.w.multiplyScalar(0.55); m.burst(o.position.x + ARENA.CX, o.position.z + ARENA.CY, '#ffd9a0', q.small ? 3 : 10, 180); if (q.n < 3 && !q.small) Sound.wall(360 + 120 * q.n); if (q.n >= 4) { q.rest = q.t; q.w.set(0, 0, 0); } } }
    if (!q.stay && q.t > 1.7) { const k = clamp((q.t - 1.7) / 0.45, 0, 1); o.scale.copy(q.s).multiplyScalar(1 - k * 0.999); if (k >= 1) { o.visible = false; q.done = true; } }
  },
  // Beaten: his heart runs wild, his arms drop off, his head comes off its neck and rolls out, and what's left goes up in one last blast.
  scrapEnd(m, B, P, R) {
    const T = B.dieT, shake = T < 2.3 ? 4 * Math.min(1, T) : 0; R.body.position.x = (Math.random() - 0.5) * shake; R.body.position.y = -8 * clamp(T / 2.2, 0, 1); P.stars.forEach(s => { s.visible = false; });
    const once = (k, at, f) => { if (T >= at && !R['end' + k]) { R['end' + k] = true; f(); } };
    once('d', 0.12, () => R.drops.forEach(q => { if (!q.off) this.scrapOff(R, q.o, q.k); }));
    once('a', 0.45, () => { const A = P.hands[0]; [A.hand, A.fore, A.upper, A.elbow].forEach((o, i) => this.scrapOff(R, o, 0, [-150 - 60 * i, 260 + 40 * i, 120 - 50 * i])); });
    once('b', 0.8, () => { const A = P.hands[1]; [A.hand, A.fore, A.upper, A.elbow].forEach((o, i) => this.scrapOff(R, o, 0, [150 + 60 * i, 270 + 40 * i, 110 - 50 * i])); });
    once('h', 1.25, () => { R.headOff = true; this.scrapOff(R, P.head, 0, [-215, 330, 95], true); const q = R.junk[R.junk.length - 1]; q.low = 34; q.w.set(6, 0.4, 0.6); });
    if (R.headOff) { const q = R.junk.find(j => j.o === P.head); if (q && q.n >= 2) { if (!q.at) { q.at = R.t; q.r = P.head.rotation.clone(); } const k = Math.min(1, (R.t - q.at) / 0.5), e = k * k * (3 - 2 * k), turn = a => Math.atan2(Math.sin(a), Math.cos(a)); q.w.set(0, 0, 0); P.head.rotation.set(turn(q.r.x) * (1 - e) - 0.2 * e, turn(q.r.y) * (1 - e) + 0.35 * e, turn(q.r.z) * (1 - e) + 0.16 * e); if (k >= 1 && R.heat < 0.05) R.headDone = true; } } // (it comes to rest face up, two crosses for eyes)
    if (T >= 2.4 && !R.gone) { R.gone = true; R.body.visible = P.core.visible = false; for (let k = 0; k < 9; k++) this.rustPuff(R, P.core, k % 2 ? '#5a4668' : '#2c2434', 46, 60); R.roar = 0; }
  },

  // His face behind the windscreen: two lamps for eyes, the left one bigger, and his mouth along the bottom, under the handlebars.
  kingFace(R, mood, Q, open, t, look, H) {
    const F = R.face, g = F.g, lit = clamp(H * 1.7, 0, 1), hot = clamp(H, 0, 1.4), dead = mood === 'out'; g.globalAlpha = 1; g.shadowBlur = 0;
    const bg = g.createRadialGradient(128, 200, 8, 128, 130, 190); bg.addColorStop(0, `rgb(${26 + 34 * hot},${8 + 8 * hot},${40 + 52 * hot})`); bg.addColorStop(1, '#07040c'); g.fillStyle = bg; g.fillRect(0, 0, 256, 212);
    const crack = (x, y, a) => { g.strokeStyle = 'rgba(226,205,255,.5)'; g.lineWidth = 1.6; for (const [d, l] of a) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(d) * l * 0.55 + 3, y + Math.sin(d) * l * 0.55 - 2); g.lineTo(x + Math.cos(d) * l, y + Math.sin(d) * l); g.stroke(); } }; // (his windscreen cracks as the fight goes on)
    if (R.phase > 1) crack(226, 34, [[2.4, 46], [1.4, 38], [3.3, 40], [2.0, 30]]); if (R.phase > 2 || dead) crack(30, 128, [[-0.5, 58], [0.4, 40], [-1.2, 46], [1.2, 34]]);
    if (lit < 0.04) { F.tex.needsUpdate = true; return; }
    g.globalAlpha = lit; const blink = t > F.blink && t < F.blink + 0.14; if (t > F.blink + 0.14) F.blink = t + 2 + Math.random() * 3.5; const canBlink = /calm|rage|focus|got|worry/.test(mood), E = Q.eye;
    [[78, 63, 31], [181, 65, 24]].forEach(([ex, ey, r], n) => {
      const s = n ? -1 : 1; g.save(); g.shadowColor = '#8a2cff'; g.shadowBlur = 16 + 8 * hot; g.lineCap = 'round';
      if (mood === 'dizzy') { g.strokeStyle = '#d29cff'; g.lineWidth = 7; g.beginPath(); for (let k = 0; k <= 36; k++) { const a = s * (k * 0.36 + t * 7), q = 2 + k * r / 40; g[k ? 'lineTo' : 'moveTo'](ex + Math.cos(a) * q, ey + Math.sin(a) * q); } g.stroke(); g.restore(); return; }
      if (dead) { g.strokeStyle = '#c07cff'; g.lineWidth = 8; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(ex - r * 0.55, ey - r * 0.55 * d); g.lineTo(ex + r * 0.55, ey + r * 0.55 * d); g.stroke(); } g.restore(); return; }
      const top = canBlink && blink ? 0.96 : E[0], up = -r + 2 * r * top, lo = r - 2 * r * E[2], tilt = E[1] * r * s, jx = mood === 'ouch' ? Math.sin(t * 60 + n) * 2 : 0;
      g.beginPath(); g.moveTo(ex - 60, ey + up - tilt * 1.6); g.lineTo(ex + 60, ey + up + tilt * 1.6); g.lineTo(ex + 60, ey + 60); if (E[2] > 0.02) { g.lineTo(ex + 60, ey + lo + 14); g.quadraticCurveTo(ex, ey + lo - 24 * E[2], ex - 60, ey + lo + 14); } else g.lineTo(ex - 60, ey + 60); g.closePath(); g.save(); g.clip();
      const q = g.createRadialGradient(ex, ey, 0, ex, ey, r * 1.05), white = mood === 'beam'; q.addColorStop(0, '#ffffff'); q.addColorStop(white ? 0.7 : 0.34, white ? '#ffd0e4' : '#ecd2ff'); q.addColorStop(0.8, white ? '#ff5d8a' : '#b46cff'); q.addColorStop(1, white ? '#d81e4a' : '#6a1fd0'); g.fillStyle = q; g.beginPath(); g.arc(ex + jx, ey, r, 0, 7); g.fill(); g.shadowBlur = 0;
      if (mood !== 'asleep' && E[3] > 0.05) { const pr = r * 0.36 * E[3], px = ex + jx + look * r * 0.32, py = ey + r * 0.08; g.fillStyle = '#1e0638'; g.beginPath(); g.arc(px, py, pr, 0, 7); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px - pr * 0.35, py - pr * 0.45, Math.max(1.3, pr * 0.3), 0, 7); g.fill(); }
      g.restore(); g.restore();
    });
    // the mouth: an opening onto the fire inside him (never anything that reads as teeth)
    const mx = 128, my = 172, w = Q.mouth[0] * 1.12, c = Q.mouth[2], h = 26 * open, wob = mood === 'dizzy' || mood === 'worry' ? 5 : mood === 'ouch' ? 3 : 0, N = 14, y = (q, low) => my - c * 11 * (q * q * 2 - 0.9) + (low ? 1 : -0.42) * h * Math.sqrt(Math.max(0, 1 - q * q)) + wob * Math.sin(q * 9 + t * 11);
    g.shadowColor = '#8a2cff'; g.shadowBlur = 14; g.lineJoin = g.lineCap = 'round'; g.beginPath(); for (let k = 0; k <= N; k++) { const q = k / N * 2 - 1; g[k ? 'lineTo' : 'moveTo'](mx + q * w, y(q, false)); }
    if (open > 0.12) { for (let k = N; k >= 0; k--) { const q = k / N * 2 - 1; g.lineTo(mx + q * w, y(q, true)); } g.closePath(); const f = 1 + 0.12 * Math.sin(t * 17) * Math.sin(t * 7.3), q = g.createRadialGradient(mx, my + 14, 2, mx, my + 8, w * 1.05 * f); q.addColorStop(0, '#ffffff'); q.addColorStop(0.3, '#eec8ff'); q.addColorStop(0.7, '#a04cff'); q.addColorStop(1, '#4a10a8'); g.fillStyle = q; g.fill(); g.strokeStyle = '#a860ff'; g.lineWidth = 5; g.stroke(); } else { g.strokeStyle = '#cf9cff'; g.lineWidth = 8; g.stroke(); }
    g.globalAlpha = 1; g.shadowBlur = 0; F.tex.needsUpdate = true;
  },
});
