// Captain Rustbeard, the Furnace Beard (tools/blender/rustbeard2.py), brought to life. On top of Render3D, after arenas.js.
// A fire burns in his belly and all through his beard, and it shows how he is: every bolt he swallows feeds it (heat),
// it roars when he scores or goes FULL SAIL, chokes when he's hit, and goes out for good when he sinks.
// furnaceCaptain runs every frame after captainShip (render3d.js), which rolls and sinks the ship itself; captainCam is
// his entrance and the push in on him when he rages and when he goes down; holdSpot sets the bolts he holds on his rail.
Object.assign(Render3D, {
  // Which mood he's in, for his face, brows, beard, anchor and parrot. t: his clock (R.t).
  captainMood(m, B, R) {
    const p = B.p;
    if (B.hp <= 0 || !p.alive) return 'out';
    if (!R.lit) return 'asleep';
    if (R.roar > 0) return 'roar';
    if (R.robbed > 0) return 'shock';
    if (p.ouch > 0.25) return 'ouch';
    if (R.gulp > 0) return 'gulp';
    if (p.joy > 0) return 'joy';
    if (p.stun > 0) return 'dizzy';
    if (B.broad || B.volley || (B.cannon && B.cannon.aim)) return 'focus';
    if (B.hp <= B.maxHp * 0.2) return 'worry';
    return B.phase > 1 ? 'rage' : 'calm';
  },
  // For each mood: eye [upper lid down, its slant (+: scowling), lower lid up, pupil size], mouth [half width, open, curve (+: a grin)],
  // brows [height, slant], spyglass out, anchor arm up, heat added.
  CAPTAIN_MOODS: {
    calm: { eye: [0.26, 0.3, 0.05, 1], mouth: [44, 0.05, 0.45], brow: [0, 0.16], spy: 0.15, arm: 0, heat: 0 },
    rage: { eye: [0.3, 0.55, 0.12, 0.8], mouth: [54, 0.5, -0.5], brow: [-0.012, 0.36], spy: 0.35, arm: 0.12, heat: 0.1 },
    focus: { eye: [0.4, 0.35, 0.3, 0.7], mouth: [30, 0.04, -0.3], brow: [-0.012, 0.3], spy: 1, arm: 0.75, heat: 0.3 },
    joy: { eye: [0.12, 0.15, 0.58, 1], mouth: [62, 0.9, 0.9], brow: [0.022, 0.1], spy: 0.1, arm: 0.6, heat: 0.4 },
    gulp: { eye: [0.05, 0.05, 0.3, 1.1], mouth: [22, 0.9, 0], brow: [0.024, 0], spy: 0.1, arm: 0, heat: 0.5 },
    ouch: { eye: [0, 0, 0, 0.4], mouth: [40, 0.75, -0.8], brow: [0.032, -0.3], spy: 0, arm: -0.25, heat: -0.4 },
    shock: { eye: [0, 0, 0, 0.3], mouth: [26, 1, -0.2], brow: [0.036, -0.35], spy: 0.9, arm: 0.5, heat: 0.1 },
    worry: { eye: [0.12, -0.35, 0.1, 0.65], mouth: [42, 0.2, -0.7], brow: [0.016, -0.3], spy: 0.1, arm: 0.05, heat: -0.2 },
    dizzy: { eye: [0.25, 0, 0.1, 0], mouth: [40, 0.2, 0], brow: [0.01, -0.12], spy: 0.05, arm: -0.2, heat: -0.25 },
    roar: { eye: [0.08, 0.5, 0, 0.6], mouth: [58, 1.15, -0.1], brow: [0.01, 0.4], spy: 0, arm: 1, heat: 1.1 },
    asleep: { eye: [0.97, 0, 0, 1], mouth: [30, 0, 0], brow: [-0.02, 0], spy: -0.3, arm: -0.3, heat: -1 },
    out: { eye: [0.5, -0.3, 0.2, 0], mouth: [34, 0, -0.6], brow: [0.01, -0.3], spy: -0.3, arm: -0.4, heat: -2 },
  },

  // ---------- setting him up (once per match) ----------
  rustSetup(m, P) {
    const s = P.sled, kit = s.kit;
    if (!kit || !s.bot.getObjectByName('Part_Beard')) return null;
    const R = this.rustParts(s, kit);
    this.rustPool(R); this.rustRig(R, m, kit);
    return R;
  },
  // Everything of his that moves, burns or glows. s: { bot: the pilot's group, kit: { sled } }.
  rustParts(s, kit) {
    const node = s.bot.children[0], get = n => s.bot.getObjectByName(n);
    const list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean);
    const at = o => o && { o, x: o.position.x, y: o.position.y, z: o.position.z };
    const R = { node, head: s.bot.userData.head, brows: list('Part_Brow_', 2).map(at), stache: list('Part_Stache_', 2), beard: at(get('Part_Beard')), hat: at(get('Part_Hat')),
      spy: [at(get('Part_Spy_1')), at(get('Part_Spy_2'))], strands: list('Part_Strand_', 9).map(o => ({ o, x: 0, xv: 0, z: 0, zv: 0 })), arm: get('Part_AnchorArm'), wheel: get('Part_Wheel'),
      parrot: at(get('Part_Parrot')), wings: list('Part_Wing_', 2), stack: get('Fx_rbstack'), tips: list('Fx_rbtip_', 2), glow: get('Fx_rbbeard'),
      guns: Array.from({ length: 4 }, (_, k) => kit.sled.getObjectByName('Fx_rbgun_' + k)).filter(Boolean),
      t: null, heat: 0.05, roar: 0, robbed: 0, gulp: 0, held: 0, lit: false, phase: 1, chest: false, ouch: 0, kick: 0, die: 0, hop: 0, hopV: 0, pose: null, armV: 0, arm1: 0, lag: 0, u: null, look: 0, lookTo: 0, next: 0,
      flap: 0, wheelA: 0, drop: 0, full: 0, burn: 0, v: new THREE.Vector3(), w: new THREE.Vector3() };
    this.rustMaterials(R, s, kit);
    this.rustFire(R);
    return R;
  },
  // What moves on the boat itself, whichever size: paddle wheels, funnels (their fire and smoke), furnace light.
  rustBoat(R, kit) {
    const get = n => kit.sled.getObjectByName(n), lamps = new Set(); kit.sled.traverse(o => { if (o.isMesh && o.material.name === 'SLamp') lamps.add(o.material); });
    R.paddles = ['L', 'R'].map(k => get('Part_RbWheel' + k)).filter(Boolean); R.funnels = [0, 1].map(k => get('Fx_rbfun_' + k)).filter(Boolean); R.slits = [...lamps]; R.roll = 0; R.funT = 0; R.full = 0;
    R.blaze = R.funnels.map((o, k) => ({ ...R.card(o, 0, 0, 0, 0.1, 0, 0.35 + k * 0.45) }));
  },
  // way: how fast she's going along the wall; H: his heat; k: size of the smoke (1: the boss's)
  rustSteam(R, t, dt, way, H, out, big) {
    R.roll += clamp(way, -2.2, 2.2) * dt * (big ? 6 : 9); for (const o of R.paddles) o.rotation.z = -R.roll;
    const flick = 1 + 0.14 * Math.sin(t * 17) * Math.sin(t * 9.3); for (const q of R.slits) q.emissiveIntensity = Math.max(0.03, 0.35 + 1.5 * H) * flick * (H > 0.05 ? 1 : 0.1);
    for (const f of R.blaze) { const k = clamp(R.full * (0.8 + 0.25 * Math.sin(t * 8 + f.y)), 0, 1.1), r = (big ? 0.24 : 0.09) * (0.4 + 0.7 * k); f.c.visible = k > 0.04; if (!f.c.visible) continue; f.U.uT.value = t + f.r; f.U.uK.value = k; f.U.uR.value = r; f.c.position.y = r * 0.6; }
    if (R.puffs && t > R.funT && (H > 0.06 || out)) { R.funT = t + (out ? 0.1 : Math.abs(way) > 0.3 || H > 0.8 ? 0.13 : 0.3); this.rustPuff(R, R.funnels[Math.floor(Math.random() * R.funnels.length)], out ? '#26211f' : H > 0.8 ? '#3f3732' : '#6d655e', 13 + 8 * H, 46 + 26 * H); }
  },
  // His own materials: the painted face, coals in the beard, fire behind the belly's door, cloth that hangs and smoulders.
  rustMaterials(R, s, kit) {
    const node = R.node, U = R.U = { uT: { value: 0 }, uHeat: { value: 0 }, uSway: { value: 0 }, uWind: { value: 1 } };
    node.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert(), toP = o => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    node.traverse(o => { if (o.isMesh && o.material.name === 'Hat') { o.material.color.set('#4b3a33'); o.material.roughness = 0.75; } });
    R.lamps = []; R.muzzle = []; const cloth = [];
    const fire = (o, frag) => { o.material = new THREE.ShaderMaterial({ uniforms: { ...U, uM: { value: toP(o) } },
      vertexShader: 'uniform mat4 uM; varying vec3 vO, vN; void main() { vO = (uM * vec4(position, 1.0)).xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uT, uHeat; varying vec3 vO, vN;\n' + this.SUN_NOISE + frag }); o.castShadow = false; };
    node.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name;
      if (n === 'RbFace') this.rustFaceScreen(R, o);
      else if (n === 'RbEmber') fire(o, `void main() { // lumps of coal, black outside, burning in the cracks between them
        vec3 q = vO * 19.0; float n = fbm(q + vec3(0.0, -uT * 0.12, uT * 0.05)), k = fbm(q * 0.55 + vec3(3.0, -uT * 0.5, 0.0)), crack = 1.0 - abs(2.0 * fbm(q * 1.25 + 7.0) - 1.0);
        float h = clamp(uHeat, 0.0, 1.6), g = clamp(pow(crack, 3.5) * (0.5 + 1.1 * h) + (k - 0.62 + 0.26 * h) * 1.5 * h, 0.0, 1.3);
        g *= smoothstep(0.02, 0.3, h) * (0.88 + 0.12 * sin(uT * 7.0 + n * 9.0));
        float lit = 0.5 + 0.5 * clamp(dot(normalize(vN), normalize(vec3(0.3, 0.8, 0.5))), 0.0, 1.0);
        vec3 c = vec3(0.115, 0.075, 0.062) * lit * (0.6 + 0.9 * n);
        c = mix(c, vec3(0.74, 0.12, 0.015), smoothstep(0.05, 0.34, g)); c = mix(c, vec3(1.0, 0.42, 0.05), smoothstep(0.28, 0.64, g)); c = mix(c, vec3(1.0, 0.82, 0.34), smoothstep(0.62, 1.1, g));
        gl_FragColor = vec4(c, 1.0); }`);
      else if (n === 'RbFire') fire(o, `void main() { // flames behind the door
        vec2 q = vec2(vO.x, vO.y - 0.12) * 9.0; float n = fbm(vec3(q.x * 1.4, q.y * 0.9 - uT * 1.7, uT * 0.4)), g = clamp(uHeat * 0.75 + 0.5 - q.y * 0.55 + (n - 0.5) * 1.5, 0.0, 1.3) * smoothstep(0.02, 0.25, uHeat);
        vec3 c = mix(vec3(0.07, 0.03, 0.025), vec3(0.8, 0.14, 0.015), smoothstep(0.08, 0.4, g)); c = mix(c, vec3(1.0, 0.46, 0.06), smoothstep(0.35, 0.72, g)); c = mix(c, vec3(1.0, 0.85, 0.42), smoothstep(0.74, 1.15, g)); gl_FragColor = vec4(c, 1.0); }`);
      else if (n === 'RbLens' || n === 'RbTip') { if (!R.lamps.includes(o.material)) R.lamps.push(o.material); }
      else if (/^(Body|CoatIn|Trim|CoatPatch|Thread)$/.test(n)) cloth.push(o);
    });
    const shine = new Set(); for (const q of [node, kit.sled]) q.traverse(o => { if (o.isMesh && /^(Brass|Trim|Copper|SGold|Steel)$/.test(o.material.name)) shine.add(o.material); }); // (his metal catches the sky even with the sun behind him)
    for (const q of shine) { q.metalness = 0.62; q.emissive.copy(q.color); q.emissiveIntensity = 0.16; }
    kit.sled.traverse(o => { if (o.isMesh && o.material.name === 'RbMuzzle' && !R.muzzle.includes(o.material)) R.muzzle.push(o.material); });
    // the coat (with what's sewn on it): it hangs from his shoulders, swings against the ship's way and ripples, freest at the
    // hem, only ever outward from his belly. Its hem is burnt, and smoulders as he heats up.
    const headMat = s.bot.userData.headMat; R.tint = headMat; R.sleeve = null;
    for (const o of cloth) {
      const mine = o.parent === node || (o.parent && o.parent.name === 'Pilot');
      if (!mine) { if (o.material === headMat) { o.material = headMat.clone(); o.material.userData = {}; R.sleeve = o.material; o.material.roughness = 0.88; } continue; }
      const body = o.material === headMat, k = body ? o.material : (o.material = o.material.clone()), M = toP(o); if (!body) k.userData = {};
      if (/^(Body|CoatIn|CoatPatch)$/.test(k.name)) { k.roughness = 0.88; k.side = THREE.DoubleSide; }
      k.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U, { uM: { value: M }, uW: { value: M.clone().invert() } });
        sh.vertexShader = 'uniform float uT, uSway, uWind; uniform mat4 uM, uW; varying vec3 vC;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 q = (uM * vec4(transformed, 1.0)).xyz; vC = q; float v = clamp((0.36 - q.y) / 0.36, 0.0, 1.0); v = v * v * (1.4 - 0.4 * v);
            float ax = abs(q.x), on = max(smoothstep(0.13, 0.2, ax), step(q.z, 0.0)) * smoothstep(0.43, 0.38, ax); vec2 d = normalize(q.xz + vec2(0.0001)); float a = atan(q.x, -q.z);
            float w = 0.5 + 0.35 * sin(uT * 2.3 - v * 3.2 + a * 3.0) + 0.2 * sin(uT * 4.1 - v * 5.0 - a * 7.0), side = uSway * sign(q.x) ;
            float push = v * on * (0.034 * w * uWind + 0.1 * max(0.0, side) + 0.012 * abs(uSway));
            q.xz += d * push; q.x += uSway * 0.035 * v * on; q.y += push * 0.3 * v; transformed = (uW * vec4(q, 1.0)).xyz; }`);
        if (body) sh.fragmentShader = 'uniform float uT, uHeat; varying vec3 vC;\n' + this.SUN_NOISE + '\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
            float wn = fbm(vC * 16.0), bn = fbm(vC * 34.0 + 5.0), low = 0.105 + 0.075 * wn - vC.y; // worn thin and sooty, burnt along the hem
            diffuseColor.rgb *= 0.62 + 0.62 * wn; float weave = sin(vC.y * 900.0) * sin((vC.x + vC.z) * 900.0); diffuseColor.rgb *= 1.0 + 0.05 * weave;
            float burnt = smoothstep(0.0, 0.055, low - 0.03 * bn); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.017, 0.016), burnt * 0.94);`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += vec3(1.0, 0.27, 0.03) * smoothstep(0.35, 1.3, uHeat) * smoothstep(0.022, 0.0, abs(low - 0.03 * bn - 0.012)) * (0.5 + 0.6 * sin(uT * 3.0 + vC.x * 30.0 + bn * 12.0));`);
      };
      k.customProgramCacheKey = () => body ? 'rbcoat' : 'rbtrim'; k.needsUpdate = true; o.frustumCulled = false;
    }
  },
  // The stove glass he looks out of: a canvas the size of the whole window.
  rustFaceScreen(R, mesh, h = 200) {
    const pos = mesh.geometry.attributes.position, uv = new Float32Array(pos.count * 2), v = new THREE.Vector3(), P = [];
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; mesh.updateMatrix();
    for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrix); P.push(v.x, v.y); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    for (let k = 0; k < pos.count; k++) { uv[k * 2] = (P[k * 2] - x0) / (x1 - x0); uv[k * 2 + 1] = (P[k * 2 + 1] - y0) / (y1 - y0); }
    mesh.geometry = mesh.geometry.clone(); mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); mesh.userData.ownGeo = true;
    const c = document.createElement('canvas'); c.width = 256; c.height = h;
    const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    mesh.material = new THREE.MeshBasicMaterial({ map: tex }); mesh.material.userData.ownMap = true; mesh.castShadow = false;
    R.face = { g: c.getContext('2d'), tex, blink: 3 };
  },
  // Flames, smoke, sparks. The flames are cards that always face the camera, with a fire drawn in the shader.
  rustFire(R) {
    const frag = `uniform float uK, uS; varying vec2 vP; uniform float uT; void main() {
      float y = vP.y * 0.5 + 0.5, x = vP.x + 0.16 * sin(uT * 3.1 + uS * 7.0 + y * 3.0) * y, n = fbm(vec3(x * 2.6 + uS * 9.0, y * 2.3 - uT * 1.75, uT * 0.45 + uS * 3.0));
      float b = (1.0 - y * (1.75 - 0.75 * uK)) - abs(x) * (1.25 + 1.5 * y) + (n - 0.5) * (0.7 + 1.3 * y), f = smoothstep(0.02, 0.42, b) * smoothstep(0.0, 0.1, y);
      vec3 c = mix(vec3(0.85, 0.13, 0.01), vec3(1.0, 0.45, 0.05), smoothstep(0.1, 0.45, f * (0.55 + b * 0.7))); c = mix(c, vec3(1.0, 0.86, 0.4), smoothstep(0.42, 0.95, b));
      gl_FragColor = vec4(c, f * min(1.0, uK * 1.6)); }`;
    const card = (host, x, y, z, r, k, seed) => { const U = { uK: { value: 0 }, uS: { value: seed } }, c = this.sunCard('FxRustFlame', frag, U, 3); R.card = card; c.position.set(x, y, z); host.add(c); return { c, U: c.material.uniforms, r, k, y }; };
    const B = R.beard.o; // r: how big, k: how hot he must be before it shows; behind his cheeks and round the beard, never over his face
    R.flames = [card(B, -0.185, 0.02, -0.03, 0.17, 0.42, 0.1), card(B, 0.185, 0.02, -0.03, 0.17, 0.42, 0.7), card(B, -0.13, -0.2, -0.02, 0.13, 0.3, 0.3), card(B, 0.13, -0.2, -0.02, 0.13, 0.36, 0.9), card(B, -0.27, 0.12, -0.17, 0.14, 0.85, 0.5), card(B, 0.27, 0.12, -0.17, 0.14, 0.85, 0.2)];
    if (R.stack) R.flames.push(card(R.stack, 0, 0.0, 0, 0.13, 0.9, 0.6));
    R.tips.forEach((o, k) => R.flames.push(Object.assign(card(o, 0, 0, 0, 0.085, 0.8, 0.35 + k * 0.4), { tip: true })));
    const soft = (color, size, host, x, y, z) => { const h = this.halo(color, size); h.position.set(x, y, z); host.add(h); return h; };
    R.halo = soft('#ff6a1a', 1, R.glow, 0, 0, 0.02);
  },
  rustPool(R, n = 40, N = 48) {
    R.puffs = Array.from({ length: n }, () => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap(), color: '#6a625c', transparent: true, depthWrite: false, opacity: 0 })); q.visible = false; this.root.add(q); return { s: q, life: 0, max: 1, v: new THREE.Vector3(), size: 1, a: 1 }; });
    R.puffT = 0;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-9999), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    R.pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dotMap(), size: 6 * Math.sqrt(R.k || 1), vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.02 })); R.pts.frustumCulled = false; this.root.add(R.pts);
    R.sparks = Array.from({ length: N }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3() })); R.sparkDue = 0;
  },
  // The flag and the treasure chest, put on his boat (tools/blender/gunboat.py) in the game's units (x along her, y up, z out into the arena).
  rustRig(R, m, kit) {
    const rig = R.rig = new THREE.Group(); rig.scale.setScalar(0.01); kit.sled.add(rig);
    this.rustBoat(R, kit);
    // (his flag: a waving sheet hung from its pole; it's shot to rags as his boat is, and burns with her)
    const U = R.S = { uT: R.U.uT, uWind: { value: 0.6 }, uSway: R.U.uSway, uBurn: { value: 0 }, uTorn: { value: 0 } }, tex = this.flagMap();
    const mt = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.16 });
    mt.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `uniform float uT, uWind, uSway; varying vec2 vQ;
        vec3 flag(vec2 q) { float a = q.x, v = 1.0 - q.y, amp = a * (0.35 + 0.65 * a), ph = a * 7.0 - uT * (4.0 + 2.0 * uWind);
          return vec3(-a * 46.0 * (0.97 - 0.05 * sin(ph)), -v * 28.0 - 5.0 * a * a + 2.4 * amp * sin(ph * 0.7 + v), 6.5 * amp * sin(ph + v * 1.2) + uSway * 14.0 * a * a); }
        ` + sh.vertexShader.replace('#include <beginnormal_vertex>', 'vQ = uv; vec3 sP = flag(uv); vec3 objectNormal = normalize(cross(flag(uv + vec2(0.01, 0.0)) - sP, flag(uv + vec2(0.0, 0.01)) - sP) * -1.0);').replace('#include <begin_vertex>', 'vec3 transformed = sP;');
      sh.fragmentShader = 'uniform float uBurn, uTorn; varying vec2 vQ;\n' + this.SUN_NOISE + '\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', `
        float bn = fbm(vec3(vQ * 5.0, 2.0)), eat = uBurn * 1.5 - vQ.y * 0.9 - bn * 0.6; if (eat > 0.0) discard;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.02, 0.02), smoothstep(-0.2, -0.03, eat) * step(0.001, uBurn));
        float tn = 0.62 * n3(vec3(vQ * vec2(3.4, 3.8), 7.0)) + 0.38 * n3(vec3(vQ * vec2(9.0, 10.0), 4.0)) + 0.16 * (0.5 - vQ.y), rip = tn - (1.02 - 0.5 * uTorn); if (rip > 0.0) discard; // shot full of holes
        diffuseColor.rgb *= 1.0 - 0.75 * smoothstep(-0.07, 0.0, rip) * step(0.001, uTorn);
        #include <alphatest_fragment>`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.36, 0.05) * smoothstep(-0.07, 0.0, eat) * step(0.001, uBurn) * 1.6;`);
    };
    mt.customProgramCacheKey = () => 'rbflag';
    const o = R.flag = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 16, 12), mt); o.position.set(-104, 150, -8); o.frustumCulled = false; o.castShadow = false; rig.add(o);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 34, 6), mat3('#25262b', { metalness: 0.6, roughness: 0.4 })); pole.scale.y = 3.6; pole.position.set(-104, 92, -8); rig.add(pole);
    if (m.boss.def.chest && m.boss.solo && !m.teams) { // the treasure chest, up on her port drum till it's knocked off
      R.box = this.makeChest(); const g = R.box.g; if (g.parent) g.parent.remove(g); rig.add(g); g.scale.setScalar(0.42); g.position.set(-84, 53, 9); g.rotation.y = 0.12; g.visible = true; R.box.halo.visible = false;
    }
    R.flash = R.guns.map(o => { const h = this.halo('#ffb040', 1); h.visible = false; this.root.add(h); return { h, o, t: 9 }; });
  },
  flagMap() {
    if (this.rustFlag) return this.rustFlag; const c = document.createElement('canvas'); c.width = 256; c.height = 160; const g = c.getContext('2d');
    g.fillStyle = '#1c1719'; g.fillRect(0, 0, 256, 160); g.translate(120, 78); g.strokeStyle = g.fillStyle = '#efe0ba'; g.lineWidth = 11; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-62 * s, 2); g.lineTo(62 * s, 52); g.stroke(); for (const [x, y] of [[-62 * s, 2], [62 * s, 52]]) for (const d of [-1, 1]) { g.beginPath(); g.arc(x, y + d * 7, 8, 0, 7); g.fill(); } }
    g.beginPath(); g.ellipse(0, -10, 38, 36, 0, 0, 7); g.fill(); this.roundedRect(g, -19, 12, 38, 26, 8); g.fill(); g.fillStyle = '#1c1719'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 15, -6, 10, 12, 0, 0, 7); g.fill(); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(256, 0); for (const [x, y] of [[238, 18], [250, 36], [226, 58], [246, 84], [232, 108], [252, 132], [236, 160]]) g.lineTo(x, y); g.lineTo(256, 160); g.fill();
    const t = new THREE.CanvasTexture(c); this.sharedMaps.add(t); return (this.rustFlag = t);
  },
  roundedRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); },

  // ---------- every frame ----------
  rustDrift(R, t, dt) {
    for (const q of R.puffs) { if (q.life <= 0) { q.s.visible = false; continue; } q.life -= dt; const k = 1 - Math.max(0, q.life) / q.max; q.v.multiplyScalar(Math.max(0, 1 - 0.9 * dt)); q.s.position.addScaledVector(q.v, dt); q.s.position.x += 5 * dt * Math.sin(t + q.a * 9); q.s.scale.setScalar(q.size * (1 + 2 * k)); q.s.material.opacity = q.a * Math.min(1, k * 7) * Math.pow(1 - k, 0.8); }
  },
  rustGlow(R, t, H, mood) {
    const flick = 1 + 0.18 * Math.sin(t * 21) * Math.sin(t * 13.7); for (const q of R.lamps) q.emissiveIntensity = Math.max(0.02, (q.name === 'RbLens' ? 0.5 + 1.2 * H + (mood === 'focus' ? 1.6 + Math.sin(t * 18) : 0) : 0.15 + 1.5 * H) * flick * (H > 0.06 ? 1 : 0.1));
    for (const f of R.flames) { const k = clamp((H - f.k) / 0.55, 0, 1.15); f.c.visible = k > 0.03; if (!f.c.visible) continue; f.U.uT.value = t; f.U.uK.value = k; const r = f.r * (0.55 + 0.6 * k + (R.roar > 0 ? 0.35 : 0)); f.U.uR.value = r; f.c.position.y = (f.y || 0) + r * (f.y ? 0.8 : 0.62); }
    R.halo.visible = H > 0.1; R.halo.scale.setScalar(0.5 + 0.45 * H * flick); R.halo.material.opacity = clamp(0.32 * H, 0, 0.5);
  },
  // How he holds himself, for his mood M: face, head, brows, beard and its chains, anchor, wheel, parrot.
  rustPose(R, t, dt, mood, M, out, still, kick) {
    const ease = k => 1 - Math.exp(-dt * k);
    if (!R.pose) R.pose = JSON.parse(JSON.stringify(M)); const Q = R.pose, e = ease(mood === 'ouch' || mood === 'roar' ? 22 : 12);
    for (const k of ['eye', 'mouth', 'brow']) Q[k].forEach((_, i) => { Q[k][i] += (M[k][i] - Q[k][i]) * e; }); Q.spy += (M.spy - Q.spy) * ease(8);
    let open = Q.mouth[1]; if (mood === 'joy') open *= 0.45 + 0.55 * Math.abs(Math.sin(t * 15)); if (mood === 'roar') open *= 0.92 + 0.08 * Math.sin(t * 40); if (mood === 'gulp') open *= Math.max(0, Math.sin(R.gulp / 0.55 * Math.PI));
    const hd = R.head; // (its turn is set by placeSled, its nods by captainFace's moods)
    const shake = mood === 'ouch' ? Math.sin(t * 50) * 0.1 * R.jolt : mood === 'roar' ? Math.sin(t * 44) * 0.025 : 0, laugh = mood === 'joy' ? Math.abs(Math.sin(t * 15)) : 0;
    const nod = { calm: 0.03 * Math.sin(t * 1.4), rage: 0.05 + 0.03 * Math.sin(t * 2.6), focus: 0.13, joy: -0.12 - 0.1 * laugh, gulp: -0.2 * Math.sin(R.gulp / 0.55 * Math.PI), ouch: -0.22 * R.jolt, shock: -0.12, worry: 0.08, dizzy: 0.05 + 0.05 * Math.sin(t * 2.5), roar: -0.24 + 0.04 * Math.sin(t * 9), asleep: 0.3, out: 0.34 }[mood];
    const tip = { dizzy: 0.17 * Math.sin(t * 4.6), joy: 0.06 * Math.sin(t * 7.5), worry: 0.04 * Math.sin(t * 9), shock: 0.05 }[mood] || 0;
    R.nod = (R.nod || 0) + (nod - (R.nod || 0)) * ease(mood === 'joy' ? 26 : 13); R.tip = (R.tip || 0) + (tip - (R.tip || 0)) * ease(13);
    const yaw = clamp(hd.rotation.y, -0.62, 0.62); hd.rotation.set(R.nod, yaw * (R.lit || out ? 1 : 0), R.tip + shake);
    const settle = Math.max(0, Math.sin(t * 1.7)) * 0.006 * still, heave = mood === 'joy' ? 0.02 * laugh : mood === 'roar' ? 0.035 : settle; // (his boiler breathes)
    R.node.scale.set(1 + heave * 0.5, 1 + heave, 1 + heave * 0.5);
    R.brows.forEach((b, k) => { b.o.position.y = b.y + Q.brow[0] + (mood === 'rage' ? 0.003 * Math.sin(t * 23 + k) : 0); b.o.rotation.z = (k ? 1 : -1) * Q.brow[1]; });
    const [s1, s2] = R.spy, reach = Math.max(-0.3, Q.spy); if (s1) s1.o.position.z = s1.z + 0.026 * reach; if (s2) s2.o.position.z = s2.z + 0.034 * reach + (mood === 'focus' ? 0.004 * Math.sin(t * 13) : 0);
    R.stache.forEach((o, k) => { const d = k ? 1 : -1; o.rotation.z = d * (0.16 * Q.mouth[2] * 0.6 + (mood === 'roar' || mood === 'joy' ? 0.1 + 0.05 * Math.sin(t * 24 + k) : 0) + 0.02 * Math.sin(t * 2.1 + k)); });
    R.beard.o.position.y = R.beard.y - 0.036 * Math.max(0, open - 0.12); R.beard.o.rotation.x = -0.06 * Math.max(0, open) - Math.max(0, R.nod) * 0.75 - Math.max(0, -R.nod) * -0.3; R.beard.o.rotation.z = -0.35 * R.tip - 0.05 * R.lag;
    // the hat jumps when he's hit or roars; beaten, it's blown off, and comes down where he was (see the end)
    R.hopV -= 9 * dt; R.hop += R.hopV * dt; if (R.hop < 0) { R.hop = 0; R.hopV = R.hopV < -0.5 ? -R.hopV * 0.3 : 0; }
    if (R.hat && !R.lostHat) { R.hat.o.position.y = R.hat.y + R.hop * 0.75; R.hat.o.rotation.x = -R.hop * 0.9; R.hat.o.rotation.z = R.hop * 0.7; }
    // chains and pipes: each a little pendulum, pushed by the ship's way and his head
    const turn = hd.rotation.y; if (R.turn == null) R.turn = turn; const spin = dt > 0 ? clamp((turn - R.turn) / dt, -4, 4) : 0; R.turn = turn;
    R.strands.forEach((q, k) => { for (let r = dt; r > 1e-5; r -= 0.012) { const h = Math.min(0.012, r); q.zv = (q.zv + (-q.z * 85 - R.lag * 14 - spin * 3 + (laugh ? 14 * Math.cos(t * 15 + k) : 0)) * h) * Math.max(0, 1 - 3.6 * h); q.z += q.zv * h; q.xv = (q.xv + (-q.x * 90 - (R.roar > 0 ? 22 + 14 * Math.sin(t * 21 + k * 2) : 0) - R.jolt * 20) * h) * Math.max(0, 1 - 4 * h); q.x += q.xv * h; }
      q.z = clamp(q.z, -0.2, 0.2); q.x = clamp(q.x, -0.42, 0.02); q.o.rotation.z = q.z + 0.03 * still * Math.sin(t * 1.9 + k * 1.3) - R.tip * 0.5; q.o.rotation.x = q.x - 0.02 - 0.02 * still * Math.sin(t * 1.5 + k); });
    // the anchor: up to give the order, down with it as the guns go
    let up = M.arm + 0.04 * Math.sin(t * 1.6) * still; if (mood === 'focus') up = kick > 0.3 ? -0.2 : 0.85 + 0.05 * Math.sin(t * 6); if (mood === 'joy') up = 0.35 + 0.55 * laugh; if (mood === 'dizzy') up = -0.2 + 0.1 * Math.sin(t * 5);
    for (let r = dt; r > 1e-5; r -= 0.012) { const h = Math.min(0.012, r); R.armV = (R.armV + (up - R.arm1) * 130 * h) * Math.max(0, 1 - 13 * h); R.arm1 += R.armV * h; }
    if (R.arm) R.arm.rotation.set(-0.85 * R.arm1, 0.08 * R.arm1, -0.28 * Math.max(0, R.arm1));
    if (R.wheel) { R.wheelA += clamp(-R.lag * 1.5 - R.wheelA, -4 * dt, 4 * dt); R.wheel.rotation.z = R.wheelA + (mood === 'dizzy' ? 0.5 * Math.sin(t * 6) : 0) + (out ? R.die * 5 : 0); }
    this.rustParrot(R, t, dt, mood, out, ease);
    return { open, turn, Q };
  },
  furnaceCaptain(m, B, P) {
    if (P.rb === undefined && this.models['bot:rustbeard']) P.rb = this.rustSetup(m, P);
    const R = P.rb; if (!R) return;
    const s = P.sled, p = B.p, show = B.def.show;
    // his own clock: it also runs through his entrance and after he's beaten, and slows with the slow motion
    const t = m.time + Math.min(m.cineT || 0, show.rise) + B.introT + (m.winner ? m.victoryT : 0), dt = R.t == null ? 0 : clamp(t - R.t, 0, 0.05), ease = k => 1 - Math.exp(-dt * k); R.t = t;
    const out = B.hp <= 0 || !p.alive, rnd = (a, b) => a + Math.random() * (b - a);
    // what just happened
    if (!R.lit && !out && (B.introT > 1.35 || (!m.cine && m.countdown <= 0))) { R.lit = true; R.roar = 1.5; R.hopV = 1.5; if (B.introT > 0) for (let k = 0; k < 7; k++) this.rustPuff(R, R.stack, '#3a332f', 26, 95); }
    if (B.phase > R.phase) { R.phase = B.phase; R.roar = 1.7; R.hopV = 1.6; }
    if (B.chest && !R.chest) { R.chest = true; R.robbed = 1.3; if (R.box) R.box.g.visible = false; }
    if (B.hold.length > R.held && !out) { R.gulp = 0.55; R.heat += 0.35; } R.held = B.hold.length;
    if (p.ouch > R.ouch + 0.2) { R.hopV = 1.3; R.jolt = 1; for (let k = 0; k < 6; k++) this.rustPuff(R, k % 3 ? R.stack : R.glow, '#4a423d', 20, 70); } R.ouch = p.ouch || 0;
    if (B.kick > R.kick + 0.2) { const k = Math.floor(Math.random() * R.guns.length); for (const j of [k, (k + 2) % R.guns.length]) if (R.flash[j]) { R.flash[j].t = 0; for (let n = 0; n < 3; n++) this.rustPuff(R, R.guns[j], '#d8d0c6', 13, 12, 34); } } R.kick = B.kick;
    for (const k of ['roar', 'gulp', 'robbed']) R[k] = Math.max(0, R[k] - dt); R.jolt = Math.max(0, (R.jolt || 0) - dt * 1.6);
    if (out && !R.die) R.dieT = t; if (out) R.die = t - R.dieT + 1e-4;
    const mood = this.captainMood(m, B, R), M = this.CAPTAIN_MOODS[mood], still = out ? 0 : 1;
    // the fire: how hot he burns
    const base = R.phase > 1 ? 0.88 : 0.5, want = out || !R.lit ? 0 : Math.max(0.12, base + 0.13 * B.hold.length + M.heat + 0.05 * Math.sin(t * 2.2));
    R.heat += (want - R.heat) * ease(out ? 1.6 : want > R.heat ? 7 : 2.6); const H = R.heat, U = R.U; U.uT.value = t; U.uHeat.value = H;
    // how he slides along the wall, and what swings behind it
    let v = 0; if (dt > 0) { const x = s.g.position.x, z = s.g.position.z, yaw = s.g.rotation.y; if (R.px != null) v = ((x - R.px) * Math.cos(yaw) - (z - R.pz) * Math.sin(yaw)) / dt / 260; R.px = x; R.pz = z; }
    R.lag += (clamp(v, -1.3, 1.3) - R.lag) * ease(5); U.uSway.value = -R.lag + 0.12 * Math.sin(t * 0.9);
    const { open, turn, Q } = this.rustPose(R, t, dt, mood, M, out, still, B.kick);
    // ---- lights and fire
    this.rustGlow(R, t, H, mood);
    const aim = B.broad || B.volley; for (const q of R.muzzle) q.emissiveIntensity = out ? 0 : aim ? 1.6 + Math.sin(t * 22) : 0.02;
    R.tint.color.set(p.char.body); // (stunned, a bot's paint goes icy; his is a cloth coat)
    if (p.stun > 0 && !(p.hitFlash > 0)) for (const q of s.kit.glowMats) q.emissiveIntensity = 0; // (nor does the wood of his ship)
    if (R.sleeve) R.sleeve.color.copy(R.tint.color);
    for (const f of R.flash) { f.t += dt; f.h.visible = f.t < 0.12; if (f.h.visible) { this.root.worldToLocal(f.o.getWorldPosition(f.h.position)); f.h.scale.setScalar(95 * (1 - f.t * 4)); } }
    // smoke from his stovepipe: thin while he's calm, thick and dark as he heats up; black and heavy once he's out
    if (P.guns3 && !out) B.guns.forEach((g, k) => { const o = P.guns3[k]; if (g.out > 0 && t > (o.smokeT || 0)) { o.smokeT = t + 0.11; this.rustPuff(R, o.barrel, Math.random() < 0.3 ? '#8a847d' : '#f1ede6', 46, 80); } }); // (a knocked-out cannon smokes)
    if (t > R.puffT && R.stack && s.g.visible && (R.lit || out)) { R.puffT = t + (out ? 0.07 : H > 0.8 ? 0.12 : 0.26); this.rustPuff(R, out && Math.random() < 0.6 ? R.glow : R.stack, out ? (R.die < 0.8 ? '#cfc9c2' : '#1f1b19') : H > 0.8 ? '#3f3732' : '#857c74', out ? 24 : 11 + 8 * H, 42 + 30 * H); }
    this.rustDrift(R, t, dt);
    this.rustSparks(R, t, dt, H, out);
    // ---- his boat: the wheels turn with her way, the funnels smoke; in the storm fire stands out of them; beaten, the flag burns
    R.full += ((R.phase > 1 && !out ? 1 : 0) - R.full) * ease(2.6); if (out) R.burn = Math.min(1.1, R.burn + dt * 0.48);
    R.S.uWind.value = (0.62 + 0.4 * R.full + 0.12 * Math.abs(R.lag)) * (out ? 0.4 : 1); R.S.uBurn.value = R.burn; R.flag.visible = R.burn < 1.05;
    this.rustSteam(R, t, dt, m.cine > 0 ? 1.6 : v, H, out, true);
    // ---- his entrance: she comes up the bay bow first, only her lamps lit, and swings round broadside into her berth
    if (m.cine > 0 && !out) {
      const E = this.captainEntry(this.entryTime(m)), turnIn = R.wasYaw != null && dt > 0 ? (E.yaw - R.wasYaw) / dt : 0; R.wasYaw = E.yaw;
      s.g.position.x += E.x; s.g.position.z += E.z; s.g.position.y += E.y + 7 * Math.sin(t * 1.9) * E.sea; s.g.rotation.y += E.yaw;
      R.heel = (R.heel || 0) + (clamp(turnIn, -1.6, 1.6) * 0.05 - (R.heel || 0)) * ease(5); if (s.kit.sled) s.kit.sled.rotation.x += R.heel; s.bot.rotation.x += R.heel; if (s.kit.sled) s.kit.sled.rotation.z += E.lift; s.bot.rotation.z += E.lift; // (leaning out of the turn)
      R.head.rotation.y = clamp(-E.yaw * 0.42, -0.6, 0.6); // (he looks where she's going)
      if (!R.prow) { R.prow = [160, 128].map((x, k) => { const o = new THREE.Object3D(); o.position.set(x, 28, k ? 36 : -32); R.rig.add(o); return o; }); R.sprayT = 0; }
      if (E.sea > 0.3 && t > R.sprayT) { R.sprayT = t + 0.06; for (const o of R.prow) this.rustPuff(R, o, '#b8a09a', E.sea < 0.95 ? 34 : 24, E.sea < 0.95 ? 66 : 30); }
    }
    // (sinking by a corner, she drifts clear of its barrel first)
    if (out) { if (!R.base) R.base = { x: s.g.position.x, z: s.g.position.z }; const n = SIDES[p.i], k = Math.min(1, R.die / 0.9), off = (clamp(p.u, CFG.corner + 215, ARENA.S - CFG.corner - 215) - p.u) * k * k * (3 - 2 * k); s.g.position.x = R.base.x + n.tx * off; s.g.position.z = R.base.z + n.ty * off; // (from where she was hit: placeSled stops setting it before she's gone)
      if (P.chest) { P.chest.g.position.y -= 90 * R.die * R.die; if (R.die > 1) P.chest.g.visible = false; } } // (his chest goes too: the winner needs the room)
    if (out && R.hat) this.rustHat(R, s, m, dt);
    this.rustWreck(R, m, B, s, t, dt, out);
    if (R.face && (this.frameNo % 2 || mood !== R.drawn)) { R.drawn = mood; this.rustFace(R, mood, Q, open, t, clamp(turn / 0.6, -1, 1), H); }
  },
  // ---------- the ship breaks up as he's hit ----------
  // All by how much of his health is gone (0 to 1): holes in her deck (x, z, from when) one after another, the flag shot to rags, smoke, then
  // fires on deck; the tall funnel snaps off and lies over the wheel box, belching; she settles and heels over towards it.
  WRECK: { holes: [[-56, 42, 0.12], [60, 44, 0.28], [-20, 49, 0.44], [28, 49, 0.6], [84, 22, 0.76]], mast: 0.62, fires: [[-60, 36, 30, 19, 0.55], [58, 36, 34, 17, 0.72], [8, 36, 46, 19, 0.86]], list: 0.12, sag: 9 },
  wreckSetup(R, s) {
    const rig = R.rig, W = this.WRECK, ship = s.kit.sled; ship.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(rig.matrixWorld).invert(), parts = []; ship.traverse(o => { if (o.isMesh && /^Shell_/.test(o.name)) parts.push(o); });
    const top = R.mastTop = ship.getObjectByName('Part_Funnel') || new THREE.Group(); rig.attach(top); // (out of the stretched hull, so it can topple without shearing)
    // the holes: found by a ray from above, torn plates with fire behind
    const ray = new THREE.Raycaster(), a = new THREE.Vector3(), b = new THREE.Vector3(), tex = this.holeMap();
    R.holes = []; for (const [x, z, at] of W.holes) {
      rig.localToWorld(a.set(x, 100, z)); rig.localToWorld(b.set(x, 0, z));
      b.sub(a).normalize(); ray.set(a, b); const hit = ray.intersectObjects(parts, false)[0]; if (!hit) continue;
      const o = new THREE.Mesh(new THREE.PlaneGeometry(36, 29), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      rig.worldToLocal(o.position.copy(hit.point)); const n = new THREE.Vector3(0, 1, 0.1).normalize(); o.position.addScaledVector(n, 2.6);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); o.rotateZ(x * 1.7); o.visible = false; o.castShadow = false; rig.add(o); R.holes.push({ o, at, k: 0, next: 0 });
    }
    R.fires = W.fires.map(([x, y, z, r, at], k) => ({ ...R.card(rig, x, y, z, r, 0, 0.2 + k * 0.3), at, g: 0 }));
    R.gone = 0; R.mastA = 0; R.mastV = 0;
  },
  holeMap() {
    if (this.shipHole) return this.shipHole; const c = document.createElement('canvas'); c.width = 128; c.height = 100; const g = c.getContext('2d'), rnd = this.seeded(23), N = 17;
    const ragged = (rx, ry, j) => { g.beginPath(); for (let k = 0; k < N * 2; k++) { const a = k / (N * 2) * 6.283, q = (k % 2 ? 1 - j : 1) * (0.86 + rnd() * 0.2); g[k ? 'lineTo' : 'moveTo'](64 + Math.cos(a) * rx * q, 50 + Math.sin(a) * ry * q); } g.closePath(); g.fill(); };
    g.fillStyle = '#6b6560'; ragged(60, 45, 0.3); g.fillStyle = '#4a2a20'; ragged(51, 37, 0.26); g.fillStyle = '#140b08'; ragged(43, 30, 0.2);
    const q = g.createRadialGradient(64, 60, 2, 64, 58, 34); q.addColorStop(0, 'rgba(255,150,40,.85)'); q.addColorStop(0.35, 'rgba(255,80,12,.45)'); q.addColorStop(1, 'rgba(255,60,0,0)'); g.fillStyle = q; g.globalCompositeOperation = 'source-atop'; g.beginPath(); g.ellipse(64, 58, 34, 22, 0, 0, 7); g.fill();
    g.strokeStyle = '#4a4a54'; g.lineWidth = 6; g.lineCap = 'round'; for (const [x, y, u, w] of [[22, 30, 52, 44], [104, 26, 80, 46], [96, 84, 78, 62]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(u, w); g.stroke(); }
    const t = new THREE.CanvasTexture(c); this.sharedMaps.add(t); return (this.shipHole = t);
  },
  rustWreck(R, m, B, s, t, dt, out) {
    if (!R.holes) { if (!s.kit.sled || !R.rig) return; this.wreckSetup(R, s); }
    const W = this.WRECK, want = 1 - Math.max(0, B.hp) / B.maxHp, ease = k => 1 - Math.exp(-dt * k); R.gone += (want - R.gone) * ease(5); const g = R.gone;
    R.S.uTorn.value = clamp(g * 1.12 - 0.06, 0, 1);
    for (const h of R.holes) {
      const on = want >= h.at; h.k = clamp(h.k + (on ? dt * 6 : -dt * 6), 0, 1); h.o.visible = h.k > 0; if (!on) continue;
      if (!h.hit) { h.hit = true; for (let k = 0; k < 5; k++) this.rustPuff(R, h.o, k % 2 ? '#4a3a2e' : '#a39a94', 16, 34, 40); }
      h.o.scale.setScalar(h.k * (1.05 - 0.25 * h.k)); h.o.material.color.setScalar(0.86 + 0.14 * Math.sin(t * 13 + h.at * 40));
      if (t > h.next && g > 0.3) { h.next = t + 0.5 - 0.3 * g + Math.random() * 0.3; this.rustPuff(R, h.o, g > 0.7 ? '#26211f' : '#5e554e', 13 + 9 * g, 36); }
    }
    for (const f of R.fires) { f.g += ((want >= f.at || (out && R.die < 2.5) ? 1 : 0) - f.g) * ease(3); const k = f.g * (0.95 + 0.1 * Math.sin(t * 9 + f.at * 30)); f.c.visible = k > 0.04; if (f.c.visible) { f.U.uT.value = t + f.at * 7; f.U.uK.value = k; f.U.uR.value = f.r * k; f.c.position.y = f.y + f.r * k * 0.62; } }
    // the funnel: it cracks, topples outward and lies there, still burning
    if (want >= W.mast || out) {
      if (!R.snapped) { R.snapped = true; R.mastV = -0.7; m.burst(s.g.position.x + ARENA.CX + 90, s.g.position.z + ARENA.CY, '#ff9a4a', 20, 260); Sound.wall(500); for (let k = 0; k < 6; k++) this.rustPuff(R, R.mastTop, '#4a423d', 18, 30); }
      for (let r = dt; r > 1e-5; r -= 0.012) { const h = Math.min(0.012, r), rest = -1.12; R.mastV += (R.mastA > rest ? -7 * Math.sin(Math.max(0.12, -R.mastA)) : (rest - R.mastA) * 260 - R.mastV * 9) * h; R.mastA += R.mastV * h; }
    }
    R.mastTop.rotation.set(0.1 * Math.min(1, -R.mastA), 0, R.mastA);
    if (out || m.cine > 0) return;
    const e = g * g, sway = 0.02 * e * Math.sin(t * 1.3), hull = s.kit.sled; // she settles, heeling towards the broken funnel
    hull.rotation.z -= W.list * e - sway; hull.position.y -= W.sag * e; s.bot.rotation.z -= W.list * e * 0.7 - sway; s.bot.position.y -= W.sag * e;
    const k = clamp(1 - m.countdown / 0.8, 0, 1), back = (B.def.giant.back || 0) * k * k * (3 - 2 * k); s.bot.rotation.x -= back; if (R.hat && !R.lostHat) R.hat.o.rotation.x -= back * 0.9; // (his face up to the camera)
  },

  // ---------- his flagship (stage 5) ----------
  // The arena is the main deck of a huge warship of black iron (tools/blender/flagship.py) flying through the dusk, bow ahead behind him:
  // three furnaces in the forecastle's front, two chimneys burning, his black and red sails, a broadside of guns down either side, paddle
  // wheels beating, clouds rushing past, the rest of his fleet further off. Whenever somebody scores the furnaces roar and the broadsides
  // fire, gun after gun. In the storm she rolls, fires break out on deck and her sails burn away.
  buildFlagship(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#b8a4c0', ground: '#8a4228', sun: '#ffbe8c', fog: [3000, 8200], seed: 1718 }), { C, V, rnd, G, put, own, lamp } = K, ZF = 175, turn = Math.PI / 2;
    this.camera.far = 9000; this.camera.updateProjectionMatrix();
    Object.assign(C, { fires: [], hue: { lo: { value: new THREE.Color('#d8300a') }, mid: { value: new THREE.Color('#ff7a18') }, hi: { value: new THREE.Color('#fff0b0') } }, guns: [], stream: [], fleet: [], clock: 0 });
    this.scene.fog.color.set('#7c3a30');
    // the clouds she flies through: a floor of them far below, banks on either side
    const puff = this.puffTexture(), few = this.lite(), wide = this.cinematic ? 1900 : 1500;
    for (let k = 0; k < (few ? 18 : 30); k++) { const s = 1000 + rnd() * 1100, o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: puff, color: bd.cloud, transparent: true, opacity: 0, depthWrite: false, fog: false })); o.rotation.x = -turn; o.scale.set(s, s * 0.8, 1); o.position.set((rnd() - 0.5) * 5600, -1150 + rnd() * 330, 0); group.add(o); C.stream.push({ o, v: 420 + rnd() * 120, z0: rnd() * 7000, a: 0.95 }); }
    for (let k = 0; k < (few ? 10 : 18); k++) { const s = 700 + rnd() * 900, o = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: bd.cloud, transparent: true, opacity: 0, depthWrite: false, fog: false })); o.scale.set(s * 1.5, s * 0.75, 1); o.position.set((k % 2 ? 1 : -1) * (wide + rnd() * 1500), -620 + rnd() * 520, 0); group.add(o); C.stream.push({ o, v: 560 + rnd() * 200, z0: rnd() * 7000, a: 0.7 }); }
    if (!this.models.flagship) return;
    const M = this.models.flagship, mats = n => { const L = []; M.traverse(o => { if (o.isMesh && o.material.name === n && !L.includes(o.material)) L.push(o.material); }); return L; }; C.win = mats('FsWindow'); C.coals = mats('FsGlow');
    own('FsShip', 0, G, 0); own('FsFore', 0, G, 0);
    // the furnaces: fire behind the bars, its light spilling over the deck
    const spill = (x, z, w, d, y = G + 7) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: this.haloMap(), color: '#ff5a14', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); o.rotation.x = -turn; o.position.set(x, y, z); o.renderOrder = 1; group.add(o); C.spills.push(o); }; C.spills = [];
    C.mouth = { uT: { value: 0 }, uHeat: { value: 0.5 } }; C.roar = [];
    for (const [x, r] of [[0, 84], [-350, 66], [350, 66]]) {
      const o = new THREE.Mesh(new THREE.CircleGeometry(r, 36), new THREE.ShaderMaterial({ uniforms: C.mouth, vertexShader: `varying vec2 vP; varying float vS; void main() { vP = position.xy / ${r}.0; vS = modelMatrix[3].x * 0.01; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: 'uniform float uT, uHeat; varying vec2 vP; varying float vS;\n' + this.SUN_NOISE + `void main() { float r = length(vP), n = fbm(vec3(vP.x * 2.4 + vS, vP.y * 1.9 - uT * 1.1, uT * 0.3)), m = fbm(vec3(vP * 4.6 + n * 2.0 + vS, uT * 0.6));
        float h = clamp((n * 0.8 + m * 0.4 - 0.3 + 0.25 * uHeat) * 1.6 + (0.3 - 0.45 * r - 0.4 * vP.y) * (0.5 + uHeat), 0.0, 1.3); vec3 c = mix(vec3(0.09, 0.015, 0.01), vec3(0.78, 0.13, 0.02), smoothstep(0.03, 0.36, h)); c = mix(c, vec3(1.0, 0.5, 0.1), smoothstep(0.3, 0.72, h)); c = mix(c, vec3(1.0, 0.94, 0.7), smoothstep(0.75, 1.2, h)); gl_FragColor = vec4(c, 1.0); }` }));
      o.position.set(x, G + 86, -838); group.add(o); C.roar.push(lamp('#ff6a1c', r * 6, x, G + 95, -800, null)); spill(x, -700, r * 6.5, 330);
    }
    // chimneys, the foremast and her sails, his flag
    for (const s of [-1, 1]) { own('FsFunnel', s * 400, G + ZF, -1020, 1, s); this.castleFire(C, group, s * 400, G + ZF + 600, -1020, 118, s * 0.7, 3.4); }
    own('FsMast', 0, G + ZF, -1350); C.sails = [[950, 345, 640], [710, 375, 1040]].map(([w, h, y], k) => this.shipSail(C, group, w, h, G + ZF + y, -1314, k));
    this.flyFlag(C, group, 0, G + ZF + 1335, -1350, 250, 155).rotation.y = -0.75;
    // the broadsides, and what's between the guns
    for (const s of [-1, 1]) for (const [k, z] of [500, 180, -140, -460].entries()) { const o = own('FsGun', s * 712, G, z, 1, s > 0 ? 0 : Math.PI); put('FsPort', s * 788, z, 1, 0, G); C.guns.push({ o, s, k, x: s * 850, y: G + 62, z, at: -9 }); }
    for (const s of [-1, 1]) {
      put('FsGrate', s * 556, 20, 1, 0, G); spill(s * 556, 20, 300, 380, G + 14); for (const z of [345, -300]) put('FsShot', s * 566, z, 1, 0, G); put('FsBunker', s * 190, -690, 0.95, s * 0.12, G);
      for (const z of [345, 20, -300]) { put('FsLamp', s * 738, z, 1, 0, G); lamp('#ffa040', 170, s * 738, G + 186, z); } for (const x of [s * 490]) lamp('#ffa040', 170, x, G + ZF + 105, -872); lamp('#ffa040', 240, s * 575, G + 150, 1255);
      own('FsAnchor', s * 775, G - 480, -1080, 1, turn);
      const w = own('FsWheel', s * 930, G + 20, 50, 1, s > 0 ? 0 : Math.PI); this.rideSurface(w); C.wheels = [...(C.wheels || []), { o: w, s }]; own('FsArch', s * 930, G + 20, 50, 1, s > 0 ? 0 : Math.PI);
    }
    put('FsCapstan', 0, 720, 1, 0.3, G); own('FsHelm', 0, G, 1090); C.screw = own('FsScrew', 0, G - 340, 1420); this.rideSurface(C.screw);
    for (const y of [-8.5, -3.5, 1.5, 6.5]) for (const s of [-1, 1]) lamp('#ff6a1c', 420, s * 300, G - 610, -y * 100, C.spillsUp = C.spillsUp || []);
    K.done();
    // his fleet
    for (const [x, y, z, s, a] of [[-2300, -260, -1900, 1.5, 0.1], [2500, -60, -2500, 1.7, -0.08], [-3300, 120, -3900, 1.9, 0.05], [1900, -520, -4300, 1.6, 0], [2900, -420, -300, 1.3, -0.12]]) { const o = own('FsEscort', x, y, z, s, a); this.rideSurface(o); C.fleet.push({ o, y, k: x }); }
    // smoke off the chimneys, embers on the wind, gunsmoke; the fires that break out in the storm
    C.smoke = Array.from({ length: few ? 10 : 18 }, (_, k) => ({ s: K.sprite(this.smokeMap(), '#2c2228', false), d: k % 2 ? 1 : -1, ph: Math.floor(k / 2) / (few ? 5 : 9), r: rnd() * 6 })); for (const q of C.smoke) { q.s.visible = true; q.s.material.rotation = q.r; }
    { const n = C.nE = few ? 50 : 110, g = new THREE.BufferGeometry(); C.emb = Array.from({ length: n }, (_, k) => [(k % 2 ? 1 : -1) * (430 + rnd() * 900), 60 + rnd() * 850, rnd() * 2600, 380 + rnd() * 420, rnd() * 6]); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); C.embers = new THREE.Points(g, new THREE.PointsMaterial({ map: this.haloMap(), color: '#ff9a40', size: 17, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); C.embers.frustumCulled = false; group.add(C.embers); }
    C.puffs = Array.from({ length: 32 }, () => ({ s: K.sprite(this.smokeMap(), '#e0d4cc', false), t: 9, v: V(0, 0, 0) })); C.flash = C.guns.map(g => K.sprite(this.haloMap(), '#ffc060'));
    C.blaze = [[-620, G, 640, 70], [630, G, 610, 62], [-690, G, -590, 66], [240, G + ZF, -985, 84]].map(([x, y, z, r], k) => { const g = this.castleFire(C, group, x, y, z, r, 2 + k * 1.3, 3.2); g.scale.setScalar(0.001); C.fires[C.fires.length - 1].storm = g; return g; });
    if (this.match.boss && !this.cinematic) this.buildCoveStorm(bd, group);
  },
  // Her sails: black canvas with blood-red stripes, his burning anchor on them, patched and sooty; full of wind from behind. In the storm they
  // burn: holes eating outwards, their edges glowing.
  shipSailMap() {
    return this.canvasTex('shipSail', 1024, 512, (g, w, h, rnd) => {
      g.fillStyle = '#231a1e'; g.fillRect(0, 0, w, h); for (let k = 0; k < 7; k += 2) { g.fillStyle = '#6e1a18'; g.fillRect((k + 0.5) * w / 7.5, 0, w / 9, h); } for (let k = 1; k < 10; k++) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(k * w / 10, 0, 2, h); g.fillStyle = 'rgba(255,230,210,.07)'; g.fillRect(k * w / 10 + 2, 0, 2, h); }
      for (let k = 0; k < 420; k++) { const x = rnd() * w, y = rnd() * h, r = 10 + rnd() * 60, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${rnd() < 0.7 ? '0,0,0' : '210,130,100'},${0.05 + rnd() * 0.08})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
      const c = w / 2, d = h * 0.53; g.save(); g.translate(c, d); g.scale(1.9, 1.9); // the burning anchor
      const fl = e => { g.beginPath(); g.moveTo(-50 + e, 34); g.bezierCurveTo(-78 + e, -6, -42, -26, -46, -62 + e); g.bezierCurveTo(-26, -48, -20, -34, -18, -22); g.bezierCurveTo(-14, -54, -6, -70, 8, -88 + e * 1.6); g.bezierCurveTo(10, -62, 26, -50, 24, -24); g.bezierCurveTo(34, -32, 42, -44, 46, -58 + e); g.bezierCurveTo(46, -28, 76 - e, -6, 50 - e, 34); g.quadraticCurveTo(0, 78 - e, -50 + e, 34); g.fill(); };
      g.fillStyle = '#c8481c'; fl(0); g.fillStyle = '#f0902c'; fl(13); g.lineCap = g.lineJoin = 'round'; for (const [k, t] of [['#171014', 21], ['#ecdcb8', 12]]) { g.strokeStyle = k; g.lineWidth = t; g.beginPath(); g.moveTo(0, -40); g.lineTo(0, 58); g.moveTo(-30, -24); g.lineTo(30, -24); g.moveTo(-48, 18); g.quadraticCurveTo(-38, 58, 0, 60); g.quadraticCurveTo(38, 58, 48, 18); g.stroke(); g.beginPath(); g.arc(0, -53, 12, 0, 7); g.stroke(); } g.restore();
      for (const [x, y, a, r] of [[150, 380, 74, 0.1], [850, 130, 66, -0.14], [760, 410, 52, 0.2]]) { g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = '#3c2a2c'; g.fillRect(-a / 2, -a / 2, a, a); g.strokeStyle = '#c8a888'; g.lineWidth = 3; g.setLineDash([9, 7]); g.strokeRect(-a / 2 + 5, -a / 2 + 5, a - 10, a - 10); g.restore(); }
    });
  },
  shipSail(C, group, w, h, y, z, k) {
    const U = C.sailU = C.sailU || { uT: { value: 0 }, uWind: { value: 0.5 }, uBurn: { value: 0 } }, tex = this.shipSailMap(), m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.22 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `uniform float uT, uWind; varying vec2 vQ;
        vec3 sail(vec2 q) { float x = q.x - 0.5, v = 1.0 - q.y, a = uT * (1.2 + 1.4 * uWind), full = sin(3.1416 * q.x) * sin(3.1416 * (0.12 + 0.72 * v));
          float b = full * (0.34 + 0.1 * uWind + 0.03 * sin(a) + 0.02 * sin(a * 2.3)) + 0.012 * v * sin(x * 24.0 + a * 4.0) + 0.02 * v * uWind * sin(v * 9.0 - a * 5.0 + x * 5.0); // (held along the yard and at its two lower corners)
          return vec3(x * (1.0 + 0.04 * v), -v * (0.96 + 0.02 * sin(a)) + 0.13 * v * v * cos(3.1416 * x) , -b); }
        ` + sh.vertexShader.replace('#include <beginnormal_vertex>', 'vQ = uv; vec3 hP = sail(uv); vec3 objectNormal = normalize(cross(sail(uv + vec2(0.01, 0.0)) - hP, sail(uv + vec2(0.0, 0.01)) - hP));').replace('#include <begin_vertex>', 'vec3 transformed = hP;');
      sh.fragmentShader = 'uniform float uT, uBurn; varying vec2 vQ;\n' + this.SUN_NOISE + '\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', `
        float tn = 0.65 * n3(vec3(vQ * vec2(5.0, 3.2), ${(k * 7 + 1).toFixed(1)})) + 0.35 * n3(vec3(vQ * vec2(15.0, 10.0), 4.0)) + 0.14 * (0.5 - vQ.y), rip = tn - (0.86 - 0.34 * uBurn); if (rip > 0.0) discard; // (already holed; the foot goes first)
        float ember = smoothstep(-0.05, 0.0, rip) * step(0.01, uBurn); diffuseColor.rgb *= 1.0 - 0.8 * smoothstep(-0.12, 0.0, rip);`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0, 0.34, 0.05) * ember * (1.2 + 0.6 * sin(uT * 9.0 + vQ.x * 40.0));');
    };
    m.customProgramCacheKey = () => 'shipsail' + k; const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 30, 16), m); o.position.set(0, y, z); o.scale.set(w, h, h); o.frustumCulled = false; o.castShadow = false; group.add(o); return o;
  },
  // A flag on a pole at x, y, z (its top corner), streaming to +x.
  flyFlag(C, group, x, y, z, w, h) {
    const U = C.flagU = { uT: { value: 0 }, uWind: { value: 0.6 } }, tex = this.flagMap(), m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 });
    m.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = 'uniform float uT, uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `float fa = uv.x, fp = fa * 6.5 - uT * (3.2 + 4.0 * uWind); vec3 transformed = vec3(fa * (0.97 - 0.05 * sin(fp)), position.y - 0.5 - fa * fa * (0.42 - 0.34 * uWind) + 0.03 * fa * sin(fp * 0.7), fa * (0.09 + 0.08 * uWind) * sin(fp + uv.y));`); };
    m.customProgramCacheKey = () => 'hideflag'; const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 22, 8), m); o.position.set(x, y, z); o.scale.set(w, h, w); o.frustumCulled = false; group.add(o); return o;
  },
  updateFlagship(m, C) {
    const { t: mt, h, u } = this.homeHeat(m, C, 1.7), bd = this.backdrop, B = m.boss, k = bd.storm ? bd.storm.k : 0, rage = B && B.hp > 0 && B.phase > 1 ? 1 : 0, dt = m.slowT > 0 ? 0.35 / 60 : 1 / 60, t = C.clock += dt, G = -60; // (her own clock: under way through his entrance too)
    for (const q of C.stream) { const z = (q.z0 + t * q.v * (1 + 0.5 * k)) % 7000, f = z / 7000; q.o.position.z = -4600 + z; q.o.material.opacity = q.a * Math.min(1, f * 5) * Math.min(1, (1 - f) * 6); }
    this.deckRoll = (0.0035 + 0.013 * k) * Math.sin(t * (0.55 + 0.35 * k)) + 0.004 * k * Math.sin(t * 2.1);
    if (!C.win) return;
    const fl = 1 + 0.14 * Math.sin(t * 11) * Math.sin(t * 7.3), hot = Math.min(1.5, 0.45 + 0.3 * rage + 0.85 * h);
    C.mouth.uT.value = t; C.mouth.uHeat.value = hot; for (const l of C.roar) l.material.opacity = Math.min(1, 0.5 * hot * fl); for (const s of C.spills) s.material.opacity = Math.min(0.9, 0.52 * hot * fl);
    for (const q of C.coals) q.emissiveIntensity = (0.2 + 0.95 * hot) * fl; for (const q of C.win) q.emissiveIntensity = 0.95 + 0.4 * k + 0.4 * h;
    C.lamps.forEach((l, j) => { l.material.opacity = Math.min(1, 0.42 + 0.3 * k + 0.05 * Math.sin(t * 13 + j) + 0.04 * Math.sin(t * 2.3 + j * 2)); }); for (const l of C.spillsUp) l.material.opacity = 0.7 * fl;
    for (const f of C.fires) { const q = 1 + 0.12 * Math.sin(t * 11 + f.k * 9) * Math.sin(t * 7.3 + f.k * 5), W = f.storm ? 0.3 : 0.25 * rage + h; if (f.storm) f.storm.scale.setScalar(Math.max(0.001, clamp(k * 1.6 - 0.5, 0, 1))); for (const c of f.cards) { c.U.uT.value = t + f.k; c.U.uK.value = 0.78 + 0.35 * W; c.U.uR.value = c.r * (0.95 + 0.4 * W) * q; } f.h.scale.setScalar(f.r * f.glow * q * (1 + 0.25 * W)); f.h.material.opacity = f.storm && k < 0.3 ? 0 : 0.4 + 0.15 * W; }
    for (const w of C.wheels) w.o.rotation.x -= w.s * dt * (1.5 + 0.6 * k + 1.2 * h); C.screw.rotation.z += dt * (5 + 4 * h);
    C.sailU.uT.value = t; C.sailU.uWind.value = 0.45 + 0.55 * k; C.sailU.uBurn.value = k; if (C.flagU) { C.flagU.uT.value = t; C.flagU.uWind.value = 0.75 + 0.25 * k; }
    for (const f of C.fleet) { f.o.position.y = f.y + 26 * Math.sin(t * 0.4 + f.k); f.o.rotation.z = (0.03 + 0.05 * k) * Math.sin(t * 0.6 + f.k); }
    for (const q of C.smoke) { const f = (t * 0.2 + q.ph) % 1, e = Math.max(0, 1 - f * 5); q.s.position.set(q.d * (400 + 330 * f) + 30 * Math.sin(t + q.r) * f, G + 860 + 420 * f * (1 - 0.3 * f), -1000 + 760 * f * f); q.s.scale.setScalar(150 + 430 * f); q.s.material.opacity = 0.62 * Math.min(1, f * 7) * (1 - f) * (1 - f * 0.3); q.s.material.color.setRGB(0.17 + 0.6 * e, 0.13 + 0.2 * e, 0.15 + 0.02 * e); }
    { const P = C.embers.geometry.attributes.position.array; C.emb.forEach((e, n) => { const z = (e[2] + t * e[3] * (1 + 0.4 * k)) % 2600, i = n * 3; P[i] = e[0] + 40 * Math.sin(t * 1.3 + e[4]); P[i + 1] = e[1] + 30 * Math.sin(t * 2.1 + e[4] * 3) + z * 0.05; P[i + 2] = -1500 + z; }); C.embers.geometry.attributes.position.needsUpdate = true; C.embers.material.opacity = 0.75 + 0.25 * h; }
    // the broadsides: from the bow back, both sides at once
    C.guns.forEach((g, j) => {
      const v = u - 0.1 - (3 - g.k) * 0.13; if (v >= 0 && v < 0.25 && mt - g.at > 1.5) { g.at = mt; for (let n = 0; n < 4; n++) { const q = C.puffs.find(q => q.t > 1.5); if (q) { q.t = 0; q.s.position.set(g.x, g.y, g.z); q.v.set(g.s * (240 + 190 * n), 70 + Math.random() * 110, 20 + Math.random() * 80); q.s.material.color.set(n ? '#d8ccc4' : '#ffb050'); } } }
      const r = mt - g.at; g.o.position.x = g.s * (712 - (r < 0.8 ? 46 * Math.sin(Math.min(1, r / 0.08) * Math.PI / 2) * (1 - r / 0.8) : 0)); const f = C.flash[j]; f.visible = r < 0.16; if (f.visible) { f.position.set(g.x + g.s * 30, g.y, g.z); f.scale.setScalar(900 * (1 - r * 3)); f.material.opacity = 1 - r / 0.16; }
    });
    for (const q of C.puffs) { q.t += dt; q.s.visible = q.t < 1.5; if (!q.s.visible) continue; q.v.x *= Math.max(0, 1 - 2.4 * dt); q.v.z += 420 * dt; q.s.position.addScaledVector(q.v, dt); q.s.scale.setScalar(130 + 270 * q.t); q.s.material.opacity = 0.85 * Math.min(1, q.t * 16) * (1 - q.t / 1.5); }
  },

  // ---------- the storm (his second half) ----------
  // Built with the ship and hidden till he goes into his second phase (so nothing has to be made ready mid-fight): then the sky
  // blackens, the light goes cold, rain drives across, lightning strikes, the ship rolls and burns, and squalls sweep the deck.
  buildCoveStorm(bd, group) {
    const C = this.backdrop.storm = { k: 0, t: null, sky: -1, flash: 0, next: 2, rnd: this.seeded(77), sun0: this.sun.intensity, hemi0: this.sky.intensity };
    const n = this.lite() ? 260 : 520, P = new Float32Array(n * 6), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    C.drops = Array.from({ length: n }, () => [(C.rnd() - 0.5) * 1900, C.rnd() * 900 - 40, -1100 + C.rnd() * 1800, 1000 + C.rnd() * 500]);
    C.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#cfe2f0', transparent: true, opacity: 0, depthWrite: false, fog: false })); C.rain.frustumCulled = false; C.rain.visible = false; group.add(C.rain);
    const mat = this.fxMat('fx_arc', '#e4f4ff', 1); mat.fog = false; C.bolt = this.makeArc(group, new THREE.Vector3(0, 1100, -2600), new THREE.Vector3(60, -60, -2600), 260, mat);
    // the squall: one bank of storm cloud rolling over the deck, its crest in front (s 0) and rags of it trailing off behind (s 1)
    const S = ARENA.S, U = C.U = { uT: { value: 0 }, uX: { value: 0 }, uDir: { value: 1 }, uOn: { value: 0 }, uHalf: { value: S / 2 } }, geo = new THREE.PlaneGeometry(1, 1, 44, 36);
    C.wave = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: this.SUN_NOISE + `uniform float uT, uX, uDir, uHalf; varying float vS, vH, vX; varying vec2 vP; void main() {
        float s = position.x + 0.5, z = mix(-uHalf + 66.0, uHalf - 92.0, position.y + 0.5), wob = 26.0 * (n3(vec3(z * 0.012, uT * 0.8, 1.0)) - 0.5) + 10.0 * sin(z * 0.02 + uT * 2.0);
        float crest = smoothstep(0.0, 0.13, s) * (1.0 - smoothstep(0.13, 0.42, s)), h = crest * (30.0 + 12.0 * n3(vec3(z * 0.03, uT * 1.6, 5.0))) + 2.0 + 1.5 * sin(s * 30.0 - uT * 6.0) * (1.0 - s);
        vS = s; vH = crest; float x = uX + uDir * (45.0 + wob - s * 330.0); vX = x; vP = vec2(x, z); gl_Position = projectionMatrix * modelViewMatrix * vec4(x, h, z, 1.0); }`,
      fragmentShader: this.SUN_NOISE + `uniform float uT, uOn, uDir, uHalf; varying float vS, vH, vX; varying vec2 vP; void main() {
        if (abs(vX) > uHalf - 6.0) discard; float a = n3(vec3(vP * 0.016 + vec2(-uDir * uT * 0.5, 0.0), uT * 0.5)), b = n3(vec3(vP * 0.042 + 7.0, uT * 0.9)), e = n3(vec3(vP * 0.1 + 3.0, uT * 1.2)), q = 0.5 * a + 0.32 * b + 0.18 * e;
        float d = smoothstep(0.3, 0.62, q + 0.34 * (1.0 - smoothstep(0.0, 0.5, vS)) - 0.22 * smoothstep(0.35, 1.0, vS)); // (thick at its front, torn to rags behind)
        vec3 c = mix(vec3(0.13, 0.16, 0.22), vec3(0.62, 0.7, 0.8), clamp(vH * 0.55 + (q - 0.35) * 1.3, 0.0, 1.0));
        float al = d * 0.86 * smoothstep(0.0, 0.07, vS) * (1.0 - smoothstep(0.55, 1.0, vS)); gl_FragColor = vec4(c, al * uOn); }` }));
    C.wave.frustumCulled = false; C.wave.visible = false; C.wave.renderOrder = 3; this.root.add(C.wave);
    C.bank = Array.from({ length: 22 }, (_, k) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap(), color: k % 3 ? '#8c9aac' : '#5a6676', transparent: true, opacity: 0, depthWrite: false, fog: false })); s.visible = false; s.renderOrder = 4; this.root.add(s); return { s, z: (k + 0.5) / 22, b: C.rnd(), r: C.rnd() * 6 }; }); // (puffs rolling along its front)
C.c = { top: ['#17111f', '#05070c'], mid: ['#5a2430', '#161d2a'], bottom: ['#c85a30', '#3c4858'], haze: ['#7c3a30', '#222b38'], cloud: ['#d08a68', '#56616f'], sun: ['#ffbe8c', '#b8c8e0'], hemi: ['#b8a4c0', '#94a6c0'], ground: ['#8a4228', '#6a3a28'] };
    for (const k in C.c) C.c[k] = C.c[k].map(q => new THREE.Color(q)); C.tmp = new THREE.Color();
  },
  updateCoveStorm(m, bd, C) {
    const B = m.boss, t = m.time + (m.winner ? m.victoryT : 0), dt = C.t == null ? 0 : clamp(t - C.t, 0, 0.05); C.t = t;
    const on = B && B.phase > 1 && B.hp > 0; C.k = clamp(C.k + dt * (on ? 0.42 : -0.3), 0, 1); const k = C.k * C.k * (3 - 2 * C.k), mix = q => C.tmp.copy(C.c[q][0]).lerp(C.c[q][1], k); // (beaten, the sun comes out again)
    if (Math.abs(k - C.sky) > 0.02 || (k !== C.sky && (k === 0 || k === 1))) {
      C.sky = k; const g = bd.skyCanvas.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 256); q.addColorStop(0, mix('top').getStyle()); q.addColorStop(0.5, mix('mid').getStyle()); q.addColorStop(1, mix('bottom').getStyle()); g.fillStyle = q; g.fillRect(0, 0, 4, 256); this.scene.background.needsUpdate = true;
      this.scene.fog.color.copy(mix('haze')); for (const q of bd.home.stream) q.o.material.color.copy(mix('cloud')); this.sun.color.copy(mix('sun')); this.sky.color.copy(mix('hemi')); this.sky.groundColor.copy(mix('ground'));
    }
    C.rain.visible = k > 0.02; C.bolt.mesh.visible = false; C.flash = Math.max(0, C.flash - dt * 2.4);
    this.sun.intensity = C.sun0 * (1 - 0.25 * k); this.sky.intensity = C.hemi0 * (1 - 0.1 * k) + 0.5 * C.flash * C.flash;
    if (C.rain.visible) {
      C.rain.material.opacity = 0.34 * k; const P = C.rain.geometry.attributes.position.array, w = 0.3;
      C.drops.forEach((d, n) => { d[1] -= d[3] * dt; if (d[1] < -60) d[1] += 940; const i = n * 6, x = d[0] + d[1] * w; P[i] = x; P[i + 1] = d[1]; P[i + 2] = d[2]; P[i + 3] = x + 34 * w; P[i + 4] = d[1] + 34; P[i + 5] = d[2]; }); C.rain.geometry.attributes.position.needsUpdate = true;
      if (on && k > 0.5 && (C.next -= dt) <= 0) { C.next = 5 + Math.random() * 6; C.flash = 1; const x = (Math.random() < 0.5 ? -1 : 1) * (300 + Math.random() * 1000); C.bolt.A.set(x + 160, 1100, -2600); C.bolt.B.set(x, -60, -2600); C.bolt.frame(Math.floor(Math.random() * 8)); Sound.play('ko', 0.12, 0.45); }
      if (C.flash > 0.45) { C.bolt.mesh.visible = true; C.bolt.face(this.camera.position); }
    }
    const w = B && B.wave, wd = B && B.def.waves; C.wave.visible = !!w && w.t >= wd.warn;
    if (C.wave.visible) { C.U.uT.value = t; C.U.uX.value = w.x - ARENA.CX; C.U.uDir.value = w.dir; C.U.uOn.value = 1; }
    for (const q of C.bank) { q.s.visible = C.wave.visible; if (!q.s.visible) continue; const H = ARENA.S / 2, x = w.x - ARENA.CX + w.dir * (24 - 105 * q.b) + 10 * Math.sin(t * 2 + q.r), y = 24 + 20 * Math.abs(Math.sin(t * 1.7 + q.r)); q.s.position.set(x, y, -H + 95 + q.z * (H * 2 - 215)); q.s.scale.setScalar(82 + 46 * q.b); q.s.material.rotation = q.r - w.dir * t * 1.6; q.s.material.opacity = 0.5 * clamp((H - 20 - Math.abs(x)) / 60, 0, 1); }
  },
  rustPuff(R, at, color, size, rise, fwd = 0) {
    const q = at && R.puffs.find(o => o.life <= 0); if (!q) return;
    this.root.worldToLocal(at.getWorldPosition(q.s.position)); const S = R.k || 1; size *= S; rise *= Math.sqrt(S); fwd *= S; const n = size * 0.25; q.s.position.x += (Math.random() - 0.5) * n; q.s.position.z += (Math.random() - 0.5) * n;
    q.v.set((Math.random() - 0.5) * 16, rise * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * 12 + fwd); q.life = q.max = 0.9 + Math.random() * 0.7; q.size = size; q.a = 0.5 + Math.random() * 0.25; q.s.material.color.set(color); q.s.material.rotation = Math.random() * 6.28; q.s.visible = true;
  },
  rustSparks(R, t, dt, H, out) { // embers climbing out of his beard, a shower of them when he roars
    R.sparkDue = Math.min(10, R.sparkDue + dt * (out ? (R.die < 0.5 ? 60 : 0) : R.roar > 0.6 ? 70 : H * 13));
    const pos = R.pts.geometry.attributes.position, col = R.pts.geometry.attributes.color;
    R.sparks.forEach((q, k) => {
      if (q.life <= 0 && R.sparkDue >= 1 && R.glow) { R.sparkDue--; this.root.worldToLocal(R.glow.getWorldPosition(q.p)); q.p.x += (Math.random() - 0.5) * 66 * (R.k || 1); q.p.y += Math.random() * 22 * (R.k || 1); const b = (R.roar > 0.6 || out ? 2.2 : 1) * Math.sqrt(R.k || 1); q.v.set((Math.random() - 0.5) * 60 * b, 45 + Math.random() * 60 * b, 8 + Math.random() * 40 * b); q.life = q.max = 0.7 + Math.random() * 0.9; }
      if (q.life > 0) { q.life -= dt; q.v.x += Math.sin(t * 5 + k) * 60 * dt; q.v.multiplyScalar(Math.max(0, 1 - 1.1 * dt)); q.p.addScaledVector(q.v, dt); }
      const a = q.life > 0 ? q.life / q.max : 0; pos.setXYZ(k, q.p.x, a > 0 ? q.p.y : -9999, q.p.z); if (R.violet) col.setXYZ(k, 0.6 + 0.4 * a, 0.2 + 0.6 * a * a, 1); else col.setXYZ(k, 1, 0.25 + 0.6 * a, 0.05 + 0.3 * a * a);
    });
    pos.needsUpdate = col.needsUpdate = true;
  },
  rustParrot(R, t, dt, mood, out, ease) { // Polly: looks about, hops when he laughs, ducks when he's hit; when the ship goes down she's off
    const q = R.parrot; if (!q) return; const o = q.o;
    if (t > R.next) { R.next = t + 0.8 + Math.random() * 2.2; R.lookTo = (Math.random() * 2 - 1) * 0.75; if (Math.random() < 0.2) R.ruffle = t + 0.5; }
    const wild = mood === 'joy' || mood === 'roar' || mood === 'ouch' || mood === 'shock' || out;
    R.look += ((mood === 'dizzy' ? 0.7 * Math.sin(t * 9) : out ? 0 : R.lookTo) - R.look) * ease(9); R.flap += ((wild ? 0.8 + 0.6 * Math.sin(t * 27) : R.ruffle > t ? 0.3 + 0.25 * Math.sin(t * 30) : 0) - R.flap) * ease(30);
    R.wings.forEach((w, k) => { w.rotation.z = (k ? 1 : -1) * R.flap; }); o.rotation.y = R.look; o.rotation.x = mood === 'asleep' ? 0.4 : mood === 'joy' ? 0.16 * Math.sin(t * 18) : 0.05 * Math.sin(t * 2.7);
    const hop = mood === 'joy' ? 0.02 * Math.abs(Math.sin(t * 13)) : mood === 'roar' || mood === 'shock' ? 0.05 + 0.01 * Math.sin(t * 27) : 0, f = out ? Math.max(0, R.die - 0.25) : 0;
    o.position.set(q.x + f * 0.55, q.y + hop + f * 0.85 + f * f * 0.5, q.z - f * f * 0.5); o.visible = f < 3;
  },
  rustHat(R, s, m, dt) {
    const o = R.hat.o;
    if (!R.lostHat) { if (R.die < 0.45) return;
      o.updateWorldMatrix(true, false); const g = new THREE.Group(); o.matrixWorld.decompose(g.position, g.quaternion, g.scale); this.root.worldToLocal(g.position); this.root.add(g); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.parent.remove(o); g.add(o);
      const n = SIDES[m.boss.p.i]; R.lostHat = { g, v: new THREE.Vector3(n.nx * 42, 330, n.ny * 42), w: 0, r: 0, down: false, e: new THREE.Euler().setFromQuaternion(g.quaternion, 'YXZ') }; }
    const L = R.lostHat, g = L.g;
    if (!L.down) { L.v.y -= 390 * dt; g.position.addScaledVector(L.v, dt); L.r = Math.min(1, L.r + dt * 0.62); g.rotation.set(L.e.x * (1 - L.r) + L.r * Math.PI * 2, L.e.y + L.r * 0.7, L.e.z * (1 - L.r), 'YXZ'); if (g.position.y < 9 && L.v.y < 0) { L.down = true; L.at = R.t; g.position.y = 9; m.burst(g.position.x + ARENA.CX, g.position.z + ARENA.CY, '#9aa3b8', 10, 120); } }
    else { const a = R.t - L.at; g.position.y = 9 + 14 * Math.abs(Math.sin(a * 9)) * Math.exp(-a * 5); g.rotation.x = 0.1 * Math.sin(a * 11) * Math.exp(-a * 3); g.rotation.z = 0.12 * Math.sin(a * 8) * Math.exp(-a * 2.4); } // (rocking to rest)
  },

  // ---------- Rustbeard as a bot you can play ----------
  // The same captain, sled-sized (riderModel makes it, pilotFx's `furnace`): his moods come from the match like any bot's.
  // In a menu picture he just burns quietly; smoke and sparks start with a match.
  rustPilot(pilot, sled) {
    const kit = { sled }, R = this.rustParts({ bot: pilot }, kit); R.k = 0.34; R.lit = true; R.heat = 0.5; this.rustBoat(R, kit);
    R.halo.visible = false; pilot.updateMatrixWorld(true); R.live = false; const f = { R, nod: 0, tilt: 0, p: null };
    this.rustLive(f, 0, false, null, false); return f;
  },
  updateFurnace(fx, t, off, p, down) { const f = fx.furnace; if (f.boss) return; this.rustLive(f, t, off, p, down); },
  rustLive(f, t, off, p, down) {
    const R = f.R, play = !!(p && p.u != null), dt = R.t == null ? 0 : clamp(t - R.t, 0, 0.05), ease = k => 1 - Math.exp(-dt * k); R.t = t;
    if (play && !R.puffs) { this.rustPool(R, 14, 20); R.halo.visible = true; }
    const num = k => (p && p[k]) || 0, out = !!down, won = play && this.match && this.match.winner === p, keg = !!(p && p.keg);
    if (num('ouch') > (R.ouch || 0) + 0.2) { R.hopV = 1.3; R.jolt = 1; if (play) for (let k = 0; k < 3; k++) this.rustPuff(R, R.stack, '#4a423d', 20, 70); } R.ouch = num('ouch');
    if (keg && !R.keg) { R.roar = 0.9; R.hopV = 1.4; } R.keg = keg; // (he bellows as the keg rolls out)
    const h = play && p.hit && p.hit.at; if (h && h !== R.hitAt) { R.hitAt = h; R.muz = 0.16; R.gulp = 0.3; } R.muz = Math.max(0, (R.muz || 0) - dt);
    for (const k of ['roar', 'gulp']) R[k] = Math.max(0, R[k] - dt); R.jolt = Math.max(0, (R.jolt || 0) - dt * 1.6); if (!out) R.die = 0; else R.die += dt;
    const mood = out ? 'out' : R.ouch > 0 ? 'ouch' : num('stun') > 0 || num('freeze') > 0 ? 'dizzy' : R.roar > 0 ? 'roar' : num('joy') > 0 || won ? 'joy' : num('boostT') > 0 || num('goldT') > 0 ? 'rage' : keg ? 'focus' : play && p.lives <= p.maxLives * 0.25 ? 'worry' : 'calm', M = this.CAPTAIN_MOODS[mood];
    const want = off || out ? 0 : Math.max(0.12, 0.5 + M.heat + 0.05 * Math.sin(t * 2.2)); R.heat += (want - R.heat) * ease(out ? 1.6 : want > R.heat ? 7 : 2.6); const H = R.heat; R.U.uT.value = t; R.U.uHeat.value = H;
    const way = play && !out ? clamp((p.mv || 0) * (f.flip || 1) / 300, -1.6, 1.6) : 0; R.lag += (clamp(way, -1.3, 1.3) - R.lag) * ease(5); R.U.uSway.value = -R.lag + 0.12 * Math.sin(t * 0.9);
    const y = R.head.rotation.y, pose = this.rustPose(R, t, dt, mood, M, out, out ? 0 : 1, 0); R.head.rotation.y = y; f.nod = out ? 0 : R.head.rotation.x; f.tilt = out ? 0 : R.head.rotation.z;
    this.rustGlow(R, t, H, mood); for (const q of R.muzzle) q.emissiveIntensity = R.muz > 0 ? 3 : 0.02;
    R.full += ((num('boostT') > 0 || keg ? 1 : 0) - R.full) * ease(5); this.rustSteam(R, t, dt, way, H, out, false);
    if (R.puffs) { if (off && !out) { for (const q of R.puffs) q.s.visible = false; } else { if (t > R.puffT) { R.puffT = t + (out ? 0.2 : 0.4); this.rustPuff(R, R.stack, out ? '#1f1b19' : '#857c74', 14 + 8 * H, 42 + 30 * H); } this.rustDrift(R, t, dt); this.rustSparks(R, t, dt, off ? 0 : H, false); } }
    if (R.face && (!play || this.frameNo % 2 || mood !== R.drawn)) { R.drawn = mood; this.rustFace(R, mood, pose.Q, pose.open, t, clamp(pose.turn / 0.6, -1, 1), H); }
  },
  // Powder Keg (Match.kegBlast): an iron keg rolling along in front of his core, to where the next bolt is headed.
  placeKegs(m) {
    m.players.forEach((p, i) => {
      if (!p.ability || p.char.ability !== 'keg') return; const s = this.sleds[i]; if (!s) return;
      const o = s.keg = s.keg || this.makeKeg(), g = p.alive && p.keg; o.g.visible = !!g; if (!g) { s.kegU = null; return; }
      const [x, y] = toWorld(p.i, g.u, 9), n = SIDES[p.i], left = g.t, t = m.time, age = p.ability.dur - left;
      if (s.kegU == null) { s.kegU = g.u; s.kegR = 0; } s.kegR += (g.u - s.kegU) / 17; s.kegU = g.u;
      const drop = Math.max(0, 1 - age / 0.35), hot = left < 1.5 ? 1 : 0; o.g.scale.setScalar(1.05);
      o.g.position.set(x - ARENA.CX, 18 + 90 * drop * drop, y - ARENA.CY); o.g.rotation.set(0, Math.atan2(n.nx, n.ny), 0); o.roll.rotation.set(Math.PI / 2, s.kegR, 0, 'XYZ');
      const on = Math.sin(t * (10 + 20 * hot)) > 0; o.spark.material.color.set(on ? '#ffffff' : '#ff7a1a'); o.spark.scale.setScalar(on ? 1.3 : 1); o.halo.material.opacity = 0.6 + (on ? 0.25 : 0);
    });
  },

  // His face, in fire on the dark glass. The spyglass covers the right half: one eye there is, on the left, and the mouth
  // along the bottom, under his moustache.
  rustFace(R, mood, Q, open, t, look, H) {
    const F = R.face, g = F.g, lit = clamp(H * 1.7, 0, 1), hot = clamp(H, 0, 1.4);
    g.globalAlpha = 1; g.shadowBlur = 0;
    const bg = g.createRadialGradient(118, 150, 10, 118, 120, 170); bg.addColorStop(0, `rgb(${22 + 46 * hot},${9 + 11 * hot},5)`); bg.addColorStop(1, '#080403'); g.fillStyle = bg; g.fillRect(0, 0, 256, 200);
    if (lit < 0.04) { F.tex.needsUpdate = true; return; }
    g.globalAlpha = lit;
    const fire = (x, y, r) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, '#fff3c0'); q.addColorStop(0.38, '#ffc24a'); q.addColorStop(0.75, '#ff7a1c'); q.addColorStop(1, '#e8400c'); return q; };
    // ---- the eye
    const ex = 66, ey = 66, r = 37, E = Q.eye, blink = t > F.blink && t < F.blink + 0.14 ? 1 : 0; if (t > F.blink + 0.14) F.blink = t + 2 + Math.random() * 3.5;
    const wide = mood === 'ouch' || mood === 'shock' ? 1.08 : 1, jx = mood === 'ouch' ? Math.sin(t * 60) * 2 : 0, canBlink = !/ouch|shock|roar|dizzy|asleep|out|joy/.test(mood);
    g.save(); g.shadowColor = '#ff5a10'; g.shadowBlur = 16 + 8 * hot;
    if (mood === 'dizzy') { // a coil going round
      g.strokeStyle = '#ffb03a'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k * 0.36 + t * 7, q = 3 + k * 0.78; g[k ? 'lineTo' : 'moveTo'](ex + Math.cos(a) * q, ey + Math.sin(a) * q); } g.stroke();
    } else if (mood === 'out') { g.strokeStyle = '#ff8a2a'; g.lineWidth = 9; g.lineCap = 'round'; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(ex - 19, ey - 19 * d); g.lineTo(ex + 19, ey + 19 * d); g.stroke(); } }
    else {
      const top = canBlink && blink ? 0.96 : E[0], up = -r * wide + 2 * r * wide * top, lo = r * wide - 2 * r * wide * E[2], tilt = E[1] * r; // (the lids: straight edges, the upper one slanting down to his nose when he scowls)
      if (mood === 'rage' || mood === 'roar') { // flames licking up off it
        g.fillStyle = '#ff5a14'; for (let k = 0; k < 4; k++) { const x = ex - 26 + k * 17, h = 17 + 11 * Math.sin(t * 11 + k * 2.1); g.beginPath(); g.moveTo(x - 9, ey - 12); g.quadraticCurveTo(x - 5, ey - 28 - h * 0.4, x + 5 * Math.sin(t * 8 + k), ey - 30 - h); g.quadraticCurveTo(x + 8, ey - 28 - h * 0.3, x + 9, ey - 12); g.fill(); }
      }
      g.beginPath(); g.moveTo(ex - 60, ey + up - tilt); g.lineTo(ex + 60, ey + up + tilt); g.lineTo(ex + 60, ey + 70);
      if (E[2] > 0.02) { g.lineTo(ex + 60, ey + lo + 16); g.quadraticCurveTo(ex, ey + lo - 24 * E[2], ex - 60, ey + lo + 16); } else g.lineTo(ex - 60, ey + 70);
      g.closePath(); g.save(); g.clip(); g.fillStyle = fire(ex + jx, ey, r * 1.05); g.beginPath(); g.ellipse(ex + jx, ey, r * wide, r * wide * 1.02, 0, 0, 7); g.fill(); g.shadowBlur = 0;
      if (mood !== 'asleep') { const px = ex + jx + look * 12, py = ey + (mood === 'worry' ? 5 : 2), pr = 13 * E[3]; g.fillStyle = '#4a0f04'; g.beginPath(); g.ellipse(px, py, pr, pr * 1.2, 0, 0, 7); g.fill(); g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(px - pr * 0.35, py - pr * 0.5, Math.max(1.5, pr * 0.3), 0, 7); g.fill(); }
      g.restore();
    }
    g.restore();
    // ---- the mouth: an opening onto the fire (never anything that reads as teeth)
    const mx = 128, my = 170, w = Q.mouth[0], c = Q.mouth[2], h = 25 * open, wob = mood === 'dizzy' || mood === 'worry' ? 5 : mood === 'ouch' ? 3 : 0, N = 14;
    const y = (q, low) => my - c * 11 * (q * q * 2 - 0.9) - (low ? -1 : 0.75) * h * Math.sqrt(Math.max(0, 1 - q * q)) * (low ? 1 : 0.55) + wob * Math.sin(q * 9 + t * 11);
    g.shadowColor = '#ff5a10'; g.shadowBlur = 14; g.lineJoin = g.lineCap = 'round';
    g.beginPath(); for (let k = 0; k <= N; k++) { const q = k / N * 2 - 1; g[k ? 'lineTo' : 'moveTo'](mx + q * w, y(q, false)); }
    if (open > 0.12) { for (let k = N; k >= 0; k--) { const q = k / N * 2 - 1; g.lineTo(mx + q * w, y(q, true)); } g.closePath(); const f = 1 + 0.12 * Math.sin(t * 17) * Math.sin(t * 7.3), q = g.createRadialGradient(mx, my + 16, 2, mx, my + 8, w * 1.05 * f); q.addColorStop(0, '#fff0b4'); q.addColorStop(0.35, '#ffb53a'); q.addColorStop(0.75, '#ff6a18'); q.addColorStop(1, '#c8300a'); g.fillStyle = q; g.fill(); g.strokeStyle = '#ff6a18'; g.lineWidth = 5; g.stroke();
    } else { g.strokeStyle = '#ff9a34'; g.lineWidth = 8; g.stroke(); }
    g.globalAlpha = 1; g.shadowBlur = 0; F.tex.needsUpdate = true;
  },

  // A bolt he's holding: set on the rail in front of him, glowing in its place, whatever way he's facing.
  HOLD_X: { '-92': -46, 92: 46, '-68': 0, 68: -84, '-44': 84 },
  holdSpot(o, b) {
    const P = this.bossParts, s = P && P.sled; if (!P || !P.rb) return;
    const a = s.g.rotation.y, x = this.HOLD_X[b.grab.off] || 0, z = 54; // (along her, and out to her rail)
    o.position.set(s.g.position.x + Math.cos(a) * x + Math.sin(a) * z, s.g.position.y + 46, s.g.position.z - Math.sin(a) * x + Math.cos(a) * z);
  },

  // Where she is t seconds into his entrance, from her berth: off x, y, z, how far she's turned (yaw), and how much she's still at sea.
  // He swoops in out of the clouds on her port side, over the guns and the corner turret, her bow always pointing along his way, and settles.
  entryTime(m) { return Math.max(m.cineT || 0, 2.9 * clamp(1.1 - m.cine / 0.6, 0, 1)); }, // (skipped: she hurries in over what's left of it)
  captainEntry(t) {
    const k = clamp(t / 2.9, 0, 1), u = k * (1.5 - 0.5 * k * k), w = 1 - u, P = [[-2100, -900], [-650, -560], [-165, 0], [0, 0]];
    const at = i => w * w * w * P[0][i] + 3 * w * w * u * P[1][i] + 3 * w * u * u * P[2][i] + u * u * u * P[3][i], d = i => 3 * w * w * (P[1][i] - P[0][i]) + 6 * w * u * (P[2][i] - P[1][i]) + 3 * u * u * (P[3][i] - P[2][i]);
    const sea = clamp(w / 0.55, 0, 1), sm = sea * sea * (3 - 2 * sea); // (how much she's still in the air)
    return { x: at(0), z: at(1), y: 300 * sm, lift: -0.13 * Math.sin(Math.PI * sea), yaw: Math.atan2(-d(1), d(0)), sea };
  },

  // The camera on him: his entrance (low over the planks as she sails in, then up to his face as his fire catches), a push
  // in through the slow motion when he goes FULL SAIL, and a lean in to watch him sink. null: the usual view.
  captainCam(m, cp, cl) {
    const B = m.boss, P = this.bossParts, S = B.def.show, V = (x, y, z) => ({ x, y, z }), sm = k => k * k * (3 - 2 * k);
    const mix = (a, b, k) => V(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    const [sx, sy] = B.spot(CFG.paddleInset), n = SIDES[B.p.i], x = sx - ARENA.CX, z = sy - ARENA.CY, out = (d, h, side = 0) => V(x + n.nx * d + n.ny * side, h, z + n.ny * d + n.nx * side);
    if (m.cine > 0) {
      const t = m.cineT, E = this.captainEntry(this.entryTime(m)), ship = V(x + E.x, 118 + E.y, z + E.z), face = out(0, 158); // (it follows the ship in, then settles on his face)
      const keys = [[0, out(500, 62, -215), 0], [2.3, out(440, 100, -190), 0], [3.3, out(325, 178, -46), 1], [4.7, out(350, 186, -20), 1]];
      let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
      const [t0, p0, f0] = keys[i], [t1, p1, f1] = keys[i + 1], k = sm(clamp((t - t0) / (t1 - t0), 0, 1)), settle = sm(1 - clamp(m.cine / 1, 0, 1)), l0 = mix(ship, face, f0), l1 = mix(ship, face, f1);
      return { p: mix(mix(p0, p1, k), cp, settle), l: mix(mix(l0, l1, k), cl, settle) };
    }
    if (!P || this.camFor(m).fp) return null;
    const near = (d, h, side) => B.p.i === 2 ? out(d, h, side) : V(x * 0.6, h, z + d); // (on a side wall: from the player's side, or the view would swing right round)
    if (B.hp > 0 && m.slowT > 0) { const k = Math.sin(Math.PI * clamp(1 - m.slowT / S.phase, 0, 1)) * 0.6; return { p: mix(cp, near(400, 250, 0), k), l: mix(cl, out(0, 150), k) }; }
    if (B.hp <= 0) { P.koCam = (P.koCam || 0) + 1 / 60; const d = P.koCam, k = sm(clamp(d / 0.6, 0, 1)) * (1 - sm(clamp((d - 3) / 1.1, 0, 1))) * 0.55; if (k > 0.001) return { p: mix(cp, near(520, 330, 120), k), l: mix(cl, out(30, 90), k) }; }
    return null;
  },
});

// His flagship joins the homes' lists (boss: homeOf takes it without a stage's `home`).
{
  const H = Render3D.HOMES.pirate = { model: 'flagship', boss: true, make: 'Flagship', pillar: 'FsPillar', tile: 260, surfaces: ['weathered_planks', 'metal_plate_02', 'rusty_metal_02'], base: ['metal_plate_02', '#4a4850', 0.5, 0.45], wall: ['rusty_metal_02', '#a04c30', 0.6, 0.35], core: ['FsIron', 'FsBrass'] };
  Render3D.MODELS[H.model] = H.model; const W = Render3D.WORLDS.pirate; W[0] = [...new Set([...W[0], H.model])]; W[1] = [...new Set([...W[1], ...H.surfaces])]; Render3D.CORE_LOOK.pirate = H.core;
  Object.assign(Render3D.JUNGLE_SURFACES, {
    FsIron: ['metal_plate_02', '#50525e', 0.6, 0.35, 210, 1.0], FsRust: ['rusty_metal_02', '#94503a', 0.8, 0.15, 190, 1.0], FsRed: ['rusty_metal_02', '#8a2c22', 0.65, 0.2, 240, 1.05], FsDeck: ['weathered_planks', '#7a5a48', 0.85, 0, 330, 1.0],
    FsBrass: ['metal_plate_02', '#d89c48', 0.35, 0.7, 120, 1.2], FsBlack: ['metal_plate_02', '#34343c', 0.65, 0.3, 170], FsCoal: ['@soft', '#1c1b20', 0.45, 0.1, 60], FsRope: ['@soft', '#8a7256', 0.95, 0, 60], FsSail: ['@soft', '#74201c', 0.95, 0, 200],
  });
}
